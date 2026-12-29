import { engine } from '../engine/client'
import type { Note, NoteFile } from '../engine/types'
import { hashBytes } from '../lib/files'
import { readSettings, settings, updateSettings } from '../lib/settings'
import { db, loadNotes, saveNotes, type Entry, type EntryKind } from './db'
import { allNotes, refresh } from './library'

// A backup is one file: a magic word, the length of a JSON header, the header, then the PDFs in order.
const MAGIC = 'PAPERCUT-BACKUP-1\n'
const KINDS: EntryKind[] = ['original', 'processed', 'annotated', 'extracted']

interface Header {
  made: string
  settings: unknown
  entries: Entry[]
  notes: Record<string, Note[]>
  files: { id: string; length: number }[]
}

export const noteFileFor = (e: Pick<Entry, 'id' | 'name' | 'pages'>, notes: Note[]): NoteFile => ({
  format: 'papercut-notes', version: 1, document: { hash: e.id, name: e.name, pages: e.pages }, notes,
})

export async function makeBackup(): Promise<Blob> {
  const d = await db()
  const entries = await d.getAll('entries')
  const files: Header['files'] = []
  const parts: BlobPart[] = []
  for (const e of entries) {
    const bytes = await d.get('files', e.id)
    if (!bytes) continue
    files.push({ id: e.id, length: bytes.length })
    parts.push(new Blob([bytes]))
  }
  const header: Header = { made: new Date().toISOString(), settings: settings.get(), entries, notes: Object.fromEntries(await allNotes()), files }
  const json = new TextEncoder().encode(JSON.stringify(header))
  const size = new Uint8Array(4)
  new DataView(size.buffer).setUint32(0, json.length)
  return new Blob([MAGIC, size, json, ...parts], { type: 'application/octet-stream' })
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '')
const count = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback)

/** Adds a backup to what is here. Nothing already in the library is removed; the newer edit of a note wins. */
export async function restoreBackup(file: Blob): Promise<{ documents: number; notes: number }> {
  const broken = () => new Error('This is not a Papercut backup, or it is damaged.')
  const start = MAGIC.length
  if ((await file.slice(0, start).text()) !== MAGIC) throw broken()
  const length = new DataView(await file.slice(start, start + 4).arrayBuffer()).getUint32(0)
  let header: Header
  try { header = JSON.parse(await file.slice(start + 4, start + 4 + length).text()) } catch { throw broken() }
  if (!Array.isArray(header.entries) || !Array.isArray(header.files) || typeof header.notes !== 'object' || !header.notes) throw broken()

  // Check everything before writing anything.
  const files = new Map<string, Uint8Array<ArrayBuffer>>()
  let at = start + 4 + length
  for (const f of header.files) {
    const bytes = new Uint8Array(await file.slice(at, at + count(f.length, 0)).arrayBuffer())
    at += bytes.length
    if ((await hashBytes(bytes)) !== f.id) throw broken()
    files.set(f.id, bytes)
  }
  const notes = new Map<string, Note[]>()
  const entries: Entry[] = []
  for (const e of header.entries) {
    if (!/^[0-9a-f]{64}$/.test(e.id)) throw broken()
    const entry: Entry = {
      id: e.id, name: text(e.name, 200) || 'document.pdf', kind: KINDS.includes(e.kind) ? e.kind : 'original',
      size: count(e.size, 0), pages: count(e.pages, 1), added: count(e.added, Date.now()), opened: count(e.opened, Date.now()),
      page: Math.max(1, count(e.page, 1)), stored: files.has(e.id),
    }
    entries.push(entry)
    const raw = new TextEncoder().encode(JSON.stringify(noteFileFor(entry, header.notes[e.id] ?? [])))
    const theirs = await engine.readNotes(raw)
    notes.set(e.id, (await engine.mergeNotes(noteFileFor(entry, await loadNotes(e.id)), theirs)).notes)
  }

  const d = await db()
  let total = 0
  for (const e of entries) {
    const old = await d.get('entries', e.id)
    const bytes = files.get(e.id)
    if (bytes) await d.put('files', bytes, e.id)
    await d.put('entries', old ? { ...old, stored: old.stored || e.stored } : e)
    const list = notes.get(e.id) ?? []
    total += list.length
    await saveNotes(e.id, list)
  }
  updateSettings(readSettings(header.settings))
  await refresh()
  return { documents: entries.length, notes: total }
}
