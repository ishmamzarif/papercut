import { expect, fixture, openPdf, selectText, test } from './helpers'

test('converts Drive links and explains the ones it cannot', async ({ page }) => {
  await page.goto('./#/drive')
  const input = page.getByLabel('Paste the link of a file')
  await input.fill('https://drive.google.com/file/d/1CpDXumk72wgL_ol__aj9gMNdoT0FqS79/view?usp=sharing')
  const direct = 'https://drive.google.com/uc?print=false&id=1CpDXumk72wgL_ol__aj9gMNdoT0FqS79'
  await expect(page.getByTestId('direct-link')).toHaveText(direct)
  await expect(page.getByRole('link', { name: 'Open in a new tab' })).toHaveAttribute('href', direct)
  await expect(page.getByText('Copy the link of the file, not the folder: Share → Get link.')).toBeVisible()
  await input.fill('https://drive.google.com/drive/folders/1CpDXumk72wgL_ol__aj9gMNdoT0FqS79')
  await expect(page.getByText('This is a folder link.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open the folder' })).toBeVisible()
  await input.fill('https://example.com/file/d/1CpDXumk72wgL_ol__aj9gMNdoT0FqS79')
  await expect(page.getByText('This is not a Google Drive link.')).toBeVisible()
})

test('moves through a 500-page book', async ({ page }) => {
  await openPdf(page, 'big.pdf')
  const number = page.getByLabel('Page number')
  await number.fill('321'); await number.press('Enter')
  await expect(page.locator('.page[data-page-number="321"] .textLayer')).toContainText('marker-321')
  await page.getByRole('button', { name: 'Next page' }).click()
  await expect(number).toHaveValue('322')
  await page.keyboard.press('ArrowLeft')
  await expect(number).toHaveValue('321')
  // Only pages near the window are drawn.
  expect(await page.locator('.page canvas').count()).toBeLessThan(20)
  await page.getByRole('button', { name: 'Pages and contents' }).click()
  await expect(page.locator('.thumbs li')).toHaveCount(500)
  await expect(page.locator('.thumbs [aria-current=page] canvas')).toBeVisible()
  await page.getByRole('tab', { name: 'Contents' }).click()
  await page.locator('.outline-row > button:last-child').nth(2).click()
  await expect(number).not.toHaveValue('321')
})

test('searches the whole document', async ({ page }) => {
  await openPdf(page, 'big.pdf')
  await page.keyboard.press('ControlOrMeta+f')
  await page.getByRole('searchbox', { name: 'Search in this document' }).fill('needle in the haystack')
  await expect(page.getByTestId('find-status')).toHaveText('1 of 1', { timeout: 20_000 })
  await expect(page.getByLabel('Page number')).toHaveValue('321')
  await expect(page.locator('.textLayer .highlight.selected')).toBeVisible()
  await page.getByRole('searchbox', { name: 'Search in this document' }).fill('no such words')
  await expect(page.getByTestId('find-status')).toHaveText('not found', { timeout: 20_000 })
})

test('zooms, fits and shows single pages', async ({ page }) => {
  await openPdf(page, 'text.pdf')
  const width = async () => (await page.locator('.page').first().boundingBox())!.width
  const start = await width()
  await page.getByRole('button', { name: 'Zoom in' }).click()
  await expect.poll(width).toBeGreaterThan(start)
  await page.getByLabel('Zoom', { exact: true }).selectOption('page-width')
  const room = (await page.locator('.viewer-scroll').boundingBox())!.width
  await expect.poll(width).toBeGreaterThan(room * 0.9)
  await page.getByLabel('Zoom', { exact: true }).selectOption('page-fit')
  await expect.poll(async () => (await page.locator('.page').first().boundingBox())!.height).toBeLessThan(860)
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('button', { name: 'Show one page at a time' }).click()
  await expect(page.locator('.page:visible')).toHaveCount(1)
})

test('remembers the page and the notes after a reload', async ({ page }) => {
  await openPdf(page, 'text.pdf')
  await selectText(page, 'Virtual memory lets')
  await page.getByRole('button', { name: 'Highlight in yellow' }).click()
  await expect(page.locator('.marks polygon')).toHaveCount(1)
  await page.getByLabel('Page number').fill('3'); await page.keyboard.press('Enter')
  await page.waitForTimeout(900)
  await page.reload()
  await expect(page.getByLabel('Page number')).toHaveValue('3')
  await expect(page.locator('.note')).toHaveCount(1)
  await expect(page.locator('.quote')).toContainText('Virtual memory')
  await page.locator('.quote').click()
  await expect(page.getByLabel('Page number')).toHaveValue('1')
  await expect(page.locator('.marks polygon').first()).toBeVisible()
})

test('a highlight sits exactly on its text, at any zoom', async ({ page }) => {
  await openPdf(page, 'text.pdf')
  await selectText(page, 'Virtual memory lets')
  await page.getByRole('button', { name: 'Highlight in green' }).click()
  for (const zoom of ['1', '2']) {
    await page.getByLabel('Zoom', { exact: true }).selectOption(zoom)
    await page.waitForTimeout(700)
    const mark = (await page.locator('.marks polygon').first().boundingBox())!
    const line = await page.locator('.textLayer span', { hasText: 'Virtual memory lets' }).first().evaluate((span) => {
      const range = document.createRange()
      range.selectNodeContents(span)
      const { x, y, width, height } = range.getBoundingClientRect()
      return { x, y, width, height }
    })
    for (const side of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(mark[side] - line[side]), side).toBeLessThan(2)
  }
})

test('opens a file with a password without keeping the password', async ({ page }) => {
  await page.goto('./')
  await page.locator('.home-split input[type=file]').setInputFiles(fixture('encrypted.pdf'))
  await page.getByLabel('Password').fill('wrong'); await page.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(page.getByText('That password did not work.')).toBeVisible()
  await page.getByLabel('Password').fill('secret'); await page.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(page.locator('.page canvas').first()).toBeVisible()
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('secret')
})

test('shows the comments a PDF already has', async ({ page }) => {
  await openPdf(page, 'linked.pdf')
  const icon = page.locator('.annotationLayer .textAnnotation img').first()
  await icon.scrollIntoViewIfNeeded()
  await expect.poll(() => icon.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0)
})

test('refuses files that are not PDFs or are damaged', async ({ page }) => {
  await page.goto('./')
  const input = page.locator('.home-split input[type=file]')
  await input.setInputFiles(fixture('not-a-pdf.pdf'))
  await expect(page.getByText('not-a-pdf.pdf is not a PDF.')).toBeVisible()
  await expect(page).toHaveURL(/papercut\/(#\/)?$/)
})

test('works on a phone-sized screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await openPdf(page, 'text.pdf')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.goto('./#/')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.getByRole('button', { name: 'Menu' }).click()
  await page.getByRole('link', { name: 'Compress' }).click()
  await expect(page.getByRole('heading', { name: 'Compress', exact: true })).toBeVisible()
})
