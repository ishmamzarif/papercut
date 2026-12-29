import { Combine, FileMinus2, HardDrive, House, LibraryBig, Menu as MenuIcon, MessageSquareText, Scissors, Settings2, FolderOpen } from 'lucide-react'
import { useEffect, useState, type ComponentType } from 'react'
import { Drive } from './drive/Drive'
import { refresh } from './library/library'
import { openFiles, opening } from './library/open'
import { Annotations, Home, Library } from './library/pages'
import { hrefOf, useRoute, type Route } from './lib/route'
import { settings } from './lib/settings'
import { useStore } from './lib/store'
import { Reader } from './reader/Reader'
import { Arrange } from './tools/Arrange'
import { Compress } from './tools/Compress'
import { hasFiles } from './ui/DropZone'
import { Confirm, IconButton, Toasts, useFilePicker } from './ui/kit'
import { SettingsPage } from './ui/SettingsPage'

type Simple = Exclude<Route['page'], 'read'>
const LINKS: { page: Simple; label: string; icon: ComponentType<{ size?: number }> }[] = [
  { page: 'drive', label: 'Google Drive', icon: HardDrive }, { page: 'library', label: 'Library', icon: LibraryBig }, { page: 'annotations', label: 'Annotations', icon: MessageSquareText },
]
const TOOLS: typeof LINKS = [
  { page: 'compress', label: 'Compress', icon: FileMinus2 }, { page: 'merge', label: 'Merge', icon: Combine }, { page: 'extract', label: 'Extract', icon: Scissors },
]

function useTheme() {
  const { theme } = useStore(settings)
  useEffect(() => {
    const light = matchMedia('(prefers-color-scheme: light)')
    const apply = () => {
      const now = theme === 'system' ? (light.matches ? 'light' : 'dark') : theme
      document.documentElement.dataset.theme = now
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', now === 'light' ? '#f4f1ea' : '#0a0a0a')
    }
    apply()
    light.addEventListener('change', apply)
    return () => light.removeEventListener('change', apply)
  }, [theme])
}

export function App() {
  const route = useRoute()
  const [menu, setMenu] = useState(false)
  const [over, setOver] = useState(false)
  const busy = useStore(opening)
  useTheme()
  useEffect(() => void refresh(false), [])
  useEffect(() => setMenu(false), [route.page])
  const { input, pick } = useFilePicker((f) => void openFiles(f), { multiple: true })

  // Files dropped anywhere open for reading, unless a tool on the page takes them first.
  useEffect(() => {
    let depth = 0
    const enter = (e: DragEvent) => { if (hasFiles(e)) { depth++; setOver(true) } }
    const leave = (e: DragEvent) => { if (hasFiles(e) && --depth <= 0) { depth = 0; setOver(false) } }
    const allow = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault() }
    const reset = () => { depth = 0; setOver(false) }
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      const files = [...(e.dataTransfer?.files ?? [])]
      if (files.length) void openFiles(files)
    }
    addEventListener('dragenter', enter); addEventListener('dragleave', leave); addEventListener('dragover', allow)
    addEventListener('drop', reset, true); addEventListener('drop', drop)
    return () => { removeEventListener('dragenter', enter); removeEventListener('dragleave', leave); removeEventListener('dragover', allow); removeEventListener('drop', reset, true); removeEventListener('drop', drop) }
  }, [])

  const link = ({ page, label, icon: Icon }: (typeof LINKS)[number]) => (
    <a key={page} href={hrefOf({ page })} aria-current={route.page === page ? 'page' : undefined} onClick={() => setMenu(false)}><Icon size={17} />{label}</a>
  )
  const reading = route.page === 'read'
  return (
    <div className={`app ${reading ? 'reading' : ''}`}>
      {input}
      <header className="mobile-bar">
        <a className="wordmark" href="#/">Papercut</a>
        <IconButton label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}><MenuIcon size={20} /></IconButton>
      </header>
      <div className={`side ${menu ? 'open' : ''}`}>
        <header className="side-head"><a className="wordmark" href="#/" onClick={() => setMenu(false)}>Papercut</a></header>
        <nav className="nav" aria-label="Main">
          {link({ page: 'home', label: 'Home', icon: House })}
          <button type="button" onClick={() => { setMenu(false); pick() }}><FolderOpen size={17} />Open PDF</button>
          {LINKS.map(link)}
          <p className="nav-group">PDF tools</p>
          {TOOLS.map(link)}
        </nav>
        <div className="side-foot" style={{ padding: '20px 0 0' }}><nav className="nav" aria-label="App">{link({ page: 'settings', label: 'Settings', icon: Settings2 })}</nav></div>
      </div>
      <main className="main">
        {route.page === 'home' && <Home />}
        {route.page === 'drive' && <Drive />}
        {route.page === 'library' && <Library />}
        {route.page === 'annotations' && <Annotations />}
        {route.page === 'compress' && <Compress />}
        {(route.page === 'merge' || route.page === 'extract') && <Arrange key={route.page} mode={route.page} />}
        {route.page === 'settings' && <SettingsPage />}
        {reading && <Reader key={route.id} id={route.id} note={route.note} />}
      </main>
      {over && <div className="drop-all" aria-hidden="true"><span className="title">Drop it</span></div>}
      {busy && <div className="opening" role="status">Opening {busy}…</div>}
      <Confirm />
      <Toasts />
    </div>
  )
}
