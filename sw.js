/* 딱도면 Service Worker — v2.10 · 202612300248 자동 생성 (scripts/postbuild-sw.mjs) */
const RELEASE = "v2.10"
const CACHE = "ttakdomyeon-202612300248"
const PRECACHE = [
  "index.html",
  "assets/dwg.worker-DWg7G88A.js",
  "assets/dxf.worker-BXJeAQkQ.js",
  "assets/index-GGFI3Tf7.js",
  "assets/index-IQ8SdhV3.css",
  "fonts/LiberationSans-Regular.ttf",
  "fonts/NanumGothic-Regular.ttf",
  "fonts/NotoSansCJKkr-Hanja-Regular.ttf",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "libredwg/libredwg-web.js",
  "libredwg/libredwg-web.wasm",
  "licenses/OFL-LiberationSans.txt",
  "licenses/OFL-NanumGothic.txt",
  "licenses/OFL-NotoSansCJK.txt",
  "manifest.webmanifest",
  "promo/ttakgongsu-banner.png",
  "promo/ttakgongsu-icon.png",
  "samples/piping-sample.dxf",
]
const INDEX_URL = new URL('index.html', self.registration.scope).href

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE.map((p) => new URL(p, self.registration.scope).href)))
      .then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting()
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.endsWith('/sw.js')) return

  if (req.mode === 'navigate') {
    // 네트워크 우선 → 실패하면 캐시된 index.html (오프라인에서도 앱이 열린다)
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

  // 정적 자산은 캐시 우선 (해시 파일명이라 내용이 바뀌면 새 파일로 들어온다)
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
