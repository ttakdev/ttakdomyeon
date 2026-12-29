/* 딱도면 Service Worker (기본 템플릿)
 * 실제 빌드에서는 scripts/postbuild-sw.mjs 가 dist/sw.js 를 전체 프리캐시 목록과 함께 다시 생성한다.
 */
const CACHE = 'ttakdomyeon-shell'
const INDEX_URL = new URL('index.html', self.registration.scope).href

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting())
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone()
            caches.open(CACHE).then((c) => c.put(INDEX_URL, copy)).catch(() => {})
          }
          return res
        })
        .catch(async () => (await caches.match(INDEX_URL)) || Response.error())
    )
    return
  }

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone()
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {})
        }
        return res
      })
    })
  )
})
