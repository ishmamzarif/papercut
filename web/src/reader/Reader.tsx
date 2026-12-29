import {
  ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Circle, Combine, Download, Ellipsis, FileDown, FileMinus2, FileText, FileUp, Highlighter,
  Maximize, MessageSquareText, MousePointer2, PanelLeft, PanelRight, Pencil, Redo2, Scissors, Search, Square, StickyNote, Strikethrough, Type, Underline, Undo2, X, ZoomIn, ZoomOut,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { engine } from '../engine/client'
import type { Note, NoteKind } from '../engine/types'
import { noteFileFor } from '../library/backup'
import type { Entry } from '../library/db'
import { addFile, entries, fileBytes, updateEntry } from '../library/library'
import { sendToTool } from '../library/open'
import { cleanName, download, hashBytes, messageOf, plural, readPdf, stemOf } from '../lib/files'
import { go, hrefOf } from '../lib/route'
import { settings, updateSettings } from '../lib/settings'
import { useStore } from '../lib/store'
import { COLORS, KIND_LABELS, readingOrder } from '../notes/model'
import { newNote, Notebook } from '../notes/notebook'
import { deleteNote, NotesPanel } from '../notes/NotesPanel'
import { DropZone } from '../ui/DropZone'
import { confirm, IconButton, Menu, say, useFilePicker } from '../ui/kit'
import { isMod, isTyping, MOD } from '../ui/shortcuts'
import { noteAt, readSelection, toPdf } from './geometry'
import { DRAWN, NoteLayer, type Pen, type Tool } from './NoteLayer'
import { Outline } from './Outline'
import { countPages, NeedsPassword, openPdf, type Pdf } from './pdf'
import { Thumbs } from './Thumbs'
import { DocumentView } from './viewer'

type State =
  | { step: 'loading' }
  | { step: 'missing' }
  | { step: 'password'; wrong: boolean }
  | { step: 'failed'; message: string }
  | { step: 'open'; pdf: Pdf }

/** Finds the document, asks for whatever is needed to open it, then shows it. */
export function Reader({ id, note }: { id: string; note?: string }) {
  const all = useStore(entries)
  const entry = all?.find((e) => e.id === id)
  const [state, setState] = useState<State>({ step: 'loading' })
  const [password, setPassword] = useState<string>()
  const [round, setRound] = useState(0)
  const known = all !== null

  useEffect(() => {
    if (!known) return
    let live = true
    let pdf: Pdf | undefined
    setState({ step: 'loading' })
    void (async () => {
      try {
        const bytes = await fileBytes(id)
        if (!bytes) return live && setState({ step: 'missing' })
        pdf = await openPdf(bytes, password)
        if (!live) return void pdf.loadingTask.destroy()
        setState({ step: 'open', pdf })
        void updateEntry(id, { opened: Date.now(), pages: pdf.numPages })
      } catch (e) {
        if (live) setState(e instanceof NeedsPassword ? { step: 'password', wrong: e.wrong } : { step: 'failed', message: messageOf(e) })
      }
    })()
    return () => { live = false; void pdf?.loadingTask.destroy() }
  }, [id, known, password, round])

  useEffect(() => { document.title = entry ? `${entry.name} - Papercut` : 'Papercut'; return () => { document.title = 'Papercut' } }, [entry])

  const again = async ([file]: File[]) => {
    try {
      const bytes = await readPdf(file)
      if ((await hashBytes(bytes)) !== id) return say('That is a different file, or a changed copy, so the notes would not line up. Choose the original.', { bad: true })
      await addFile(file.name, bytes, await countPages(bytes), 'original')
      setRound((r) => r + 1)
    } catch (e) { say(messageOf(e), { bad: true }) }
  }

  if (state.step === 'open' && entry) return <OpenReader key={id} entry={entry} pdf={state.pdf} startNote={note} locked={password !== undefined} />
  return (
    <div className="page">
      {state.step === 'loading' && known && <p className="lead" role="status">Opening{entry ? ` ${entry.name}` : ''}…</p>}
      {state.step === 'missing' && (entry
        ? <div className="stack"><h1 className="title">Choose the file again</h1><DropZone onFiles={(f) => void again(f)} title={entry.name} help="Papercut still has this document’s notes, but the browser did not keep the file. Choose the same file to carry on." /></div>
        : <div className="stack"><h1 className="title">Not here</h1><p className="lead">This document is not in this browser’s library. It may have been removed, or opened on another device.</p><div><a className="button" href={hrefOf({ page: 'home' })}>Go home</a></div></div>)}
      {state.step === 'password' && (
        <form className="stack" style={{ maxWidth: 440 }} onSubmit={(e) => { e.preventDefault(); setPassword(String(new FormData(e.currentTarget).get('password') ?? '')); setRound((r) => r + 1) }}>
          <h1 className="title">Locked</h1>
          <p className="lead">{entry?.name} needs a password to open. It is used once, in this tab, and not kept.</p>
          <div className="field"><label htmlFor="password">Password</label><input id="password" name="password" className="input" type="password" autoFocus autoComplete="off" /></div>
          {state.wrong && <p className="message" role="alert">That password did not work.</p>}
          <div><button className="button primary">Open</button></div>
        </form>
      )}
      {state.step === 'failed' && <div className="stack"><h1 className="title">Cannot open this</h1><p className="message" role="alert">{state.message}</p><div><a className="button" href={hrefOf({ page: 'home' })}>Go home</a></div></div>}
    </div>
  )
}

const TOOLS: { tool: Tool; icon: typeof Square; label: string; keys?: string }[] = [
  { tool: 'select', icon: MousePointer2, label: 'Select', keys: 'Esc' },
  { tool: 'highlight', icon: Highlighter, label: 'Highlight', keys: 'H' },
  { tool: 'underline', icon: Underline, label: 'Underline', keys: 'U' },
  { tool: 'strikeout', icon: Strikethrough, label: 'Strike through', keys: 'S' },
  { tool: 'comment', icon: MessageSquareText, label: 'Comment on text', keys: 'C' },
  { tool: 'note', icon: StickyNote, label: 'Sticky note', keys: 'N' },
  { tool: 'text', icon: Type, label: 'Text box' },
  { tool: 'ink', icon: Pencil, label: 'Draw', keys: 'D' },
  { tool: 'rectangle', icon: Square, label: 'Rectangle' },
  { tool: 'ellipse', icon: Circle, label: 'Circle' },
  { tool: 'arrow', icon: ArrowUpRight, label: 'Arrow' },
]
const MARKS: Tool[] = ['highlight', 'underline', 'strikeout', 'comment']
const wide = () => innerWidth >= 1100

function OpenReader({ entry, pdf, startNote, locked }: { entry: Entry; pdf: Pdf; startNote?: string; locked: boolean }) {
  const root = useRef<HTMLDivElement>(null)
  const container = useRef<HTMLDivElement>(null)
  const pages = useRef<HTMLDivElement>(null)
  const pageInput = useRef<HTMLInputElement>(null)
  const [view, setView] = useState<DocumentView | null>(null)
  const [left, setLeft] = useState<'pages' | 'contents' | null>(null)
  const [right, setRight] = useState(wide)
  const [searching, setSearching] = useState(false)
  const { scrollMode, dimPages, highlightColor, author } = useStore(settings)
  const [pen, setPen] = useState<Pen>({ tool: 'select', color: '#e5342b', width: 2, fontSize: 12 })
  const [bubble, setBubble] = useState<{ x: number; y: number } | null>(null)
  const book = useMemo(() => new Notebook(entry.id), [entry.id])
  const notes = useStore(book.notes)
  const history = useStore(book.history)
  const lastPage = useRef(entry.page)
  const startScroll = useRef(scrollMode)

  useEffect(() => {
    const v = new DocumentView(container.current!, pages.current!, pdf, lastPage.current, startScroll.current)
    setView(v)
    return () => v.destroy()
  }, [pdf])
  useEffect(() => { view?.setScroll(scrollMode) }, [view, scrollMode])

  const show = useCallback((n: Note) => {
    book.selected.set(n.id)
    if (n.rect.length === 4) view?.showPoint(n.page, n.rect[0], n.rect[3])
  }, [book, view])

  useEffect(() => {
    let live = true
    void book.load().then(() => {
      const wanted = startNote && book.find(startNote)
      if (!live || !wanted || !view) return
      setRight(true)
      const go = () => { if (view.ready.get()) { stop(); setTimeout(() => live && show(wanted), 100) } }
      const stop = view.ready.subscribe(go)
      go()
    })
    return () => { live = false }
  }, [book, startNote, view, show])
  useEffect(() => () => book.close(), [book])

  // Remember the page, without writing on every scroll.
  const page = usePage(view, entry.page)
  useEffect(() => {
    if (page === lastPage.current) return
    lastPage.current = page
    const t = setTimeout(() => void updateEntry(entry.id, { page }), 600)
    return () => clearTimeout(t)
  }, [page, entry.id])

  /** Turns the selected text into one note per page. */
  const mark = useCallback((kind: NoteKind, color?: string) => {
    const selection = getSelection()
    if (!selection || !view) return false
    const found = readSelection(selection, view.layers.get())
    if (!found.length) return false
    for (const m of found) {
      book.add(newNote({ kind, page: m.page, quads: m.quads, rect: m.rect, selected_text: m.text, color: color ?? (kind === 'highlight' || kind === 'comment' ? highlightColor : '#e5342b') }))
    }
    selection.removeAllRanges()
    setBubble(null)
    if (kind === 'comment') setRight(true)
    return true
  }, [book, view, highlightColor])

  const choose = useCallback((tool: Tool) => {
    if (MARKS.includes(tool) && mark(tool as NoteKind)) return
    setPen((p) => ({ ...p, tool: p.tool === tool ? 'select' : tool }))
    if (tool !== 'select') book.selected.set(null)
  }, [mark, book])

  useEffect(() => {
    const over = () => {
      const s = getSelection()
      if (!s || s.isCollapsed || !s.rangeCount || !pages.current?.contains(s.anchorNode)) return setBubble(null)
      if (MARKS.includes(pen.tool)) { mark(pen.tool as NoteKind); return }
      const box = s.getRangeAt(0).getBoundingClientRect()
      if (box.width || box.height) setBubble({ x: Math.min(Math.max(box.left + box.width / 2, 165), innerWidth - 165), y: Math.max(box.top - 54, 8) })
    }
    // The selection settles after the pointer comes up.
    const up = () => setTimeout(over, 0)
    const gone = () => { if (getSelection()?.isCollapsed) setBubble(null) }
    const el = container.current!
    const hide = () => setBubble(null)
    addEventListener('pointerup', up)
    addEventListener('keyup', up)
    document.addEventListener('selectionchange', gone)
    el.addEventListener('scroll', hide, { passive: true })
    return () => { removeEventListener('pointerup', up); removeEventListener('keyup', up); document.removeEventListener('selectionchange', gone); el.removeEventListener('scroll', hide) }
  }, [pen.tool, mark])

  const click = (e: React.MouseEvent) => {
    if (!view || !getSelection()?.isCollapsed || (e.target as Element).closest('a, .grab, .corner')) return
    const layer = view.layerAt(e.target)
    if (!layer || DRAWN.includes(pen.tool)) return
    const hit = noteAt(book.notes.get(), layer.page, ...toPdf(layer, e.clientX, e.clientY))
    book.selected.set(hit?.id ?? null)
    if (hit && wide()) setRight(true)
  }

  const step = useCallback((way: 1 | -1) => {
    const list = book.notes.get().filter((n) => n.kind !== 'reply').sort(readingOrder)
    if (!list.length) return
    const at = list.findIndex((n) => n.id === book.selected.get())
    show(list[at < 0 ? (way > 0 ? 0 : list.length - 1) : (at + way + list.length) % list.length])
  }, [book, show])

  const fullScreen = () => void (document.fullscreenElement ? document.exitFullscreen() : root.current?.requestFullscreen?.())

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (isMod(e) && e.key.toLowerCase() === 'f') { e.preventDefault(); setSearching(true); return }
      if (isTyping(e)) return
      if (isMod(e) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) book.redo(); else book.undo(); return }
      if (isMod(e) || e.altKey || !view) return
      const keys: Record<string, () => void> = {
        ArrowRight: view.next, ArrowLeft: view.previous, '+': view.zoomIn, '=': view.zoomIn, '-': view.zoomOut, 0: () => view.setZoom('page-width'),
        f: fullScreen, g: () => { pageInput.current?.focus(); pageInput.current?.select() },
        h: () => choose('highlight'), u: () => choose('underline'), s: () => choose('strikeout'), c: () => choose('comment'), n: () => choose('note'), d: () => choose('ink'),
        '[': () => step(-1), ']': () => step(1),
        Escape: () => { setPen((p) => ({ ...p, tool: 'select' })); book.selected.set(null); getSelection()?.removeAllRanges() },
        Delete: () => { const id = book.selected.get(); if (id) void deleteNote(book, id) },
      }
      keys.Backspace = keys.Delete
      const run = keys[e.key.length === 1 ? e.key.toLowerCase() : e.key]
      if (run) { e.preventDefault(); run() }
    }
    addEventListener('keydown', down)
    return () => removeEventListener('keydown', down)
  }, [view, book, choose, step])

  const noteFile = () => noteFileFor({ ...entry, pages: pdf.numPages }, book.notes.get())
  const saveAnnotated = async () => {
    try {
      const bytes = await fileBytes(entry.id)
      if (!bytes) throw new Error('The file is not stored. Open it again first.')
      const out = await engine.annotate(bytes, noteFile(), author)
      const name = `${stemOf(entry.name)} (annotated).pdf`
      const saved = await addFile(name, out, pdf.numPages, 'annotated')
      download(name, out)
      say('Annotated copy saved. The original is unchanged.', { action: { label: 'Open the copy', run: () => go({ page: 'read', id: saved.id }) } })
    } catch (e) { say(messageOf(e), { bad: true }) }
  }
  const exportNotes = () => download(`${stemOf(entry.name)}.notes.json`, JSON.stringify(noteFile(), null, 2), 'application/json')
  const exportText = async () => {
    try { download(`${stemOf(entry.name)} notes.md`, await engine.notesMarkdown(noteFile()), 'text/markdown') } catch (e) { say(messageOf(e), { bad: true }) }
  }
  const importNotes = async ([file]: File[]) => {
    try {
      const theirs = await engine.readNotes(new Uint8Array(await file.arrayBuffer()))
      if (theirs.document.hash !== entry.id && !(await confirm('These notes belong to another file', <>They were made on {cleanName(theirs.document.name, 'another document')}. On this one they may sit in the wrong places.</>, 'Import anyway'))) return
      const fitting = { ...theirs, notes: theirs.notes.filter((n) => n.page < pdf.numPages) }
      const before = book.notes.get().length
      const joined = await engine.mergeNotes(noteFile(), fitting)
      book.replaceAll(joined.notes)
      const left = theirs.notes.length - fitting.notes.length
      say(`${plural(joined.notes.length - before, 'note')} added.${left ? ` ${plural(left, 'note')} pointed past the last page and ${left === 1 ? 'was' : 'were'} skipped.` : ''}`, { action: { label: 'Undo', run: book.undo } })
      setRight(true)
    } catch (e) { say(messageOf(e), { bad: true }) }
  }
  const { input: importInput, pick: pickNotes } = useFilePicker((f) => void importNotes(f), { accept: '.json,application/json' })
  const saveOriginal = async () => {
    const bytes = await fileBytes(entry.id)
    if (bytes) download(entry.name, bytes)
  }

  const shape = ['ink', 'rectangle', 'ellipse', 'arrow'].includes(pen.tool)
  return (
    <div className="reader" ref={root}>
      <header className="reader-bar">
        <div className="row tight">
          <IconButton label="Pages and contents" aria-expanded={left !== null} onClick={() => setLeft(left ? null : 'pages')}><PanelLeft size={18} /></IconButton>
          <h1 className="reader-name" title={entry.name}>{entry.name}</h1>
        </div>
        <div className="row tight">
          <IconButton label="Previous page" keys="←" onClick={view?.previous} disabled={page <= 1}><ChevronLeft size={18} /></IconButton>
          <form className="page-jump num" onSubmit={(e) => { e.preventDefault(); view?.goTo(Number(pageInput.current?.value) || page); pageInput.current?.blur() }}>
            <input key={page} ref={pageInput} defaultValue={page} inputMode="numeric" aria-label="Page number" onBlur={(e) => { e.target.value = String(page) }} /><span>of {pdf.numPages}</span>
          </form>
          <IconButton label="Next page" keys="→" onClick={view?.next} disabled={page >= pdf.numPages}><ChevronRight size={18} /></IconButton>
        </div>
        <div className="row tight">
          {view && <ZoomControls view={view} />}
          <IconButton label="Search" keys={`${MOD} F`} aria-expanded={searching} onClick={() => setSearching(!searching)}><Search size={18} /></IconButton>
          <IconButton label="Full screen" keys="F" className="wide-only" onClick={fullScreen}><Maximize size={17} /></IconButton>
          <Menu label="More" icon={<Ellipsis size={18} />}>
            <button type="button" disabled={!notes.length || locked} onClick={() => void saveAnnotated()}><Download size={17} />Save an annotated PDF</button>
            <button type="button" disabled={!notes.length} onClick={() => void exportText()}><FileText size={17} />Export notes as text</button>
            <button type="button" disabled={!notes.length} onClick={exportNotes}><FileDown size={17} />Export notes file</button>
            <button type="button" onClick={pickNotes}><FileUp size={17} />Import notes file</button>
            <hr />
            <button type="button" onClick={() => updateSettings({ scrollMode: scrollMode === 'single' ? 'continuous' : 'single' })}><Square size={17} />{scrollMode === 'single' ? 'Scroll through all pages' : 'Show one page at a time'}</button>
            <button type="button" onClick={() => updateSettings({ dimPages: !dimPages })}><Circle size={17} />{dimPages ? 'Show pages as they are' : 'Darken pages'}</button>
            <hr />
            <button type="button" onClick={() => sendToTool('compress', entry.id)}><FileMinus2 size={17} />Compress</button>
            <button type="button" onClick={() => sendToTool('extract', entry.id)}><Scissors size={17} />Extract pages</button>
            <button type="button" onClick={() => sendToTool('merge', entry.id)}><Combine size={17} />Merge with others</button>
            <button type="button" onClick={() => void saveOriginal()}><Download size={17} />Save the original</button>
          </Menu>
          {importInput}
          <IconButton label="Notes" aria-expanded={right} onClick={() => setRight(!right)}><PanelRight size={18} /></IconButton>
        </div>
      </header>
      <div className="tool-bar" role="toolbar" aria-label="Annotation tools">
        {TOOLS.map(({ tool, icon: Icon, label, keys }) => (
          <IconButton key={tool} label={label} keys={keys} aria-pressed={pen.tool === tool} onMouseDown={(e) => e.preventDefault()} onClick={() => (tool === 'select' ? setPen({ ...pen, tool }) : choose(tool))}><Icon size={17} /></IconButton>
        ))}
        <span className="bar-line" />
        {(DRAWN.includes(pen.tool) || pen.tool === 'highlight' || pen.tool === 'comment') && (
          <div className="chips" role="group" aria-label="Colour">
            {COLORS.map((c) => {
              const soft = MARKS.includes(pen.tool)
              return <button key={c.value} type="button" className="swatch" style={{ background: c.value }} aria-label={c.name} aria-pressed={(soft ? highlightColor : pen.color) === c.value}
                onClick={() => (soft ? updateSettings({ highlightColor: c.value }) : setPen({ ...pen, color: c.value }))} />
            })}
          </div>
        )}
        {shape && <select className="input small-select" aria-label="Line width" value={pen.width} onChange={(e) => setPen({ ...pen, width: Number(e.target.value) })}>{[1, 2, 3, 5, 8].map((w) => <option key={w} value={w}>{w} pt</option>)}</select>}
        {pen.tool === 'text' && <select className="input small-select" aria-label="Text size" value={pen.fontSize} onChange={(e) => setPen({ ...pen, fontSize: Number(e.target.value) })}>{[8, 10, 12, 14, 18, 24, 36].map((w) => <option key={w} value={w}>{w} pt</option>)}</select>}
        {pen.tool !== 'select' && <span className="tool-hint">{MARKS.includes(pen.tool) ? 'select text to mark it' : pen.tool === 'note' ? 'click where the note goes' : 'drag on the page'}</span>}
        <span style={{ flex: 1 }} />
        <IconButton label="Undo" keys={`${MOD} Z`} disabled={!history.undo} onClick={book.undo}><Undo2 size={17} /></IconButton>
        <IconButton label="Redo" keys={`${MOD} Shift Z`} disabled={!history.redo} onClick={book.redo}><Redo2 size={17} /></IconButton>
        <IconButton label="Previous note" keys="[" disabled={!notes.length} onClick={() => step(-1)}><ChevronUp size={17} /></IconButton>
        <IconButton label="Next note" keys="]" disabled={!notes.length} onClick={() => step(1)}><ChevronDown size={17} /></IconButton>
      </div>
      {searching && view && <SearchBar view={view} onClose={() => { setSearching(false); view.endSearch() }} />}
      <div className="reader-body">
        {left && (
          <aside className="pane left" aria-label="Pages and contents">
            <div className="tabs" role="tablist">
              <button type="button" role="tab" aria-selected={left === 'pages'} onClick={() => setLeft('pages')}>Pages</button>
              <button type="button" role="tab" aria-selected={left === 'contents'} onClick={() => setLeft('contents')}>Contents</button>
            </div>
            <div className="pane-scroll">
              {left === 'pages' ? <Thumbs pdf={pdf} current={page} onPick={(p) => { view?.goTo(p); if (innerWidth < 860) setLeft(null) }} /> : <Outline pdf={pdf} onPick={(d) => { view?.goToDest(d); if (innerWidth < 860) setLeft(null) }} />}
            </div>
          </aside>
        )}
        <div className="stage">
          <div ref={container} className={`viewer-scroll ${dimPages ? 'dimmed' : ''} ${DRAWN.includes(pen.tool) ? 'drawing' : ''}`} tabIndex={0} aria-label="Document" onClick={click}>
            <div ref={pages} className="pdfViewer" />
          </div>
          {view && <Layers view={view} book={book} pen={pen} onDone={(n) => {
            book.add(n)
            if (n.kind === 'note' || n.kind === 'text') { setRight(true); setPen((p) => ({ ...p, tool: 'select' })) }
          }} />}
        </div>
        {right && <aside className="pane right" aria-label="Notes"><div className="pane-scroll"><NotesPanel book={book} onShow={show} /></div></aside>}
      </div>
      {bubble && (
        <div className="bubble" role="toolbar" aria-label="Mark the selected text" style={{ left: bubble.x, top: bubble.y }} onMouseDown={(e) => e.preventDefault()}>
          {COLORS.slice(0, 4).map((c) => <button key={c.value} type="button" className="swatch" style={{ background: c.value }} aria-label={`Highlight in ${c.name.toLowerCase()}`} onClick={() => mark('highlight', c.value)} />)}
          {TOOLS.slice(2, 5).map(({ tool, icon: Icon, label }) => <IconButton key={tool} label={label} onClick={() => mark(tool as NoteKind)}><Icon size={17} /></IconButton>)}
        </div>
      )}
      <span className="hidden-label" aria-live="polite">{pen.tool !== 'select' ? `${KIND_LABELS[pen.tool as NoteKind]} tool` : ''}</span>
    </div>
  )
}

function usePage(view: DocumentView | null, start: number): number {
  const [page, setPage] = useState(start)
  useEffect(() => {
    if (!view) return
    const read = () => setPage(view.page.get())
    read()
    return view.page.subscribe(read)
  }, [view])
  return page
}

function Layers({ view, book, pen, onDone }: { view: DocumentView; book: Notebook; pen: Pen; onDone: (n: Note) => void }) {
  const layers = useStore(view.layers)
  const notes = useStore(book.notes)
  return <>{layers.map((l) => <NoteLayer key={l.page} layer={l} book={book} notes={notes.filter((n) => n.page === l.page)} pen={pen} onDone={onDone} />)}</>
}

function ZoomControls({ view }: { view: DocumentView }) {
  const { scale, fit } = useStore(view.zoom)
  const levels = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4]
  const shown = `${Math.round(scale * 100)}%`
  return (
    <>
      <IconButton label="Zoom out" keys="−" onClick={view.zoomOut}><ZoomOut size={17} /></IconButton>
      <select className="input small-select num wide-only" aria-label="Zoom" value={fit ?? 'now'} onChange={(e) => view.setZoom(e.target.value.startsWith('page') ? (e.target.value as 'page-fit') : Number(e.target.value))}>
        {!fit && <option value="now">{shown}</option>}
        <option value="page-width">Fit width</option>
        <option value="page-fit">Fit page</option>
        {levels.map((l) => <option key={l} value={l}>{l * 100}%</option>)}
      </select>
      <IconButton label="Zoom in" keys="+" onClick={view.zoomIn}><ZoomIn size={17} /></IconButton>
    </>
  )
}

function SearchBar({ view, onClose }: { view: DocumentView; onClose: () => void }) {
  const [text, setText] = useState('')
  const [caseSensitive, setCase] = useState(false)
  const [entireWord, setWord] = useState(false)
  const found = useStore(view.find)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus(), [])
  useEffect(() => {
    const t = setTimeout(() => view.search(text, { caseSensitive, entireWord }), 180)
    return () => clearTimeout(t)
  }, [text, caseSensitive, entireWord, view])
  const again = (back: boolean) => view.search(text, { again: true, back, caseSensitive, entireWord })
  const status = !text ? '' : found.state === 'none' ? 'not found' : found.total ? `${found.current} of ${found.total}` : 'searching…'
  return (
    <div className="search-bar" role="search" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); if (e.key === 'Enter') { e.preventDefault(); again(e.shiftKey) } }}>
      <input ref={input} className="input" type="search" placeholder="search in this document" aria-label="Search in this document" value={text} onChange={(e) => setText(e.target.value)} />
      <span className="num help" aria-live="polite" data-testid="find-status">{status}</span>
      <IconButton label="Previous match" onClick={() => again(true)} disabled={!found.total}><ChevronUp size={17} /></IconButton>
      <IconButton label="Next match" onClick={() => again(false)} disabled={!found.total}><ChevronDown size={17} /></IconButton>
      <label className="check"><input type="checkbox" checked={caseSensitive} onChange={(e) => setCase(e.target.checked)} />match case</label>
      <label className="check"><input type="checkbox" checked={entireWord} onChange={(e) => setWord(e.target.checked)} />whole words</label>
      <IconButton label="Close search" onClick={onClose}><X size={17} /></IconButton>
    </div>
  )
}
