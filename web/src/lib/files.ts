export const APP_NAME = 'Papercut'

/** A name that is safe on every system: no paths, control characters or reserved marks. */
export function cleanName(name: string, fallback = 'document'): string {
  const bare = name.normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/[/\\:*?"<>|]/g, '-')
    .replace(/^[.\s-]+/, '')
    .trim()
  const dot = bare.lastIndexOf('.')
  const stem = (dot > 0 ? bare.slice(0, dot) : bare).slice(0, 150).trim()
  const ext = dot > 0 ? bare.slice(dot).slice(0, 12) : ''
  return (stem || fallback) + ext
}

export const pdfName = (name: string) => {
  const clean = cleanName(name)
  return /\.pdf$/i.test(clean) ? clean : `${clean}.pdf`
}

export const stemOf = (name: string) => cleanName(name).replace(/\.pdf$/i, '')

export function formatBytes(n: number): string {
  if (n < 1000) return `${n} bytes`
  const kb = n < 999_950
  const v = kb ? n / 1000 : n / 1_000_000
  return `${v.toFixed(1).replace(/\.0$/, '')} ${kb ? 'KB' : 'MB'}`
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`

export async function hashBytes(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Reads a chosen file, refusing anything that does not begin like a PDF whatever its name says. */
export async function readPdf(file: File): Promise<Uint8Array<ArrayBuffer>> {
  if (file.size === 0) throw new Error(`${file.name} is empty.`)
  if (file.size > 512 * 1024 * 1024) throw new Error(`${file.name} is larger than 512 MB, which is more than Papercut can open.`)
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (!new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).includes('%PDF-')) throw new Error(`${file.name} is not a PDF.`)
  return bytes
}

export function download(name: string, data: Uint8Array<ArrayBuffer> | string, type = 'application/pdf') {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = cleanName(name)
  document.body.append(a)
  a.click()
  a.remove()
  // Safari starts the download after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))
