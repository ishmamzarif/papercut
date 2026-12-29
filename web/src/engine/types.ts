// The shapes the Blood engine reads and writes. Field names match core/*.blood exactly.

export interface OptimizeOptions {
  drop_info: boolean
  drop_xmp: boolean
  drop_thumbnails: boolean
  drop_editor: boolean
}

export type RemovedKind = 'info' | 'xmp' | 'thumbnail' | 'editor' | 'old_version' | 'leftover' | 'web_view'

export interface RemovedItem {
  kind: RemovedKind
  label: string
  detail: string
  bytes: number
  object: number
}

export interface OptimizeReport {
  input_bytes: number
  output_bytes: number
  signed: boolean
  removed: RemovedItem[]
  repacked: {
    streams_total: number
    streams_recompressed: number
    stream_bytes_saved: number
    duplicates_merged: number
    duplicate_bytes_saved: number
    objects_packed: number
  }
  kept: {
    pages: number
    fonts: number
    images: number
    links: number
    annotations: number
    bookmarks: number
    form_fields: number
    attachments: number
  }
  properties: { key: string; value: string }[]
  xmp: string
}

export interface Pick {
  source: number
  page: number
  rotate: number
}

export interface AssembleReport {
  pages: number
  links_kept: number
  links_dropped: number
  bookmarks_kept: number
  bookmarks_dropped: number
  fields_flattened: number
  notes: string[]
}

export type NoteKind =
  | 'highlight' | 'underline' | 'strikeout' | 'comment' | 'note' | 'ink'
  | 'rectangle' | 'ellipse' | 'arrow' | 'text' | 'reply'

export interface Note {
  id: string
  /** The note this one answers; empty at the top level. */
  parent_id: string
  /** From 0. */
  page: number
  kind: NoteKind
  content: string
  selected_text: string
  /** `#rrggbb` */
  color: string
  /** Left, bottom, right, top in PDF points; empty for a reply. */
  rect: number[]
  /** Eight numbers per marked line: top left, top right, bottom left, bottom right. */
  quads: number[][]
  /** Pen strokes, or an arrow's two ends, as x and y in turn. */
  strokes: number[][]
  width: number
  font_size: number
  created_at: string
  updated_at: string
}

export interface NoteFile {
  format: 'papercut-notes'
  version: 1
  document: { hash: string; name: string; pages: number }
  notes: Note[]
}

export interface DriveLink {
  kind: 'file' | 'folder' | 'editor' | 'bad_id' | 'not_drive'
  url: string
}

/** A source file for merging: its name labels bookmarks and notes. */
export interface SourceFile {
  name: string
  bytes: Uint8Array
}

export type EngineRequest =
  | { op: 'inspect' }
  | { op: 'optimize'; options: OptimizeOptions }
  | { op: 'assemble'; sources: { name: string; length: number }[]; picks: Pick[] }
  | { op: 'annotate'; notes: NoteFile; author: string }
  | { op: 'read_notes' }
  | { op: 'merge_notes'; notes: NoteFile; others: NoteFile }
  | { op: 'notes_markdown'; notes: NoteFile }
  | { op: 'report_text'; report: OptimizeReport; text: string }
  | { op: 'ranges'; text: string; total: number; keep_repeats: boolean }
  | { op: 'format_ranges'; pages: number[] }
  | { op: 'drive'; text: string }

export interface EngineResult<T> {
  meta: T
  output: Uint8Array<ArrayBuffer>
}
