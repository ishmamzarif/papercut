import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

const PDFJS = resolve(import.meta.dirname, 'node_modules/pdfjs-dist')

/** Fonts, character maps and image decoders pdf.js loads on demand, minus its script sandbox. */
function pdfjsAssets(): Plugin {
  const files = ['cmaps', 'standard_fonts', 'wasm', 'iccs'].flatMap((dir) =>
    readdirSync(join(PDFJS, dir)).filter((f) => !/quickjs/i.test(f)).map((f) => `${dir}/${f}`))
    // The icons for comments and attachments that are already in a PDF.
    .concat(readdirSync(join(PDFJS, 'web/images')).filter((f) => f.startsWith('annotation-')).map((f) => `images/${f}`))
  const read = (name: string) => readFileSync(join(PDFJS, name.startsWith('images/') ? `web/${name}` : name))
  return {
    name: 'papercut-pdfjs-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = decodeURIComponent((req.url ?? '').split('?')[0]).replace(/^\/pdfjs\//, '')
        if (!files.includes(name)) return next()
        if (name.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm')
        if (name.endsWith('.js')) res.setHeader('Content-Type', 'text/javascript')
        if (name.endsWith('.svg')) res.setHeader('Content-Type', 'image/svg+xml')
        res.end(read(name))
      })
    },
    generateBundle() {
      for (const f of files) this.emitFile({ type: 'asset', fileName: `pdfjs/${f}`, source: read(f) })
    },
  }
}

/** The page may only talk to its own address, so no document can leave even by mistake. */
const POLICY = [
  "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "worker-src 'self' blob:", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:", "font-src 'self' blob: data:", "connect-src 'self' blob: data:", "manifest-src 'self'",
  "base-uri 'none'", "form-action 'none'",
].join('; ')

/** Lists every built file in the service worker, so the whole app works offline after one visit. */
function offline(): Plugin {
  return {
    name: 'papercut-offline',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: POLICY }, injectTo: 'head-prepend' }],
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const hash = createHash('sha256')
        const files: string[] = ['./']
        for (const [name, item] of Object.entries(bundle).sort(([a], [b]) => (a < b ? -1 : 1))) {
          if (name.endsWith('.map') || /LICENSE/.test(name)) continue
          files.push(name)
          hash.update(name).update(item.type === 'chunk' ? item.code : item.source)
        }
        for (const name of readdirSync(resolve(import.meta.dirname, 'public'))) {
          files.push(name)
          hash.update(readFileSync(resolve(import.meta.dirname, 'public', name)))
        }
        const source = readFileSync(resolve(import.meta.dirname, 'src/sw.js'), 'utf8')
          .replace('__VERSION__', JSON.stringify(hash.digest('hex').slice(0, 16)))
          .replace('__FILES__', JSON.stringify(files))
        this.emitFile({ type: 'asset', fileName: 'sw.js', source })
      },
    },
  }
}

export default defineConfig({
  // Relative addresses, so the build works under any path, such as USERNAME.github.io/papercut/.
  base: './',
  define: { __APP_VERSION__: JSON.stringify(JSON.parse(readFileSync(resolve(import.meta.dirname, 'package.json'), 'utf8')).version) },
  plugins: [react(), pdfjsAssets(), offline()],
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 1500 },
  worker: { format: 'es' },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 60_000 },
})
