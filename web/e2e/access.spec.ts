import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { expect, fixture, openPdf, selectText, test } from './helpers'

// Automated accessibility rules (names, roles, contrast, structure) on every page, in both themes.
const PAGES = ['', 'drive', 'library', 'annotations', 'compress', 'merge', 'extract', 'settings']

async function problems(page: Page, where: string) {
  const found = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
  return found.violations.map((v) => `${where}: ${v.id}: ${v.nodes.map((n) => `${n.target.join(' ')} (${n.any.map((a) => a.message).join('; ')})`).slice(0, 4).join(' | ')}`)
}

for (const theme of ['dark', 'light'] as const) {
  test(`every page passes the accessibility rules, ${theme}`, async ({ page }) => {
    await openPdf(page, 'text.pdf')
    await selectText(page, 'Virtual memory lets')
    await page.getByRole('button', { name: 'Highlight in yellow' }).click()
    await page.locator('.note textarea').fill('Look this up')
    await page.goto('./#/settings')
    await page.getByLabel(theme === 'dark' ? 'Dark' : 'Paper', { exact: true }).check()
    const all: string[] = []
    for (const route of PAGES) {
      await page.goto(`./#/${route}`)
      await page.locator('.page h1').first().waitFor()
      all.push(...await problems(page, route || 'home'))
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${theme}-${route || 'home'}.png` })
    }
    await page.goto('./#/library')
    await page.getByRole('link', { name: /text\.pdf/ }).click()
    await page.locator('.note textarea').waitFor()
    all.push(...await problems(page, 'reader'))
    await page.goto('./#/compress')
    await page.locator('.page input[type=file]').setInputFiles(fixture('wasteful.pdf'))
    await page.getByRole('button', { name: 'Compress', exact: true }).click()
    await page.locator('.stamp.big').first().waitFor()
    all.push(...await problems(page, 'compress result'))
    await page.setViewportSize({ width: 390, height: 844 })
    all.push(...await problems(page, 'compress result, phone'))
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${theme}-phone.png` })
    expect(all).toEqual([])
  })
}
