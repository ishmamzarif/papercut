import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test as base, expect, type Download, type Page } from '@playwright/test'

export const fixture = (name: string) => resolve(import.meta.dirname, '../../fixtures', name)

/** Every test also fails on a page error, or if the app talks to anything but its own address. */
export const test = base.extend<{ watch: void }>({
  watch: [async ({ page, context }, use) => {
    const wrong: string[] = []
    page.on('pageerror', (e) => wrong.push(`error: ${e.message}`))
    // pdf.js logs these when a document is closed while it is still fetching a page; nothing is lost.
    // The last one is only excused after a fetch that was cut off that way.
    const cutOff = /^Unable to get page (\d+ to initialize viewer|for page view) Error: Transport destroyed/
    let closed = false
    page.on('console', (m) => {
      if (m.type() !== 'error') return
      if (cutOff.test(m.text())) closed = true
      else if (!(closed && m.text() === 'renderView: Error: pdfPage is not loaded')) wrong.push(`console: ${m.text()}`)
    })
    context.on('request', (r) => { if (!/^(http:\/\/127\.0\.0\.1:4174\/|blob:|data:)/.test(r.url())) wrong.push(`outside request: ${r.url()}`) })
    await use()
    expect(wrong).toEqual([])
  }, { auto: true }],
})
export { expect }

export async function openPdf(page: Page, name: string) {
  await page.goto('./')
  await page.locator('.home-split input[type=file]').setInputFiles(fixture(name))
  await expect(page.locator('.page canvas').first()).toBeVisible()
  await expect(page.locator('.page .textLayer span').first()).toBeAttached()
}

/** Drags across the text of a line, as a person would. */
export async function selectText(page: Page, words: string, pageNumber = 1) {
  const line = page.locator(`.page[data-page-number="${pageNumber}"] .textLayer span`, { hasText: words }).first()
  await line.scrollIntoViewIfNeeded()
  const box = (await line.boundingBox())!
  await page.mouse.move(box.x + 1, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 })
  await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 4 })
  await page.mouse.up()
}

export const bytesOf = async (d: Download) => new Uint8Array(readFileSync((await d.path())!))

export async function saved(page: Page, click: () => Promise<unknown>) {
  const [download] = await Promise.all([page.waitForEvent('download'), click()])
  return { name: download.suggestedFilename(), bytes: await bytesOf(download) }
}

/** The name a saved file should have. Playwright's WebKit on Linux reports spaces as underscores; the app asks for spaces everywhere. */
export const fileName = (name: string) => (process.platform === 'linux' && test.info().project.name === 'webkit' ? name.replaceAll(' ', '_') : name)
