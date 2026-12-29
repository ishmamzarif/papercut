const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n >>> 0
})

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (const b of bytes) c = TABLE[(c ^ b) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** A plain ZIP. PDFs are compressed already, so the files go in as they are. */
export function zip(files: { name: string; bytes: Uint8Array }[]): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = [], index: Uint8Array[] = []
  let at = 0
  for (const { name, bytes } of files) {
    const label = new TextEncoder().encode(name)
    const head = (signature: number, extra: number) => {
      const h = new DataView(new ArrayBuffer(30 + extra))
      h.setUint32(0, signature, true)
      // Version 2.0, UTF-8 names, stored, 1 January 1980.
      const fields: [number, number, 2 | 4][] = [[0, 20, 2], [2, 0x800, 2], [4, 0, 2], [6, 0, 2], [8, 33, 2], [10, crc32(bytes), 4], [14, bytes.length, 4], [18, bytes.length, 4], [22, label.length, 2], [24, 0, 2]]
      const from = extra ? 6 : 4
      for (const [offset, value, size] of fields) size === 2 ? h.setUint16(from + offset, value, true) : h.setUint32(from + offset, value, true)
      if (extra) { h.setUint16(4, 20, true); h.setUint32(42, at, true) }
      return new Uint8Array(h.buffer)
    }
    index.push(head(0x02014b50, 16), label)
    const local = head(0x04034b50, 0)
    parts.push(local, label, bytes)
    at += local.length + label.length + bytes.length
  }
  const size = index.reduce((n, p) => n + p.length, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, files.length, true); end.setUint16(10, files.length, true)
  end.setUint32(12, size, true); end.setUint32(16, at, true)
  const out = new Uint8Array(at + size + 22)
  let to = 0
  for (const p of [...parts, ...index, new Uint8Array(end.buffer)]) { out.set(p, to); to += p.length }
  return out
}
