import type { Note } from '../engine/types'
import { cleanName, hashBytes } from '../lib/files'
import { Store } from '../lib/store'
import { db, saveNotes, withoutDoc, type Entry, type EntryKind } from './db'

/** Newest opened first. Null until the first read finishes. */
export const entries = new Store<Entry[] | null>(null)
export const libraryError = new Store('')

/** Files opened in this tab, so one the browser would not store can still be read. */
const inHand = new Map<string, Uint8Array<ArrayBuffer>>()

const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('papercut-library')
channel?.addEventListener('message', () => void refresh(false))

export async function refresh(tell = true) {
  try {
    const all = await (await db()).getAll('entries')
    entries.set(all.sort((a, b) => b.opened - a.opened))
    libraryError.set('')
  } catch {
    entries.set([])
    libraryError.set('This browser is not letting Papercut store anything, so your library and notes will be gone when the tab closes. Private windows often do this.')
  }
  if (tell) channel?.postMessage('changed')
}

/** Adds a file, or finds it if it is already here. The bytes given are kept as they are. */
export async function addFile(name: string, bytes: Uint8Array<ArrayBuffer>, pages: number, kind: EntryKind): Promise<Entry> {
  const id = await hashBytes(bytes)
  inHand.set(id, bytes)
  const now = Date.now()
  const fresh: Entry = { id, name: cleanName(name), kind, size: bytes.length, pages, added: now, opened: now, page: 1, stored: true }
  try {
    const d = await db()
    const old = await d.get('entries', id)
    const entry: Entry = old ? { ...old, opened: now, pages, stored: true } : fresh
    if (!(await d.getKey('files', id))) {
      try {
        await d.put('files', bytes, id)
      } catch {
        entry.stored = false
      }
    }
    await d.put('entries', entry)
    await refresh()
    return entry
  } catch {
    const entry = { ...fresh, stored: false }
    entries.set((all) => [entry, ...(all ?? []).filter((e) => e.id !== id)])
    return entry
  }
}

export async function fileBytes(id: string): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const held = inHand.get(id)
  if (held) return held
  const bytes = await (await db()).get('files', id)
  if (bytes) { inHand.clear(); inHand.set(id, bytes) }
  return bytes
}

export async function updateEntry(id: string, change: Partial<Omit<Entry, 'id'>>) {
  try {
    const d = await db()
    const old = await d.get('entries', id)
    if (old) await d.put('entries', { ...old, ...change })
  } catch { /* The list on screen still updates. */ }
  entries.set((all) => (all ?? []).map((e) => (e.id === id ? { ...e, ...change } : e)).sort((a, b) => b.opened - a.opened))
}

export async function removeEntry(id: string) {
  const d = await db()
  const tx = d.transaction(['entries', 'files', 'notes'], 'readwrite')
  void tx.objectStore('entries').delete(id)
  void tx.objectStore('files').delete(id)
  for (const key of await tx.objectStore('notes').index('doc').getAllKeys(id)) void tx.objectStore('notes').delete(key)
  await tx.done
  inHand.delete(id)
  await refresh()
}

/** Frees the space a file takes but keeps its entry and notes. */
export async function dropFile(id: string) {
  await (await db()).delete('files', id)
  inHand.delete(id)
  await updateEntry(id, { stored: false })
}

export async function clearEverything() {
  const tx = (await db()).transaction(['entries', 'files', 'notes'], 'readwrite')
  for (const s of ['entries', 'files', 'notes'] as const) void tx.objectStore(s).clear()
  await tx.done
  inHand.clear()
  await refresh()
}

export async function allNotes(): Promise<Map<string, Note[]>> {
  const out = new Map<string, Note[]>()
  for (const n of await (await db()).getAll('notes')) {
    const list = out.get(n.doc)
    if (list) list.push(withoutDoc(n))
    else out.set(n.doc, [withoutDoc(n)])
  }
  return out
}

export async function storageUse(): Promise<{ used: number; room: number } | null> {
  if (!navigator.storage?.estimate) return null
  const { usage = 0, quota = 0 } = await navigator.storage.estimate()
  return { used: usage, room: quota }
}

/** Asks the browser not to clear this site's data on its own. */
export const keepStorage = async () => (navigator.storage?.persist ? navigator.storage.persist() : false)

export { saveNotes }
