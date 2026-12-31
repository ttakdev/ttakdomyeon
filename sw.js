/* 딱도면 — 웹 뷰어 운영 종료(2026-12-31)
 * 킬스위치: 예전 서비스워커가 남긴 캐시를 지우고 스스로 등록을 해제합니다.
 * 이 파일은 더 이상 요청을 가로채지 않습니다.
 */
const CACHE_PREFIX = 'ttakdomyeon';

function clearOldCaches() {
  if (typeof caches === 'undefined') return Promise.resolve();
  return caches
    .keys()
    .then(function (keys) {
      return Promise.all(
        keys
          .filter(function (k) {
            return k.indexOf(CACHE_PREFIX) === 0;
          })
          .map(function (k) {
            return caches.delete(k);
          })
      );
    })
    .catch(function () {});
}

self.addEventListener('install', function (event) {
  self.skipWaiting();
  event.waitUntil(clearOldCaches());
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    clearOldCaches()
      .then(function () {
        return self.clients.claim().catch(function () {});
      })
      .then(function () {
        return self.registration.unregister().catch(function () {});
      })
  );
});
