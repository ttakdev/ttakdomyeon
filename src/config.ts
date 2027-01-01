// 딱도면 전역 설정

export const APP_NAME = '딱도면'
export const APP_VERSION = '1.0.4'
/** 사용자에게 보여 주는 릴리스 표기 (v2.16 … 설정 창 상태 1줄) */
export const APP_RELEASE = 'v2.16'
export const APP_TAGLINE = '광고 없음 · 오프라인 DWG/DXF 뷰어'

// 공개 GitHub 저장소 (정보 모달의 소스 코드 링크)
export const GITHUB_REPO_URL = 'https://github.com/ttakdev/ttakdomyeon'

// 딱공수 Google Play 스토어 URL.
// 출시 후 아래 한 줄만 채우면 앱 곳곳의 '딱공수 보기' 버튼이 바로 스토어로 연결된다.
// 예: 'https://play.google.com/store/apps/details?id=com.ttakgongsu.app'
export const TTAKGONGSU_STORE_URL = ''

// 개인정보처리방침 (v1.0.1 — Android 앱 정보(i) 시트 1줄 링크)
export const PRIVACY_URL = 'https://ttakdev.github.io/ttakdomyeon-privacy/'

// 현장꿀팁연구소 유튜브 (정보(i) 창 — 딱공수 소개 옆 1줄 링크, v1.0.0)
export const FIELD_TIP_URL = 'https://www.youtube.com/@fieldtip_lab'
export const FIELD_TIP_NAME = '현장꿀팁연구소'
export const FIELD_TIP_HANDLE = '@fieldtip_lab'

export const TTAKGONGSU_PACKAGE = 'com.ttakgongsu.app'
export const TTAKGONGSU_NAME = '딱공수 - 공수계산기·실수령 계산'
export const TTAKGONGSU_SHORT = '딱공수 · 0.125 공수·실수령 계산기'

// public/ 기준 상대 경로 (base: './' 이라 하위 경로·Capacitor에서도 그대로 동작)
export const SAMPLE_DXF_PATH = 'samples/piping-sample.dxf'
// 글꼴 순서: 한글·라틴(NanumGothic Regular) → 기호 보완(Liberation Sans) → 한자 대체(Noto Sans CJK KR
// 한자 부분집합, KS X 1001). 앞 글꼴에 없는 글자만 다음 글꼴에서 찾는다 — 한자(對外秘 등)는 마지막 글꼴
// 에서 그려진다. 모두 앱에 들어 있는 로컬 파일이라 오프라인에서도 동작한다.
export const FONT_PATHS = [
  'fonts/NanumGothic-Regular.ttf',
  'fonts/LiberationSans-Regular.ttf',
  'fonts/NotoSansCJKkr-Hanja-Regular.ttf',
]
export const LIBREDWG_DIR = 'libredwg/'

export function assetUrl(relativePath: string): string {
  return new URL(relativePath, document.baseURI).href
}
