import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Engine } from '../src/engine/wasm'

const ROOT = resolve(import.meta.dirname, '..', '..')

export const fixture = (name: string) => new Uint8Array(readFileSync(join(ROOT, 'fixtures', name)))

export const loadEngine = () => Engine.load(readFileSync(join(ROOT, 'web', 'src', 'engine', 'papercut.wasm')))

function withFile<T>(bytes: Uint8Array, use: (path: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), 'papercut-'))
  try {
    const path = join(dir, 'file.pdf')
    writeFileSync(path, bytes)
    return use(path)
  } finally {
    rmSync(dir, { recursive: true })
  }
}

/** What qpdf, an independent PDF reader, has to say: empty when it finds nothing wrong. */
export function qpdfProblems(bytes: Uint8Array): string {
  return withFile(bytes, (path) => {
    const r = spawnSync('qpdf', ['--check', path], { encoding: 'utf8' })
    if (r.error) throw r.error
    return r.status === 0 ? '' : `${r.status}: ${r.stdout}${r.stderr}`
  })
}

/** Every object qpdf can see, as its own JSON. */
export function qpdfObjects(bytes: Uint8Array): Record<string, unknown> {
  return withFile(bytes, (path) => {
    const text = execFileSync('qpdf', ['--json=2', '--json-key=qpdf', path], { encoding: 'utf8', maxBuffer: 1 << 30 })
    return JSON.parse(text).qpdf[1]
  })
}

/** Pages drawn by Poppler, a renderer Papercut does not use, as a fingerprint of the exact pixels. */
export function renderPages(bytes: Uint8Array, dpi = 40): string[] {
  return withFile(bytes, (path) => {
    const out = join(path, '..', 'page')
    execFileSync('pdftoppm', ['-r', String(dpi), path, out], { stdio: 'pipe' })
    return readdirSync(join(path, '..'))
      .filter((f) => f.endsWith('.ppm'))
      .sort((a, b) => Number(/(\d+)\.ppm/.exec(a)![1]) - Number(/(\d+)\.ppm/.exec(b)![1]))
      .map((f) => createHash('sha256').update(readFileSync(join(path, '..', f))).digest('hex'))
  })
}

/** The text of each page according to Poppler. */
export function pageTexts(bytes: Uint8Array): string[] {
  return withFile(bytes, (path) =>
    execFileSync('pdftotext', ['-layout', path, '-'], { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\f').slice(0, -1).map((t) => t.trim()),
  )
}

/** Opens a PDF with pdf.js, the library that shows it in the browser. */
export async function openPdf(bytes: Uint8Array) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  return pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise
}

export const join2 = (...parts: Uint8Array[]) => new Uint8Array(Buffer.concat(parts))
