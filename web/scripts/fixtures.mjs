// Generates every test PDF in ../fixtures. Deterministic apart from qpdf's file ids.
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'
import path from 'node:path'
import fontkit from '@pdf-lib/fontkit'
import { PNG } from 'pngjs'
import {
  PDFDocument, StandardFonts, rgb, degrees, PDFName, PDFString, PDFHexString, PDFNumber, PDFArray,
} from '@cantoo/pdf-lib'

const here = path.dirname(fileURLToPath(import.meta.url))
const out = path.resolve(here, '../../fixtures')
mkdirSync(out, { recursive: true })
const file = (n) => path.join(out, n)
const DAY = new Date('2026-01-02T03:04:05Z')
const LOREM = `Virtual memory lets a process use an address space larger than physical memory. The operating
system keeps only the pages in use resident and brings the others in on demand. When no frame is free,
a page replacement algorithm such as clock or least recently used picks a victim to evict.`

async function doc(title) {
  const d = await PDFDocument.create()
  d.setTitle(title); d.setAuthor('Papercut fixtures'); d.setCreationDate(DAY); d.setModificationDate(DAY)
  d.setProducer('Papercut fixtures'); d.setCreator('fixtures.mjs')
  return d
}
const save = async (d, name, opts = {}) => writeFileSync(file(name), await d.save({ useObjectStreams: false, ...opts }))

function para(page, font, text, y = 700, size = 12) {
  page.drawText(text, { x: 56, y, size, font, lineHeight: size * 1.5, maxWidth: 480 })
}

/** Adds a nested outline. items: [{title, page, y, children}] */
function outline(d, items) {
  const ctx = d.context, pages = d.getPages()
  const rootRef = ctx.nextRef()
  const build = (list, parent) => {
    const refs = list.map(() => ctx.nextRef())
    list.forEach((it, i) => {
      const kids = it.children?.length ? build(it.children, refs[i]) : null
      const o = { Title: PDFHexString.fromText(it.title), Parent: parent }
      if (it.name) o.Dest = PDFString.of(it.name)
      else o.Dest = ctx.obj([pages[it.page].ref, PDFName.of('XYZ'), null, it.y ?? 792, null])
      if (i > 0) o.Prev = refs[i - 1]
      if (i < refs.length - 1) o.Next = refs[i + 1]
      if (kids) { o.First = kids[0]; o.Last = kids.at(-1); o.Count = kids.length }
      ctx.assign(refs[i], ctx.obj(o))
    })
    return refs
  }
  const refs = build(items, rootRef)
  ctx.assign(rootRef, ctx.obj({ Type: 'Outlines', First: refs[0], Last: refs.at(-1), Count: refs.length }))
  d.catalog.set(PDFName.of('Outlines'), rootRef)
}
function addAnnot(d, page, dict) {
  const ref = d.context.register(d.context.obj({ Type: 'Annot', P: page.ref, ...dict }))
  page.node.addAnnot(ref)
  return ref
}

async function text() {
  const d = await doc('Text sample'); const f = await d.embedFont(StandardFonts.TimesRoman)
  for (let i = 1; i <= 3; i++) {
    const p = d.addPage([612, 792])
    p.drawText(`Chapter ${i}`, { x: 56, y: 736, size: 22, font: f })
    para(p, f, `${LOREM}\n\nThis is page ${i} of three.`)
  }
  await save(d, 'text.pdf')
}

async function big() {
  const d = await doc('A 500-page book'); const f = await d.embedFont(StandardFonts.Helvetica)
  for (let i = 1; i <= 500; i++) {
    const p = d.addPage([432, 648])
    p.drawText(`Page ${i}`, { x: 40, y: 600, size: 16, font: f })
    p.drawText(`${LOREM}\n\nmarker-${i}${i === 321 ? ' needle in the haystack' : ''}`, { x: 40, y: 560, size: 10, font: f, lineHeight: 15, maxWidth: 350 })
  }
  outline(d, Array.from({ length: 25 }, (_, c) => ({
    title: `Chapter ${c + 1}`, page: c * 20,
    children: [{ title: `Section ${c + 1}.1`, page: c * 20 + 5 }, { title: `Section ${c + 1}.2`, page: c * 20 + 12 }],
  })))
  await save(d, 'big.pdf')
}

function picture(w, h) {
  const png = new PNG({ width: w, height: h })
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4
    png.data[i] = (x * 255) / w; png.data[i + 1] = (y * 255) / h
    png.data[i + 2] = (Math.sin(x / 9) * Math.cos(y / 7) + 1) * 127; png.data[i + 3] = 255
  }
  return PNG.sync.write(png)
}

async function images() {
  const pngBytes = picture(320, 240)
  const jpg = file('assets/photo.jpg')
  if (!existsSync(jpg)) {
    mkdirSync(file('assets'), { recursive: true })
    writeFileSync(file('assets/photo.png'), pngBytes)
    execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '80', file('assets/photo.png'), '--out', jpg], { stdio: 'ignore' })
  }
  const d = await doc('Images')
  const a = await d.embedPng(pngBytes), b = await d.embedJpg(readFileSync(jpg))
  const p = d.addPage([612, 792])
  p.drawImage(a, { x: 56, y: 480, width: 320, height: 240 })
  p.drawImage(b, { x: 56, y: 200, width: 320, height: 240 })
  await save(d, 'images.pdf')
}

async function vectors() {
  const d = await doc('Vectors'); const p = d.addPage([400, 400])
  for (let i = 0; i < 40; i++) p.drawCircle({ x: 200, y: 200, size: 190 - i * 4.5, borderWidth: 1, borderColor: rgb(i / 40, 0.2, 1 - i / 40) })
  p.drawSvgPath('M 0 0 C 40 80 120 -40 180 60 L 180 0 Z', { x: 100, y: 240, color: rgb(0.85, 0.1, 0.2), opacity: 0.5 })
  await save(d, 'vectors.pdf')
}

async function fonts() {
  const d = await doc('Embedded font'); d.registerFontkit(fontkit)
  const ttf = readFileSync(path.resolve(here, '../node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf'))
  const f = await d.embedFont(ttf, { subset: false })
  const p = d.addPage([612, 792])
  para(p, f, `${LOREM}\n\nEmbedded Liberation Sans: fi fl 0O 1lI {}[]`)
  await save(d, 'fonts.pdf')
}

async function linked() {
  const d = await doc('Links, bookmarks and annotations'); const f = await d.embedFont(StandardFonts.Helvetica)
  const pages = []
  for (let i = 1; i <= 6; i++) { const p = d.addPage([500, 700]); para(p, f, `Linked page ${i}\n${LOREM}`, 640); pages.push(p) }
  const ctx = d.context
  // Named destinations, both kinds.
  const dest = (i) => ctx.obj([pages[i].ref, PDFName.of('XYZ'), null, 700, null])
  const names = ctx.obj({ Names: [PDFString.of('chap-five'), dest(4), PDFString.of('chap-two'), dest(1)] })
  d.catalog.set(PDFName.of('Names'), ctx.obj({ Dests: ctx.register(names) }))
  d.catalog.set(PDFName.of('Dests'), ctx.obj({ oldstyle: dest(2) }))
  const box = (y) => [56, y, 200, y + 16]
  addAnnot(d, pages[0], { Subtype: 'Link', Rect: box(400), Border: [0, 0, 1], Dest: dest(2) })
  addAnnot(d, pages[0], { Subtype: 'Link', Rect: box(370), Border: [0, 0, 1], Dest: PDFString.of('chap-five') })
  addAnnot(d, pages[0], { Subtype: 'Link', Rect: box(340), Border: [0, 0, 1], A: { S: 'GoTo', D: PDFString.of('chap-two') } })
  addAnnot(d, pages[0], { Subtype: 'Link', Rect: box(310), Border: [0, 0, 1], A: { S: 'URI', URI: PDFString.of('https://example.com/(paper)') } })
  addAnnot(d, pages[1], { Subtype: 'Link', Rect: box(400), Border: [0, 0, 1], Dest: PDFName.of('oldstyle') })
  const hl = addAnnot(d, pages[1], { Subtype: 'Highlight', Rect: [56, 600, 300, 640], QuadPoints: [56, 640, 300, 640, 56, 600, 300, 600], C: [1, 0.9, 0.2], Contents: PDFString.of('important (really)\\ yes'), T: PDFString.of('student') })
  addAnnot(d, pages[1], { Subtype: 'Text', Rect: [300, 640, 320, 660], Contents: PDFHexString.fromText('réponse ✓'), IRT: hl })
  outline(d, [
    { title: 'Introduction', page: 0, children: [{ title: 'Motivation — détails', page: 1 }] },
    { title: 'Middle', page: 2, children: [{ title: 'Deep', page: 3, children: [{ title: 'Deeper', name: 'chap-five' }] }] },
    { title: 'End', page: 5 },
  ])
  await save(d, 'linked.pdf')
}

async function mixed() {
  const d = await doc('Mixed sizes'); const f = await d.embedFont(StandardFonts.Helvetica)
  for (const [w, h, r] of [[612, 792, 0], [842, 595, 0], [300, 300, 90], [595, 842, 270]]) {
    const p = d.addPage([w, h]); p.setRotation(degrees(r)); p.drawText(`${w} x ${h} @ ${r}`, { x: 40, y: h / 2, size: 18, font: f })
  }
  await save(d, 'mixed.pdf')
}

async function form() {
  const d = await doc('Form'); const p = d.addPage([400, 300]); const p2 = d.addPage([400, 300])
  const fm = d.getForm()
  const t = fm.createTextField('student.name'); t.setText('Ada'); t.addToPage(p, { x: 40, y: 200, width: 200, height: 24 })
  const c = fm.createCheckBox('student.enrolled'); c.check(); c.addToPage(p2, { x: 40, y: 200, width: 20, height: 20 })
  await save(d, 'form.pdf')
}

async function layers() {
  const d = await doc('Layers'); const p = d.addPage([300, 200]); const ctx = d.context
  const on = ctx.register(ctx.obj({ Type: 'OCG', Name: PDFString.of('Shown') }))
  const off = ctx.register(ctx.obj({ Type: 'OCG', Name: PDFString.of('Hidden') }))
  d.catalog.set(PDFName.of('OCProperties'), ctx.obj({ OCGs: [on, off], D: { ON: [on], OFF: [off], Order: [on, off] } }))
  const s = ctx.stream('/OC /A BDC 0 0.4 1 rg 20 40 100 100 re f EMC /OC /B BDC 1 0 0 rg 160 40 100 100 re f EMC')
  p.node.set(PDFName.of('Contents'), ctx.register(s))
  p.node.set(PDFName.of('Resources'), ctx.obj({ Properties: { A: on, B: off } }))
  await save(d, 'layers.pdf')
}

/** Hand-written, uncompressed, with every kind of waste the optimizer should find. */
function wasteful() {
  const body = Array.from({ length: 60 }, (_, i) => `BT /F1 11 Tf 50 ${760 - i * 12} Td (Line ${i} of a deliberately uncompressed page) Tj ET`).join('\n')
  const logo = Buffer.alloc(64 * 64 * 3, 0); for (let i = 0; i < logo.length; i++) logo[i] = (i * 7) % 251
  const xmp = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Secret title</dc:title></rdf:Description></rdf:RDF></x:xmpmeta>${' '.repeat(1500)}<?xpacket end="w"?>`
  const thumb = Buffer.alloc(32 * 40 * 3, 200)
  const st = (dict, data) => [`<< ${dict} /Length ${data.length} >>\nstream\n`, data, '\nendstream']
  const objs = {
    1: ['<< /Type /Catalog /Pages 2 0 R /Metadata 9 0 R /PieceInfo << /Illustrator << /LastModified (D:20250101) /Private 14 0 R >> >> >>'],
    2: ['<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> /XObject << /A 7 0 R /B 8 0 R >> >> >>'],
    3: ['<< /Type /Page /Parent 2 0 R /Contents 6 0 R /Thumb 10 0 R >>'],
    4: ['<< /Type /Page /Parent 2 0 R /Contents 13 0 R >>'],
    5: ['<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>'],
    6: st('', Buffer.from(body + '\nq 100 0 0 100 400 40 cm /A Do Q')),
    7: st('/Type /XObject /Subtype /Image /Width 64 /Height 64 /BitsPerComponent 8 /ColorSpace /DeviceRGB', logo),
    8: st('/Type /XObject /Subtype /Image /Width 64 /Height 64 /BitsPerComponent 8 /ColorSpace /DeviceRGB', logo),
    9: st('/Type /Metadata /Subtype /XML', Buffer.from(xmp)),
    10: st('/Width 32 /Height 40 /BitsPerComponent 8 /ColorSpace /DeviceRGB', thumb),
    11: st('/Type /XObject /Subtype /Image /Width 16 /Height 16 /BitsPerComponent 8 /ColorSpace /DeviceGray', Buffer.alloc(256, 9)),
    12: ['<< /Leftover (nobody points here) /Count 3 >>'],
    13: st('/Filter /FlateDecode', deflateSync(Buffer.from(body + '\nq 100 0 0 100 400 40 cm /B Do Q'), { level: 1 })),
    14: st('', Buffer.from('private editor state '.repeat(40))),
    15: ['<< /Title (Wasteful \\(sample\\)) /Author (A. Student) /Creator (LaTeX) /Producer (hand) /CreationDate (D:20250102030405Z) >>'],
  }
  const parts = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')]; let at = parts[0].length; const offs = {}
  const push = (b) => { const x = Buffer.isBuffer(b) ? b : Buffer.from(b, 'latin1'); parts.push(x); at += x.length }
  for (const [n, o] of Object.entries(objs)) { offs[n] = at; push(`${n} 0 obj\n`); o.forEach(push); push('\nendobj\n') }
  const start = at, size = 16
  push(`xref\n0 ${size}\n0000000000 65535 f \n`)
  for (let n = 1; n < size; n++) push(`${String(offs[n]).padStart(10, '0')} 00000 n \n`)
  push(`trailer\n<< /Size ${size} /Root 1 0 R /Info 15 0 R /ID [<00112233445566778899aabbccddeeff> <00112233445566778899aabbccddeeff>] >>\nstartxref\n${start}\n%%EOF\n`)
  const first = Buffer.concat(parts)
  writeFileSync(file('wasteful.pdf'), first)
  // The same file saved again incrementally: object 5 replaced, so its first version is dead weight.
  const o5 = first.length
  const upd = `5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`
  const x2 = o5 + upd.length
  writeFileSync(file('updated.pdf'), Buffer.concat([first, Buffer.from(
    `${upd}xref\n5 1\n${String(o5).padStart(10, '0')} 00000 n \ntrailer\n<< /Size ${size} /Root 1 0 R /Info 15 0 R /Prev ${start} >>\nstartxref\n${x2}\n%%EOF\n`)]))
  writeFileSync(file('damaged.pdf'), first.subarray(0, Math.floor(first.length * 0.6)))
}

/** A signature field with a plausible ByteRange; not cryptographically valid. */
async function signed() {
  const d = await doc('Signed'); const p = d.addPage([300, 200]); const ctx = d.context
  const sig = ctx.register(ctx.obj({ Type: 'Sig', Filter: 'Adobe.PPKLite', SubFilter: 'adbe.pkcs7.detached', ByteRange: [0, 10, 20, 30], Contents: PDFHexString.of('00'.repeat(64)) }))
  const w = addAnnot(d, p, { Subtype: 'Widget', FT: 'Sig', T: PDFString.of('sig1'), V: sig, Rect: [20, 20, 120, 60] })
  d.catalog.set(PDFName.of('AcroForm'), ctx.obj({ Fields: [w], SigFlags: 3 }))
  await save(d, 'signed.pdf')
}

await Promise.all([text(), big(), images(), vectors(), fonts(), linked(), mixed(), form(), layers(), signed()])
wasteful()
writeFileSync(file('not-a-pdf.pdf'), '<html>Sign in to continue</html>')
const qpdf = (...a) => execFileSync('qpdf', a, { stdio: 'inherit' })
qpdf('--encrypt', '--user-password=secret', '--owner-password=owner', '--bits=256', '--', file('text.pdf'), file('encrypted.pdf'))
qpdf('--deterministic-id', '--object-streams=generate', '--recompress-flate', '--compression-level=9', file('text.pdf'), file('tight.pdf'))
qpdf('--deterministic-id', '--linearize', file('linked.pdf'), file('linearized.pdf'))
console.log('fixtures written to', out)
