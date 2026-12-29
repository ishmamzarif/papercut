import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { assembleWithPdfLib } from '../src/engine/fallback'
import type { Note } from '../src/engine/types'
import { cleanName, formatBytes, hashBytes, pdfName, readPdf, stemOf } from '../src/lib/files'
import { hrefOf, parseRoute } from '../src/lib/route'
import { DEFAULTS, readSettings } from '../src/lib/settings'
import { zip } from '../src/lib/zip'
import { boundsOf, buildTree, depthOf, filterTree, moveBy, NO_FILTER, threadIds } from '../src/notes/model'
import { newNote, Notebook } from '../src/notes/notebook'
import { lineBoxes } from '../src/reader/geometry'
import { duplicateTiles, makeTiles, moveTiles, nudgeTiles, rotateTiles, splitTiles, toPicks } from '../src/tools/board'
import { fixture, pageTexts, qpdfProblems } from './helpers'

const db = vi.hoisted(() => ({ saved: new Map<string, unknown>(), fail: false }))
vi.mock('../src/library/db', () => ({
  loadNotes: async () => [...db.saved.values()],
  saveNotes: async (_: string, put: { id: string }[], gone: string[]) => {
    if (db.fail) throw new Error('full')
    for (const n of put) db.saved.set(n.id, n)
    for (const id of gone) db.saved.delete(id)
  },
}))

const note = (id: string, parent_id = '', more: Partial<Note> = {}): Note =>
  ({ ...newNote({ kind: parent_id ? 'reply' : 'highlight', page: 0 }), id, parent_id, created_at: `2026-01-01T00:00:0${id.length}Z`, ...more })

describe('names and files', () => {
  it('makes file names safe', () => {
    expect(cleanName('../../etc/passwd')).toBe('etc-passwd')
    expect(cleanName('a\u202Efdp.exe')).toBe('afdp.exe')
    expect(cleanName('  \u0000 ')).toBe('document')
    expect(cleanName(`${'x'.repeat(400)}.pdf`)).toHaveLength(154)
    expect(pdfName('Chapter 9: Paging')).toBe('Chapter 9- Paging.pdf')
    expect(stemOf('Notes.PDF')).toBe('Notes')
  })
  it('writes sizes the way the engine does', () => {
    expect([0, 999, 1000, 4210, 999_949, 1_300_000].map(formatBytes)).toEqual(['0 bytes', '999 bytes', '1 KB', '4.2 KB', '999.9 KB', '1.3 MB'])
  })
  it('knows a document by its contents', async () => {
    expect(await hashBytes(new TextEncoder().encode('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })
  it('refuses files that are empty or only named like a PDF', async () => {
    await expect(readPdf(new File([], 'a.pdf'))).rejects.toThrow('empty')
    await expect(readPdf(new File(['<html>'], 'a.pdf'))).rejects.toThrow('not a PDF')
    expect((await readPdf(new File(['junk\n%PDF-1.4'], 'a.pdf'))).length).toBe(13)
  })
  it('makes a ZIP that unzip accepts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'papercut-'))
    try {
      writeFileSync(join(dir, 'a.zip'), zip([{ name: 'één.pdf', bytes: fixture('text.pdf') }, { name: 'b.txt', bytes: new TextEncoder().encode('hello') }, { name: 'empty', bytes: new Uint8Array() }]))
      const r = spawnSync('unzip', ['-t', join(dir, 'a.zip')], { encoding: 'utf8' })
      expect(r.stdout).toContain('No errors detected')
      expect(spawnSync('unzip', ['-p', join(dir, 'a.zip'), 'b.txt'], { encoding: 'utf8' }).stdout).toBe('hello')
    } finally { rmSync(dir, { recursive: true }) }
  })
})

describe('addresses and settings', () => {
  it('reads addresses and survives odd ones', () => {
    const id = 'a'.repeat(64)
    for (const r of [{ page: 'home' }, { page: 'merge' }, { page: 'read', id, note: undefined }, { page: 'read', id, note: 'x/y' }] as const) expect(parseRoute(hrefOf(r))).toEqual(r)
    for (const odd of ['', '#', '#/nope', '#/%', '#/read/%E0%A4%A', '#/read/short', '#/__proto__']) expect(parseRoute(odd).page).toBe('home')
  })
  it('ignores settings it cannot use', () => {
    expect(readSettings(null)).toEqual(DEFAULTS)
    expect(readSettings({ theme: 'neon', noteDepth: 99, author: 4, dimPages: 'yes', highlightColor: 'red;}' })).toEqual(DEFAULTS)
    expect(readSettings({ theme: 'light', noteDepth: 2, extra: 1 })).toEqual({ ...DEFAULTS, theme: 'light', noteDepth: 2 })
  })
})

describe('the page board', () => {
  const order = (t: { page: number }[]) => t.map((x) => x.page).join('')
  const tiles = makeTiles('a', [0, 1, 2, 3, 4]), keys = (...at: number[]) => new Set(at.map((i) => tiles[i].key))
  it('moves pages', () => {
    expect(order(moveTiles(tiles, keys(3), 0))).toBe('30124')
    expect(order(moveTiles(tiles, keys(0, 2), 5))).toBe('13402')
    expect(order(moveTiles(tiles, keys(1, 2), 2))).toBe('01234')
    expect(order(nudgeTiles(tiles, keys(0), -1))).toBe('01234')
    expect(order(nudgeTiles(tiles, keys(4), 1))).toBe('01234')
    expect(order(nudgeTiles(tiles, keys(2), 1))).toBe('01324')
    expect(order(nudgeTiles(tiles, keys(1, 3), -1))).toBe('13024')
    expect(nudgeTiles(tiles, new Set(), 1)).toBe(tiles)
  })
  it('duplicates, turns and splits', () => {
    const twice = duplicateTiles(tiles, keys(1))
    expect(order(twice)).toBe('011234')
    expect(new Set(twice.map((t) => t.key)).size).toBe(6)
    let t = tiles
    for (const turn of [90, 180, 270, 0]) { t = rotateTiles(t, keys(0)); expect(t[0].rotate).toBe(turn) }
    expect(splitTiles(tiles, { by: 'every', count: 2 }).map(order)).toEqual(['01', '23', '4'])
    expect(splitTiles(tiles, { by: 'every', count: Number.NaN })).toHaveLength(5)
    expect(splitTiles(tiles, { by: 'page' })).toHaveLength(5)
  })
  it('sends only the files in use', () => {
    const mixed = [...makeTiles('b', [2]), ...makeTiles('a', [0]), ...makeTiles('b', [1])]
    expect(toPicks(mixed)).toEqual({ docs: ['b', 'a'], picks: [{ source: 0, page: 2, rotate: 0 }, { source: 1, page: 0, rotate: 0 }, { source: 0, page: 1, rotate: 0 }] })
  })
})

describe('note threads', () => {
  const notes = [note('a'), note('bb', 'a'), note('ccc', 'bb'), note('dddd', 'missing'), note('p', '', { page: 2 })]
  it('nests replies and never loses a note', () => {
    const tree = buildTree(notes)
    expect(tree.map((n) => n.note.id)).toEqual(['a', 'dddd', 'p'])
    expect(tree[0].replies[0].replies[0]).toMatchObject({ depth: 2, note: { id: 'ccc' } })
    const count = (t: typeof tree): number => t.reduce((n, x) => n + 1 + count(x.replies), 0)
    const ring = [note('x', 'y'), note('y', 'x'), note('z', 'x')]
    expect(count(buildTree(ring))).toBe(3)
    expect(depthOf('ccc', notes)).toBe(2)
    expect(depthOf('x', ring)).toBeLessThan(10)
    expect(threadIds('a', notes)).toEqual(['a', 'bb', 'ccc'])
  })
  it('filters by kind, colour and words, keeping whole threads', () => {
    const tree = buildTree([note('a', '', { color: '#111111' }), note('bb', 'a', { content: 'Paging' }), note('c', '', { kind: 'arrow' })])
    const ids = (f: object) => filterTree(tree, { ...NO_FILTER, ...f }).map((n) => n.note.id)
    expect(ids({ text: ' PAGING ' })).toEqual(['a'])
    expect(ids({ kinds: ['arrow'] })).toEqual(['c'])
    expect(ids({ colors: ['#111111'], kinds: ['arrow'] })).toEqual([])
  })
  it('moves and measures drawings', () => {
    expect(moveBy(note('a', '', { rect: [0, 0, 5, 5], strokes: [[1, 2, 3, 4]] }), 10, 20)).toEqual({ rect: [10, 20, 15, 25], quads: [], strokes: [[11, 22, 13, 24]] })
    expect(boundsOf([[1, 9, 4, 2]], 1)).toEqual([0, 1, 5, 10])
  })
  it('joins a selection into lines, but not across columns', () => {
    const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom })
    expect(lineBoxes([box(0, 0, 40, 10), box(42, 1, 90, 11), box(0, 15, 30, 25), box(300, 0, 340, 10), box(5, 5, 5, 9)]))
      .toEqual([box(0, 0, 90, 11), box(300, 0, 340, 10), box(0, 15, 30, 25)])
  })
})

describe('the notebook', () => {
  afterEach(() => { db.saved.clear(); db.fail = false })
  it('undoes typing as one step, and restores a whole thread', async () => {
    const book = new Notebook('doc')
    book.add(note('a')); book.add(note('bb', 'a'))
    for (const s of ['h', 'he', 'hey']) book.update('a', { content: s }, 'text a')
    expect(book.find('a')?.content).toBe('hey')
    book.undo()
    expect(book.find('a')?.content).toBe('')
    book.redo()
    expect(book.find('a')?.content).toBe('hey')
    book.remove('a')
    expect(book.notes.get()).toHaveLength(0)
    await book.settled()
    expect(db.saved.size).toBe(0)
    book.undo(); await book.settled()
    expect([...db.saved.keys()].sort()).toEqual(['a', 'bb'])
    book.close()
  })
  it('says when notes could not be saved, and keeps them on screen', async () => {
    const book = new Notebook('doc')
    db.fail = true
    book.add(note('a')); await book.settled()
    expect(book.saving.get()).toBe('failed')
    expect(book.notes.get()).toHaveLength(1)
    book.close()
  })
})

describe('the pdf-lib fallback', () => {
  it('builds a sound file with repeats, turns and mixed sources', async () => {
    const files = ['text.pdf', 'linked.pdf'].map((name) => ({ name, bytes: fixture(name) as Uint8Array<ArrayBuffer> }))
    const out = await assembleWithPdfLib(files, [{ source: 1, page: 2, rotate: 0 }, { source: 0, page: 0, rotate: 90 }, { source: 1, page: 2, rotate: 0 }])
    expect(qpdfProblems(out)).toBe('')
    const texts = pageTexts(out)
    expect(texts).toHaveLength(3)
    expect(texts[0]).toBe(texts[2])
    expect(texts[0]).toContain('Linked page 3')
  })
})
