import { useEffect, useState } from 'react'
import { makeBackup, restoreBackup } from '../library/backup'
import { clearEverything, entries, keepStorage, storageUse } from '../library/library'
import { APP_NAME, formatBytes, messageOf, plural } from '../lib/files'
import { settings, updateSettings, type Settings } from '../lib/settings'
import { useStore } from '../lib/store'
import { confirm, say, useFilePicker } from './kit'
import { SHORTCUTS } from './shortcuts'

export function SettingsPage() {
  const s = useStore(settings)
  const list = useStore(entries)
  const [use, setUse] = useState<{ used: number; room: number } | null>(null)
  const [kept, setKept] = useState<boolean | null>(null)
  const [busy, setBusy] = useState('')
  useEffect(() => {
    void storageUse().then(setUse)
    void navigator.storage?.persisted?.().then(setKept)
  }, [list])

  const backup = async () => {
    setBusy('backup')
    try {
      const blob = await makeBackup()
      const url = URL.createObjectURL(blob)
      const a = Object.assign(document.createElement('a'), { href: url, download: `papercut-backup-${new Date().toISOString().slice(0, 10)}.papercut` })
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
      say('Backup saved to your downloads.')
    } catch (e) { say(`The backup could not be made. ${messageOf(e)}`, { bad: true }) }
    setBusy('')
  }
  const restore = async ([file]: File[]) => {
    setBusy('restore')
    try {
      const r = await restoreBackup(file)
      say(`Restored ${plural(r.documents, 'document')} and ${plural(r.notes, 'note')}.`)
    } catch (e) { say(messageOf(e), { bad: true }) }
    setBusy('')
  }
  const { input, pick } = useFilePicker((f) => void restore(f), { accept: '.papercut,application/octet-stream' })
  const clear = async () => {
    const ok = await confirm('Delete everything in Papercut?', <>This deletes {plural(list?.length ?? 0, 'stored document')} and all notes from this browser. It cannot be undone. Files on your disk are not touched.</>, 'Delete everything')
    if (ok) { await clearEverything(); say('Everything was deleted from this browser.') }
  }
  const themes: [Settings['theme'], string][] = [['dark', 'Dark'], ['light', 'Paper'], ['system', 'Same as this device']]

  return (
    <div className="page">
      <header className="page-head"><h1 className="title">Settings</h1></header>
      <div className="settings">
        <section>
          <h2 className="heading">Look</h2>
          <fieldset style={{ border: 0, padding: 0, margin: 0 }} className="row">
            <legend className="hidden-label">Theme</legend>
            {themes.map(([value, label]) => (
              <label key={value} className="check" style={{ marginRight: 20 }}><input type="radio" name="theme" checked={s.theme === value} onChange={() => updateSettings({ theme: value })} />{label}</label>
            ))}
          </fieldset>
          <label className="check"><input type="checkbox" checked={s.dimPages} onChange={(e) => updateSettings({ dimPages: e.target.checked })} />Darken pages while reading</label>
        </section>
        <section>
          <h2 className="heading">Notes</h2>
          <div className="field">
            <label htmlFor="depth">Levels of replies</label>
            <select id="depth" className="input" value={s.noteDepth} onChange={(e) => updateSettings({ noteDepth: Number(e.target.value) })}>
              {Array.from({ length: 10 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
            </select>
            <p className="help">Lowering this never removes replies you already have.</p>
          </div>
          <div className="field">
            <label htmlFor="author">Your name on saved annotations</label>
            <input id="author" className="input" value={s.author} maxLength={100} placeholder="left out when empty" onChange={(e) => updateSettings({ author: e.target.value })} />
          </div>
        </section>
        <section>
          <h2 className="heading">Storage</h2>
          <p>{plural(list?.length ?? 0, 'document')} in this browser{use && <>, using about {formatBytes(use.used)}{use.room > 0 && <> of the {formatBytes(use.room)} it allows</>}</>}.</p>
          <p className="help">The library belongs to this browser at this web address. It does not follow you to another device or browser, and clearing site data erases it. Safari can also erase it after about a week without a visit, unless Papercut is added to the Dock or Home Screen. Keep a backup of notes you care about.</p>
          {kept === true && <p className="help">This browser has agreed not to clear Papercut’s data on its own.</p>}
          {kept === false && <div><button type="button" className="button" onClick={() => void keepStorage().then((ok) => { setKept(ok); say(ok ? 'This browser will keep Papercut’s data.' : 'This browser declined. Adding Papercut to your apps or bookmarks can help.', { bad: !ok }) })}>Ask the browser to keep my data</button></div>}
        </section>
        <section>
          <h2 className="heading">Backup</h2>
          <p className="help">One file with every stored PDF, all notes and these settings. Restoring adds to what is here; where a note exists twice, the newer edit wins.</p>
          <div className="row">
            <button type="button" className="button" disabled={!!busy} onClick={() => void backup()}>{busy === 'backup' ? 'Making the backup…' : 'Save a backup'}</button>
            <button type="button" className="button" disabled={!!busy} onClick={pick}>{busy === 'restore' ? 'Restoring…' : 'Restore a backup'}</button>{input}
          </div>
        </section>
        <section>
          <h2 className="heading">Delete</h2>
          <div><button type="button" className="button" onClick={() => void clear()}>Delete all documents and notes</button></div>
        </section>
        <section>
          <h2 className="heading">Keyboard</h2>
          <dl className="keys">{SHORTCUTS.map(([keys, what]) => <div key={what} style={{ display: 'contents' }}><dt>{keys.map((k) => <kbd key={k} style={{ marginRight: 5 }}>{k}</kbd>)}</dt><dd>{what}</dd></div>)}</dl>
        </section>
        <section>
          <h2 className="heading">About {APP_NAME}</h2>
          <p className="help">Version {__APP_VERSION__}. The PDF engine is written in Blood and compiled to WebAssembly. Pages are drawn by Mozilla’s pdf.js. The page is only allowed to load files from its own address, so it has no way to send your documents anywhere.</p>
        </section>
      </div>
    </div>
  )
}

