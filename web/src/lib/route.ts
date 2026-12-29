import { useSyncExternalStore } from 'react'

export type Route =
  | { page: 'home' | 'drive' | 'library' | 'annotations' | 'compress' | 'merge' | 'extract' | 'settings' }
  | { page: 'read'; id: string; note?: string }

const PAGES = ['drive', 'library', 'annotations', 'compress', 'merge', 'extract', 'settings'] as const

/** An address someone typed can hold a stray % that does not decode. */
const decode = (part: string) => { try { return decodeURIComponent(part) } catch { return '' } }

export function parseRoute(hash: string): Route {
  const [page, id, note] = hash.replace(/^#\/?/, '').split('/').map(decode)
  if (page === 'read' && /^[0-9a-f]{64}$/.test(id ?? '')) return { page: 'read', id, note: note || undefined }
  const found = PAGES.find((p) => p === page)
  return { page: found ?? 'home' }
}

export const hrefOf = (r: Route) =>
  r.page === 'home' ? '#/' : r.page === 'read' ? `#/read/${r.id}${r.note ? `/${encodeURIComponent(r.note)}` : ''}` : `#/${r.page}`

export const go = (r: Route) => { location.hash = hrefOf(r) }

const watch = (l: () => void) => {
  addEventListener('hashchange', l)
  return () => removeEventListener('hashchange', l)
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(watch, () => location.hash)
  return parseRoute(hash)
}
