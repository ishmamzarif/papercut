import type { EngineRequest, EngineResult } from './types'

interface Exports {
  memory: WebAssembly.Memory
  __wasm_call_ctors(): void
  blood_alloc(size: number, align: number): number
  blood_free(at: number, size: number): void
  pc_start(op: number, opLen: number, blob: number, blobLen: number): bigint
  pc_step(handle: bigint, budget: bigint): number
  pc_done(handle: bigint): bigint
  pc_meta_len(handle: bigint): bigint
  pc_meta_read(handle: bigint, at: number, len: number): void
  pc_out_len(handle: bigint): bigint
  pc_out_read(handle: bigint, at: number, len: number): void
  pc_free(handle: bigint): void
}

/** The engine refused the request; the message is written for the person using the app. */
export class EngineError extends Error {}

/** Input bytes handled between progress reports. */
const SLICE = 2_000_000n

/** The Blood engine, compiled to WebAssembly. It imports nothing, so it can reach nothing. */
export class Engine {
  private constructor(private readonly wasm: Exports) {}

  static async load(source: BufferSource | WebAssembly.Module): Promise<Engine> {
    const module = source instanceof WebAssembly.Module ? source : await WebAssembly.compile(source)
    const instance = await WebAssembly.instantiate(module, {})
    const wasm = instance.exports as unknown as Exports
    wasm.__wasm_call_ctors()
    return new Engine(wasm)
  }

  private put(bytes: Uint8Array): number {
    // Addresses past 2 GB come back negative.
    const at = this.wasm.blood_alloc(Math.max(bytes.length, 1), 16) >>> 0
    if (at === 0) throw new EngineError('There is not enough memory for this file.')
    new Uint8Array(this.wasm.memory.buffer, at, bytes.length).set(bytes)
    return at
  }

  private read(length: bigint, copy: (at: number, len: number) => void): Uint8Array<ArrayBuffer> {
    const len = Number(length)
    if (len === 0) return new Uint8Array(0)
    const at = this.wasm.blood_alloc(len, 16) >>> 0
    if (at === 0) throw new EngineError('There is not enough memory for this file.')
    copy(at, len)
    const out = new Uint8Array(this.wasm.memory.buffer, at, len).slice()
    this.wasm.blood_free(at, len)
    return out
  }

  run<T>(request: EngineRequest, blob: Uint8Array = new Uint8Array(0), progress?: (share: number) => void): EngineResult<T> {
    const op = new TextEncoder().encode(JSON.stringify(request))
    const opAt = this.put(op)
    const blobAt = this.put(blob)
    const handle = this.wasm.pc_start(opAt, op.length, blobAt, blob.length)
    this.wasm.blood_free(opAt, Math.max(op.length, 1))
    this.wasm.blood_free(blobAt, Math.max(blob.length, 1))
    try {
      let state = this.wasm.pc_step(handle, SLICE)
      while (state === 0) {
        progress?.(Math.min(Number(this.wasm.pc_done(handle)) / Math.max(blob.length, 1), 1))
        state = this.wasm.pc_step(handle, SLICE)
      }
      const raw = this.read(this.wasm.pc_meta_len(handle), (at, len) => this.wasm.pc_meta_read(handle, at, len))
      const meta = JSON.parse(new TextDecoder().decode(raw) || '{}')
      if (state === 2) throw new EngineError(meta.error ?? 'The engine stopped without saying why.')
      const output = this.read(this.wasm.pc_out_len(handle), (at, len) => this.wasm.pc_out_read(handle, at, len))
      return { meta: meta as T, output }
    } finally {
      this.wasm.pc_free(handle)
    }
  }
}
