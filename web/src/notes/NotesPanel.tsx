import { ChevronDown, ChevronRight, CornerDownRight, Filter, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Note, NoteKind } from '../engine/types'
import { plural } from '../lib/files'
import { settings } from '../lib/settings'
import { useStore } from '../lib/store'
import { confirm, IconButton, say } from '../ui/kit'
import { buildTree, COLORS, filterTree, KIND_LABELS, NO_FILTER, threadIds, type NoteFilter, type NoteNode } from './model'
import { newNote, type Notebook } from './notebook'

interface Props {
  book: Notebook
  onShow: (note: Note) => void
}

export async function deleteNote(book: Notebook, id: string) {
  const count = threadIds(id, book.notes.get()).length
  if (count > 1 && !(await confirm('Delete this note and its replies?', `${plural(count - 1, 'reply', 'replies')} will go with it.`, 'Delete'))) return
  book.remove(id)
  say(count > 1 ? 'Notes deleted.' : 'Note deleted.', { action: { label: 'Undo', run: book.undo } })
}

export function NotesPanel({ book, onShow }: Props) {
  const notes = useStore(book.notes)
  const saving = useStore(book.saving)
  const [filter, setFilter] = useState<NoteFilter>(NO_FILTER)
  const [filtering, setFiltering] = useState(false)
  const [closed, setClosed] = useState<Set<string>>(new Set())
  const tree = useMemo(() => buildTree(notes), [notes])
  const shown = useMemo(() => filterTree(tree, filter), [tree, filter])
  const kinds = [...new Set(tree.map((n) => n.note.kind))]
  const colors = [...new Set(tree.map((n) => n.note.color))]
  const active = filter.kinds.length + filter.colors.length + (filter.text ? 1 : 0)
  const flip = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  const parents = notes.filter((n) => notes.some((m) => m.parent_id === n.id)).map((n) => n.id)

  return (
    <div className="notes">
      <div className="pane-head">
        <h2 className="heading">Notes <span className="help num">{notes.length || ''}</span></h2>
        <div className="row" style={{ gap: 0 }}>
          {parents.length > 0 && (
            <button type="button" className="text-button" style={{ marginRight: 8, fontSize: 13 }} onClick={() => setClosed(closed.size ? new Set() : new Set(parents))}>{closed.size ? 'Open all' : 'Close all'}</button>
          )}
          <IconButton label={active ? `Filter notes, ${active} on` : 'Filter notes'} aria-expanded={filtering} onClick={() => setFiltering(!filtering)}><Filter size={17} /></IconButton>
        </div>
      </div>
      {saving === 'failed' && <p className="message" role="alert">Your last change could not be saved in this browser. Export your notes before closing this tab.</p>}
      {filtering && (
        <div className="filter">
          <input className="input" type="search" aria-label="Search notes" placeholder="search notes" value={filter.text} onChange={(e) => setFilter({ ...filter, text: e.target.value })} />
          <div className="chips">
            {kinds.map((k) => <button key={k} type="button" className="chip" aria-pressed={filter.kinds.includes(k)} onClick={() => setFilter({ ...filter, kinds: flip(filter.kinds, k) })}>{KIND_LABELS[k]}</button>)}
          </div>
          <div className="chips">
            {colors.map((c) => <button key={c} type="button" className="swatch" style={{ background: c }} aria-pressed={filter.colors.includes(c)} aria-label={`Only ${COLORS.find((x) => x.value === c)?.name ?? c}`} onClick={() => setFilter({ ...filter, colors: flip(filter.colors, c) })} />)}
            {active > 0 && <button type="button" className="text-button" onClick={() => setFilter(NO_FILTER)}>Show all</button>}
          </div>
        </div>
      )}
      {!notes.length && <p className="pane-empty">Select text on the page to highlight it or comment on it. Everything you mark is listed here.</p>}
      {notes.length > 0 && !shown.length && <p className="pane-empty">No note matches this filter.</p>}
      <ul className="threads">
        {shown.map((n) => <NoteItem key={n.note.id} node={n} book={book} onShow={onShow} closed={closed} toggle={(id) => setClosed((c) => { const s = new Set(c); if (!s.delete(id)) s.add(id); return s })} />)}
      </ul>
    </div>
  )
}

interface ItemProps extends Props {
  node: NoteNode
  closed: Set<string>
  toggle: (id: string) => void
}

function NoteItem({ node, book, onShow, closed, toggle }: ItemProps) {
  const { note: n, replies, depth } = node
  const selected = useStore(book.selected) === n.id
  const { noteDepth } = useStore(settings)
  const item = useRef<HTMLDivElement>(null)
  const text = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (!selected) return
    item.current?.scrollIntoView({ block: 'nearest' })
    // A note that is still empty was just made, so it is ready to be typed in.
    if (!n.content && (n.kind === 'reply' || n.kind === 'comment' || n.kind === 'note' || n.kind === 'text') && Date.now() - Date.parse(n.created_at) < 3000) text.current?.focus()
  }, [selected]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = text.current
    if (t) { t.style.height = '0'; t.style.height = `${t.scrollHeight + 2}px` }
  }, [n.content, selected])

  const pick = () => { if (!selected) book.selected.set(n.id); if (n.kind !== 'reply') onShow(n) }
  const reply = () => {
    if (closed.has(n.id)) toggle(n.id)
    book.add(newNote({ kind: 'reply', page: n.page, parent_id: n.id, color: n.color }))
  }
  const isClosed = closed.has(n.id)
  return (
    <li>
      <div ref={item} className={`note ${selected ? 'chosen' : ''}`} style={{ '--ink': n.color } as React.CSSProperties} data-note={n.id}>
        <div className="note-head">
          {replies.length > 0 && <button type="button" className="twist" aria-expanded={!isClosed} aria-label={isClosed ? 'Show replies' : 'Hide replies'} onClick={() => toggle(n.id)}>{isClosed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}</button>}
          <button type="button" className="note-where" onClick={pick}>{KIND_LABELS[n.kind]}{n.kind !== 'reply' && <span className="num">, page {n.page + 1}</span>}{isClosed && <span>, {plural(replies.length, 'reply', 'replies')}</span>}</button>
          <span className="note-actions">
            {depth < noteDepth && <IconButton label="Add a reply" onClick={reply}><CornerDownRight size={16} /></IconButton>}
            <IconButton label="Delete note" onClick={() => void deleteNote(book, n.id)}><Trash2 size={16} /></IconButton>
          </span>
        </div>
        {n.selected_text && <button type="button" className="quote" onClick={pick}>{n.selected_text}</button>}
        <textarea ref={text} className="note-text" rows={1} value={n.content} placeholder={n.kind === 'text' ? 'type the text' : 'add a note'} aria-label={`${KIND_LABELS[n.kind]} on page ${n.page + 1}`}
          onFocus={() => book.selected.set(n.id)} onChange={(e) => book.update(n.id, { content: e.target.value }, `text ${n.id}`)} />
        {selected && depth === 0 && (
          <div className="chips" role="group" aria-label="Colour">
            {COLORS.map((c) => <button key={c.value} type="button" className="swatch" style={{ background: c.value }} aria-label={c.name} aria-pressed={n.color === c.value} onClick={() => book.update(n.id, { color: c.value })} />)}
            {(['highlight', 'underline', 'strikeout'] as NoteKind[]).includes(n.kind) && (
              <select className="input small-select" aria-label="Kind of mark" value={n.kind} onChange={(e) => book.update(n.id, { kind: e.target.value as NoteKind })}>
                {(['highlight', 'underline', 'strikeout'] as NoteKind[]).map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
              </select>
            )}
            {n.kind === 'text' && (
              <select className="input small-select" aria-label="Text size" value={n.font_size} onChange={(e) => book.update(n.id, { font_size: Number(e.target.value) })}>
                {[8, 10, 12, 14, 18, 24, 36].map((s) => <option key={s} value={s}>{s} pt</option>)}
              </select>
            )}
            {['ink', 'rectangle', 'ellipse', 'arrow'].includes(n.kind) && (
              <select className="input small-select" aria-label="Line width" value={n.width} onChange={(e) => book.update(n.id, { width: Number(e.target.value) })}>
                {[1, 2, 3, 5, 8].map((s) => <option key={s} value={s}>{s} pt</option>)}
              </select>
            )}
          </div>
        )}
      </div>
      {replies.length > 0 && !isClosed && <ul className="replies">{replies.map((r) => <NoteItem key={r.note.id} node={r} book={book} onShow={onShow} closed={closed} toggle={toggle} />)}</ul>}
    </li>
  )
}
