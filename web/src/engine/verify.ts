import type { Pdf, PdfPage } from '../reader/pdf'
import { Cancelled } from './client'

export interface Check {
  name: string
  ok: boolean
  detail: string
}

/** Everything a reader would notice about one page, except how it looks. */
async function facts(pdf: Pdf, page: PdfPage) {
  const text = (await page.getTextContent()).items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join('')
  const links: string[] = []
  let notes = 0
  for (const a of await page.getAnnotations()) {
    if (a.subtype !== 'Link') { notes++; continue }
    const dest = typeof a.dest === 'string' ? await pdf.getDestination(a.dest) : a.dest
    const goes = a.url ?? (dest?.[0] && typeof dest[0] === 'object' ? `page ${await pdf.getPageIndex(dest[0])}` : JSON.stringify(dest))
    links.push(`${a.rect.map((v: number) => v.toFixed(2))} ${goes}`)
  }
  return { size: [...page.view, page.rotate].join(' '), text, links: links.join('\n'), notes }
}

async function outlineOf(pdf: Pdf): Promise<string> {
  type Items = Awaited<ReturnType<Pdf['getOutline']>>
  const walk = async (items: Items): Promise<unknown[]> => Promise.all((items ?? []).map(async (o) => {
    const dest = typeof o.dest === 'string' ? await pdf.getDestination(o.dest) : o.dest
    const page = dest?.[0] && typeof dest[0] === 'object' ? await pdf.getPageIndex(dest[0]).catch(() => null) : null
    return [o.title, o.url, page, await walk(o.items)]
  }))
  return JSON.stringify(await walk(await pdf.getOutline()))
}

const PIXELS = 240

/** Compares a rewritten PDF with its original, page by page, using a reader the engine had no part in. */
export async function compare(
  before: Pdf, after: Pdf, draw: (page: PdfPage, width: number) => Promise<Uint8ClampedArray>,
  { signal, onProgress }: { signal?: AbortSignal; onProgress?: (share: number) => void } = {},
): Promise<Check[]> {
  const same = before.numPages === after.numPages
  const checks: Check[] = [{ name: 'Page count', ok: same, detail: same ? `${before.numPages}` : `${before.numPages} became ${after.numPages}` }]
  if (!same) return checks
  const wrong = { size: [] as number[], text: [] as number[], links: [] as number[], notes: [] as number[], look: [] as number[] }
  for (let i = 1; i <= before.numPages; i++) {
    if (signal?.aborted) throw new Cancelled()
    const [a, b] = await Promise.all([before.getPage(i), after.getPage(i)])
    const [fa, fb] = await Promise.all([facts(before, a), facts(after, b)])
    for (const key of ['size', 'text', 'links', 'notes'] as const) if (fa[key] !== fb[key]) wrong[key].push(i)
    const pa = await draw(a, PIXELS), pb = await draw(b, PIXELS)
    if (pa.length !== pb.length || pa.some((v, k) => v !== pb[k])) wrong.look.push(i)
    a.cleanup(); b.cleanup()
    onProgress?.(i / before.numPages)
  }
  const say = (name: string, pages: number[], good: string) =>
    checks.push({ name, ok: !pages.length, detail: pages.length ? `different on page ${pages.slice(0, 8).join(', ')}${pages.length > 8 ? ' and more' : ''}` : good })
  say('Page sizes', wrong.size, 'the same')
  say('Text', wrong.text, 'the same')
  say('Links', wrong.links, 'the same')
  say('Annotations', wrong.notes, 'the same')
  const outline = (await outlineOf(before)) === (await outlineOf(after))
  checks.push({ name: 'Bookmarks', ok: outline, detail: outline ? 'the same' : 'different' })
  say('Appearance', wrong.look, `all ${before.numPages} pages drawn and compared`)
  return checks
}
