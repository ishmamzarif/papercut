import { ChevronRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Pdf } from './pdf'

type Items = NonNullable<Awaited<ReturnType<Pdf['getOutline']>>>

export function Outline({ pdf, onPick }: { pdf: Pdf; onPick: (dest: unknown) => void }) {
  const [items, setItems] = useState<Items | null>(null)
  useEffect(() => {
    let live = true
    pdf.getOutline().then((o) => live && setItems(o ?? []), () => live && setItems([]))
    return () => { live = false }
  }, [pdf])
  if (!items) return null
  if (!items.length) return <p className="pane-empty">This PDF has no table of contents.</p>
  return <Branch items={items} onPick={onPick} depth={0} />
}

function Branch({ items, onPick, depth }: { items: Items; onPick: (dest: unknown) => void; depth: number }) {
  const [open, setOpen] = useState<Set<number>>(() => new Set(depth === 0 && items.length === 1 ? [0] : []))
  const toggle = (i: number) => setOpen((o) => { const n = new Set(o); if (!n.delete(i)) n.add(i); return n })
  return (
    <ul className="outline">
      {items.map((o, i) => (
        <li key={i}>
          <div className="outline-row">
            {o.items.length
              ? <button type="button" className="twist" aria-expanded={open.has(i)} aria-label={`${open.has(i) ? 'Close' : 'Open'} ${o.title}`} onClick={() => toggle(i)}><ChevronRight size={15} /></button>
              : <span className="twist" />}
            {o.url ? <a href={o.url} target="_blank" rel="noopener noreferrer nofollow">{o.title}</a>
              : <button type="button" disabled={!o.dest} onClick={() => onPick(o.dest)}>{o.title || 'Untitled'}</button>}
          </div>
          {open.has(i) && <Branch items={o.items} onPick={onPick} depth={depth + 1} />}
        </li>
      ))}
    </ul>
  )
}
