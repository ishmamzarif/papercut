import type {
  AssembleReport, DriveLink, EngineRequest, EngineResult, NoteFile, OptimizeOptions, OptimizeReport, Pick, SourceFile,
} from './types'
import type { FromWorker, ToWorker } from './worker'

export class Cancelled extends Error {
  constructor() { super('Cancelled.') }
}

export interface RunOptions {
  signal?: AbortSignal
  onProgress?: (share: number) => void
}

const start = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })

function ask<T>(worker: Worker, message: ToWorker, move: Transferable[], { signal, onProgress }: RunOptions): Promise<EngineResult<T>> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(new Cancelled())
    const settle = () => {
      signal?.removeEventListener('abort', stop)
      worker.removeEventListener('message', hear)
      worker.removeEventListener('error', broke)
    }
    const hear = ({ data }: MessageEvent<FromWorker>) => {
      if (data.id !== message.id) return
      if (data.type === 'progress') return onProgress?.(data.share)
      settle()
      if (data.type === 'done') resolve({ meta: data.meta as T, output: data.output })
      else reject(new Error(data.message))
    }
    const broke = () => { settle(); reject(new Error('The PDF engine could not start. Reload the page and try again.')) }
    if (signal?.aborted) return stop()
    signal?.addEventListener('abort', stop, { once: true })
    worker.addEventListener('message', hear)
    worker.addEventListener('error', broke)
    worker.postMessage(message, move)
  })
}

/** A large job in its own worker. Stopping it ends the worker, which also gives its memory back. */
async function job<T>(request: EngineRequest, blob: Uint8Array<ArrayBuffer>, options: RunOptions = {}) {
  const worker = start()
  try {
    return await ask<T>(worker, { id: 1, request, blob }, [blob.buffer], options)
  } finally {
    worker.terminate()
  }
}

let shared: Worker | undefined
let next = 1

/** A quick question, answered by one worker that stays. */
async function quick<T>(request: EngineRequest, blob?: Uint8Array<ArrayBuffer>): Promise<T> {
  shared ??= start()
  return (await ask<T>(shared, { id: next++, request, blob }, [], {})).meta
}

function joined(files: SourceFile[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(files.reduce((n, f) => n + f.bytes.length, 0))
  let at = 0
  for (const f of files) { out.set(f.bytes, at); at += f.bytes.length }
  return out
}

/** Everything the app asks of the Blood engine. Files passed in are copied, never changed. */
export const engine = {
  inspect: async (bytes: Uint8Array, o?: RunOptions) => (await job<OptimizeReport>({ op: 'inspect' }, new Uint8Array(bytes), o)).meta,
  optimize: (bytes: Uint8Array, options: OptimizeOptions, o?: RunOptions) =>
    job<OptimizeReport>({ op: 'optimize', options }, new Uint8Array(bytes), o),
  assemble: (files: SourceFile[], picks: Pick[], o?: RunOptions) =>
    job<AssembleReport>({ op: 'assemble', sources: files.map((f) => ({ name: f.name, length: f.bytes.length })), picks }, joined(files), o),
  annotate: async (bytes: Uint8Array, notes: NoteFile, author: string) =>
    (await job<object>({ op: 'annotate', notes, author }, new Uint8Array(bytes))).output,
  readNotes: (raw: Uint8Array<ArrayBuffer>) => quick<NoteFile>({ op: 'read_notes' }, raw),
  mergeNotes: (notes: NoteFile, others: NoteFile) => quick<NoteFile>({ op: 'merge_notes', notes, others }),
  notesMarkdown: async (notes: NoteFile) => (await quick<{ value: string }>({ op: 'notes_markdown', notes })).value,
  reportText: async (report: OptimizeReport, name: string) => (await quick<{ value: string }>({ op: 'report_text', report, text: name })).value,
  ranges: async (text: string, total: number, keep_repeats = true) =>
    (await quick<{ pages: number[] }>({ op: 'ranges', text, total, keep_repeats })).pages,
  formatRanges: async (pages: number[]) => (await quick<{ value: string }>({ op: 'format_ranges', pages })).value,
  drive: (text: string) => quick<DriveLink>({ op: 'drive', text }),
}
