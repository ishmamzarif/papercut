import { messageOf, readPdf } from '../lib/files'
import { go } from '../lib/route'
import { Store } from '../lib/store'
import { countPages } from '../reader/pdf'
import { say } from '../ui/kit'
import type { Entry } from './db'
import { addFile } from './library'

export const opening = new Store('')

/** Reads, checks and stores chosen files, saying what was wrong with any that fail. */
export async function takeFiles(files: File[]): Promise<Entry[]> {
  const out: Entry[] = []
  for (const f of files) {
    opening.set(f.name)
    try {
      const bytes = await readPdf(f)
      const pages = await countPages(bytes)
      const entry = await addFile(f.name, bytes, pages, 'original')
      if (!entry.stored) say(`There was no room to keep ${entry.name} in the library. You can read it now, and its notes are saved.`, { bad: true })
      out.push(entry)
    } catch (e) {
      say(messageOf(e), { bad: true })
    }
  }
  opening.set('')
  return out
}

/** Opens files, and starts reading when there is just one. */
export async function openFiles(files: File[]) {
  const added = await takeFiles(files)
  if (added.length === 1) go({ page: 'read', id: added[0].id })
  else if (added.length) go({ page: 'library' })
}

/** The document a tool should start with. */
export const toolInput = new Store<string | null>(null)

export function sendToTool(tool: 'compress' | 'merge' | 'extract', id: string) {
  toolInput.set(id)
  go({ page: tool })
}
