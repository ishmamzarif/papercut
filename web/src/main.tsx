import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles/base.css'
import './styles/app.css'
import './styles/reader.css'
import { say } from './ui/kit'

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

// The offline copy is only made for the published build.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const first = !navigator.serviceWorker.controller
  let reloading = false
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (first || reloading) return
    reloading = true
    location.reload()
  })
  void navigator.serviceWorker.register('./sw.js').then((registration) => {
    const offer = (worker: ServiceWorker | null) => {
      if (!worker || !navigator.serviceWorker.controller) return
      const ready = () => { if (worker.state === 'installed') say('A new version of Papercut is ready.', { action: { label: 'Reload', run: () => worker.postMessage('update') } }) }
      ready()
      worker.addEventListener('statechange', ready)
    }
    offer(registration.waiting)
    registration.addEventListener('updatefound', () => offer(registration.installing))
  }).catch(() => { /* Papercut still works; it just needs a connection to load. */ })
}
