import { memo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Note, NoteKind } from '../engine/types'
import { boundsOf, isMovable, moveBy } from '../notes/model'
import { newNote, type Notebook } from '../notes/notebook'
import { useStore } from '../lib/store'
import { toPdf, wrapText } from './geometry'
import type { Layer } from './viewer'

export type Tool = 'select' | NoteKind
export const DRAWN: Tool[] = ['note', 'ink', 'rectangle', 'ellipse', 'arrow', 'text']

export interface Pen {
  tool: Tool
  color: string
  width: number
  fontSize: number
}

/** The strokes and shapes of a note, in PDF units: the layer flips the page the right way up. */
const Shape = memo(function Shape({ note: n }: { note: Note }) {
  const [l, b, r, t] = n.rect
  const line = { fill: 'none', stroke: n.color, strokeWidth: n.width, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  switch (n.kind) {
    case 'highlight': case 'comment':
      return <>{n.quads.map((q, i) => <polygon key={i} fill={n.color} points={`${q[0]},${q[1]} ${q[2]},${q[3]} ${q[6]},${q[7]} ${q[4]},${q[5]}`} />)}</>
    case 'underline': case 'strikeout': {
      const at = n.kind === 'underline' ? 0.06 : 0.45
      return <>{n.quads.map((q, i) => (
        <line key={i} {...line} strokeLinecap="butt" strokeWidth={Math.max(1, Math.hypot(q[1] - q[5], q[0] - q[4]) * 0.07)}
          x1={q[4] + (q[0] - q[4]) * at} y1={q[5] + (q[1] - q[5]) * at} x2={q[6] + (q[2] - q[6]) * at} y2={q[7] + (q[3] - q[7]) * at} />
      ))}</>
    }
    case 'ink': return <>{n.strokes.map((s, i) => <path key={i} {...line} d={smooth(s)} />)}</>
    case 'rectangle': return <rect {...line} strokeLinejoin="miter" x={l + n.width / 2} y={b + n.width / 2} width={Math.max(0, r - l - n.width)} height={Math.max(0, t - b - n.width)} />
    case 'ellipse': return <ellipse {...line} cx={(l + r) / 2} cy={(b + t) / 2} rx={Math.max(0.1, (r - l - n.width) / 2)} ry={Math.max(0.1, (t - b - n.width) / 2)} />
    case 'arrow': return n.strokes[0] ? <path {...line} d={arrow(n.strokes[0], n.width)} /> : null
    case 'text':
      return (
        <text fill={n.color} fontSize={n.font_size} fontFamily='Helvetica, Arial, "Liberation Sans", sans-serif' transform={`matrix(1 0 0 -1 ${l + 2} ${t - 2 - n.font_size * 0.93})`} xmlSpace="preserve">
          {wrapText(n.content || 'Type in the notes panel', n.font_size, r - l - 4).map((s, i) => <tspan key={i} x={0} y={i * n.font_size * 1.2} opacity={n.content ? 1 : 0.5}>{s}</tspan>)}
        </text>
      )
    default: {
      const w = r - l, h = t - b
      return (
        <g>
          <rect x={l + 0.5} y={b + 0.5} width={w - 1} height={h - 1} fill={n.color} stroke="#1a1a1a" />
          {[0.3, 0.5, 0.7].map((k) => <line key={k} x1={l + w * 0.2} x2={r - w * 0.2} y1={b + h * k} y2={b + h * k} stroke="#1a1a1a" />)}
        </g>
      )
    }
  }
})

function smooth(s: number[]): string {
  if (s.length < 4) return `M${s[0]} ${s[1]}h0.01`
  let d = `M${s[0]} ${s[1]}`
  for (let i = 2; i + 1 < s.length; i += 2) d += `Q${s[i - 2]} ${s[i - 1]} ${(s[i - 2] + s[i]) / 2} ${(s[i - 1] + s[i + 1]) / 2}`
  return `${d}L${s.at(-2)} ${s.at(-1)}`
}

function arrow([x1, y1, x2, y2]: number[], width: number): string {
  const length = Math.max(Math.hypot(x2 - x1, y2 - y1), 0.01), size = Math.min(6 + width * 3, length)
  const ux = ((x2 - x1) / length) * size, uy = ((y2 - y1) / length) * size
  return `M${x1} ${y1}L${x2} ${y2}M${x2 - ux * 0.866 + uy * 0.5} ${y2 - uy * 0.866 - ux * 0.5}L${x2} ${y2}L${x2 - ux * 0.866 - uy * 0.5} ${y2 - uy * 0.866 + ux * 0.5}`
}

/** State whose newest value can be read at once: while the page is busy, several pointer events arrive between two paints. */
function useLatest<T>(initial: T) {
  const [value, show] = useState(initial)
  const latest = useRef(initial)
  const set = (next: T) => { latest.current = next; show(next) }
  return [value, set, latest] as const
}

interface Props {
  layer: Layer
  book: Notebook
  notes: Note[]
  pen: Pen
  onDone: (note: Note) => void
}

export function NoteLayer({ layer, book, notes, pen, onDone }: Props) {
  const selected = useStore(book.selected)
  const [draft, setDraft, draftNow] = useLatest<Note | null>(null)
  const [shift, setShift, shiftNow] = useLatest<[number, number] | null>(null)
  const from = useRef<[number, number] | null>(null)
  const drawing = DRAWN.includes(pen.tool)
  const { viewport: v } = layer
  const matrix = `matrix(${v.transform.join(' ')})`
  const chosen = notes.find((n) => n.id === selected)
  const at = (e: React.PointerEvent) => toPdf(layer, e.clientX, e.clientY)

  const shapeFrom = (a: [number, number], b: [number, number], base: Note): Note => {
    if (base.kind === 'arrow') return { ...base, strokes: [[...a, ...b]], rect: boundsOf([[...a, ...b]], base.width * 4 + 6) }
    return { ...base, rect: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])] }
  }

  const down = (e: React.PointerEvent) => {
    if (!drawing || e.button !== 0) return
    e.preventDefault()
    const p = at(e)
    const base = newNote({ kind: pen.tool as NoteKind, page: layer.page, color: pen.color, width: pen.width, font_size: pen.fontSize })
    if (pen.tool === 'note') {
      onDone({ ...base, rect: [p[0] - 10, p[1] - 10, p[0] + 10, p[1] + 10] })
      return
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    from.current = p
    setDraft(pen.tool === 'ink' ? { ...base, strokes: [p], rect: boundsOf([p], pen.width) } : shapeFrom(p, p, base))
  }
  const move = (e: React.PointerEvent) => {
    const draft = draftNow.current
    if (!draft || !from.current) return
    if (draft.kind !== 'ink') return setDraft(shapeFrom(from.current, at(e), draft))
    const events = e.nativeEvent.getCoalescedEvents?.() ?? []
    const stroke = [...draft.strokes[0]]
    for (const c of events.length ? events : [e.nativeEvent]) {
      const p = toPdf(layer, c.clientX, c.clientY)
      if (Math.hypot(p[0] - stroke.at(-2)!, p[1] - stroke.at(-1)!) > 0.4) stroke.push(...p)
    }
    setDraft({ ...draft, strokes: [stroke] })
  }
  const up = () => {
    from.current = null
    const draft = draftNow.current
    if (!draft) return
    setDraft(null)
    const round = (xs: number[]) => xs.map((x) => Math.round(x * 100) / 100)
    if (draft.kind === 'ink') return onDone({ ...draft, strokes: draft.strokes.map(round), rect: round(boundsOf(draft.strokes, draft.width)) })
    let rect = draft.rect
    const small = rect[2] - rect[0] < 6 && rect[3] - rect[1] < 6
    if (draft.kind === 'text' && (small || rect[2] - rect[0] < 40)) rect = [rect[0], rect[3] - Math.max(rect[3] - rect[1], draft.font_size * 3), rect[0] + 180, rect[3]]
    else if (draft.kind === 'arrow' ? Math.hypot(draft.strokes[0][2] - draft.strokes[0][0], draft.strokes[0][3] - draft.strokes[0][1]) < 6 : small) return
    onDone({ ...draft, rect: round(rect), strokes: draft.strokes.map(round) })
  }

  // Dragging the chosen note, by its middle to move it or by its corner to size it.
  const [size, setSize, sizeNow] = useLatest<number[] | null>(null)
  const grab = (e: React.PointerEvent, corner: boolean) => {
    if (e.button !== 0 || !chosen) return
    e.preventDefault(); e.stopPropagation()
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    from.current = at(e)
    if (corner) setSize(chosen.rect)
    else setShift([0, 0])
  }
  const drag = (e: React.PointerEvent) => {
    if (!from.current || !chosen) return
    const [x, y] = at(e)
    if (sizeNow.current) setSize([chosen.rect[0], Math.min(chosen.rect[3] - 10, chosen.rect[1] + y - from.current[1]), Math.max(chosen.rect[0] + 10, chosen.rect[2] + x - from.current[0]), chosen.rect[3]])
    else if (shiftNow.current) setShift([x - from.current[0], y - from.current[1]])
  }
  const release = () => {
    from.current = null
    const size = sizeNow.current, shift = shiftNow.current
    if (chosen && size) book.update(chosen.id, { rect: size })
    if (chosen && shift && Math.hypot(...shift) > 1) book.update(chosen.id, moveBy(chosen, ...shift))
    setSize(null); setShift(null)
  }
  const live = (n: Note): Note => n.id !== selected ? n : size ? { ...n, rect: size } : shift ? { ...n, ...moveBy(n, ...shift) } : n
  const handles = { onPointerMove: drag, onPointerUp: release, onPointerCancel: release }

  const shown = notes.filter((n) => n.kind !== 'reply').map(live)
  const soft = (n: Note) => n.kind === 'highlight' || n.kind === 'comment'
  const box = `0 0 ${v.width} ${v.height}`
  const focus = chosen && live(chosen)
  const px = 1 / v.scale
  return createPortal(
    <>
      <svg className="marks" viewBox={box} aria-hidden="true"><g transform={matrix}>{shown.filter(soft).map((n) => <Shape key={n.id} note={n} />)}</g></svg>
      <svg className={drawing ? 'inks active' : 'inks'} viewBox={box} aria-hidden="true" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { from.current = null; setDraft(null) }}>
        {drawing && <rect width={v.width} height={v.height} fill="transparent" />}
        <g transform={matrix}>
          {shown.filter((n) => !soft(n)).map((n) => <Shape key={n.id} note={n} />)}
          {draft && <Shape note={draft} />}
          {draft?.kind === 'text' && <rect x={draft.rect[0]} y={draft.rect[1]} width={draft.rect[2] - draft.rect[0]} height={draft.rect[3] - draft.rect[1]} fill="none" stroke={draft.color} strokeWidth={px} strokeDasharray={`${4 * px}`} />}
          {focus && focus.kind !== 'reply' && !drawing && (
            <>
              <rect className={isMovable(focus) ? 'grab' : 'frame'} onPointerDown={(e) => grab(e, false)} {...handles}
                x={focus.rect[0] - 3 * px} y={focus.rect[1] - 3 * px} width={focus.rect[2] - focus.rect[0] + 6 * px} height={focus.rect[3] - focus.rect[1] + 6 * px}
                fill="transparent" stroke="#e5342b" strokeWidth={1.5 * px} strokeDasharray={`${5 * px} ${3 * px}`} />
              {['rectangle', 'ellipse', 'text'].includes(focus.kind) && (
                <rect className="corner" onPointerDown={(e) => grab(e, true)} {...handles} x={focus.rect[2] - 4 * px} y={focus.rect[1] - 8 * px} width={12 * px} height={12 * px} fill="#e5342b" />
              )}
            </>
          )}
        </g>
      </svg>
    </>,
    layer.element,
  )
}
