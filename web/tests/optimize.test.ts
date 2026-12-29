import { beforeAll, describe, expect, test } from 'vitest'
import type { Engine } from '../src/engine/wasm'
import type { OptimizeReport } from '../src/engine/types'
import { fixture, loadEngine, openPdf, pageTexts, qpdfObjects, qpdfProblems, renderPages } from './helpers'

const LOSSLESS = { drop_info: false, drop_xmp: false, drop_thumbnails: false, drop_editor: false }
const MAXIMUM = { drop_info: true, drop_xmp: true, drop_thumbnails: true, drop_editor: true }
const SOUND = ['text', 'big', 'images', 'vectors', 'fonts', 'linked', 'mixed', 'form', 'layers', 'signed', 'wasteful', 'updated', 'tight', 'linearized']

const NOTE = { id: 'a', parent_id: '', kind: 'highlight', page: 0, rect: [10, 10, 90, 30], quads: [[10, 30, 90, 30, 10, 10, 90, 10]], strokes: [], content: 'x', selected_text: '', color: '#ffd400', width: 2, font_size: 12, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' }

let engine: Engine
beforeAll(async () => { engine = await loadEngine() })

const optimize = (name: string, options = LOSSLESS) =>
  engine.run<OptimizeReport>({ op: 'optimize', options }, fixture(`${name}.pdf`))

/** Object numbers that hold content: not the containers and indexes a writer rebuilds. */
function contentObjects(bytes: Uint8Array): Set<number> {
  const all = qpdfObjects(bytes)
  const lengths = new Set<string>()
  const found = new Set<number>()
  for (const v of Object.values(all) as any[]) {
    const len = v.stream?.dict?.['/Length']
    if (typeof len === 'string') lengths.add(len)
  }
  for (const [key, v] of Object.entries(all) as [string, any][]) {
    const m = /^obj:(\d+) \d+ R$/.exec(key)
    if (!m || lengths.has(key.slice(4))) continue
    const type = v.stream?.dict?.['/Type']
    if (type === '/ObjStm' || type === '/XRef' || (v.value === null && !v.stream)) continue
    found.add(Number(m[1]))
  }
  return found
}

describe.each(SOUND)('%s.pdf', (name) => {
  test.each([['lossless', LOSSLESS], ['maximum', MAXIMUM]])('%s output is valid and looks the same', (_, options) => {
    const before = fixture(`${name}.pdf`)
    const { output, meta } = optimize(name, options)
    expect(qpdfProblems(output)).toBe('')
    expect(output.length).toBe(meta.output_bytes)
    expect(pageTexts(output)).toEqual(pageTexts(before))
    expect(renderPages(output, name === 'big' ? 12 : 40)).toEqual(renderPages(before, name === 'big' ? 12 : 40))
  })

  test.each([['lossless', LOSSLESS], ['maximum', MAXIMUM]])('%s accounts for every object', (_, options) => {
    const { output, meta } = optimize(name, options)
    const gone = new Set(meta.removed.filter((r) => r.kind !== 'old_version' && r.object).map((r) => r.object))
    const before = contentObjects(fixture(`${name}.pdf`)).size
    expect(contentObjects(output).size + gone.size + meta.repacked.duplicates_merged).toBe(before)
  })
})

test('lossless keeps the properties, metadata, thumbnail and editor data', () => {
  const { output, meta } = optimize('wasteful')
  expect(meta.removed.map((r) => r.kind)).toEqual(['leftover', 'leftover'])
  const text = Buffer.from(output).toString('latin1')
  expect(text).toContain('<x:xmpmeta')
  const objects = JSON.stringify(qpdfObjects(output))
  for (const word of ['A. Student', '/Thumb', '/PieceInfo']) expect(objects).toContain(word)
})

test('maximum lists what it removes with the real values', () => {
  const { output, meta } = optimize('wasteful', MAXIMUM)
  const info = Object.fromEntries(meta.removed.filter((r) => r.kind === 'info').map((r) => [r.label, r.detail]))
  expect(info).toMatchObject({ Title: 'Wasteful (sample)', Author: 'A. Student', Creator: 'LaTeX' })
  expect(new Set(meta.removed.map((r) => r.kind))).toEqual(new Set(['info', 'xmp', 'thumbnail', 'editor', 'leftover']))
  expect(meta.removed.find((r) => r.kind === 'editor')!.detail).toBe('Illustrator')
  const objects = JSON.stringify(qpdfObjects(output))
  for (const word of ['A. Student', '/Thumb', '/PieceInfo', '/Metadata']) expect(objects).not.toContain(word)
})

test.each([['drop_info', 'info'], ['drop_xmp', 'xmp'], ['drop_thumbnails', 'thumbnail'], ['drop_editor', 'editor']])(
  '%s removes only that', (key, kind) => {
    const { meta } = optimize('wasteful', { ...LOSSLESS, [key]: true })
    expect(new Set(meta.removed.map((r) => r.kind))).toEqual(new Set([kind, 'leftover']))
  })

test('inspecting promises exactly what maximum removes', () => {
  for (const name of SOUND) {
    const seen = engine.run<OptimizeReport>({ op: 'inspect' }, fixture(`${name}.pdf`))
    expect(seen.meta.removed).toEqual(optimize(name, MAXIMUM).meta.removed)
    expect(seen.output.length).toBe(0)
  }
})

test('older versions of edited objects are reported', () => {
  const old = optimize('updated').meta.removed.filter((r) => r.kind === 'old_version')
  expect(old.map((r) => r.object)).toEqual([5])
})

test('a signature is noticed', () => {
  expect(optimize('signed').meta.signed).toBe(true)
  expect(optimize('form').meta.signed).toBe(false)
})

test('image data in finished formats is copied untouched', () => {
  const jpegs = (b: Uint8Array) => {
    const s = Buffer.from(b).toString('latin1')
    const at = s.indexOf('\xff\xd8\xff')
    return s.slice(at, s.indexOf('endstream', at)).trimEnd()
  }
  expect(jpegs(optimize('images').output)).toBe(jpegs(fixture('images.pdf')))
})

test('links and bookmarks still lead to the same pages', async () => {
  const read = async (bytes: Uint8Array) => {
    const d = await openPdf(bytes)
    const outline = JSON.stringify((await d.getOutline())?.map((o) => [o.title, o.items.map((i) => i.title)]))
    const links = []
    for (let i = 1; i <= d.numPages; i++) links.push(...(await (await d.getPage(i)).getAnnotations()).map((a) => [i, a.subtype, a.rect, a.url]))
    return { outline, links }
  }
  expect(await read(optimize('linked', MAXIMUM).output)).toEqual(await read(fixture('linked.pdf')))
})

test('unusable files are refused with a reason', () => {
  expect(() => optimize('encrypted')).toThrow(/password-protected or encrypted/)
  expect(() => optimize('damaged')).toThrow(/damaged/)
  expect(() => optimize('not-a-pdf')).toThrow(/not a PDF/)
  expect(() => engine.run({ op: 'inspect' }, new Uint8Array(0))).toThrow(/not a PDF/)
})

test('a file cut off anywhere never crashes the engine', () => {
  const whole = fixture('wasteful.pdf')
  for (let cut = 0; cut < whole.length; cut += 997) {
    try { engine.run({ op: 'optimize', options: MAXIMUM }, whole.slice(0, cut)) } catch (e) { expect((e as Error).message).toMatch(/PDF/) }
  }
})

test.each(['text', 'linked', 'form'])('%s.pdf survives claiming fewer objects than it has', async (name) => {
  const text = Buffer.from(fixture(`${name}.pdf`)).toString('latin1')
  const low = new Uint8Array(Buffer.from(text.replace(/\/Size (\d+)/g, (_, n: string) => `/Size ${'2'.padStart(n.length, '0')}`), 'latin1'))
  expect(Buffer.from(low).equals(Buffer.from(fixture(`${name}.pdf`)))).toBe(false)
  const original = pageTexts(fixture(`${name}.pdf`))
  const small = engine.run({ op: 'optimize', options: LOSSLESS }, low).output
  expect(qpdfProblems(small)).toBe('')
  expect(pageTexts(small)).toEqual(original)
  const joined = engine.run({ op: 'assemble', sources: [{ name: 'x', length: low.length }], picks: original.map((_, page) => ({ source: 0, page, rotate: 0 })) }, low).output
  expect(qpdfProblems(joined)).toBe('')
  expect(pageTexts(joined)).toEqual(original)
  const marked = engine.run({ op: 'annotate', author: '', notes: { format: 'papercut-notes', version: 1, document: { sha256: '', name: '', pages: 0 }, notes: [NOTE] } } as never, low).output
  expect(qpdfProblems(marked)).toBe('')
  expect(pageTexts(marked)).toEqual(original)
})

// PAPERCUT_FUZZ=20000 PAPERCUT_SEED=5 npm test -- optimize   runs far more.
const ROUNDS = Number(process.env.PAPERCUT_FUZZ ?? 300)

test('scrambled files never crash the engine', { timeout: 600_000 }, async () => {
  let seed = Number(process.env.PAPERCUT_SEED ?? 7)
  /** mulberry32: small, repeatable, and well spread. */
  const rand = (below: number) => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) % below
  }
  const bases = ['linked', 'form', 'updated', 'tight', 'wasteful', 'signed'].map((n) => fixture(`${n}.pdf`))
  const words = ['0 R', '/Kids', '/Parent', '/Length', '-1', '99999999999999999999', '<<', '>>', '[', ']', 'endobj', 'stream', '/Type/ObjStm', '1 0 R'].map((w) => new TextEncoder().encode(w))
  const seen = { finished: 0, refused: 0 }
  const why = new Map<string, number>()
  for (let round = 0; round < ROUNDS; round++) {
    let bytes = bases[rand(bases.length)].slice()
    for (let k = 1 + rand(5); k > 0; k--) {
      // Removing bytes breaks the file's index, which stops the engine at the door, so it is rare.
      const at = rand(bytes.length), kind = rand(24) ? rand(3) : 3
      if (kind === 0) bytes[at] = rand(256)
      else if (kind === 1) { const digits = [...bytes.keys()].slice(at, at + 200).filter((i) => bytes[i] >= 48 && bytes[i] <= 57); if (digits.length) bytes[digits[rand(digits.length)]] = 48 + rand(10) }
      else if (kind === 2) bytes.set(words[rand(words.length)].subarray(0, bytes.length - at), at)
      else { const cut = 1 + rand(60); const next = new Uint8Array(Math.max(1, bytes.length - cut)); next.set(bytes.subarray(0, Math.min(at, next.length))); next.set(bytes.subarray(at + cut).subarray(0, Math.max(0, next.length - at)), Math.min(at, next.length)); bytes = next }
    }
    const one = [{ name: 'x', length: bytes.length }]
    for (const op of [
      { op: 'optimize', options: MAXIMUM }, { op: 'inspect' },
      { op: 'assemble', sources: one, picks: [{ source: 0, page: 0, rotate: 0 }, { source: 0, page: 1, rotate: 90 }, { source: 0, page: 0, rotate: 0 }] },
      { op: 'annotate', notes: { format: 'papercut-notes', version: 1, document: { sha256: '', name: '', pages: 0 }, notes: [NOTE] }, author: '' },
    ]) {
      try { engine.run(op as never, bytes); seen.finished++ } catch (e) {
        expect((e as Error).constructor.name, `round ${round}, ${op.op}: ${e}`).toBe('EngineError')
        seen.refused++
        const reason = `${op.op}: ${(e as Error).message}`
        why.set(reason, (why.get(reason) ?? 0) + 1)
      }
    }
  }
  console.log(`fuzz: ${seen.finished} finished, ${seen.refused} refused`, Object.fromEntries([...why].sort((a, b) => b[1] - a[1]).slice(0, 14)))
  // Both must happen often, or the damage is too weak or too strong to mean anything.
  expect(seen.finished).toBeGreaterThan(ROUNDS / 2)
  expect(seen.refused).toBeGreaterThan(ROUNDS / 10)
})
