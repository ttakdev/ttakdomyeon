import type { CapacitorConfig } from '@capacitor/cli'

// 딱도면 v1.0.0 Android 앱 설정
// - 웹 자산(dist/)을 앱 번들 안에 통째로 넣어 100% 오프라인으로 동작한다.
// - 서버 URL·외부 도메인 접근을 두지 않는다(도면은 기기 안에서만 처리).
const config: CapacitorConfig = {
  appId: 'com.ttakdomyeon.app',
  appName: '딱도면',
  webDir: 'dist',
  android: {
    // 기본 https://localhost 로컬 서버 — 외부 네트워크 없이 번들만 제공
    allowMixedContent: false,
  },
  server: {
    androidScheme: 'https',
  },
}

export default config
