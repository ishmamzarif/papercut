// Papercut's service worker: keeps a copy of the app itself. Documents never pass through it.
const VERSION = __VERSION__
const FILES = __FILES__
const CACHE = `papercut-${VERSION}`

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))))
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith('papercut-') && name !== CACHE) await caches.delete(name)
    await self.clients.claim()
  })())
})

self.addEventListener('message', (event) => {
  if (event.data === 'update') self.skipWaiting()
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return
  event.respondWith((async () => {
    const cache = await caches.open(CACHE)
    const hit = await cache.match(request.mode === 'navigate' ? './' : request, { ignoreSearch: true })
    return hit ?? fetch(request)
  })())
})
