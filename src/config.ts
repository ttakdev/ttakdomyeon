// 딱도면 전역 설정

export const APP_NAME = '딱도면'
export const APP_VERSION = '0.1.0'
export const APP_TAGLINE = '광고 없음 · 오프라인 DWG/DXF 뷰어'

// 공개 GitHub 저장소 (정보 모달의 소스 코드 링크)
export const GITHUB_REPO_URL = 'https://github.com/ttakdev/ttakdomyeon'

// 딱공수 Google Play 스토어 URL.
// 출시 후 아래 한 줄만 채우면 앱 곳곳의 '딱공수 보기' 버튼이 바로 스토어로 연결된다.
// 예: 'https://play.google.com/store/apps/details?id=com.ttakgongsu.app'
export const TTAKGONGSU_STORE_URL = ''

export const TTAKGONGSU_PACKAGE = 'com.ttakgongsu.app'
export const TTAKGONGSU_NAME = '딱공수 - 공수계산기·실수령 계산'
export const TTAKGONGSU_SHORT = '딱공수 · 0.125 공수·실수령 계산기'

// public/ 기준 상대 경로 (base: './' 이라 하위 경로·Capacitor에서도 그대로 동작)
export const SAMPLE_DXF_PATH = 'samples/piping-sample.dxf'
export const FONT_PATHS = ['fonts/NanumGothic-Bold.ttf', 'fonts/LiberationSans-Regular.ttf']
export const LIBREDWG_DIR = 'libredwg/'

export function assetUrl(relativePath: string): string {
  return new URL(relativePath, document.baseURI).href
}
