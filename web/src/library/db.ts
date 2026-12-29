import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Note } from '../engine/types'

export type EntryKind = 'original' | 'processed' | 'annotated' | 'extracted'

/** One document. Its id is the SHA-256 of its bytes, so the same file always finds its notes. */
export interface Entry {
  id: string
  name: string
  kind: EntryKind
  size: number
  pages: number
  added: number
  opened: number
  /** Where reading stopped, from 1. */
  page: number
  /** False when the browser had no room for the file itself; the notes are still here. */
  stored: boolean
}

interface Schema extends DBSchema {
  entries: { key: string; value: Entry }
  files: { key: string; value: Uint8Array<ArrayBuffer> }
  notes: { key: [string, string]; value: Note & { doc: string }; indexes: { doc: string } }
}

export type Db = IDBPDatabase<Schema>

let opened: Promise<Db> | undefined

export function db(): Promise<Db> {
  opened ??= openDB<Schema>('papercut', 1, {
    upgrade(d) {
      d.createObjectStore('entries', { keyPath: 'id' })
      d.createObjectStore('files')
      d.createObjectStore('notes', { keyPath: ['doc', 'id'] }).createIndex('doc', 'doc')
    },
    terminated() { opened = undefined },
  }).catch((e) => { opened = undefined; throw e })
  return opened
}

export const withoutDoc = ({ doc: _, ...note }: Note & { doc: string }): Note => note

export const loadNotes = async (doc: string) => (await (await db()).getAllFromIndex('notes', 'doc', doc)).map(withoutDoc)

export async function saveNotes(doc: string, put: Note[], remove: string[] = []) {
  const tx = (await db()).transaction('notes', 'readwrite')
  for (const n of put) void tx.store.put({ ...n, doc })
  for (const id of remove) void tx.store.delete([doc, id])
  // Without this the browser may drop the write if the tab closes at that moment.
  tx.commit()
  await tx.done
}
