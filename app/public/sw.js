// Keeps a copy of the page so it opens without a connection. The list itself is not stored here.
const cache = 'finderscope-2'
const files = ['./', 'main.js', 'store.js', 'list.js', 'icons.js', 'style.css', 'examples.json', 'site.json', 'manifest.json', 'icon.svg', 'icon-192.png', 'space-grotesk.woff2']

self.addEventListener('install', event => {
  self.skipWaiting()
  event.waitUntil(caches.open(cache).then(store => store.addAll(files)))
})
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('finderscope-') && name !== cache) await caches.delete(name)
  await self.clients.claim()
})()))
self.addEventListener('fetch', event => {
  const { request } = event
  const { scope } = self.registration
  // Answers from the server go straight to the page, which keeps its own copy of the list.
  if (request.method !== 'GET' || !request.url.startsWith(scope) || request.url.startsWith(scope + 'api/')) return
  event.respondWith((async () => {
    const store = await caches.open(cache)
    try {
      const response = await fetch(request)
      if (response.ok && !response.redirected) event.waitUntil(store.put(request, response.clone()))
      return response
    } catch (error) {
      const saved = await store.match(request, { ignoreSearch: true })
      if (saved) return saved
      throw error
    }
  })())
})
