import type { Pick } from '../engine/types'

/** One page on the board. The key stays with it while it moves. */
export interface Tile {
  key: number
  /** Id of the source document. */
  doc: string
  /** From 0. */
  page: number
  rotate: number
}

let next = 1
export const makeTiles = (doc: string, pages: number[]): Tile[] => pages.map((page) => ({ key: next++, doc, page, rotate: 0 }))

/** Moves the chosen tiles, in their order, so they land before position `to`. */
export function moveTiles(tiles: Tile[], keys: Set<number>, to: number): Tile[] {
  const moving = tiles.filter((t) => keys.has(t.key))
  return [...tiles.slice(0, to).filter((t) => !keys.has(t.key)), ...moving, ...tiles.slice(to).filter((t) => !keys.has(t.key))]
}

/** Moves the chosen tiles one place, keeping gaps between them closed at the ends. */
export function nudgeTiles(tiles: Tile[], keys: Set<number>, way: 1 | -1): Tile[] {
  const at = tiles.flatMap((t, i) => (keys.has(t.key) ? [i] : []))
  if (!at.length) return tiles
  return moveTiles(tiles, keys, way < 0 ? Math.max(0, at[0] - 1) : Math.min(tiles.length, at.at(-1)! + 2))
}

/** Puts a copy of each chosen tile right after it. */
export const duplicateTiles = (tiles: Tile[], keys: Set<number>): Tile[] => tiles.flatMap((t) => (keys.has(t.key) ? [t, { ...t, key: next++ }] : [t]))

export const rotateTiles = (tiles: Tile[], keys: Set<number>): Tile[] => tiles.map((t) => (keys.has(t.key) ? { ...t, rotate: (t.rotate + 90) % 360 } : t))

/** What the engine needs: only the files in use, and pages that point at them by position. */
export function toPicks(tiles: Tile[]): { docs: string[]; picks: Pick[] } {
  const docs = [...new Set(tiles.map((t) => t.doc))]
  return { docs, picks: tiles.map((t) => ({ source: docs.indexOf(t.doc), page: t.page, rotate: t.rotate })) }
}

export type SplitBy = { by: 'none' } | { by: 'every'; count: number } | { by: 'page' }

export function splitTiles(tiles: Tile[], split: SplitBy): Tile[][] {
  if (split.by === 'none') return [tiles]
  const size = split.by === 'page' ? 1 : Math.max(1, Math.floor(split.count) || 1)
  return Array.from({ length: Math.ceil(tiles.length / size) }, (_, i) => tiles.slice(i * size, (i + 1) * size))
}
