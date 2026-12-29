import { beforeAll, describe, expect, test } from 'vitest'
import type { Engine } from '../src/engine/wasm'
import type { Note, NoteFile, NoteKind } from '../src/engine/types'
import { fixture, loadEngine, openPdf, qpdfProblems, renderPages } from './helpers'

let engine: Engine
beforeAll(async () => { engine = await loadEngine() })

const AT = '2026-12-29T10:00:00.000Z'
export const note = (id: string, kind: NoteKind, more: Partial<Note> = {}): Note => ({
  id, kind, parent_id: '', page: 0, content: '', selected_text: '', color: '#e5483b', rect: kind === 'reply' ? [] : [100, 600, 260, 680],
  quads: [], strokes: [], width: 2, font_size: 12, created_at: AT, updated_at: AT, ...more,
})
const file = (notes: Note[]): NoteFile => ({ format: 'papercut-notes', version: 1, document: { hash: 'h', name: 'x.pdf', pages: 3 }, notes })
const QUAD = [100, 712, 300, 712, 100, 698, 300, 698]
const EVERY: Note[] = [
  note('a', 'highlight', { quads: [QUAD], rect: [100, 698, 300, 712], content: 'Key idea', selected_text: 'Virtual memory' }),
  note('b', 'underline', { quads: [QUAD], rect: [100, 698, 300, 712] }),
  note('c', 'strikeout', { quads: [QUAD], rect: [100, 698, 300, 712] }),
  note('d', 'comment', { quads: [QUAD], rect: [100, 698, 300, 712], content: 'Zażółć 日本 (brackets) \\' }),
  note('e', 'note', { rect: [400, 600, 420, 620], content: 'Pinned' }),
  note('f', 'ink', { strokes: [[100, 600, 140, 640, 180, 600, 220, 640], [100, 650, 101, 650]] }),
  note('g', 'rectangle'), note('h', 'ellipse'),
  note('i', 'arrow', { strokes: [[100, 600, 260, 680]] }),
  note('j', 'text', { rect: [300, 500, 420, 600], content: 'A text box that is long enough to wrap\nand has two lines' }),
  note('k', 'reply', { parent_id: 'a', content: 'First level' }),
  note('l', 'reply', { parent_id: 'k', content: 'Second level' }),
  note('m', 'highlight', { page: 2, quads: [QUAD], rect: [100, 698, 300, 712] }),
]
const annotate = (name: string, notes: Note[], author = '') =>
  engine.run({ op: 'annotate', notes: file(notes), author }, fixture(`${name}.pdf`)).output

describe.each(['text', 'tight', 'updated', 'linearized', 'linked', 'mixed'])('saving notes into %s.pdf', (name) => {
  test('appends to the original and stays valid', async () => {
    const before = fixture(`${name}.pdf`)
    const after = annotate(name, name === 'updated' ? EVERY.filter((n) => n.page < 2) : EVERY)
    expect(Buffer.from(after.subarray(0, before.length)).equals(Buffer.from(before))).toBe(true)
    // qpdf warns that an appended file is no longer arranged for fast web view; the content is fine.
    if (name !== 'linearized') expect(qpdfProblems(after)).toBe('')
    const old = await (await (await openPdf(before)).getPage(1)).getAnnotations()
    const now = await (await (await openPdf(after)).getPage(1)).getAnnotations()
    expect(now.length).toBe(old.length + 12)
  })
})

test('each note becomes the matching standard annotation', async () => {
  const page = await (await openPdf(annotate('text', EVERY, 'Me'))).getPage(1)
  const list = await page.getAnnotations()
  expect(list.map((a) => a.subtype)).toEqual(
    ['Highlight', 'Underline', 'StrikeOut', 'Highlight', 'Text', 'Ink', 'Square', 'Circle', 'Line', 'FreeText', 'Text', 'Text'])
  expect(list[0].contentsObj.str).toBe('Key idea')
  expect(list[3].contentsObj.str).toBe('Zażółć 日本 (brackets) \\')
  expect(list[0].titleObj.str).toBe('Me')
  expect(list[10].inReplyTo).toBe(list[0].id)
  expect(list[11].inReplyTo).toBe(list[10].id)
  expect(list[0].creationDate).toBe('D:20261229100000Z')
})

test('notes are drawn, and only on their own pages', () => {
  const before = renderPages(fixture('text.pdf')), after = renderPages(annotate('text', EVERY))
  expect(after[0]).not.toBe(before[0])
  expect(after[1]).toBe(before[1])
  expect(after[2]).not.toBe(before[2])
  for (const n of EVERY.filter((n) => n.kind !== 'reply' && n.page === 0)) {
    expect(renderPages(annotate('text', [n]))[0], n.kind).not.toBe(before[0])
  }
})

const read = (f: unknown) => engine.run<NoteFile>({ op: 'read_notes' }, new TextEncoder().encode(JSON.stringify(f))).meta

test('a notes file survives a round trip', () => {
  expect(read(file(EVERY))).toEqual(file(EVERY))
})

test('missing fields get defaults', () => {
  const f = read({ format: 'papercut-notes', version: 1, document: {}, notes: [{ id: 'x', kind: 'note', rect: [1, 2, 3, 4] }] })
  expect(f.notes[0]).toMatchObject({ parent_id: '', page: 0, content: '', width: 2 })
})

test('orphans and loops are mended without losing a note', () => {
  const f = read(file([
    note('a', 'reply', { parent_id: 'b' }), note('b', 'reply', { parent_id: 'a' }),
    note('c', 'reply', { parent_id: 'gone' }), note('d', 'reply', { parent_id: 'c' }), note('e', 'reply', { parent_id: 'e' }),
  ]))
  expect(f.notes.length).toBe(5)
  const by = new Map(f.notes.map((n) => [n.id, n]))
  for (const n of f.notes) {
    let at = n, hops = 0
    while (at.parent_id) { at = by.get(at.parent_id)!; expect(at).toBeDefined(); expect(++hops).toBeLessThan(6) }
    if (!n.parent_id) { expect(n.kind).toBe('note'); expect(n.rect.length).toBe(4) }
  }
  expect(by.get('d')!.parent_id).toBe('c')
})

test('broken notes files are refused with a reason', () => {
  const bad = (f: unknown) => () => read(f)
  expect(bad({ hello: 1 })).toThrow(/not a Papercut notes file/)
  expect(bad({ ...file([]), version: 9 })).toThrow(/newer version/)
  expect(bad(file([note('a', 'sparkle' as NoteKind)]))).toThrow(/unknown type/)
  expect(bad(file([note('a', 'highlight', { quads: [[1, 2]] })]))).toThrow(/broken position/)
  expect(bad(file([note('a', 'note', { color: 'red' })]))).toThrow(/colour/)
  expect(bad(file([note('a', 'arrow')]))).toThrow(/broken position/)
})

test('joining keeps both sides, and the newer edit of a shared note', () => {
  const later = '2026-12-30T10:00:00.000Z'
  const mine = file([note('a', 'note', { content: 'old' }), note('b', 'note', { content: 'mine', updated_at: later })])
  const theirs = file([note('a', 'note', { content: 'new', updated_at: later }), note('b', 'note', { content: 'theirs' }), note('c', 'reply', { parent_id: 'a' })])
  const out = engine.run<NoteFile>({ op: 'merge_notes', notes: mine, others: theirs }).meta
  expect(out.notes.map((n) => [n.id, n.content])).toEqual([['a', 'new'], ['b', 'mine'], ['c', '']])
})

test('notes export as an indented outline', () => {
  const { value } = engine.run<{ value: string }>({ op: 'notes_markdown', notes: file(EVERY) }).meta
  expect(value).toContain('## Page 1')
  expect(value).toContain('- “Virtual memory”: Key idea\n  - First level\n    - Second level\n')
  expect(value.indexOf('## Page 3')).toBeGreaterThan(value.indexOf('## Page 1'))
})

test('saving no notes, or into an unusable file, is refused', () => {
  expect(() => annotate('text', [])).toThrow(/no notes/)
  expect(() => annotate('encrypted', EVERY)).toThrow(/password-protected/)
})
