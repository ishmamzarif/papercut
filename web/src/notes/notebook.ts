import type { Note } from '../engine/types'
import { loadNotes, saveNotes } from '../library/db'
import { Store } from '../lib/store'
import { threadIds } from './model'

type Change = { before: Note | undefined; after: Note | undefined }

/** Once a change could not be stored, the browser asks before the tab closes and takes it along. */
const askToStay = (e: Event) => e.preventDefault()

/** The notes of one open document: what is on screen, what is saved, and how to take a step back. */
export class Notebook {
  readonly notes = new Store<Note[]>([])
  readonly selected = new Store<string | null>(null)
  readonly saving = new Store<'saved' | 'saving' | 'failed'>('saved')
  readonly history = new Store({ undo: 0, redo: 0 })
  private past: Change[][] = []
  private future: Change[][] = []
  private queue: Promise<void> = Promise.resolve()
  private pending = 0
  private merging = ''
  private channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('papercut-notes')

  constructor(readonly doc: string) {
    this.channel?.addEventListener('message', this.heard)
  }

  private heard = (e: MessageEvent) => { if (e.data === this.doc) void this.load() }

  async load() {
    try { this.notes.set(await loadNotes(this.doc)) } catch { this.saving.set('failed') }
  }

  close() {
    this.channel?.removeEventListener('message', this.heard)
    // The last changes may still be on their way, and other tabs should hear about them.
    void this.settled().then(() => this.channel?.close())
    globalThis.window?.removeEventListener('beforeunload', askToStay)
  }

  find = (id: string) => this.notes.get().find((n) => n.id === id)

  add(note: Note) {
    this.apply([{ before: undefined, after: note }])
    this.selected.set(note.id)
  }

  /** Edits a note. Changes given the same `burst`, such as typing, undo as one step. */
  update(id: string, change: Partial<Note>, burst = '') {
    const before = this.find(id)
    if (!before) return
    const after = { ...before, ...change, updated_at: new Date().toISOString() }
    const last = this.past.at(-1)
    if (burst && burst === this.merging && last?.length === 1 && last[0].after?.id === id) {
      last[0].after = after
      this.write([{ before, after }])
      return
    }
    this.apply([{ before, after }])
    this.merging = burst
  }

  /** Removes a note with all its replies. */
  remove(id: string) {
    const gone = new Set(threadIds(id, this.notes.get()))
    this.apply(this.notes.get().filter((n) => gone.has(n.id)).map((before) => ({ before, after: undefined })))
    if (gone.has(this.selected.get() ?? '')) this.selected.set(null)
  }

  /** Replaces the whole set, as one step that can be undone. */
  replaceAll(next: Note[]) {
    const now = new Map(this.notes.get().map((n) => [n.id, n])), then = new Map(next.map((n) => [n.id, n]))
    const changes = [...new Set([...now.keys(), ...then.keys()])]
      .map((id) => ({ before: now.get(id), after: then.get(id) }))
      .filter((c) => JSON.stringify(c.before) !== JSON.stringify(c.after))
    if (changes.length) this.apply(changes)
  }

  undo = () => this.step(this.past, this.future, true)
  redo = () => this.step(this.future, this.past, false)

  private step(from: Change[][], to: Change[][], back: boolean) {
    const changes = from.pop()
    if (!changes) return
    to.push(changes)
    this.merging = ''
    this.write(back ? changes.map((c) => ({ before: c.after, after: c.before })) : changes)
    this.count()
  }

  private apply(changes: Change[]) {
    this.past.push(changes)
    if (this.past.length > 200) this.past.shift()
    this.future = []
    this.merging = ''
    this.write(changes)
    this.count()
  }

  private count() { this.history.set({ undo: this.past.length, redo: this.future.length }) }

  private write(changes: Change[]) {
    const byId = new Map(this.notes.get().map((n) => [n.id, n]))
    for (const { before, after } of changes) {
      if (after) byId.set(after.id, after)
      else if (before) byId.delete(before.id)
    }
    this.notes.set([...byId.values()])
    const put = changes.flatMap((c) => c.after ?? []), gone = changes.flatMap((c) => (c.after ? [] : c.before?.id ?? []))
    this.saving.set('saving')
    this.pending++
    // Started at once: the database itself keeps writes in the order they were asked for.
    const write = saveNotes(this.doc, put, gone).then(() => true, () => false).then((ok) => {
      this.pending--
      if (!ok) {
        this.saving.set('failed')
        globalThis.window?.addEventListener('beforeunload', askToStay)
        return
      }
      if (!this.pending && this.saving.get() !== 'failed') this.saving.set('saved')
      this.channel?.postMessage(this.doc)
    })
    this.queue = Promise.all([this.queue, write]).then(() => {})
  }

  /** Resolves when everything so far is written. */
  settled = () => this.queue
}

export function newNote(fields: Pick<Note, 'kind' | 'page'> & Partial<Note>): Note {
  const now = new Date().toISOString()
  return {
    id: crypto.randomUUID(), parent_id: '', content: '', selected_text: '', color: '#ffd400', rect: [], quads: [], strokes: [],
    width: 2, font_size: 12, created_at: now, updated_at: now, ...fields,
  }
}
