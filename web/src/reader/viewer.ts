import 'pdfjs-dist/web/pdf_viewer.css'
import { AnnotationMode, type PageViewport } from 'pdfjs-dist'
import { EventBus, FindState, LinkTarget, PDFFindController, PDFLinkService, PDFViewer, ScrollMode } from 'pdfjs-dist/web/pdf_viewer.mjs'
import { Store } from '../lib/store'
import type { Pdf } from './pdf'

/** The part of a page that notes are drawn on. */
export interface Layer {
  page: number
  element: HTMLDivElement
  viewport: PageViewport
}

export interface FindStatus {
  state: 'idle' | 'searching' | 'found' | 'none'
  current: number
  total: number
}

export type Fit = 'page-width' | 'page-fit' | null

/** pdf.js's page view, which has no public type for what we use. */
interface PageView {
  id: number
  div: HTMLDivElement
  viewport: PageViewport
  renderingState: number
}

/** One open document on screen: pdf.js's viewer behind a small set of controls. */
export class DocumentView {
  readonly page: Store<number>
  readonly zoom = new Store<{ scale: number; fit: Fit }>({ scale: 1, fit: 'page-width' })
  readonly find = new Store<FindStatus>({ state: 'idle', current: 0, total: 0 })
  readonly layers = new Store<Layer[]>([])
  readonly ready = new Store(false)
  private readonly bus = new EventBus()
  private readonly links: PDFLinkService
  private readonly viewer: PDFViewer
  private readonly resize: ResizeObserver

  constructor(readonly container: HTMLDivElement, element: HTMLDivElement, readonly pdf: Pdf, startPage: number, scroll: 'continuous' | 'single') {
    this.page = new Store(startPage)
    this.links = new PDFLinkService({ eventBus: this.bus, externalLinkTarget: LinkTarget.BLANK, externalLinkRel: 'noopener noreferrer nofollow' })
    const findController = new PDFFindController({ eventBus: this.bus, linkService: this.links })
    // Without a scripting manager, JavaScript inside a PDF has nothing to run it.
    this.viewer = new PDFViewer({
      container, viewer: element, eventBus: this.bus, linkService: this.links, findController,
      annotationMode: AnnotationMode.ENABLE, annotationEditorMode: -1, removePageBorders: true, imageResourcesPath: new URL('pdfjs/images/', document.baseURI).href, enableAutoLinking: false,
    } as ConstructorParameters<typeof PDFViewer>[0])
    this.links.setViewer(this.viewer)

    this.bus.on('pagesinit', () => {
      this.setScroll(scroll)
      this.viewer.currentScaleValue = innerWidth < 860 ? 'page-width' : 'auto'
      if (startPage > 1) this.viewer.currentPageNumber = Math.min(startPage, pdf.numPages)
      this.ready.set(true)
    })
    this.bus.on('pagechanging', (e: { pageNumber: number }) => this.page.set(e.pageNumber))
    this.bus.on('scalechanging', (e: { scale: number; presetValue?: string }) => {
      const fit = e.presetValue === 'page-width' || e.presetValue === 'page-fit' ? e.presetValue : null
      this.zoom.set({ scale: e.scale, fit })
      this.collect()
    })
    this.bus.on('pagerender', () => this.collect())
    this.bus.on('pagerendered', () => this.collect())
    this.bus.on('updatefindmatchescount', (e: { matchesCount: { current: number; total: number } }) => this.find.set((f) => ({ ...f, ...e.matchesCount })))
    this.bus.on('updatefindcontrolstate', (e: { state: number; matchesCount: { current: number; total: number }; rawQuery: string | null }) => {
      const state = !e.rawQuery ? 'idle' : e.state === FindState.PENDING ? 'searching' : e.state === FindState.NOT_FOUND ? 'none' : 'found'
      this.find.set({ state, ...e.matchesCount })
    })
    this.viewer.setDocument(pdf)
    this.links.setDocument(pdf, null)

    let width = container.clientWidth
    this.resize = new ResizeObserver(() => {
      if (container.clientWidth === width || !this.ready.get()) return
      width = container.clientWidth
      const value = this.viewer.currentScaleValue
      if (value === 'auto' || value === 'page-width' || value === 'page-fit') this.viewer.currentScaleValue = value
    })
    this.resize.observe(container)
  }

  /** Puts a note layer on every page that is drawn. pdf.js clears a page's contents when it redraws. */
  private collect() {
    const next: Layer[] = []
    for (let i = 0; i < this.pdf.numPages; i++) {
      const view = this.viewer.getPageView(i) as PageView | undefined
      if (!view || view.renderingState === 0) continue
      let element = this.elements.get(i)
      if (!element) {
        element = document.createElement('div')
        element.className = 'note-layer'
        this.elements.set(i, element)
      }
      if (element.parentElement !== view.div) view.div.append(element)
      next.push({ page: i, element, viewport: view.viewport })
    }
    this.layers.set(next)
  }
  private elements = new Map<number, HTMLDivElement>()

  goTo(page: number) {
    if (this.ready.get()) this.viewer.currentPageNumber = Math.min(Math.max(1, Math.round(page)), this.pdf.numPages)
  }

  next = () => this.viewer.nextPage()
  previous = () => this.viewer.previousPage()

  /** Scrolls so a point, in PDF units, sits in the upper part of the window. */
  showPoint(page: number, x: number, y: number) {
    const view = this.viewer.getPageView(page) as PageView | undefined
    if (!view) return
    const [left, top] = view.viewport.convertToViewportPoint(x, y)
    if (this.viewer.scrollMode === ScrollMode.PAGE) this.goTo(page + 1)
    requestAnimationFrame(() => {
      const box = view.div.getBoundingClientRect(), frame = this.container.getBoundingClientRect()
      this.container.scrollBy({ top: box.top - frame.top + top - frame.height * 0.3, left: Math.min(0, box.left - frame.left + left - 40) })
    })
  }

  goToDest = (dest: unknown) => void this.links.goToDestination(dest as string | unknown[])

  zoomIn = () => this.viewer.increaseScale()
  zoomOut = () => this.viewer.decreaseScale()
  setZoom(value: number | 'page-width' | 'page-fit') { this.viewer.currentScaleValue = String(value) }

  setScroll(mode: 'continuous' | 'single') {
    const wanted = mode === 'single' ? ScrollMode.PAGE : ScrollMode.VERTICAL
    if (this.viewer.scrollMode !== wanted) this.viewer.scrollMode = wanted
  }

  search(query: string, { again = false, back = false, caseSensitive = false, entireWord = false } = {}) {
    this.bus.dispatch('find', {
      source: this, type: again ? 'again' : '', query, caseSensitive, entireWord, highlightAll: true, findPrevious: back, matchDiacritics: false,
    })
  }

  endSearch() {
    this.bus.dispatch('findbarclose', { source: this })
    this.find.set({ state: 'idle', current: 0, total: 0 })
  }

  layerAt(target: EventTarget | null): Layer | undefined {
    const div = (target as Element | null)?.closest?.('.page')
    return div ? this.layers.get().find((l) => l.element.parentElement === div) : undefined
  }

  destroy() {
    this.resize.disconnect()
    this.viewer.setDocument(null as unknown as Pdf)
    this.links.setDocument(null)
    this.layers.set([])
  }
}
