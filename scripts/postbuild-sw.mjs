// 빌드 후처리: dist/ 안의 모든 정적 자산 목록을 넣어 오프라인 프리캐시 Service Worker(dist/sw.js)를 생성한다.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const dist = path.join(root, 'dist')

if (!fs.existsSync(dist)) {
  console.error('[postbuild-sw] dist/ 가 없습니다. vite build 를 먼저 실행하세요.')
  process.exit(1)
}

function walk(dir, base = '') {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${entry.name}` : entry.name
    if (entry.isDirectory()) out.push(...walk(path.join(dir, entry.name), rel))
    else out.push(rel)
  }
  return out
}

const all = walk(dist)
  .map((p) => p.split(path.sep).join('/'))
  .filter((p) => p !== 'sw.js' && !p.endsWith('.map'))
  .sort((a, b) => {
    if (a === 'index.html') return -1
    if (b === 'index.html') return 1
    return a.localeCompare(b)
  })

const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 12)
const cacheName = `ttakdomyeon-${stamp}`
// src/config.ts 의 APP_RELEASE (예: v2.9) 를 sw.js 에도 박아 둔다 (진단·라이브 대조용)
const configSrc = fs.readFileSync(path.join(root, 'src', 'config.ts'), 'utf8')
const releaseMatch = configSrc.match(/APP_RELEASE\s*=\s*'([^']+)'/)
const release = releaseMatch ? releaseMatch[1] : 'v?'

const sw = `/* 딱도면 Service Worker — ${release} · ${stamp} 자동 생성 (scripts/postbuild-sw.mjs) */
const RELEASE = ${JSON.stringify(release)}
const CACHE = ${JSON.stringify(cacheName)}
const PRECACHE = [
${all.map((p) => `  ${JSON.stringify(p)},`).join('\n')}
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
`

fs.writeFileSync(path.join(dist, 'sw.js'), sw, 'utf8')
const totalBytes = all.reduce((sum, p) => sum + fs.statSync(path.join(dist, p)).size, 0)
console.log(`[postbuild-sw] dist/sw.js 생성 — ${release} · ${all.length}개 파일 프리캐시 (${(totalBytes / 1024 / 1024).toFixed(1)} MB), cache=${cacheName}`)
