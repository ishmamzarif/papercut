import type { Note } from '../engine/types'
import type { Layer } from './viewer'

/** A pointer position in PDF units on a page. */
export function toPdf(layer: Layer, clientX: number, clientY: number): [number, number] {
  const box = layer.element.getBoundingClientRect()
  const x = ((clientX - box.left) / box.width) * layer.viewport.width, y = ((clientY - box.top) / box.height) * layer.viewport.height
  return layer.viewport.convertToPdfPoint(x, y) as [number, number]
}

interface Box { left: number; top: number; right: number; bottom: number }

/** Joins the many small boxes of a text selection into one box per line. */
export function lineBoxes(rects: Box[]): Box[] {
  const out: Box[] = []
  const sorted = rects.filter((r) => r.right - r.left > 0.5 && r.bottom - r.top > 0.5).sort((a, b) => a.top - b.top || a.left - b.left)
  for (const r of sorted) {
    const line = out.find((l) => {
      const shared = Math.min(l.bottom, r.bottom) - Math.max(l.top, r.top)
      const height = Math.min(l.bottom - l.top, r.bottom - r.top)
      // A wide gap on the same line is another column.
      return shared > height * 0.6 && r.left < l.right + height * 1.5 && r.right > l.left - height * 1.5
    })
    if (line) {
      line.left = Math.min(line.left, r.left); line.right = Math.max(line.right, r.right)
      line.top = Math.min(line.top, r.top); line.bottom = Math.max(line.bottom, r.bottom)
    } else out.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom })
  }
  return out
}

export interface Marked {
  page: number
  quads: number[][]
  rect: number[]
  text: string
}

/** What is selected on each page, in PDF units. */
export function readSelection(selection: Selection, layers: Layer[]): Marked[] {
  if (selection.isCollapsed || !selection.rangeCount) return []
  const range = selection.getRangeAt(0)
  const out: Marked[] = []
  for (const layer of layers) {
    const textLayer = layer.element.parentElement?.querySelector('.textLayer')
    if (!textLayer || !range.intersectsNode(textLayer)) continue
    const part = document.createRange()
    part.selectNodeContents(textLayer)
    if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0) part.setStart(range.startContainer, range.startOffset)
    if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0) part.setEnd(range.endContainer, range.endOffset)
    const rects: Box[] = []
    let text = ''
    const walk = document.createTreeWalker(part.commonAncestorContainer, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
    for (let node: Node | null = walk.currentNode; node; node = walk.nextNode()) {
      if (node.nodeName === 'BR' && part.intersectsNode(node)) { text += '\n'; continue }
      if (!(node instanceof Text) || !part.intersectsNode(node)) continue
      const piece = document.createRange()
      piece.setStart(node, node === part.startContainer ? part.startOffset : 0)
      piece.setEnd(node, node === part.endContainer ? part.endOffset : node.length)
      if (piece.collapsed) continue
      rects.push(...piece.getClientRects())
      text += piece.toString()
    }
    const quads = lineBoxes(rects).map((b) =>
      [[b.left, b.top], [b.right, b.top], [b.left, b.bottom], [b.right, b.bottom]].flatMap(([x, y]) => toPdf(layer, x, y)))
    text = text.replace(/\s*\n\s*/g, ' ').trim()
    if (quads.length && text) out.push({ page: layer.page, quads, rect: boundsOfQuads(quads), text })
  }
  return out
}

export function boundsOfQuads(quads: number[][]): number[] {
  const xs = quads.flatMap((q) => [q[0], q[2], q[4], q[6]]), ys = quads.flatMap((q) => [q[1], q[3], q[5], q[7]])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

const inBox = ([l, b, r, t]: number[], x: number, y: number, pad: number) => x >= l - pad && x <= r + pad && y >= b - pad && y <= t + pad

/** The note under a point: the smallest one when several overlap. */
export function noteAt(notes: Note[], page: number, x: number, y: number, pad = 3): Note | undefined {
  const area = (n: Note) => (n.rect[2] - n.rect[0]) * (n.rect[3] - n.rect[1])
  return notes
    .filter((n) => n.page === page && n.rect.length === 4 && (n.quads.length ? n.quads.some((q) => inBox(boundsOfQuads([q]), x, y, 1)) : inBox(n.rect, x, y, pad)))
    .sort((a, b) => area(a) - area(b))[0]
}

let ruler: CanvasRenderingContext2D | null | undefined
/** Breaks text the way the engine does when it saves a text box. */
export function wrapText(text: string, size: number, width: number): string[] {
  ruler ??= document.createElement('canvas').getContext('2d')
  if (!ruler) return text.split('\n')
  ruler.font = `${size}px Helvetica, Arial, "Liberation Sans", sans-serif`
  const fits = (s: string) => ruler!.measureText(s).width <= width
  const out: string[] = []
  for (const para of text.split('\n')) {
    let line = ''
    for (const word of para.split(' ')) {
      const joined = line ? `${line} ${word}` : word
      if (fits(joined)) { line = joined; continue }
      if (line) out.push(line)
      line = ''
      for (const c of word) {
        if (line && !fits(line + c)) { out.push(line); line = '' }
        line += c
      }
    }
    out.push(line)
  }
  return out
}
