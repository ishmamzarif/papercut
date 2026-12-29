import wasmUrl from './papercut.wasm?url'
import { Engine } from './wasm'
import type { EngineRequest } from './types'

export type ToWorker = { id: number; request: EngineRequest; blob?: Uint8Array<ArrayBuffer> }
export type FromWorker =
  | { id: number; type: 'progress'; share: number }
  | { id: number; type: 'done'; meta: unknown; output: Uint8Array<ArrayBuffer> }
  | { id: number; type: 'failed'; message: string }

const scope = self as unknown as { onmessage: (e: MessageEvent<ToWorker>) => void; postMessage: (m: FromWorker, move: Transferable[]) => void }
let engine: Promise<Engine> | undefined

const load = async () => {
  const response = await fetch(wasmUrl)
  if (!response.ok) throw new Error('The PDF engine could not be loaded.')
  return Engine.load(await response.arrayBuffer())
}

scope.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  const { id, request, blob } = data
  const say = (m: FromWorker, move: Transferable[] = []) => scope.postMessage(m, move)
  try {
    engine ??= load()
    let last = 0
    const { meta, output } = (await engine).run(request, blob, (share) => {
      if (share - last < 0.005) return
      last = share
      say({ id, type: 'progress', share })
    })
    say({ id, type: 'done', meta, output }, [output.buffer])
  } catch (e) {
    // A trap leaves the engine's memory in an unknown state, so the next request starts afresh.
    if (e instanceof WebAssembly.RuntimeError) engine = undefined
    const message = e instanceof WebAssembly.RuntimeError
      ? 'The engine stopped on this file. The file is unchanged.'
      : e instanceof RangeError ? 'There is not enough memory for this file.' : (e as Error).message
    say({ id, type: 'failed', message })
  }
}
