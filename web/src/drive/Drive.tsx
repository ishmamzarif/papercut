import { Copy, ExternalLink, FolderOpen } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { engine } from '../engine/client'
import type { DriveLink } from '../engine/types'
import { openFiles } from '../library/open'
import { DropZone } from '../ui/DropZone'
import { say } from '../ui/kit'

const FILE_NOTE = 'Copy the link of the file, not the folder: Share → Get link.'

const PROBLEMS: Partial<Record<DriveLink['kind'], string>> = {
  folder: `This is a folder link. ${FILE_NOTE}`,
  editor: 'This is a Google Docs, Sheets or Slides link, not a PDF. In Google, choose File → Download → PDF, then open that file here.',
  bad_id: 'This looks like a Drive link, but part of it is missing. Copy it again.',
  not_drive: 'This is not a Google Drive link.',
}

/** Turns a Drive link into one the browser opens by itself. Nothing is fetched and nothing is remembered. */
export function DriveForm() {
  const id = useId()
  const [text, setText] = useState('')
  const [link, setLink] = useState<DriveLink | null>(null)
  useEffect(() => {
    if (!text.trim()) return setLink(null)
    let live = true
    engine.drive(text.trim()).then((l) => live && setLink(l), (e: Error) => { if (live) say(e.message, { bad: true }) })
    return () => { live = false }
  }, [text])
  const copy = async (url: string) => {
    try { await navigator.clipboard.writeText(url); say('Link copied.') } catch { say('The browser did not allow copying. Select the link and copy it yourself.', { bad: true }) }
  }
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="field">
        <label htmlFor={id} className="help">Paste the link of a file</label>
        <input id={id} className="input" type="url" inputMode="url" autoComplete="off" spellCheck={false} placeholder="https://drive.google.com/file/d/…" value={text}
          onChange={(e) => setText(e.target.value)} aria-describedby={`${id}-note`} />
      </div>
      <p className="help" id={`${id}-note`}>{FILE_NOTE}</p>
      <div aria-live="polite">
        {link?.kind === 'file' && (
          <div className="link-result">
            <code data-testid="direct-link">{link.url}</code>
            <div className="row">
              <a className="button primary" href={link.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={17} />Open in a new tab</a>
              <button type="button" className="button" onClick={() => void copy(link.url)}><Copy size={17} />Copy link</button>
            </div>
          </div>
        )}
        {link && link.kind !== 'file' && (
          <div className="message">
            <p>{PROBLEMS[link.kind]}</p>
            {link.kind === 'folder' && <a className="button small" style={{ marginTop: 10 }} href={link.url} target="_blank" rel="noopener noreferrer"><FolderOpen size={16} />Open the folder</a>}
          </div>
        )}
      </div>
    </div>
  )
}

export function Drive() {
  return (
    <div className="page">
      <header className="page-head">
        <h1 className="title">Google Drive</h1>
        <p className="lead">Paste a Drive link and get one that opens the PDF straight in your browser, using the Google account you are already signed in to.</p>
      </header>
      <div className="home-split">
        <div><h2 className="heading">Get the direct link</h2><DriveForm /></div>
        <DropZone onFiles={(f) => void openFiles(f)} title="Then bring the PDF here to mark it up"
          help="Papercut cannot reach into your Drive. Save the PDF from the tab that opened, then drop it here to annotate, compress or cut it." />
      </div>
      <section className="section stack">
        <h2 className="heading">If the link does not open the PDF</h2>
        <p className="help">Google decides what happens next. It may ask you to sign in or to request access, download the file instead of showing it, or show a warning page first when the file is large.</p>
      </section>
    </div>
  )
}
