import { ArrowDown, ArrowUp, Copy, Download, FilePlus2, MoveLeft, MoveRight, RotateCw, Scissors, Trash2, Undo2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Cancelled, engine } from '../engine/client'
import { assembleWithPdfLib } from '../engine/fallback'
import type { AssembleReport } from '../engine/types'
import type { Entry } from '../library/db'
import { addFile, entries, fileBytes } from '../library/library'
import { takeFiles, toolInput } from '../library/open'
import { download, formatBytes, messageOf, pdfName, plural, stemOf } from '../lib/files'
import { hrefOf } from '../lib/route'
import { useStore } from '../lib/store'
import { zip } from '../lib/zip'
import { openPdf, type Pdf } from '../reader/pdf'
import { PageThumb } from '../reader/Thumbs'
import { DropZone, hasFiles } from '../ui/DropZone'
import { IconButton, Progress, say, useFilePicker } from '../ui/kit'
import { duplicateTiles, makeTiles, moveTiles, nudgeTiles, rotateTiles, splitTiles, toPicks, type SplitBy, type Tile } from './board'

interface Source { entry: Entry; pdf: Pdf; range: string }
interface Made { name: string; bytes: Uint8Array<ArrayBuffer>; pages: number; report: AssembleReport | null; entry: Entry }

const TEXT = {
  merge: { title: 'Merge', lead: 'Join PDFs, or parts of them, into one file. Drag pages into any order.', drop: 'Choose the PDFs to merge', button: 'Choose PDFs', act: 'Merge' },
  extract: { title: 'Extract and splice', lead: 'Pull pages out, leave pages out, reorder them, or split a file into several.', drop: 'Choose a PDF to cut up', button: 'Choose a PDF', act: 'Create' },
}

export function Arrange({ mode }: { mode: 'merge' | 'extract' }) {
  const t = TEXT[mode]
  const list = useStore(entries)
  const [sources, setSources] = useState<Source[]>([])
  const [tiles, setTilesNow] = useState<Tile[]>([])
  const [past, setPast] = useState<Tile[][]>([])
  const [chosen, setChosen] = useState<Set<number>>(new Set())
  const [split, setSplit] = useState<SplitBy>({ by: 'none' })
  const [name, setName] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [made, setMade] = useState<Made[] | null>(null)
  const [error, setError] = useState('')
  const stop = useRef<AbortController | null>(null)
  const opened = useRef<Pdf[]>([])
  const known = useRef(new Set<string>())
  useEffect(() => () => { stop.current?.abort(); for (const p of opened.current) void p.loadingTask.destroy() }, [])

  const current = useRef(tiles)
  const place = useCallback((next: Tile[]) => { current.current = next; setTilesNow(next); setMade(null) }, [])
  const setTiles = useCallback((change: (old: Tile[]) => Tile[]) => {
    const old = current.current, next = change(old)
    if (next === old) return
    setPast((p) => [...p.slice(-99), old])
    place(next)
  }, [place])

  const add = useCallback(async (found: Entry[]) => {
    for (const entry of found) {
      if (known.current.has(entry.id)) { say(`${entry.name} is already here. Use its “Add pages” button to add it again.`); continue }
      known.current.add(entry.id)
      try {
        const bytes = await fileBytes(entry.id)
        if (!bytes) throw new Error(`${entry.name} is not stored any more. Open it again from your disk.`)
        const pdf = await openPdf(bytes)
        opened.current.push(pdf)
        setSources((s) => [...s, { entry, pdf, range: `1-${pdf.numPages}` }])
        setTiles((old) => [...old, ...makeTiles(entry.id, Array.from({ length: pdf.numPages }, (_, i) => i))])
        setName((n) => n || (mode === 'merge' ? 'Merged' : `${stemOf(entry.name)} (pages)`))
      } catch (e) { known.current.delete(entry.id); say(`${entry.name}: ${messageOf(e)}`, { bad: true }) }
    }
  }, [mode, setTiles])
  useEffect(() => {
    const wanted = toolInput.get(), found = wanted && entries.get()?.find((e) => e.id === wanted)
    if (found) { toolInput.set(null); void add([found]) }
  }, [list, add])
  const take = (files: File[]) => void takeFiles(files).then(add)
  const { input, pick } = useFilePicker(take, { multiple: true })

  const usePages = async (s: Source, way: 'only' | 'append') => {
    try {
      const pages = await engine.ranges(s.range, s.pdf.numPages)
      const fresh = makeTiles(s.entry.id, pages)
      setTiles((old) => {
        if (way === 'append') return [...old, ...fresh]
        const at = old.findIndex((x) => x.doc === s.entry.id), rest = old.filter((x) => x.doc !== s.entry.id)
        const before = at < 0 ? rest.length : old.slice(0, at).filter((x) => x.doc !== s.entry.id).length
        return [...rest.slice(0, before), ...fresh, ...rest.slice(before)]
      })
      setChosen(new Set())
      setError('')
    } catch (e) { setError(`${s.entry.name}: ${messageOf(e)}`) }
  }
  const moveSource = (i: number, way: 1 | -1) => {
    const next = [...sources]
    ;[next[i], next[i + way]] = [next[i + way], next[i]]
    setSources(next)
    const order = new Map(next.map((s, k) => [s.entry.id, k]))
    setTiles((old) => [...old].sort((a, b) => order.get(a.doc)! - order.get(b.doc)!))
  }
  const removeSource = (s: Source) => {
    known.current.delete(s.entry.id)
    setSources((all) => all.filter((x) => x !== s))
    setTiles((old) => old.filter((x) => x.doc !== s.entry.id))
    // Undoing past this point would bring back pages of a file that is gone.
    setPast([])
  }
  const undo = () => { const last = past.at(-1); if (last) { place(last); setPast(past.slice(0, -1)) } }

  const create = async () => {
    const control = (stop.current = new AbortController())
    setError(''); setMade(null)
    const parts = splitTiles(tiles, mode === 'extract' ? split : { by: 'none' })
    const out: Made[] = []
    try {
      for (const [i, part] of parts.entries()) {
        setBusy(parts.length > 1 ? `Making file ${i + 1} of ${parts.length}` : 'Putting the pages together')
        const { docs, picks } = toPicks(part)
        const files = await Promise.all(docs.map(async (id) => {
          const bytes = await fileBytes(id) ?? await sources.find((s) => s.entry.id === id)?.pdf.getData()
          if (!bytes) throw new Error('A source file is not stored any more. Add it again.')
          return { name: stemOf(sources.find((s) => s.entry.id === id)!.entry.name), bytes }
        }))
        let bytes: Uint8Array<ArrayBuffer>, report: AssembleReport | null = null
        try {
          const r = await engine.assemble(files, picks, { signal: control.signal })
          bytes = r.output; report = r.meta
        } catch (e) {
          if (e instanceof Cancelled || /encrypted|Check the pages/.test(messageOf(e))) throw e
          try { bytes = await assembleWithPdfLib(files, picks) } catch { throw e }
        }
        if (control.signal.aborted) throw new Cancelled()
        const check = await openPdf(bytes)
        const right = check.numPages === part.length
        void check.loadingTask.destroy()
        if (!right) throw new Error('The new file did not have the right number of pages, so it was thrown away.')
        const file = pdfName(parts.length > 1 ? `${name || 'Pages'} ${String(i + 1).padStart(String(parts.length).length, '0')}` : name || 'Pages')
        out.push({ name: file, bytes, pages: part.length, report, entry: await addFile(file, bytes, part.length, mode === 'merge' ? 'processed' : 'extracted') })
      }
      setMade(out)
    } catch (e) { if (e instanceof Cancelled) say('Stopped. Nothing was changed.'); else setError(messageOf(e)) }
    setBusy(null)
  }

  const board = { tiles, setTiles, chosen, setChosen, sources }
  const parts = mode === 'extract' ? splitTiles(tiles, split).length : 1
  return (
    <div className="page" style={{ maxWidth: 1240 }}
      onDragOver={(e) => { if (hasFiles(e)) e.preventDefault() }}
      onDrop={(e) => { if (hasFiles(e)) { e.preventDefault(); e.stopPropagation(); take([...e.dataTransfer.files]) } }}>
      <header className="page-head"><h1 className="title">{t.title}</h1><p className="lead">{t.lead}</p></header>
      {input}
      {!sources.length && <DropZone onFiles={take} title={t.drop} help="Originals are never changed. The result is a new file." button={t.button} multiple />}
      {sources.length > 0 && (
        <div className="stack" style={{ gap: 26 }}>
          <section>
            <div className="section-head"><h2 className="heading">Files</h2><button type="button" className="button small" onClick={pick}><FilePlus2 size={16} />Add a file</button></div>
            <ul className="files">
              {sources.map((s, i) => (
                <li key={s.entry.id}>
                  <span className="row tight">
                    <IconButton label={`Move ${s.entry.name} up`} disabled={i === 0} onClick={() => moveSource(i, -1)}><ArrowUp size={16} /></IconButton>
                    <IconButton label={`Move ${s.entry.name} down`} disabled={i === sources.length - 1} onClick={() => moveSource(i, 1)}><ArrowDown size={16} /></IconButton>
                  </span>
                  <span className="doc-name" title={s.entry.name}>{s.entry.name} <span className="help num">{plural(s.pdf.numPages, 'page')}</span></span>
                  <form className="row range" style={{ flexWrap: 'nowrap', gap: 8 }} onSubmit={(e) => { e.preventDefault(); void usePages(s, 'only') }}>
                    <input className="input num" style={{ minHeight: 32, minWidth: 110 }} aria-label={`Pages of ${s.entry.name}, such as 1-10, 25`} value={s.range} placeholder="1-10, 25, 40-45"
                      onChange={(e) => setSources(sources.map((x) => (x === s ? { ...x, range: e.target.value } : x)))} />
                    <button className="button small">Use these</button>
                  </form>
                  <span className="row tight">
                    <button type="button" className="button small" onClick={() => void usePages(s, 'append')}>Add pages</button>
                    <IconButton label={`Remove ${s.entry.name}`} onClick={() => removeSource(s)}><Trash2 size={16} /></IconButton>
                  </span>
                </li>
              ))}
            </ul>
            <p className="help" style={{ marginTop: 10 }}>“Use these” replaces the pages taken from that file. “Add pages” puts them at the end as well, so pages can appear twice.</p>
          </section>
          {error && <p className="message" role="alert">{error}</p>}
          <section>
            <BoardTools {...board} canUndo={past.length > 0} undo={undo} />
            <Board {...board} />
          </section>
          <section className="stack">
            <div className="row" style={{ alignItems: 'end', gap: 18 }}>
              <div className="field" style={{ flex: '1 1 260px' }}><label htmlFor="out-name">Name of the new file</label><input id="out-name" className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
              {mode === 'extract' && (
                <div className="field">
                  <label htmlFor="split">Save as</label>
                  <span className="row">
                    <select id="split" className="input" value={split.by} onChange={(e) => setSplit(e.target.value === 'every' ? { by: 'every', count: 10 } : { by: e.target.value as 'none' | 'page' })}>
                      <option value="none">one file</option><option value="every">a file for every few pages</option><option value="page">a file for each page</option>
                    </select>
                    {split.by === 'every' && <input className="input num" style={{ width: 84 }} type="number" min={1} aria-label="Pages in each file" value={split.count || ''} onChange={(e) => setSplit({ by: 'every', count: Number(e.target.value) })} />}
                  </span>
                </div>
              )}
              <button type="button" className="button primary" disabled={!tiles.length || !!busy} onClick={() => void create()}>
                {t.act} {plural(tiles.length, 'page')}{parts > 1 && ` as ${parts} files`}
              </button>
            </div>
            {busy && <><Progress share={null} label={busy} /><div><button type="button" className="button" onClick={() => stop.current?.abort()}>Stop</button></div></>}
            {made && <Results made={made} name={name} />}
          </section>
        </div>
      )}
    </div>
  )
}

function Results({ made, name }: { made: Made[]; name: string }) {
  const notes = [...new Set(made.flatMap((m) => m.report?.notes ?? []))]
  const sum = (key: 'links_dropped' | 'bookmarks_dropped' | 'fields_flattened') => made.reduce((n, m) => n + (m.report?.[key] ?? 0), 0)
  if (sum('links_dropped')) notes.push(`${plural(sum('links_dropped'), 'link')} led to pages that are not in the new file, so ${sum('links_dropped') === 1 ? 'it was' : 'they were'} left out.`)
  if (sum('bookmarks_dropped')) notes.push(`${plural(sum('bookmarks_dropped'), 'bookmark')} led to pages that are not in the new file, so ${sum('bookmarks_dropped') === 1 ? 'it was' : 'they were'} left out.`)
  if (sum('fields_flattened')) notes.push(`${plural(sum('fields_flattened'), 'form field')} on repeated pages can be seen but not filled in.`)
  if (made.some((m) => !m.report)) notes.push('Papercut’s own engine could not take this file, so the pdf-lib library made it instead. Bookmarks were not carried over, and links may be missing.')
  return (
    <div className="link-result" role="status">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span className="stamp big">done</span>
        {made.length > 1 && <button type="button" className="button primary" onClick={() => download(`${name || 'Pages'}.zip`, zip(made), 'application/zip')}><Download size={17} />Save all as a ZIP</button>}
      </div>
      <ul className="docs long-list">
        {made.map((m) => (
          <li key={m.entry.id} className="doc">
            <span style={{ padding: '9px 0', minWidth: 0 }}><span className="doc-name" style={{ display: 'block' }}>{m.name}</span><span className="doc-facts num">{plural(m.pages, 'page')}, {formatBytes(m.bytes.length)}</span></span>
            <a className="button small" href={hrefOf({ page: 'read', id: m.entry.id })}>Open</a>
            <button type="button" className={`button small ${made.length === 1 ? 'primary' : ''}`} onClick={() => download(m.name, m.bytes)}><Download size={15} />Save</button>
          </li>
        ))}
      </ul>
      {notes.length > 0 && <ul className="stack" style={{ gap: 5 }}>{notes.map((n) => <li key={n} className="help">{n}</li>)}</ul>}
    </div>
  )
}

interface BoardProps {
  tiles: Tile[]
  setTiles: (change: (old: Tile[]) => Tile[]) => void
  chosen: Set<number>
  setChosen: (keys: Set<number>) => void
  sources: Source[]
}

function BoardTools({ tiles, setTiles, chosen, setChosen, canUndo, undo }: BoardProps & { canUndo: boolean; undo: () => void }) {
  const none = !chosen.size
  return (
    <div className="board-tools" role="toolbar" aria-label="Pages">
      <span className="num" aria-live="polite">{none ? plural(tiles.length, 'page') : `${chosen.size} of ${plural(tiles.length, 'page')} selected`}</span>
      <button type="button" className="text-button" style={{ margin: '0 10px' }} onClick={() => setChosen(none ? new Set(tiles.map((t) => t.key)) : new Set())}>{none ? 'Select all' : 'Clear'}</button>
      <IconButton label="Move earlier" keys="Alt ←" disabled={none} onClick={() => setTiles((o) => nudgeTiles(o, chosen, -1))}><MoveLeft size={17} /></IconButton>
      <IconButton label="Move later" keys="Alt →" disabled={none} onClick={() => setTiles((o) => nudgeTiles(o, chosen, 1))}><MoveRight size={17} /></IconButton>
      <IconButton label="Turn right" disabled={none} onClick={() => setTiles((o) => rotateTiles(o, chosen))}><RotateCw size={17} /></IconButton>
      <IconButton label="Duplicate" disabled={none} onClick={() => setTiles((o) => duplicateTiles(o, chosen))}><Copy size={17} /></IconButton>
      <span className="gap" />
      <button type="button" className="button small" disabled={none} onClick={() => { setTiles((o) => o.filter((t) => chosen.has(t.key))); setChosen(new Set()) }}><Scissors />Keep only these</button>
      <button type="button" className="button small" disabled={none} onClick={() => { setTiles((o) => o.filter((t) => !chosen.has(t.key))); setChosen(new Set()) }}><Trash2 />Leave these out</button>
      <IconButton label="Undo" disabled={!canUndo} onClick={undo}><Undo2 size={17} /></IconButton>
    </div>
  )
}

function Board({ tiles, setTiles, chosen, setChosen, sources }: BoardProps) {
  const [over, setOver] = useState<number | null>(null)
  const [dragging, setDragging] = useState<Set<number>>(new Set())
  const last = useRef<number | null>(null)
  const byId = new Map(sources.map((s) => [s.entry.id, s]))

  const select = (i: number, e: { shiftKey: boolean; metaKey?: boolean; ctrlKey?: boolean }) => {
    const next = new Set(chosen)
    const from = last.current
    if (e.shiftKey && from !== null) for (let k = Math.min(from, i); k <= Math.max(from, i); k++) { if (tiles[k]) next.add(tiles[k].key) }
    else if (!next.delete(tiles[i].key)) next.add(tiles[i].key)
    last.current = i
    setChosen(next)
  }
  const keys = (i: number) => (e: React.KeyboardEvent<HTMLLIElement>) => {
    const items = e.currentTarget.parentElement!.children
    const perRow = [...items].findIndex((x) => (x as HTMLElement).offsetTop > (items[0] as HTMLElement).offsetTop)
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -(perRow < 0 ? items.length : perRow), ArrowDown: perRow < 0 ? items.length : perRow }[e.key]
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); select(i, e) }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); const gone = chosen.has(tiles[i].key) ? chosen : new Set([tiles[i].key]); setTiles((o) => o.filter((t) => !gone.has(t.key))); setChosen(new Set()) }
    else if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); setTiles((o) => nudgeTiles(o, chosen.has(tiles[i].key) ? chosen : new Set([tiles[i].key]), e.key === 'ArrowLeft' ? -1 : 1)) }
    else if (step) { e.preventDefault(); (items[Math.min(items.length - 1, Math.max(0, i + step))] as HTMLElement).focus() }
  }
  if (!tiles.length) return <div className="board" style={{ display: 'block' }}><p className="help">No pages here. Add some from a file above.</p></div>
  return (
    <ul className="board" role="listbox" aria-multiselectable="true" aria-label="Pages of the new file">
      {tiles.map((t, i) => {
        const s = byId.get(t.doc)
        if (!s) return null
        return (
          <li key={t.key} role="option" tabIndex={0} aria-selected={chosen.has(t.key)} aria-label={`Position ${i + 1}: page ${t.page + 1} of ${s.entry.name}${t.rotate ? `, turned ${t.rotate} degrees` : ''}`}
            className={`tile ${over === i ? 'before' : ''} ${dragging.has(t.key) ? 'dragged' : ''}`} draggable
            onClick={(e) => select(i, e)} onKeyDown={keys(i)}
            onDragStart={(e) => { e.dataTransfer.setData('text/plain', String(t.key)); e.dataTransfer.effectAllowed = 'move'; setDragging(chosen.has(t.key) ? chosen : new Set([t.key])) }}
            onDragOver={(e) => {
              if (!dragging.size) return
              e.preventDefault()
              const box = e.currentTarget.getBoundingClientRect()
              setOver(e.clientX > box.left + box.width / 2 ? i + 1 : i)
            }}
            onDrop={(e) => { if (!dragging.size) return; e.preventDefault(); e.stopPropagation(); if (over !== null) setTiles((o) => moveTiles(o, dragging, over)); setOver(null); setDragging(new Set()) }}
            onDragEnd={() => { setOver(null); setDragging(new Set()) }}>
            <PageThumb pdf={s.pdf} page={t.page} rotate={t.rotate} width={120} />
            <span className="tile-label num"><span title={s.entry.name}>{sources.length > 1 ? stemOf(s.entry.name) : `Page ${t.page + 1}`}</span><span>{sources.length > 1 ? t.page + 1 : ''}</span></span>
          </li>
        )
      })}
    </ul>
  )
}
