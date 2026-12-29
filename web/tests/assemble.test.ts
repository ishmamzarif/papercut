import { beforeAll, describe, expect, test } from 'vitest'
import type { Engine } from '../src/engine/wasm'
import type { AssembleReport, Pick } from '../src/engine/types'
import { fixture, join2, loadEngine, openPdf, pageTexts, qpdfObjects, qpdfProblems, renderPages } from './helpers'

let engine: Engine
beforeAll(async () => { engine = await loadEngine() })

/** `picks` is a list of [source, page] or [source, page, rotate], pages from 1. */
function assemble(names: string[], picks: number[][]) {
  const files = names.map((n) => fixture(`${n}.pdf`))
  const list: Pick[] = picks.map(([source, page, rotate = 0]) => ({ source, page: page - 1, rotate }))
  return engine.run<AssembleReport>(
    { op: 'assemble', sources: files.map((f, i) => ({ name: `${names[i]}.pdf`, length: f.length })), picks: list }, join2(...files))
}

const everyPage = async (names: string[]) => {
  const out: number[][] = []
  for (const [i, n] of names.entries()) {
    const count = (await openPdf(fixture(`${n}.pdf`))).numPages
    for (let p = 1; p <= count; p++) out.push([i, p])
  }
  return out
}

describe.each(['text', 'images', 'vectors', 'fonts', 'linked', 'mixed', 'form', 'layers', 'signed', 'wasteful', 'updated', 'tight', 'linearized'])('%s.pdf', (name) => {
  test('backwards, then with every page twice', async () => {
    const pages = await everyPage([name])
    for (const picks of [pages.toReversed(), [...pages, ...pages]]) {
      const { output, meta } = assemble([name], picks)
      expect(qpdfProblems(output)).toBe('')
      expect(meta.pages).toBe(picks.length)
      const looks = renderPages(fixture(`${name}.pdf`)), texts = pageTexts(fixture(`${name}.pdf`))
      expect(pageTexts(output)).toEqual(picks.map(([, p]) => texts[p - 1]))
      expect(renderPages(output)).toEqual(picks.map(([, p]) => looks[p - 1]))
    }
  })
})

test('merging keeps every page as it was, in order', async () => {
  const names = ['linked', 'images', 'mixed', 'form', 'layers', 'fonts', 'tight']
  const picks = await everyPage(names)
  const { output } = assemble(names, picks)
  expect(qpdfProblems(output)).toBe('')
  expect(renderPages(output)).toEqual(names.flatMap((n) => renderPages(fixture(`${n}.pdf`))))
})

test('a merged file has a bookmark for each source, with its own bookmarks inside', async () => {
  const { output } = assemble(['text', 'linked'], await everyPage(['text', 'linked']))
  const outline = (await (await openPdf(output)).getOutline())!
  const inner = (await (await openPdf(fixture('linked.pdf'))).getOutline())!
  expect(outline.map((o) => o.title)).toEqual(['text.pdf', 'linked.pdf'])
  expect(outline[1].items.map((i) => i.title)).toEqual(inner.map((i) => i.title))
})

/** Where each link on each page leads: a page number from 1, or an address. */
async function links(bytes: Uint8Array) {
  const d = await openPdf(bytes)
  const out: (string | number)[][] = []
  for (let i = 1; i <= d.numPages; i++) {
    const row: (string | number)[] = []
    for (const a of await (await d.getPage(i)).getAnnotations()) {
      if (a.subtype !== 'Link') continue
      if (a.url) { row.push(a.url); continue }
      const dest = typeof a.dest === 'string' ? await d.getDestination(a.dest) : a.dest
      row.push(dest ? (await d.getPageIndex(dest[0])) + 1 : 'broken')
    }
    out.push(row)
  }
  return out
}

test('links follow their pages, and links to missing pages are dropped and counted', async () => {
  const before = await links(fixture('linked.pdf'))
  const count = before.length
  const all = Array.from({ length: count }, (_, i) => i + 1)
  const reversed = await links(assemble(['linked'], all.toReversed().map((p) => [0, p])).output)
  expect(reversed).toEqual(before.toReversed().map((row) => row.map((l) => (typeof l === 'number' ? count + 1 - l : l))))

  const { output, meta } = assemble(['linked'], [[0, 1], [0, 2]])
  const kept = await links(output)
  expect(kept).toEqual(before.slice(0, 2).map((row) => row.filter((l) => typeof l === 'string' || l <= 2)))
  expect(kept.flat()).not.toContain('broken')
  expect(meta.links_dropped).toBe(before.slice(0, 2).flat().length - kept.flat().length)
  expect(meta.links_dropped).toBeGreaterThan(0)
})

test('extracted bookmarks keep only headings that still lead somewhere', async () => {
  const { output, meta } = assemble(['big'], [[0, 1], [0, 21], [0, 22]])
  const d = await openPdf(output)
  const walk = async (items: any[]): Promise<number[]> => {
    const out: number[] = []
    for (const o of items) {
      if (o.dest) out.push((await d.getPageIndex(o.dest[0])) + 1)
      out.push(...(await walk(o.items)))
    }
    return out
  }
  const pages = await walk((await d.getOutline()) ?? [])
  expect(pages.length).toBeGreaterThan(0)
  expect(Math.max(...pages)).toBeLessThanOrEqual(3)
  expect(meta.bookmarks_kept + meta.bookmarks_dropped).toBe(75)
})

test('rotation is added to what the page had', async () => {
  const before = await openPdf(fixture('mixed.pdf'))
  const picks = Array.from({ length: before.numPages }, (_, i) => [0, i + 1, 90])
  const after = await openPdf(assemble(['mixed'], picks).output)
  for (let i = 1; i <= before.numPages; i++) {
    expect((await after.getPage(i)).rotate).toBe(((await before.getPage(i)).rotate + 90) % 360)
  }
})

test('pages left out take their contents with them', () => {
  const { output } = assemble(['big'], [[0, 3]])
  expect(output.length).toBeLessThan(3000)
  expect(JSON.stringify(qpdfObjects(output))).not.toContain('marker-4')
})

test('forms from two files both stay fillable', async () => {
  const { output } = assemble(['form', 'form'], await everyPage(['form', 'form']))
  expect(qpdfProblems(output)).toBe('')
  const found = (await (await openPdf(output)).getFieldObjects()) as unknown as Map<string, unknown> | null
  const fields = [...(found?.keys() ?? [])]
  expect(fields.filter((f) => f.startsWith('file1')).length).toBeGreaterThan(0)
  expect(fields.filter((f) => f.startsWith('file1')).length).toBe(fields.filter((f) => f.startsWith('file2')).length)
})

test('fields on a repeated page are counted as flattened', () => {
  expect(assemble(['form'], [[0, 1], [0, 1]]).meta.fields_flattened).toBeGreaterThan(0)
  expect(assemble(['form'], [[0, 1]]).meta.fields_flattened).toBe(0)
})

test('bad requests are refused', () => {
  expect(() => assemble(['text'], [])).toThrow(/at least one page/)
  expect(() => assemble(['text'], [[0, 99]])).toThrow(/does not exist/)
  expect(() => assemble(['text', 'encrypted'], [[0, 1]])).toThrow(/password-protected/)
})
