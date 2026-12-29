import type { Note, NoteKind } from '../engine/types'

export const KIND_LABELS: Record<NoteKind, string> = {
  highlight: 'Highlight', underline: 'Underline', strikeout: 'Strikethrough', comment: 'Comment', note: 'Sticky note',
  ink: 'Drawing', rectangle: 'Rectangle', ellipse: 'Circle', arrow: 'Arrow', text: 'Text box', reply: 'Reply',
}

export const COLORS = [
  { name: 'Yellow', value: '#ffd400' }, { name: 'Green', value: '#6fcf5f' }, { name: 'Blue', value: '#5aa9f0' },
  { name: 'Pink', value: '#f27fb2' }, { name: 'Orange', value: '#f59b3a' }, { name: 'Red', value: '#e5342b' },
]

export interface NoteNode {
  note: Note
  /** 0 at the top. */
  depth: number
  replies: NoteNode[]
}

/** By page, then down the page, then by age. */
export function readingOrder(a: Note, b: Note): number {
  return a.page - b.page || (b.rect[3] ?? 0) - (a.rect[3] ?? 0) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)
}

/** Turns the flat list into threads. A note whose parent is missing shows at the top rather than vanishing. */
export function buildTree(notes: Note[]): NoteNode[] {
  const byId = new Map(notes.map((n) => [n.id, n]))
  const below = new Map<string, Note[]>()
  const top: Note[] = []
  for (const n of notes) {
    if (n.parent_id && byId.has(n.parent_id) && !loops(n, byId)) below.set(n.parent_id, [...(below.get(n.parent_id) ?? []), n])
    else top.push(n)
  }
  const grow = (note: Note, depth: number): NoteNode => ({
    note, depth,
    replies: (below.get(note.id) ?? []).sort((a, b) => a.created_at.localeCompare(b.created_at)).map((n) => grow(n, depth + 1)),
  })
  return top.sort(readingOrder).map((n) => grow(n, 0))
}

function loops(n: Note, byId: Map<string, Note>): boolean {
  const seen = new Set([n.id])
  for (let at = byId.get(n.parent_id); at; at = byId.get(at.parent_id)) {
    if (seen.has(at.id)) return true
    seen.add(at.id)
  }
  return false
}

export function depthOf(id: string, notes: Note[]): number {
  const byId = new Map(notes.map((n) => [n.id, n]))
  let depth = 0
  for (let at = byId.get(id); at?.parent_id && depth <= notes.length; at = byId.get(at.parent_id)) depth++
  return depth
}

/** A note and everything under it. */
export function threadIds(id: string, notes: Note[]): string[] {
  const out = [id]
  for (let i = 0; i < out.length; i++) for (const n of notes) if (n.parent_id === out[i] && !out.includes(n.id)) out.push(n.id)
  return out
}

export interface NoteFilter {
  kinds: NoteKind[]
  colors: string[]
  text: string
}

export const NO_FILTER: NoteFilter = { kinds: [], colors: [], text: '' }

/** Keeps a thread when any note in it matches, so an answer is never shown without its question. */
export function filterTree(tree: NoteNode[], f: NoteFilter): NoteNode[] {
  const words = f.text.trim().toLowerCase()
  const says = (n: NoteNode): boolean =>
    !words || `${n.note.content}\n${n.note.selected_text}`.toLowerCase().includes(words) || n.replies.some(says)
  return tree.filter((n) =>
    (!f.kinds.length || f.kinds.includes(n.note.kind)) && (!f.colors.length || f.colors.includes(n.note.color)) && says(n))
}

export function moveBy(n: Note, dx: number, dy: number): Pick<Note, 'rect' | 'quads' | 'strokes'> {
  const shift = (xs: number[]) => xs.map((v, i) => v + (i % 2 ? dy : dx))
  return { rect: shift(n.rect), quads: n.quads.map(shift), strokes: n.strokes.map(shift) }
}

/** The box around some points, with room for the pen. */
export function boundsOf(strokes: number[][], pad: number): number[] {
  const xs = strokes.flatMap((s) => s.filter((_, i) => i % 2 === 0)), ys = strokes.flatMap((s) => s.filter((_, i) => i % 2 === 1))
  const low = (v: number[]) => v.reduce((a, b) => Math.min(a, b), Infinity), high = (v: number[]) => v.reduce((a, b) => Math.max(a, b), -Infinity)
  return [low(xs) - pad, low(ys) - pad, high(xs) + pad, high(ys) + pad]
}

export const isMovable = (n: Note) => !n.quads.length && n.kind !== 'reply'
