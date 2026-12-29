import type { Pick, SourceFile } from './types'

/** Builds a PDF from pages with pdf-lib, for files the Blood engine cannot take. Bookmarks do not survive this. */
export async function assembleWithPdfLib(files: SourceFile[], picks: Pick[]): Promise<Uint8Array<ArrayBuffer>> {
  const { PDFDocument, degrees } = await import('@cantoo/pdf-lib')
  const out = await PDFDocument.create()
  const docs = await Promise.all(files.map((f) => PDFDocument.load(f.bytes, { updateMetadata: false })))
  // Copied one source at a time so shared fonts and images are stored once; repeats need their own copy.
  const made = new Map<number, Awaited<ReturnType<typeof out.copyPages>>[number]>()
  for (const [s, doc] of docs.entries()) {
    let rest = picks.map((p, at) => ({ ...p, at })).filter((p) => p.source === s)
    while (rest.length) {
      const seen = new Set<number>()
      const round = rest.filter((p) => !seen.has(p.page) && seen.add(p.page))
      const pages = await out.copyPages(doc, round.map((p) => p.page))
      round.forEach((p, i) => made.set(p.at, pages[i]))
      rest = rest.filter((p) => !round.includes(p))
    }
  }
  picks.forEach((p, at) => {
    const page = made.get(at)!
    if (p.rotate) page.setRotation(degrees((page.getRotation().angle + p.rotate) % 360))
    out.addPage(page)
  })
  return new Uint8Array(await out.save())
}
