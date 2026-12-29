import type { NoteFile } from '../src/engine/types'
import { expect, fileName, openPdf, saved, selectText, test } from './helpers'

test('threads: comment, reply, reply to the reply, close, delete, undo', async ({ page }) => {
  await openPdf(page, 'text.pdf')
  await selectText(page, 'Virtual memory lets')
  await page.getByRole('toolbar', { name: 'Mark the selected text' }).getByRole('button', { name: 'Comment on text' }).click()
  await page.keyboard.type('What is demand paging?')
  const notes = page.locator('.note')
  await notes.nth(0).getByRole('button', { name: 'Add a reply' }).click()
  await page.keyboard.type('Loading pages when needed')
  await notes.nth(1).getByRole('button', { name: 'Add a reply' }).click()
  await page.keyboard.type('See chapter 9')
  await expect(notes).toHaveCount(3)
  await expect(page.locator('.replies .replies textarea')).toHaveValue('See chapter 9')
  await notes.nth(0).getByRole('button', { name: 'Hide replies' }).click()
  await expect(notes).toHaveCount(1)
  await notes.nth(0).getByRole('button', { name: 'Show replies' }).click()
  await notes.nth(0).getByRole('button', { name: 'Delete note' }).click()
  await expect(page.getByText('2 replies will go with it.')).toBeVisible()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(notes).toHaveCount(0)
  await page.getByRole('toolbar', { name: 'Annotation tools' }).getByRole('button', { name: 'Undo' }).click()
  await expect(notes).toHaveCount(3)
  await page.reload()
  await expect(notes).toHaveCount(3)
  await expect(page.locator('.replies .replies textarea')).toHaveValue('See chapter 9')
})

test('reply depth follows the setting', async ({ page }) => {
  await page.goto('./#/settings')
  await page.getByLabel('Levels of replies').selectOption('1')
  await openPdf(page, 'text.pdf')
  await selectText(page, 'Virtual memory lets')
  await page.getByRole('button', { name: 'Highlight in yellow' }).click()
  await page.locator('.note').first().getByRole('button', { name: 'Add a reply' }).click()
  await expect(page.locator('.note')).toHaveCount(2)
  await expect(page.locator('.note').nth(1).getByRole('button', { name: 'Add a reply' })).toHaveCount(0)
})

test('every drawing tool leaves its mark, which can move, change and go', async ({ page }) => {
  await openPdf(page, 'text.pdf')
  const area = (await page.locator('.page').first().boundingBox())!
  const tools = page.getByRole('toolbar', { name: 'Annotation tools' })
  const drag = async (x: number, y: number) => {
    await page.mouse.move(area.x + x, area.y + y); await page.mouse.down()
    await page.mouse.move(area.x + x + 60, area.y + y + 20, { steps: 5 }); await page.mouse.move(area.x + x + 110, area.y + y + 50, { steps: 5 })
    await page.mouse.up()
  }
  let y = 330
  for (const [tool, mark] of [['Draw', '.inks path'], ['Rectangle', '.inks rect[stroke-linejoin=miter]'], ['Circle', '.inks ellipse'], ['Arrow', '.inks path >> nth=1'], ['Text box', '.inks text']]) {
    await tools.getByRole('button', { name: tool, exact: true }).click()
    await drag(60, y)
    await expect(page.locator(mark)).toBeVisible()
    y += 62
  }
  await tools.getByRole('button', { name: 'Sticky note' }).click()
  await page.mouse.click(area.x + 400, area.y + 340)
  await page.keyboard.type('Pinned here')
  await expect(page.locator('.note')).toHaveCount(6)

  // Move the circle by dragging it, then undo.
  await page.locator('.note', { hasText: 'Circle' }).getByRole('button', { name: /^Circle/ }).click()
  await page.waitForTimeout(300)
  const circle = page.locator('.inks ellipse').first(), before = (await circle.boundingBox())!
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2); await page.mouse.down()
  await page.mouse.move(before.x + before.width / 2 + 90, before.y + before.height / 2 + 10, { steps: 6 }); await page.mouse.up()
  expect(Math.round((await circle.boundingBox())!.x - before.x)).toBeGreaterThan(80)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(async () => Math.round((await circle.boundingBox())!.x - before.x)).toBe(0)

  await page.locator('.note.chosen').getByRole('button', { name: 'Blue' }).click()
  await expect(circle).toHaveAttribute('stroke', '#5aa9f0')
  await page.locator('.viewer-scroll').focus()
  await page.keyboard.press('Delete')
  await expect(page.locator('.inks ellipse')).toHaveCount(0)
})

test('marking with a tool, filtering, and stepping between notes', async ({ page }) => {
  await openPdf(page, 'text.pdf')
  await page.keyboard.press('h')
  await selectText(page, 'Virtual memory lets')
  await expect(page.locator('.note')).toHaveCount(1)
  await page.keyboard.press('u')
  await selectText(page, 'system keeps only')
  await expect(page.locator('.note')).toHaveCount(2)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Filter notes' }).click()
  await page.locator('.filter').getByRole('button', { name: 'Underline' }).click()
  await expect(page.locator('.note')).toHaveCount(1)
  await page.locator('.filter').getByRole('button', { name: 'Show all' }).click()
  await page.getByRole('searchbox', { name: 'Search notes' }).fill('system')
  await expect(page.locator('.note')).toHaveCount(1)
  await page.getByRole('searchbox', { name: 'Search notes' }).fill('')
  await page.getByRole('button', { name: 'Next note' }).click()
  await expect(page.locator('.note.chosen')).toContainText('Highlight')
  await page.getByRole('button', { name: 'Next note' }).click()
  await expect(page.locator('.note.chosen')).toContainText('Underline')
})

test('exports notes, imports them again, and saves an annotated copy', async ({ page }) => {
  await openPdf(page, 'text.pdf')
  await selectText(page, 'Virtual memory lets')
  await page.getByRole('button', { name: 'Highlight in yellow' }).click()
  await page.locator('.note textarea').fill('Key idea')
  await page.locator('.note').first().getByRole('button', { name: 'Add a reply' }).click()
  await page.keyboard.type('Agreed')
  const more = async (name: string) => { await page.getByRole('button', { name: 'More' }).click(); await page.getByRole('button', { name }).click() }

  const file = await saved(page, () => more('Export notes file'))
  const json = JSON.parse(new TextDecoder().decode(file.bytes)) as NoteFile
  expect(file.name).toBe(fileName('text.notes.json'))
  expect(json.notes.map((n) => n.content).sort()).toEqual(['Agreed', 'Key idea'])
  const text = await saved(page, () => more('Export notes as text'))
  expect(new TextDecoder().decode(text.bytes)).toContain('Key idea\n  - Agreed')

  const copy = await saved(page, () => more('Save an annotated PDF'))
  expect(copy.name).toBe(fileName('text (annotated).pdf'))
  const raw = Buffer.from(copy.bytes).toString('latin1')
  expect(raw).toContain('/Subtype/Highlight'); expect(raw).toContain('/IRT')

  await page.locator('.note').first().getByRole('button', { name: 'Delete note' }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.locator('.note')).toHaveCount(0)
  await page.locator('.reader input[type=file]').setInputFiles({ name: 'n.json', mimeType: 'application/json', buffer: Buffer.from(file.bytes) })
  await expect(page.locator('.note')).toHaveCount(2)

  await page.getByRole('link', { name: 'Library' }).click()
  await expect(page.locator('.doc', { hasText: 'text (annotated).pdf' }).locator('.stamp')).toHaveText('Annotated')
  await page.getByRole('link', { name: 'Annotations' }).click()
  await page.getByRole('link', { name: /Key idea/ }).click()
  await expect(page.locator('.note.chosen')).toContainText('Highlight')
})

test('a broken notes file is refused and changes nothing', async ({ page }) => {
  await openPdf(page, 'text.pdf')
  await page.locator('.reader input[type=file]').setInputFiles({ name: 'n.json', mimeType: 'application/json', buffer: Buffer.from('{"notes":1}') })
  await expect(page.getByText(/not a Papercut notes file/)).toBeVisible()
  await expect(page.locator('.note')).toHaveCount(0)
})

test('a drag that outruns the screen keeps every point', async ({ page }) => {
  await openPdf(page, 'text.pdf')
  await page.evaluate(() => { Element.prototype.setPointerCapture = () => {} })
  const tools = page.getByRole('toolbar', { name: 'Annotation tools' })
  // All events in one go, so nothing is painted in between, as on a busy computer.
  const drag = (on: string, by: [number, number][]) => page.locator(on).first().evaluate((el, by) => {
    const box = el.getBoundingClientRect(), x = box.x + box.width / 2, y = box.y + box.height / 2
    const send = (type: string, dx: number, dy: number) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, button: 0, clientX: x + dx, clientY: y + dy }))
    send('pointerdown', 0, 0)
    for (const [dx, dy] of by) send('pointermove', dx, dy)
    send('pointerup', ...by.at(-1)!)
  }, by)
  await tools.getByRole('button', { name: 'Draw', exact: true }).click()
  await drag('.inks.active', [[30, 0], [30, 40], [0, 40], [0, 80]])
  await expect(page.locator('.inks path')).toHaveAttribute('d', /^M[^Q]*(Q[^QL]*){4}L/)
  await tools.getByRole('button', { name: 'Rectangle', exact: true }).click()
  await drag('.inks.active', [[40, 20], [80, 60]])
  const shape = page.locator('.inks rect[stroke-linejoin=miter]')
  await expect(shape).toHaveCount(1)
  await tools.getByRole('button', { name: 'Select', exact: true }).click()
  await page.locator('.note', { hasText: 'Rectangle' }).getByRole('button', { name: /^Rectangle/ }).click()
  await expect(page.locator('.inks .grab')).toBeVisible()
  await page.waitForTimeout(300)
  const before = (await shape.boundingBox())!
  await drag('.inks .grab', [[20, 0], [60, 0]])
  await expect.poll(async () => Math.round((await shape.boundingBox())!.x - before.x)).toBe(60)
  await drag('.inks .corner', [[10, 0], [50, 0]])
  await expect.poll(async () => Math.round((await shape.boundingBox())!.width - before.width)).toBe(50)
})
