import { Download } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { Cancelled, engine } from '../engine/client'
import type { OptimizeOptions, OptimizeReport, RemovedItem, RemovedKind } from '../engine/types'
import { compare, type Check } from '../engine/verify'
import type { Entry } from '../library/db'
import { addFile, entries, fileBytes } from '../library/library'
import { takeFiles, toolInput } from '../library/open'
import { download, formatBytes, messageOf, plural, stemOf } from '../lib/files'
import { hrefOf } from '../lib/route'
import { useStore } from '../lib/store'
import { drawPage, openPdf, type PdfPage } from '../reader/pdf'
import { DropZone } from '../ui/DropZone'
import { Progress, say } from '../ui/kit'

const LOSSLESS: OptimizeOptions = { drop_info: false, drop_xmp: false, drop_thumbnails: false, drop_editor: false }
const EVERYTHING: OptimizeOptions = { drop_info: true, drop_xmp: true, drop_thumbnails: true, drop_editor: true }

const EXTRAS: { key: keyof OptimizeOptions; kind: RemovedKind; title: string; what: string }[] = [
  { key: 'drop_info', kind: 'info', title: 'Document properties', what: 'The title, author, dates and the app that made the file.' },
  { key: 'drop_xmp', kind: 'xmp', title: 'XMP metadata', what: 'A second, longer copy of the properties, sometimes with an editing history.' },
  { key: 'drop_thumbnails', kind: 'thumbnail', title: 'Built-in thumbnails', what: 'Small page pictures. PDF apps draw their own.' },
  { key: 'drop_editor', kind: 'editor', title: 'Private editing data', what: 'What a design app stored for itself. Without it, that app may no longer reopen the file for full editing.' },
]
const EXTRA_KINDS = new Set(EXTRAS.map((e) => e.kind))

/** PDF dates such as D:20261229150405Z, as people write them. */
export function readableDate(value: string): string {
  const m = /^D:(\d{4})(\d\d)?(\d\d)?(\d\d)?(\d\d)?/.exec(value)
  if (!m) return value
  const date = new Date(Number(m[1]), Number(m[2] ?? 1) - 1, Number(m[3] ?? 1))
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) + (m[4] ? `, ${m[4]}:${m[5] ?? '00'}` : '')
}

type Stage =
  | { step: 'choose' }
  | { step: 'looking' }
  | { step: 'ready' }
  | { step: 'working'; label: string; share: number }
  | { step: 'done'; report: OptimizeReport; output: Uint8Array<ArrayBuffer>; checks: Check[] }
  | { step: 'bigger'; report: OptimizeReport }
  | { step: 'failed'; message: string; checks?: Check[] }

const total = (items: RemovedItem[]) => items.reduce((n, i) => n + i.bytes, 0)

/** Draws pages into one reused canvas and hands back the pixels. */
export function pixelReader() {
  const canvas = document.createElement('canvas')
  return async (page: PdfPage, width: number) => {
    await drawPage(page, canvas, width, 0, 1)
    return canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height).data
  }
}

export function Compress() {
  const [entry, setEntry] = useState<Entry | null>(null)
  const [seen, setSeen] = useState<OptimizeReport | null>(null)
  const [mode, setMode] = useState<'lossless' | 'maximum'>('lossless')
  const [extras, setExtras] = useState(EVERYTHING)
  const [stage, setStage] = useState<Stage>({ step: 'choose' })
  const stop = useRef<AbortController | null>(null)
  const list = useStore(entries)
  const options = mode === 'lossless' ? LOSSLESS : extras

  const begin = async (e: Entry) => {
    stop.current?.abort()
    const control = (stop.current = new AbortController())
    setEntry(e); setSeen(null); setStage({ step: 'looking' })
    try {
      const bytes = await fileBytes(e.id)
      if (!bytes) throw new Error('This file is not stored any more. Open it again from your disk.')
      setSeen(await engine.inspect(bytes, { signal: control.signal }))
      setStage({ step: 'ready' })
    } catch (err) { if (!(err instanceof Cancelled)) setStage({ step: 'failed', message: messageOf(err) }) }
  }
  useEffect(() => {
    const wanted = toolInput.get(), found = wanted && entries.get()?.find((e) => e.id === wanted)
    if (found) { toolInput.set(null); void begin(found) }
  }, [list])
  useEffect(() => () => stop.current?.abort(), [])

  const run = async () => {
    if (!entry) return
    const control = (stop.current = new AbortController())
    const { signal } = control
    setStage({ step: 'working', label: 'Repacking', share: 0 })
    try {
      const bytes = await fileBytes(entry.id)
      if (!bytes) throw new Error('This file is not stored any more. Open it again from your disk.')
      const { meta: report, output } = await engine.optimize(bytes, options, { signal, onProgress: (share) => setStage({ step: 'working', label: 'Repacking', share }) })
      if (output.length >= bytes.length) return setStage({ step: 'bigger', report })
      const before = await openPdf(bytes), after = await openPdf(output)
      let checks: Check[]
      try {
        checks = await compare(before, after, pixelReader(), { signal, onProgress: (share) => setStage({ step: 'working', label: 'Comparing every page with the original', share }) })
      } finally { void before.loadingTask.destroy(); void after.loadingTask.destroy() }
      if (checks.some((c) => !c.ok)) return setStage({ step: 'failed', message: 'The smaller file did not match the original, so it was thrown away. Your file is unchanged.', checks })
      setStage({ step: 'done', report, output, checks })
    } catch (e) {
      if (e instanceof Cancelled) { setStage({ step: 'ready' }); say('Stopped. Your file is unchanged.') } else setStage({ step: 'failed', message: messageOf(e) })
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <h1 className="title">Compress</h1>
        <p className="lead">Makes a smaller copy without touching the quality of text or images, and tells you exactly what was taken out.</p>
      </header>
      {!entry && <DropZone onFiles={(f) => void takeFiles(f).then((r) => r[0] && begin(r[0]))} title="Choose a PDF to compress" help="Or pick Compress from any document in your library." />}
      {entry && (
        <div className="section-head">
          <div><p className="heading">{entry.name}</p><p className="help num">{plural(entry.pages, 'page')}, {formatBytes(entry.size)}</p></div>
          {stage.step !== 'working' && <button type="button" className="text-button" onClick={() => { stop.current?.abort(); setEntry(null); setSeen(null); setStage({ step: 'choose' }) }}>Choose another</button>}
        </div>
      )}
      {stage.step === 'looking' && <Progress share={null} label="Looking at what is inside" />}
      {stage.step === 'ready' && seen && <Choices seen={seen} mode={mode} setMode={setMode} extras={extras} setExtras={setExtras} onRun={() => void run()} />}
      {stage.step === 'working' && <div className="stack"><Progress share={stage.share} label={stage.label} /><div><button type="button" className="button" onClick={() => stop.current?.abort()}>Stop</button></div></div>}
      {stage.step === 'failed' && (
        <div className="stack">
          <p className="message" role="alert">{stage.message}</p>
          {stage.checks && <CheckList checks={stage.checks} />}
          {seen && <div><button type="button" className="button" onClick={() => setStage({ step: 'ready' })}>Back to options</button></div>}
        </div>
      )}
      {stage.step === 'bigger' && (
        <div className="stack">
          <span className="stamp big">already tight</span>
          <p className="lead">The repacked copy came out at {formatBytes(stage.report.output_bytes)}, no smaller than the {formatBytes(stage.report.input_bytes)} you have, so there is nothing to download. Your file is as compact as Papercut can make it without losing quality.</p>
          {mode === 'lossless' && <div><button type="button" className="button" onClick={() => { setMode('maximum'); setStage({ step: 'ready' }) }}>See what else could go</button></div>}
        </div>
      )}
      {stage.step === 'done' && entry && <Result entry={entry} {...stage} onBack={() => setStage({ step: 'ready' })} />}
    </div>
  )
}

function Choices({ seen, mode, setMode, extras, setExtras, onRun }: {
  seen: OptimizeReport; mode: 'lossless' | 'maximum'; setMode: (m: 'lossless' | 'maximum') => void
  extras: OptimizeOptions; setExtras: (o: OptimizeOptions) => void; onRun: () => void
}) {
  const leftovers = seen.removed.filter((r) => !EXTRA_KINDS.has(r.kind))
  return (
    <div className="stack" style={{ gap: 26 }}>
      {seen.signed && <p className="message" role="alert">This PDF is digitally signed. Any compressed copy will have an invalid signature. Keep the original if the signature matters.</p>}
      <fieldset className="choices" style={{ margin: 0, padding: 0 }}>
        <legend className="hidden-label">How far to go</legend>
        <label className="choice check"><input type="radio" name="mode" checked={mode === 'lossless'} onChange={() => setMode('lossless')} /><span><strong>Lossless</strong><br /><span className="help">Repacks the file and drops only leftovers no page uses.</span></span></label>
        <label className="choice check"><input type="radio" name="mode" checked={mode === 'maximum'} onChange={() => setMode('maximum')} /><span><strong>Maximum</strong><br /><span className="help">Also removes hidden information you choose below. Pages look the same.</span></span></label>
      </fieldset>
      <section>
        <h2 className="heading" style={{ marginBottom: 10 }}>What this file would lose</h2>
        <div className="losses">
          <div className="loss">
            <p><strong>Leftovers</strong> <span className="help num">{leftovers.length ? `${plural(leftovers.length, 'item')}, ${formatBytes(total(leftovers))}` : 'none in this file'}</span></p>
            <p className="help">Old versions and parts nothing refers to any more. They go in both modes.</p>
            {leftovers.length > 0 && <Items items={leftovers} />}
          </div>
          {mode === 'maximum' && EXTRAS.map(({ key, kind, title, what }) => {
            const items = seen.removed.filter((r) => r.kind === kind)
            return (
              <div className="loss" key={key}>
                <label className="check">
                  <input type="checkbox" disabled={!items.length} checked={extras[key] && items.length > 0} onChange={(e) => setExtras({ ...extras, [key]: e.target.checked })} />
                  <span><strong>{title}</strong> <span className="help num">{items.length ? formatBytes(total(items)) : 'none in this file'}</span><br /><span className="help">{what}</span></span>
                </label>
                {kind === 'info' && items.length > 0 && <dl className="facts">{items.map((i) => <div key={i.label} style={{ display: 'contents' }}><dt>{i.label}</dt><dd>{readableDate(i.detail) || 'empty'}</dd></div>)}</dl>}
                {kind === 'editor' && items.length > 0 && <p className="help" style={{ paddingLeft: 29 }}>Stored by {[...new Set(items.map((i) => i.detail).filter(Boolean))].join(', ') || 'an unnamed app'}.</p>}
                {kind === 'thumbnail' && items.length > 0 && <p className="help" style={{ paddingLeft: 29 }}>{plural(items.length, 'part')}.</p>}
                {kind === 'xmp' && seen.xmp && <details style={{ paddingLeft: 29 }}><summary className="help" style={{ cursor: 'pointer' }}>Read it</summary><pre className="long-list help" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{seen.xmp}</pre></details>}
              </div>
            )
          })}
        </div>
        {mode === 'lossless' && <p className="help" style={{ marginTop: 12 }}>The title, author and all other information stay in.</p>}
      </section>
      <div><button type="button" className="button primary" onClick={onRun}>Compress</button></div>
    </div>
  )
}

function Items({ items }: { items: RemovedItem[] }) {
  return (
    <details>
      <summary className="help" style={{ cursor: 'pointer' }}>List every item</summary>
      <ul className="long-list" style={{ fontSize: 13, marginTop: 6 }}>
        {items.map((r, i) => <li key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}><span>{r.label}{r.object > 0 && !r.label.includes('object ') && <span className="help">, object {r.object}</span>}</span><span className="help num">{formatBytes(r.bytes)}</span></li>)}
      </ul>
    </details>
  )
}

export function CheckList({ checks }: { checks: Check[] }) {
  return <ul>{checks.map((c) => <li key={c.name}><span>{c.name}</span><span style={c.ok ? undefined : { color: 'var(--red-text)', fontWeight: 600 }}>{c.detail}</span></li>)}</ul>
}

function Result({ entry, report, output, checks, onBack }: { entry: Entry; report: OptimizeReport; output: Uint8Array<ArrayBuffer>; checks: Check[]; onBack: () => void }) {
  const saved = report.input_bytes - report.output_bytes
  const name = `${stemOf(entry.name)} (compressed).pdf`
  const [kept, setKept] = useState<Entry | null>(null)
  const head = useId()
  const save = async () => {
    download(name, output)
    if (!kept) setKept(await addFile(name, output, report.kept.pages, 'processed'))
  }
  const text = () => engine.reportText(report, entry.name)
  const copy = async () => { try { await navigator.clipboard.writeText(await text()); say('Report copied.') } catch { say('The browser did not allow copying. Save the report instead.', { bad: true }) } }
  const percent = (saved / report.input_bytes) * 100
  const r = report.repacked, k = report.kept
  return (
    <div className="report" aria-labelledby={head}>
      <div className="sizes">
        <h2 id={head} className="size-big num">−{percent < 10 ? percent.toFixed(1) : Math.round(percent)}%</h2>
        <p className="num">{formatBytes(report.input_bytes)} → <strong>{formatBytes(report.output_bytes)}</strong><br /><span className="help">{formatBytes(saved)} saved</span></p>
        <span className="stamp big">checked</span>
      </div>
      <div className="row">
        <button type="button" className="button primary" onClick={() => void save()}><Download size={17} />Save the smaller PDF</button>
        {kept && <a className="button" href={hrefOf({ page: 'read', id: kept.id })}>Open it</a>}
        <button type="button" className="button" onClick={onBack}>Change options</button>
      </div>
      <section>
        <h3 className="heading">Removed for good</h3>
        {report.removed.length
          ? <ul className="long-list">{report.removed.map((i, n) => <li key={n}><span>{i.label}{i.detail && <span className="help">: {readableDate(i.detail)}</span>}{i.kind === 'leftover' && <span className="help">, not used by anything</span>}</span><span className="num">{formatBytes(i.bytes)}</span></li>)}</ul>
          : <p className="help">Nothing. Every part of the original is still in the file.</p>}
      </section>
      <section>
        <h3 className="heading">Repacked, nothing lost</h3>
        <ul>
          <li><span>{r.streams_recompressed} of {plural(r.streams_total, 'data stream')} packed tighter</span><span className="num">{formatBytes(r.stream_bytes_saved)} saved</span></li>
          <li><span>{plural(r.duplicates_merged, 'identical copy', 'identical copies')} merged</span><span className="num">{formatBytes(r.duplicate_bytes_saved)} saved</span></li>
          <li><span>{plural(r.objects_packed, 'small object')} packed together</span><span /></li>
        </ul>
      </section>
      <section>
        <h3 className="heading">Kept and checked</h3>
        <p className="help">The new file was opened again and compared with the original.</p>
        <CheckList checks={checks} />
        <p className="help" style={{ marginTop: 10 }}>Still inside: {[plural(k.fonts, 'font'), plural(k.images, 'image'), plural(k.links, 'link'), plural(k.annotations, 'annotation'), plural(k.bookmarks, 'bookmark'), plural(k.form_fields, 'form field'), plural(k.attachments, 'attachment')].join(', ')}.</p>
      </section>
      <div className="row">
        <button type="button" className="button" onClick={() => void copy()}>Copy the report</button>
        <button type="button" className="button" onClick={() => void text().then((t) => download(`${stemOf(entry.name)} compression report.txt`, t, 'text/plain'))}>Save the report</button>
      </div>
    </div>
  )
}
