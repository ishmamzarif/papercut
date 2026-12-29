// Serves dist/ as plain static files under /papercut/, the way GitHub Pages does.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../dist/', import.meta.url))
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.gif': 'image/gif', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json',
}
const port = Number(process.argv[2] ?? 4173)

createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  if (!path.startsWith('/papercut/')) return res.writeHead(path === '/papercut' ? 301 : 404, { Location: '/papercut/' }).end()
  const file = normalize(path.slice('/papercut/'.length) || 'index.html')
  if (file.startsWith('..')) return res.writeHead(404).end()
  try {
    const body = await readFile(join(ROOT, file))
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body)
  } catch { res.writeHead(404).end('not found') }
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/papercut/`))
