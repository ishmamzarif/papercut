// Draws the PNG icons from public/icon.svg.
import { readFileSync, writeFileSync } from 'node:fs'
import { createCanvas, loadImage } from '@napi-rs/canvas'

const at = (f) => new URL(`../public/${f}`, import.meta.url)
for (const size of [192, 512, 1024]) {
  const canvas = createCanvas(size, size)
  const svg = readFileSync(at('icon.svg'), 'utf8').replace('<svg ', `<svg width="${size}" height="${size}" `)
  canvas.getContext('2d').drawImage(await loadImage(Buffer.from(svg)), 0, 0, size, size)
  writeFileSync(size === 1024 ? new URL('../../mac/icon.png', import.meta.url) : at(`icon-${size}.png`), canvas.toBuffer('image/png'))
}
