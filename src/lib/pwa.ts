/**
 * Service Worker 등록.
 * - 빌드된 프로덕션(https 또는 localhost)에서만 등록한다 (개발 모드 HMR과 충돌 방지)
 * - Capacitor 네이티브 WebView 안에서는 등록하지 않는다 (앱 자산이 이미 기기 안에 있음)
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

  window.addEventListener('load', () => {
    const swUrl = new URL('sw.js', document.baseURI).href
    navigator.serviceWorker.register(swUrl).catch((err) => {
      console.warn('[딱도면] Service Worker 등록 실패:', err)
    })
  })
}
