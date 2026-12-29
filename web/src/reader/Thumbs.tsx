import { useEffect, useRef, useState } from 'react'
import { drawPage, type Pdf } from './pdf'

/** Draws one at a time, newest request first, so fast scrolling never builds a backlog. */
class DrawQueue {
  private waiting: { run: () => Promise<void>; wanted: () => boolean }[] = []
  private busy = false
  add(run: () => Promise<void>, wanted: () => boolean) {
    this.waiting.push({ run, wanted })
    void this.work()
  }
  private async work() {
    if (this.busy) return
    this.busy = true
    for (let next = this.waiting.pop(); next; next = this.waiting.pop()) {
      if (next.wanted()) await next.run().catch(() => {})
    }
    this.busy = false
  }
}
const queue = new DrawQueue()

/** A small picture of a page, drawn only once it comes near the screen. */
export function PageThumb({ pdf, page, rotate = 0, width }: { pdf: Pdf; page: number; rotate?: number; width: number }) {
  const holder = useRef<HTMLDivElement>(null)
  const [ratio, setRatio] = useState(1.3)
  useEffect(() => {
    const box = holder.current
    if (!box) return
    let wanted = true
    const draw = async () => {
      const p = await pdf.getPage(page + 1)
      const size = p.getViewport({ scale: 1, rotation: (p.rotate + rotate) % 360 })
      setRatio(size.height / size.width)
      const canvas = document.createElement('canvas')
      await drawPage(p, canvas, width, rotate)
      if (wanted) box.replaceChildren(canvas)
    }
    const eye = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return
      eye.disconnect()
      queue.add(draw, () => wanted)
    }, { rootMargin: '300px' })
    eye.observe(box)
    return () => { wanted = false; eye.disconnect() }
  }, [pdf, page, rotate, width])
  return <div ref={holder} className="sheet-thumb" style={{ aspectRatio: `1 / ${ratio}` }} />
}

export function Thumbs({ pdf, current, onPick }: { pdf: Pdf; current: number; onPick: (page: number) => void }) {
  const list = useRef<HTMLOListElement>(null)
  useEffect(() => { list.current?.children[current - 1]?.scrollIntoView({ block: 'nearest' }) }, [current])
  return (
    <ol className="thumbs" ref={list}>
      {Array.from({ length: pdf.numPages }, (_, i) => (
        <li key={i}>
          <button type="button" aria-current={current === i + 1 ? 'page' : undefined} aria-label={`Page ${i + 1}`} onClick={() => onPick(i + 1)}>
            <PageThumb pdf={pdf} page={i} width={120} /><span className="num">{i + 1}</span>
          </button>
        </li>
      ))}
    </ol>
  )
}
