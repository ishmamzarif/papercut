import { Combine, Download, Ellipsis, FileDown, FileMinus2, Scissors, Trash2 } from 'lucide-react'
import { download, formatBytes, plural } from '../lib/files'
import { hrefOf } from '../lib/route'
import { confirm, Menu, say } from '../ui/kit'
import type { Entry, EntryKind } from './db'
import { dropFile, fileBytes, removeEntry } from './library'
import { sendToTool } from './open'

export const KIND_NAMES: Record<EntryKind, string> = { original: 'Original', processed: 'Processed', annotated: 'Annotated', extracted: 'Extracted' }

export function when(time: number): string {
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(time).setHours(0, 0, 0, 0)) / 86_400_000)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 7) return `${days} days ago`
  return new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

export function DocList({ entries, notes }: { entries: Entry[]; notes?: Map<string, number> }) {
  return <ul className="docs">{entries.map((e) => <DocRow key={e.id} entry={e} notes={notes?.get(e.id) ?? 0} />)}</ul>
}

function DocRow({ entry: e, notes }: { entry: Entry; notes: number }) {
  const save = async () => {
    const bytes = await fileBytes(e.id)
    if (bytes) download(e.name, bytes)
    else say('The file itself is not stored. Open it again from your disk.', { bad: true })
  }
  const remove = async () => {
    const body = notes ? <>This deletes its stored copy and its {plural(notes, 'note')} from this browser. The file on your disk is not touched.</>
      : <>This deletes its stored copy from this browser. The file on your disk is not touched.</>
    if (await confirm(`Remove ${e.name}?`, body, 'Remove')) await removeEntry(e.id)
  }
  return (
    <li className="doc">
      <a className="doc-open" href={hrefOf({ page: 'read', id: e.id })}>
        <span className="doc-name">{e.name}</span>
        <span className="doc-facts num">
          <span>{e.pages ? plural(e.pages, 'page') : 'locked'}</span><span>{formatBytes(e.size)}</span><span>opened {when(e.opened)}</span>
          {e.page > 1 && <span>at page {e.page}</span>}{notes > 0 && <span>{plural(notes, 'note')}</span>}{!e.stored && <span>file not stored</span>}
        </span>
      </a>
      <span className={`stamp ${e.kind === 'original' ? 'quiet' : ''}`}>{KIND_NAMES[e.kind]}</span>
      <Menu label={`Actions for ${e.name}`} icon={<Ellipsis size={18} />}>
        <button type="button" onClick={() => sendToTool('compress', e.id)}><FileMinus2 size={17} />Compress</button>
        <button type="button" onClick={() => sendToTool('extract', e.id)}><Scissors size={17} />Extract pages</button>
        <button type="button" onClick={() => sendToTool('merge', e.id)}><Combine size={17} />Merge with others</button>
        <button type="button" onClick={() => void save()} disabled={!e.stored}><Download size={17} />Save to disk</button>
        <hr />
        <button type="button" disabled={!e.stored} onClick={() => void dropFile(e.id).then(() => say('Space freed. The notes are still here.'))}><FileDown size={17} />Keep notes only</button>
        <button type="button" onClick={() => void remove()}><Trash2 size={17} />Remove from library</button>
      </Menu>
    </li>
  )
}
