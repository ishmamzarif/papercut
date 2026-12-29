import { FilePlus2 } from 'lucide-react'
import { useState } from 'react'
import { useFilePicker } from './kit'

interface Props {
  onFiles: (files: File[]) => void
  title: string
  help: string
  button?: string
  multiple?: boolean
}

export const hasFiles = (e: { dataTransfer: DataTransfer | null }) => [...(e.dataTransfer?.types ?? [])].includes('Files')

export function DropZone({ onFiles, title, help, button = 'Choose a PDF', multiple = false }: Props) {
  const [over, setOver] = useState(false)
  const { input, pick } = useFilePicker(onFiles, { multiple })
  return (
    <div className={`drop ${over ? 'over' : ''}`}
      onDragOver={(e) => { if (hasFiles(e)) { e.preventDefault(); setOver(true) } }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault(); e.stopPropagation(); setOver(false)
        const files = [...e.dataTransfer.files]
        if (files.length) onFiles(multiple ? files : files.slice(0, 1))
      }}>
      {input}
      <h2 className="heading">{title}</h2>
      <p className="help">{help}</p>
      <button type="button" className="button primary" onClick={pick}><FilePlus2 size={18} />{button}</button>
    </div>
  )
}
