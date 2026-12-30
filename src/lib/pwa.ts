/**
 * Service Worker 등록 (v2.9: 새 배포 즉시 갱신 유도).
 * - 빌드된 프로덕션(https 또는 localhost)에서만 등록한다 (개발 모드 HMR과 충돌 방지)
 * - Capacitor 네이티브 WebView 안에서는 등록하지 않는다 (앱 자산이 이미 기기 안에 있음)
 * - 새 sw.js(새 캐시명)가 설치되면 skipWaiting → clients.claim 으로 기존 페이지를 넘겨받고,
 *   이미 Service Worker 가 제어하던 페이지는 `controllerchange` 에서 한 번 새로고침해 구버전 캐시 화면이 남지 않게 한다.
 */
export function registerServiceWorker(): void {
  if (typeof window === 'undefined') return
  if (!('serviceWorker' in navigator)) return
  if (!import.meta.env.PROD) return

  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor
  if (cap?.isNativePlatform?.()) return

  const proto = window.location.protocol
  const host = window.location.hostname
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '[::1]'
  if (proto !== 'https:' && !(proto === 'http:' && isLocal)) return

  // 첫 설치(null → active) 때는 새로고침하지 않는다. 기존 워커가 있던 페이지가 새 워커로 교체될 때만.
  const hadController = !!navigator.serviceWorker.controller
  let reloading = false
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return
    reloading = true
    window.location.reload()
  })

  window.addEventListener('load', () => {
    const swUrl = new URL('sw.js', document.baseURI).href
    navigator.serviceWorker
      .register(swUrl, { updateViaCache: 'none' })
      .then((reg) => {
        const activateWaiting = (worker: ServiceWorker | null) => {
          if (!worker) return
          if (worker.state === 'installed') {
            try {
              worker.postMessage('SKIP_WAITING')
            } catch {
              /* 무시 */
            }
          }
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed') {
              try {
                worker.postMessage('SKIP_WAITING')
              } catch {
                /* 무시 */
              }
            }
          })
        }
        if (reg.waiting) activateWaiting(reg.waiting)
        reg.addEventListener('updatefound', () => activateWaiting(reg.installing))
        // 온라인일 때만 새 sw.js 를 확인한다 (오프라인에서 불필요한 실패 요청·콘솔 오류 방지)
        if (navigator.onLine !== false) {
          reg.update().catch(() => {
            /* 오프라인·일시 오류는 다음 기회에 */
          })
        }
      })
      .catch((err) => {
        console.warn('[딱도면] Service Worker 등록 실패:', err)
      })
  })
}
