import { expect, fixture, test } from './helpers'

test('works offline after one visit', async ({ page, context, browserName }) => {
  test.skip(browserName === 'webkit', 'Playwright cannot take its WebKit build offline with a service worker; see the Safari checklist.')
  await page.goto('./')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await context.setOffline(true)
  await page.reload()
  await page.locator('.home-split input[type=file]').setInputFiles(fixture('linked.pdf'))
  await expect(page.locator('.page canvas').first()).toBeVisible()
  await page.goto('./#/compress')
  await page.locator('.page input[type=file]').setInputFiles(fixture('wasteful.pdf'))
  await page.getByRole('button', { name: 'Compress', exact: true }).click()
  await expect(page.getByText('checked', { exact: true })).toBeVisible()
})
