import { X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { Store, useStore } from '../lib/store'

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string
  /** Shown in the tooltip after the label. */
  keys?: string
}

export const IconButton = ({ label, keys, children, className = '', ...rest }: IconButtonProps) => (
  <button type="button" className={`icon-button ${className}`} aria-label={label} title={keys ? `${label} (${keys})` : label} {...rest}>{children}</button>
)

interface ToastItem { id: number; text: string; bad: boolean; action?: { label: string; run: () => void } }
const toasts = new Store<ToastItem[]>([])
let nextToast = 1

export function say(text: string, options: { bad?: boolean; action?: ToastItem['action'] } = {}) {
  const id = nextToast++
  toasts.set((t) => [...t.slice(-2), { id, text, bad: options.bad ?? false, action: options.action }])
  setTimeout(() => dismiss(id), options.bad || options.action ? 9000 : 4500)
}
const dismiss = (id: number) => toasts.set((t) => t.filter((x) => x.id !== id))

export function Toasts() {
  const list = useStore(toasts)
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={`toast ${t.bad ? 'bad' : ''}`}>
          <span>{t.text}</span>
          {t.action
            ? <button type="button" onClick={() => { t.action!.run(); dismiss(t.id) }}>{t.action.label}</button>
            : <button type="button" aria-label="Dismiss" onClick={() => dismiss(t.id)}><X size={18} /></button>}
        </div>
      ))}
    </div>
  )
}

interface Question { title: string; body: ReactNode; yes: string; answer: (yes: boolean) => void }
const question = new Store<Question | null>(null)

/** Asks before something that cannot be undone. Resolves false when dismissed. */
export const confirm = (title: string, body: ReactNode, yes: string) =>
  new Promise<boolean>((answer) => question.set({ title, body, yes, answer }))

export function Confirm() {
  const q = useStore(question)
  const done = (yes: boolean) => { question.set(null); q?.answer(yes) }
  if (!q) return null
  return (
    <Sheet title={q.title} onClose={() => done(false)}>
      <div className="lead">{q.body}</div>
      <div className="sheet-actions">
        <button type="button" className="button" onClick={() => done(false)}>Cancel</button>
        <button type="button" className="button primary" autoFocus onClick={() => done(true)}>{q.yes}</button>
      </div>
    </Sheet>
  )
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} className="sheet" aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose() }}
      onMouseDown={(e) => { if (e.target === ref.current) onClose() }}>
      <h2 id={id} className="heading" style={{ marginBottom: 10 }}>{title}</h2>
      {children}
    </dialog>
  )
}

export function Menu({ label, icon, children }: { label: string; icon: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    addEventListener('pointerdown', away)
    ref.current?.querySelector<HTMLButtonElement>('.menu-list button:not(:disabled)')?.focus()
    return () => removeEventListener('pointerdown', away)
  }, [open])
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && open) {
      e.stopPropagation(); setOpen(false)
      ref.current?.querySelector('button')?.focus()
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>('.menu-list button:not(:disabled)') ?? [])]
    const at = items.indexOf(document.activeElement as HTMLButtonElement)
    if (at < 0) return
    e.preventDefault()
    items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus()
  }
  return (
    <div className="menu" ref={ref} onKeyDown={keys}>
      <IconButton label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>{icon}</IconButton>
      {open && <div className="menu-list" onClick={(e) => { if ((e.target as Element).closest('button')) setOpen(false) }}>{children}</div>}
    </div>
  )
}

export function Progress({ share, label }: { share: number | null; label: string }) {
  const percent = share === null ? undefined : Math.round(share * 100)
  return (
    <div className="stack" style={{ gap: 7 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}><span>{label}</span>{percent !== undefined && <span className="num">{percent}%</span>}</div>
      <div className="progress" role="progressbar" aria-label={label} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
        <div style={{ width: `${percent ?? 100}%`, opacity: percent === undefined ? 0.4 : 1 }} />
      </div>
    </div>
  )
}

/** A hidden file input that other controls open. */
export function useFilePicker(onFiles: (files: File[]) => void, { accept = 'application/pdf,.pdf', multiple = false } = {}) {
  const ref = useRef<HTMLInputElement>(null)
  const input = (
    <input ref={ref} type="file" hidden accept={accept} multiple={multiple}
      onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) onFiles(f) }} />
  )
  return { input, pick: () => ref.current?.click() }
}
