# 📐 딱도면 — 광고 없는 오프라인 DWG/DXF 웹 뷰어 (PWA)

> 도면 파일은 외부 서버로 전송되지 않고 **기기 안에서만** 열립니다.
> 광고 0 · 팝업 0 · 무로그인 · 오프라인 우선 · 오픈소스(GPL-3.0)

- 🌐 웹에서 바로 열기: **https://ttakdev.github.io/ttakdomyeon/**
- 💻 소스 코드: **https://github.com/ttakdev/ttakdomyeon**

한국 현장(반도체·케미컬 배관 등)에서 쓰기 좋게 만든 1단계 MVP에, **기기 내부 보관함(최근 연 파일·즐겨찾기·마지막 시점/레이어/배경 기억)** 과 샘플 도면 여백·치수선 다듬기를 더한 2단계입니다.
같은 `dist/`를 나중에 **Capacitor**로 감싸 Android 앱(`com.ttakdev.ttakdomyeon`)으로 낼 수 있는 구조입니다.

---

## 주요 기능

| 기능 | 내용 |
| --- | --- |
| 파일 열기 | `.dwg` / `.dxf` (버튼·드래그&드롭), 오류 시 친절한 한국어 안내 |
| 기기 보관함 | 연 도면을 **이 기기 브라우저(IndexedDB)에만** 자동 저장 — 최근 연 파일 · ★ 즐겨찾기 · 도면별 마지막 시점/레이어/배경 기억, 즐겨찾기는 목록 상단 고정. 서버 전송 0, 최대 10개 · 총 500MB · 파일당 150MB |
| DWG 파싱 | `@mlightcad/libredwg-web` (GNU LibreDWG **WebAssembly**) — Web Worker 안에서 DWG → DXF 변환 |
| DXF 렌더 | `dxf-viewer` + `three.js` (WebGL) — 한 손가락 이동, 두 손가락 핀치 줌, 마우스 휠 줌, `맞춤` 버튼(도면 둘레 약 8% 여백) |
| 한글 인코딩 | UTF-8(엄격 검출) → `$DWGCODEPAGE`(ANSI_949 등) → euc-kr(CP949) 자동 판별. 번들 TTF(나눔고딕 Bold + Liberation Sans)로 렌더 |
| 내장 샘플 | `배관 평면 샘플` DXF — 한글 라벨·치수·5개 레이어(배관·플랜지·치수·문자·중심선). `1,580` 세로 치수 숫자와 치수선을 분리해 겹침 없이 표기 |
| 레이어 | 시트에서 레이어별 ON/OFF + 전체 켜기/끄기 |
| 측정 | 2점 거리 측정, 끝점/중점/중심 스냅(20px 반경), **mm / m / in** 전환 및 동시 표기, 초기화 |
| 문자 검색 | TEXT · MTEXT · ATTRIB · DIMENSION 문자열 검색 → 클릭 시 해당 위치로 이동(3초 강조) |
| 배경 전환 | 검정 ↔ 흰색 (UI도 다크/라이트 테마로 함께 전환, 엔티티 색 대비 자동 보정) |
| PWA | `manifest.webmanifest`, 아이콘 3종, Service Worker 프리캐시(18개 파일, 13MB) → 오프라인 새로고침·오프라인 샘플 열기 동작 |
| 정보 | 개인정보 처리 방식, 라이선스 고지(GPL-3.0 등), GitHub 소스 코드 링크(`ttakdev/ttakdomyeon`), 딱공수 소개 카드 |

### 딱공수 조용한 홍보 (외부 광고 0 · 팝업 0 원칙은 그대로)

| 위치 | 형태 |
| --- | --- |
| ① 빈 화면 하단 | 미니 배너 카드 — `딱공수 · 0.125 공수·실수령 계산기` (`퇴근 알림 1탭 기록 · 세율 역계산 · 연간 달력`) |
| ② 도면 열람 화면 | 초슬림 1줄 바(높이 30px, 레이아웃 흐름 안이라 캔버스를 가리지 않음) — `×`로 세션 동안 숨김(`sessionStorage`) |
| ③ 정보 모달 | `딱공수 - 공수계산기·실수령 계산` 소개 카드 + `딱공수 소개 보기` |

- 홍보 문구에는 **"광고 없음" 표현을 쓰지 않습니다**(딱공수에는 실제 하단 배너 광고가 있음).
- `src/config.ts`의 `TTAKGONGSU_STORE_URL = ''` **한 줄만 채우면** 모든 `Google Play에서 보기` 버튼이 스토어로 열립니다.
  비어 있는 동안에는 가짜 URL 대신 작은 안내 모달(`딱공수 — Google Play 출시 준비 중 (com.ttakgongsu.app)` / `출시 후 바로 열 수 있는 스토어 링크가 연결됩니다.`)이 뜹니다.
- `GITHUB_REPO_URL`은 `https://github.com/ttakdev/ttakdomyeon`으로 설정되어 정보 모달의 `소스 코드 보기 (GitHub)` 링크가 열립니다.

---

## 기기 내부 보관함 (로컬 IndexedDB 전용 · 서버 전송 0)

사용자가 `"최근 열어본파일 위치나 즐겨찾기 저장가능해??"` → `"서버에전송되는거야?"` 라고 확인한 요구에 맞춰 추가한 기능입니다.
**도면 원본과 기록은 모두 이 기기 브라우저 안(IndexedDB 데이터베이스 `ttakdomyeon-local`)에만 저장되고 외부로 전송되지 않습니다.**

| 항목 | 동작 |
| --- | --- |
| 최근 연 파일 | 사용자가 직접 연 정상 DWG/DXF만 자동 저장 (내장 샘플 도면·파싱 실패 파일·`.txt` 등은 제외) |
| 최대 개수 | **10개**. 넘치면 즐겨찾기 아닌 가장 오래된 항목부터 정리, **★ 즐겨찾기는 밀려나지 않음** (즐겨찾기 10개가 가득 차면 새 도면은 저장하지 않고 안내) |
| 파일당 상한 | **150MB** — 넘으면 열람은 그대로 진행하고 `"150MB를 넘어 자동 저장하지 않았어요. 지금 보시는 건 문제없어요."` 토스트만 표시 |
| 전체 합계 상한 | **500MB** — 넘으면 즐겨찾기 아닌 오래된 항목부터 정리, 즐겨찾기만으로 가득 차면 안내 토스트 |
| 중복 판별 | 파일명 + 크기 + 내용 지문(SHA-256 앞 16바이트, Web Crypto)이 같으면 새 항목을 만들지 않고 마지막으로 연 시각만 갱신 (기존 ★·시점·레이어 보존) |
| 즐겨찾기(★) | 빈 화면 보관함·보관함 시트·도면 화면 상단 ★ 버튼에서 토글. 즐겨찾기 그룹 → 최근 연 파일 그룹 순, 그 안에서 최근에 연 순 |
| 마지막 상태 기억 | 도면별 **카메라(중심·보이는 폭) · 숨긴 레이어 · 배경(검정/흰색)**. 변경 후 400~450ms 디바운스로 원본 blob 없이 meta 레코드만 갱신하고, 보관함에서 다시 열 때 복원 |
| 자동 저장 설정 | 정보 모달의 `이 기기 자동 저장` 스위치(기본 ON, `localStorage` 키 `ttakdomyeon:autoSave`). 끄면 새 파일은 저장하지 않고 기존 저장본은 유지 |
| 삭제 | 항목별 `×` 삭제 · `전체 비우기`/`저장된 파일 모두 지우기`(확인 모달 거침) |
| 오프라인 | 저장된 도면은 네트워크 없이 IndexedDB 원본으로 바로 열림 (Service Worker가 앱 자체를 캐시) |
| 저장 실패 | `QuotaExceededError` 등 저장 공간 부족 시 앱이 멈추지 않고 한국어 토스트로 안내 |

> ⚠️ 보관함은 **브라우저의 사이트 데이터**입니다. 브라우저에서 이 사이트의 데이터를 지우거나 시크릿 모드로 쓰면 함께 사라지고,
> 같은 휴대폰이라도 다른 브라우저·다른 기기와 공유되지 않습니다. 원본 파일은 기기에 그대로 남아 있으니 필요할 때 다시 열면 됩니다.

---

## 실행 · 빌드 · 검증

```bash
npm install
npm run dev       # 개발 서버 (자산 준비 포함)       http://127.0.0.1:5173
npm run build     # dist/ 생성: 자산 준비 → tsc --noEmit → vite build → sw.js 프리캐시 생성
npm run preview   # dist/ 미리보기 (vite preview)
npm run verify    # dist/ 실측 E2E (Playwright headless Chromium + 내장 HTTP 서버, 종료 시 서버 자동 정리)
```

- **Node 20+** 필요.
- `npm run build` 첫 단계(`scripts/prepare-assets.mjs`)가 아래를 자동 생성합니다.
  - `public/libredwg/libredwg-web.js` + `libredwg-web.wasm` (node_modules의 `@mlightcad/libredwg-web/wasm` 복사)
  - `public/fonts/NanumGothic-Bold.ttf`, `LiberationSans-Regular.ttf` (+ `public/licenses/OFL-*.txt`)
  - `public/samples/piping-sample.dxf` (`scripts/gen-sample-dxf.mjs`)
- 샘플 도면을 고치면 `npm run sample` → `npm run build`.
- PWA 아이콘은 `npm run icons` (Python Pillow, `scripts/make-icons.py`).
- `npm run verify` 준비물: `npx playwright install chromium` (또는 `--with-deps`, root 환경). `test-fixtures/*.dwg`가 없으면 DWG 검증 5개는 자동으로 건너뜁니다.

---

## 폴더 구조

```
ttakdomyeon/
├─ index.html
├─ vite.config.ts              base: './' (Pages 하위 경로·Capacitor 모두 대응), worker: es
├─ tsconfig.json
├─ public/
│  ├─ manifest.webmanifest     PWA 매니페스트
│  ├─ sw.js                    (dev용 기본 템플릿 — 빌드 시 postbuild-sw.mjs가 dist/sw.js를 프리캐시 목록과 함께 재생성)
│  ├─ icons/                   icon-192 / icon-512 / icon-maskable-512
│  ├─ promo/                   딱공수 아이콘·배너 이미지(자체 제작물)
│  ├─ fonts/                   (prepare-assets 생성) 나눔고딕 Bold, Liberation Sans
│  ├─ libredwg/                (prepare-assets 생성) Emscripten 글루 + WASM 7.7MB
│  ├─ licenses/                OFL 고지
│  └─ samples/piping-sample.dxf (gen-sample-dxf 생성, 8.4KB)
├─ resource/
│  ├─ fonts/                   원본 TTF (public으로 복사됨)
│  └─ licenses/OFL-1.1.txt
├─ scripts/
│  ├─ prepare-assets.mjs       자산 복사·생성
│  ├─ gen-sample-dxf.mjs       내장 샘플 배관 평면 DXF 생성기
│  ├─ postbuild-sw.mjs         dist/sw.js 프리캐시 Service Worker 생성
│  └─ make-icons.py            PWA 아이콘 생성
├─ src/
│  ├─ main.tsx                 테마 초기화 → React 마운트 → SW 등록
│  ├─ App.tsx                  상태·열기 파이프라인·레이아웃
│  ├─ config.ts                ★ TTAKGONGSU_STORE_URL / GITHUB_REPO_URL 상수
│  ├─ types.ts
│  ├─ styles.css               모바일 우선 · 다크/라이트 테마
│  ├─ lib/
│  │  ├─ useDxfViewer.ts       DxfViewer 생성·테마 배경
│  │  ├─ storage.ts            기기 내부 보관함(IndexedDB `ttakdomyeon-local`) — 최근 파일·즐겨찾기·시점/레이어/배경, 상한·정리
│  │  ├─ dwg.ts                DWG 워커 클라이언트, 텍스트 정리, 스냅/문자 인덱스, 단위 변환
│  │  ├─ encoding.ts           UTF-8 / $DWGCODEPAGE / EUC-KR 판별, 시그니처 검사
│  │  └─ pwa.ts                Service Worker 등록(프로덕션·비 Capacitor만)
│  ├─ workers/
│  │  ├─ dwg.worker.ts         GNU LibreDWG WASM으로 DWG → DXF
│  │  └─ dxf.worker.ts         dxf-viewer.SetupWorker()
│  └─ components/
│     ├─ Header.tsx  EmptyState.tsx  ViewerStage.tsx  Toolbar.tsx  MeasurePanel.tsx
│     ├─ Vault.tsx  RecentSheet.tsx  빈 화면 보관함 섹션 · 도면 위 보관함 시트
│     ├─ Sheet.tsx  LayersSheet.tsx  SearchSheet.tsx  Modal.tsx  InfoModal.tsx
│     ├─ Promo.tsx             딱공수 ① 미니 배너 · ② 초슬림 바 · ③ 정보 카드 · 소개 팝업 · 스토어 안내
│     └─ Icons.tsx
├─ e2e/verify.mjs              122개 체크 실측 스크립트
├─ test-fixtures/              공개 테스트 DWG 3종 + EUC-KR DXF + 잘못된 파일 (e2e용, dist 미포함)
├─ LICENSE                     GPL-3.0 전문
├─ THIRD-PARTY-NOTICES.md
└─ dist/                       npm run build 산출물 (정적 호스팅 그대로 가능)
```

---

## 처리 흐름 (100% 클라이언트 사이드)

1. **입력**: 파일 선택 / 드래그&드롭 / 내장 샘플(`fetch(samples/…)`).
2. **DWG → DXF**: `src/workers/dwg.worker.ts`가 `public/libredwg/libredwg-web.js`를 런타임 dynamic import(같은 출처) →
   `createModule({ locateFile })` → `FS.writeFile` → `dwg_write_dxf(in, out)` → DXF 바이트 반환. (WASM 메모리 내부에서만 처리)
3. **인코딩 판별**: BOM → UTF-8 엄격 디코딩 → `$DWGCODEPAGE` 매핑 → euc-kr 기본.
4. **렌더**: `dxf-viewer` 워커(`src/workers/dxf.worker.ts`)가 DXF 파싱·장면 생성 → 메인 스레드 WebGL 렌더.
   `retainParsedDxf: true`로 파싱 결과를 받아 스냅 포인트(끝점·중점·중심)와 문자 목록을 만든다.
5. 네트워크 요청은 **같은 출처의 정적 자산뿐**(폰트·WASM·샘플·SW). 외부 CDN·분석·광고 스크립트 없음.
6. **보관함 저장(선택)**: 연 도면을 성공적으로 그린 뒤 원본 바이트를 `IndexedDB(ttakdomyeon-local)`의 `blob` 스토어에 저장하고,
   목록·시점/레이어/배경은 작은 `meta` 스토어에 따로 둡니다. 파일 내용 해시(SHA-256)로 중복을 판별하고, 상한을 넘으면 즐겨찾기가 아닌 오래된 항목부터 정리합니다.
   이 과정에서도 어떤 데이터도 기기 밖으로 나가지 않습니다.

Service Worker(`dist/sw.js`)는 빌드 결과의 모든 파일을 설치 시 프리캐시하고, 내비게이션은 네트워크 우선 → 실패 시 캐시된 `index.html`로 떨어집니다.

---

## GitHub Pages 배포 (배포됨)

- 저장소: https://github.com/ttakdev/ttakdomyeon (공개 · GPL-3.0)
- 배포 URL: **https://ttakdev.github.io/ttakdomyeon/**
- 방식: **`gh-pages` 브랜치 정적 배포 (Pages legacy · branch `gh-pages` · path `/`)**
  - `npm run build` 산출물인 `dist/` 내용 전체(+ `.nojekyll`)를 `gh-pages` 브랜치 루트에 올리면 GitHub Pages가 `https://ttakdev.github.io/ttakdomyeon/`로 게시합니다.
  - `base: './'`이므로 `https://ttakdev.github.io/ttakdomyeon/` 하위 경로에서 상대 경로 자산이 그대로 동작합니다.
  - `dist/`의 프리캐시 Service Worker(`sw.js`)와 `manifest.webmanifest`도 같은 하위 경로 기준으로 동작합니다.
- Actions 워크플로 파일 `.github/workflows/deploy-pages.yml`(Node 22 `npm ci` → `npm run build` → `actions/upload-pages-artifact` + `actions/deploy-pages`)은 준비되어 있지만, 현재 저장소에는 커밋되어 있지 않습니다 — 연결된 GitHub 앱 토큰에 `workflows` 권한이 없어 push가 거부됩니다(`refusing to allow a GitHub App to create or update workflow ... without workflows permission`). Actions 방식으로 전환하려면 `workflows` 권한이 있는 토큰/사용자 PAT로 그 파일을 커밋하고 Pages source를 GitHub Actions로 바꾸면 됩니다.
- `src/config.ts`의 `GITHUB_REPO_URL`은 `https://github.com/ttakdev/ttakdomyeon`으로 설정되어 있습니다.
- `TTAKGONGSU_STORE_URL`은 딱공수 공개 후 채우면 앱 곳곳의 스토어 버튼이 바로 열립니다.

### 배포 갱신 방법 (`gh-pages`)

```bash
npm run build
# dist/ 내용 전체를 gh-pages 브랜치 루트로 복사(+ .nojekyll) 후 commit·push
# 예) 별도 클론에서: git checkout gh-pages && cp -r ../dist/. . && touch .nojekyll && git add -A && git commit -m "docs: Pages 배포 빌드" && git push origin gh-pages
```

---

## 추후 Capacitor Android 포장 절차

```bash
npm i -D @capacitor/core @capacitor/cli @capacitor/android
npx cap init "딱도면" com.ttakdev.ttakdomyeon --web-dir=dist
npx cap add android
npm run build
npx cap sync android
npx cap open android     # Android Studio에서 APK/AAB 빌드
```

- `webDir`는 `dist` 하나만 가리키면 됩니다. `base: './'` + 상대 경로 자산이라 Capacitor의 `https://localhost/`에서 그대로 동작합니다.
- Service Worker는 `src/lib/pwa.ts`에서 `window.Capacitor.isNativePlatform()`이면 등록하지 않습니다.
- 세로 고정/상태바 색·앱 아이콘은 `public/icons/icon-512.png`를 재사용하면 됩니다.
- GPL-3.0 앱이므로 스토어 등록 시 앱 내 라이선스 고지와 소스 코드 링크(정보 모달)가 유지되어야 합니다.
  스토어 설명/데이터 보안 양식에는 "도면 데이터 수집·전송 없음(기기 내 처리), 광고 없음"으로 기재.

---

## 알려진 한계 (1단계 MVP)

- **SHX 폰트 미지원**: DXF의 TXT/SHX 스타일은 무시되고 번들 TTF(나눔고딕 Bold → Liberation Sans 순 fallback)로 대체 렌더됩니다.
  글꼴에 없는 글자는 대체 문자로 그려지고 경고(토스트/콘솔 warn)만 남습니다. 한글 11,172자(나눔고딕)는 모두 포함, 그리스 문자(Φ 등)는 Liberation Sans가 보완합니다.
- **dxf-viewer 자체 한계**: 선 패턴(점선·중심선)은 모두 실선 처리, 선 굵기·투명도 미지원, 텍스트 스타일(굵기·폭·MTEXT 인라인 폰트)·고급 해치 옵션 미지원, Paper space/레이아웃/뷰포트 미지원.
  (샘플 도면은 중심선 점선을 짧은 선분으로 직접 그려 표현했습니다.)
- **미지원/미검증 엔티티**: XREF, IMAGE/OLE, 3D 솔리드·ACIS(REGION/3DSOLID), 일부 동적 블록. DIMENSION은 선형 치수 위주로만 렌더.
- **한글 실무 DWG 미검증**: DWG 변환은 공개 테스트 DWG 3종으로 검증했고(아래 표), 한글 텍스트는 DXF(UTF-8·CP949)로 검증했습니다. R2000(ANSI_949) 또는 R2007+ 유니코드 **한글 DWG 실물 도면**으로 추가 확인이 필요합니다.
- **대형 도면**: 파싱·장면 준비는 워커에서 하지만, 스냅/문자 인덱스는 메인 스레드에서 생성(수만 엔티티까지는 수백 ms 수준 추정). 수십 MB 도면·메모리 한계는 실측 전이며, 어떤 도면이든 브라우저 탭 메모리 한도에 종속됩니다.
- 측정 스냅은 모델 공간의 LINE/LWPOLYLINE/POLYLINE/ARC/CIRCLE/SPLINE/INSERT/POINT 등 기본 엔티티만 대상(블록 내부 지오메트리·해치 경계 제외).
- 문자 검색은 위치 이동만 하며 결과 목록을 도면 위에 상시 표시하지는 않습니다(3초 원형 강조).
- DWG 변환 실패(손상/미지원 버전) 시 대체 뷰어 없이 오류 안내만 표시.
- **대형 도면 한계(솔직 고지)**: 실제 현장 도면은 30MB 전후이고 큰 것은 100MB를 넘기도 합니다. 딱도면은 DWG를 브라우저 안 GNU LibreDWG(WASM)로
  **DXF 텍스트로 변환한 뒤** 그리므로, 30MB 이상~100MB급 DWG는 변환된 DXF 텍스트가 원본의 2~4배로 커져 모바일 브라우저 메모리가 부족할 수 있습니다
  (PC 브라우저는 상대적으로 여유가 있음). **실제 현장 대형 DWG로는 기기 실측이 필요합니다.** 보관함 파일당 상한은 150MB, 전체 500MB, 최대 10개입니다.
- **보관함 한계**: 브라우저 사이트 데이터를 지우거나 시크릿 모드로 쓰면 저장본이 사라지고, 기기·브라우저를 바꾸면 이어지지 않습니다(서버 전송 0 원칙의 대가).
  즐겨찾기 10개가 가득 차면 새 도면은 자동 저장되지 않으며, 저장 공간(브라우저 할당량)이 부족하면 한국어 안내만 표시되고 보관함에는 추가되지 않습니다.
  화면 비율이 다른 기기에서는 복원된 카메라의 세로 범위가 현재 화면 비율에 맞춰 다시 계산됩니다.

---

## 라이선스 · 고지

- 이 프로젝트: **GPL-3.0-or-later** — `LICENSE` (전문)
- GNU LibreDWG(GPL-3.0) 기반 `@mlightcad/libredwg-web`을 사용하므로 전체 앱을 GPL-3.0 조건으로 공개합니다.
  배포 시 소스 코드 제공(저장소 공개), 라이선스 전문·고지 포함, 사용한 라이브러리 버전 표기(`THIRD-PARTY-NOTICES.md`).
- 자세한 제3자 고지는 `THIRD-PARTY-NOTICES.md` 참고.

---

## 검증 결과 (2026-12-29, `npm run verify`)

- **122 / 122 체크 통과**, 콘솔 에러 0 · 페이지 에러 0 · 실패 요청 0 · HTTP 4xx/5xx 0 · 외부 도메인 요청 0 · POST/PUT 0
- 기존 64개: 샘플 DXF 렌더(한글 라벨·치수·5개 레이어) / 레이어 OFF·ON·전체 끄기·켜기(픽셀 단위 비교) / 측정 2점 스냅 `5,000.0 mm` → `5.000 m` → `196.85 in` / 검정↔흰색 배경 / 문자 검색 / 정보 모달 / 딱공수 3곳 홍보 + 스토어 준비 중 안내 / 초슬림 바 세션 숨김 / 드래그&드롭 / EUC-KR DXF / 실제 DWG 3종 / 오류 처리 / Service Worker 활성화·오프라인 새로고침·오프라인 샘플 열기 / 390×844 모바일 레이아웃.
- 신규 58개: 샘플 도면 테두리 여백 실측(PC 1440×900 흰 배경 상하 약 6.8% · 모바일 390×844 좌우 약 6.8%) / 보관함 빈 화면·저장 0개 안내 / 로컬 DXF·실제 DWG(`example_2007.dwg`) IndexedDB 자동 저장(원본 바이트 크기 일치) / `bad.dwg`·`.txt`·샘플 미저장 / 새로고침 후 보관함에 연 파일 2개 노출 / ★ 즐겨찾기 토글·상단 고정·새로고침 유지 / 같은 파일 재열기 시 중복 없이 `lastOpenedAt`만 갱신 / **오프라인에서 보관함 행 클릭 → 실제 캔버스 렌더** / 도면 화면 ★·보관함 버튼(390 겹침 0) / 레이어 OFF + 배경 전환 + 줌/팬 → 디바운스 저장 → 새로고침 후 레이어·배경·카메라 복원 / 보관함 시트에서 다른 저장 도면으로 전환·★ 토글·개별 `×` 삭제 / 자동 저장 OFF 시 미저장·다시 ON / 정보 모달 보관함 섹션(스위치·용량·모두 지우기·대형 도면 한계 안내) / `전체 비우기` 확인 모달(취소·확인) / 12개 저장 시도 → 최대 10개 유지 + 즐겨찾기 보존 + 오래된 비즐겨찾기 정리 / 상한 상수(파일당 150MB · 합계 500MB · 10개) / 150MB 초과 거부(`too-large`) / `QuotaExceededError` 처리 / 파일 상한 초과 토스트 / 외부 요청 0 · POST/PUT 0 · 콘솔/페이지 에러 0.
- 검수 스크린샷: `downloads/ttakdomyeon-v2-mobile-recent.png`, `ttakdomyeon-v2-mobile-viewer.png`, `ttakdomyeon-v2-desktop-light.png`, `ttakdomyeon-v2-recent-sheet.png`

| DWG 픽스처 | 버전 | 엔티티 | DWG→DXF | 로드 결과 |
| --- | --- | --- | --- | --- |
| `sample_2000.dwg` (LibreDWG) | AC1015 (2000) | 6 (LINE·CIRCLE·TEXT·LWPOLYLINE) | ~90–110 ms | 렌더 OK, 텍스트 "Jen teksto simpla, cxu ne?" 추출 |
| `leader_2007.dwg` (libredwg-web) | AC1021 (2007) | 3 (MTEXT·LINE·LWPOLYLINE) | ~30 ms | 로드 OK |
| `example_2007.dwg` (LibreDWG) | AC1021 (2007) | 57 (블록 INSERT·DIMENSION·HATCH·SPLINE 등) | ~240–300 ms | 로드·렌더 OK |

> `example_2007.dwg`는 LibreDWG 프로젝트의 테스트 도면으로, 일부러 아스키 아트 형태의 텍스트/선이 들어 있습니다.
