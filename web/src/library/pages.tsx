import { useEffect, useState } from 'react'
import { DriveForm } from '../drive/Drive'
import type { Note } from '../engine/types'
import { plural } from '../lib/files'
import { hrefOf } from '../lib/route'
import { useStore } from '../lib/store'
import { KIND_LABELS, readingOrder } from '../notes/model'
import { DropZone } from '../ui/DropZone'
import type { EntryKind } from './db'
import { DocList, KIND_NAMES } from './DocList'
import { allNotes, entries, libraryError } from './library'
import { openFiles } from './open'

/** Every document's notes, reread whenever the library changes. */
function useAllNotes(): Map<string, Note[]> | null {
  const list = useStore(entries)
  const [notes, setNotes] = useState<Map<string, Note[]> | null>(null)
  useEffect(() => {
    let live = true
    allNotes().then((n) => live && setNotes(n), () => live && setNotes(new Map()))
    return () => { live = false }
  }, [list])
  return notes
}

const counts = (notes: Map<string, Note[]> | null) => new Map([...(notes ?? [])].map(([id, n]) => [id, n.length]))

export function LibraryWarning() {
  const error = useStore(libraryError)
  return error ? <p className="message" role="alert" style={{ marginBottom: 24 }}>{error}</p> : null
}

export function Home() {
  const list = useStore(entries)
  const notes = useAllNotes()
  return (
    <div className="page">
      <LibraryWarning />
      <header className="page-head">
        <h1 className="title">Read it. Mark it.<br />Cut it down.</h1>
        <p className="lead">Papercut does all its work in this browser. Your PDFs and notes are never uploaded.</p>
      </header>
      <div className="home-split">
        <DropZone onFiles={(f) => void openFiles(f)} title="Open a PDF" help="Drop a file anywhere in this window, or choose one. The original is never changed." multiple button="Choose PDFs" />
        <div>
          <h2 className="heading">Open from Google Drive</h2>
          <DriveForm />
        </div>
      </div>
      <section className="section">
        <div className="section-head"><h2 className="heading">Recent</h2>{!!list?.length && <a href={hrefOf({ page: 'library' })}>Whole library</a>}</div>
        {list?.length ? <DocList entries={list.slice(0, 8)} notes={counts(notes)} /> : list && <p className="empty">Files you open are listed here, with the page you stopped at.</p>}
      </section>
    </div>
  )
}

export function Library() {
  const list = useStore(entries)
  const notes = useAllNotes()
  const [text, setText] = useState('')
  const [kind, setKind] = useState<EntryKind | 'all'>('all')
  const shown = (list ?? []).filter((e) => (kind === 'all' || e.kind === kind) && e.name.toLowerCase().includes(text.trim().toLowerCase()))
  return (
    <div className="page">
      <LibraryWarning />
      <header className="page-head"><h1 className="title">Library</h1></header>
      <div className="stack">
        <input className="input" type="search" aria-label="Search the library by name" placeholder="search by name" value={text} onChange={(e) => setText(e.target.value)} />
        <div className="tabs" role="tablist" aria-label="Kind of document">
          {(['all', 'original', 'processed', 'annotated', 'extracted'] as const).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => setKind(k)}>{k === 'all' ? 'All' : KIND_NAMES[k]}</button>
          ))}
        </div>
        {shown.length ? <DocList entries={shown} notes={counts(notes)} />
          : list && <p className="empty" style={{ border: 0 }}>{list.length ? 'Nothing matches.' : 'The library is empty. Open a PDF and it will be kept here.'}</p>}
      </div>
    </div>
  )
}

export function Annotations() {
  const list = useStore(entries)
  const notes = useAllNotes()
  const [text, setText] = useState('')
  const words = text.trim().toLowerCase()
  const found = (list ?? []).map((e) => ({
    entry: e,
    notes: (notes?.get(e.id) ?? []).filter((n) => !words || `${n.content}\n${n.selected_text}`.toLowerCase().includes(words)).sort(readingOrder),
  })).filter((d) => d.notes.length)
  const total = found.reduce((n, d) => n + d.notes.length, 0)
  return (
    <div className="page">
      <LibraryWarning />
      <header className="page-head"><h1 className="title">Annotations</h1><p className="lead">Every note in every document. Pick one to go to its place on the page.</p></header>
      <div className="stack">
        <input className="input" type="search" aria-label="Search all notes" placeholder="search all notes" value={text} onChange={(e) => setText(e.target.value)} />
        {notes && list && !total && <p className="empty">{words ? 'No note matches.' : 'You have no notes yet. Open a PDF, select some text, and highlight it.'}</p>}
        {found.map(({ entry, notes }) => (
          <section key={entry.id} className="section" style={{ marginTop: 20 }}>
            <div className="section-head"><h2 className="heading">{entry.name}</h2><span className="help">{plural(notes.length, 'note')}</span></div>
            <ul className="docs">
              {notes.map((n) => (
                <li key={n.id} className="doc" style={{ gridTemplateColumns: 'minmax(0,1fr)' }}>
                  <a className="doc-open" href={hrefOf({ page: 'read', id: entry.id, note: n.id })}>
                    <span style={{ borderLeft: `4px solid ${n.color}`, paddingLeft: 12, overflowWrap: 'anywhere' }}>
                      {n.selected_text && <span style={{ color: 'var(--soft)' }}>“{n.selected_text}” </span>}{n.content || (!n.selected_text && KIND_LABELS[n.kind])}
                    </span>
                    <span className="doc-facts" style={{ paddingLeft: 16 }}><span>page {n.page + 1}</span><span>{KIND_LABELS[n.kind].toLowerCase()}</span></span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  )
}
