import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

const asset = (dir: string) => new URL(`pdfjs/${dir}/`, document.baseURI).href

export type Pdf = pdfjs.PDFDocumentProxy
export type PdfPage = pdfjs.PDFPageProxy

/** Opens a PDF for reading. pdf.js takes over the array it is given, so it gets a copy. */
export async function openPdf(bytes: Uint8Array, password?: string): Promise<Pdf> {
  try {
    return await pdfjs.getDocument({
      data: new Uint8Array(bytes), password, cMapUrl: asset('cmaps'), standardFontDataUrl: asset('standard_fonts'),
      wasmUrl: asset('wasm'), iccUrl: asset('iccs'), isEvalSupported: false, enableXfa: false,
    } as Parameters<typeof pdfjs.getDocument>[0]).promise
  } catch (e) {
    const name = (e as Error).name
    if (name === 'PasswordException') throw new NeedsPassword(password !== undefined)
    if (name === 'InvalidPDFException') throw new Error('This PDF is damaged and could not be opened.')
    throw e
  }
}

export class NeedsPassword extends Error {
  constructor(readonly wrong: boolean) { super(wrong ? 'That password did not work.' : 'This PDF needs a password.') }
}

/** Counts pages, which also proves the file opens. A file with a password counts as 0. */
export async function countPages(bytes: Uint8Array): Promise<number> {
  try {
    const pdf = await openPdf(bytes)
    const n = pdf.numPages
    await pdf.loadingTask.destroy()
    return n
  } catch (e) {
    if (e instanceof NeedsPassword) return 0
    throw e
  }
}

/** Draws a page `width` CSS pixels wide. */
export async function drawPage(page: PdfPage, canvas: HTMLCanvasElement, width: number, rotate = 0, sharp = Math.min(devicePixelRatio || 1, 2)) {
  const turn = (page.rotate + rotate) % 360
  const base = page.getViewport({ scale: 1, rotation: turn })
  const viewport = page.getViewport({ scale: (width / base.width) * sharp, rotation: turn })
  canvas.width = Math.max(1, Math.round(viewport.width))
  canvas.height = Math.max(1, Math.round(viewport.height))
  const task = page.render({ canvas, viewport } as Parameters<PdfPage['render']>[0])
  await task.promise
}
