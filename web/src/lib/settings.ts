import { Store } from './store'

export interface Settings {
  theme: 'dark' | 'light' | 'system'
  /** How many levels of replies a note can have. */
  noteDepth: number
  /** Written into saved annotations. Empty means no name. */
  author: string
  scrollMode: 'continuous' | 'single'
  /** Darkens pages while reading. */
  dimPages: boolean
  highlightColor: string
}

const KEY = 'papercut-settings'
export const DEFAULTS: Settings = {
  theme: 'dark', noteDepth: 4, author: '', scrollMode: 'continuous', dimPages: false, highlightColor: '#ffd400',
}

/** Keeps only known fields of the right type, so an old or edited value cannot break the app. */
export function readSettings(raw: unknown): Settings {
  const out = { ...DEFAULTS }
  if (typeof raw !== 'object' || raw === null) return out
  const r = raw as Record<string, unknown>
  if (r.theme === 'light' || r.theme === 'system') out.theme = r.theme
  if (typeof r.noteDepth === 'number' && r.noteDepth >= 1 && r.noteDepth <= 10) out.noteDepth = Math.round(r.noteDepth)
  if (typeof r.author === 'string') out.author = r.author.slice(0, 100)
  if (r.scrollMode === 'single') out.scrollMode = 'single'
  if (typeof r.dimPages === 'boolean') out.dimPages = r.dimPages
  if (typeof r.highlightColor === 'string' && /^#[0-9a-f]{6}$/i.test(r.highlightColor)) out.highlightColor = r.highlightColor
  return out
}

function load(): Settings {
  try { return readSettings(JSON.parse(localStorage.getItem(KEY) ?? 'null')) } catch { return { ...DEFAULTS } }
}

export const settings = new Store<Settings>(typeof localStorage === 'undefined' ? { ...DEFAULTS } : load())

export function updateSettings(change: Partial<Settings>) {
  settings.set((s) => ({ ...s, ...change }))
  try { localStorage.setItem(KEY, JSON.stringify(settings.get())) } catch { /* Private windows may refuse; the setting still holds until the tab closes. */ }
}
