# 딱도면 — 제3자 라이선스 고지 (THIRD-PARTY NOTICES)

딱도면(ttakdomyeon)은 아래 오픈소스 소프트웨어와 글꼴을 사용합니다.
이 프로젝트 전체는 **GPL-3.0-or-later**로 배포되며, 전문은 루트의 `LICENSE`에 있습니다.

## 런타임에 포함되는 구성요소

| 구성요소 | 버전 | 라이선스 | 저작권 / 출처 | 사용 위치 |
| --- | --- | --- | --- | --- |
| GNU LibreDWG (WASM 빌드 기반) · `@mlightcad/libredwg-web` | 0.10.2 | **GPL-3.0** | © GNU LibreDWG project (https://www.gnu.org/software/libredwg/) · JS/WASM 래퍼 © MLight Lee (https://github.com/mlightcad/libredwg-web) | `public/libredwg/libredwg-web.js`, `libredwg-web.wasm` — DWG → DXF 변환 (수정 없이 그대로 배포) |
| dxf-viewer | 1.0.51 | **MPL-2.0** | © Artyom Lebedev (https://github.com/vagran/dxf-viewer) | DXF 파싱·WebGL 렌더링 — **지역 패치 적용**(`patches/dxf-viewer-1.0.51/`: XCLIP(SPATIAL_FILTER)·MINSERT·텍스트 높이 폴백·GetStats 등, 수정 파일 원문 공개) |
| three.js | 0.186.1 | MIT | © three.js authors (https://threejs.org) | WebGL 엔진 (dxf-viewer 의존) |
| React · React DOM | 19.3.1 | MIT | © Meta Platforms, Inc. | UI |
| opentype.js | 1.3.4 | MIT | © Frederik De Bleser, opentype.js contributors | 글꼴(TTF) 글리프 파싱 (dxf-viewer 의존) |
| earcut | 3.0.0 | ISC | © Mapbox | 해치 삼각분할 (dxf-viewer 의존) |
| loglevel | 1.9.1 | MIT | © Tim Perry | 로깅 (dxf-viewer 의존) |
| NanumGothic Regular (나눔고딕) | — | **SIL OFL 1.1** | © 2011 NHN Corporation, designed by Sandoll Communications Inc. | `public/fonts/NanumGothic-Regular.ttf` (전문: `public/licenses/OFL-NanumGothic.txt`) — v2.4에서 Bold → Regular |
| Noto Sans CJK KR — 한자 부분집합 | 2.004 | **SIL OFL 1.1** | © 2014-2021 Adobe (http://www.adobe.com/), with Reserved Font Name 'Source'. | `public/fonts/NotoSansCJKkr-Hanja-Regular.ttf` (전문: `public/licenses/OFL-NotoSansCJK.txt`) — `scripts/subset-hanja-font.py` 로 만든 수정본(KS X 1001 한자·부호 부분집합), 원본 Noto Sans CJK KR (https://github.com/notofonts/noto-cjk) |
| Liberation Sans | — | **SIL OFL 1.1** | © 2010 Google Corporation (Arimo/Tinos/Cousine), © 2012 Red Hat, Inc. (Liberation) | `public/fonts/LiberationSans-Regular.ttf` (전문: `public/licenses/OFL-LiberationSans.txt`) |
| 딱공수 아이콘·배너 이미지 | — | ttakdev 자체 제작물 | `public/promo/ttakgongsu-icon.png`, `ttakgongsu-banner.png` | 딱공수 홍보 카드 |

### GPL-3.0 준수 사항

- 이 앱은 GPL-3.0 라이브러리(`@mlightcad/libredwg-web` / GNU LibreDWG)를 포함하므로 **전체 소스 코드를 GPL-3.0 조건으로 공개**합니다.
  (저장소 공개 후 앱 정보 모달의 "소스 코드" 링크와 `src/config.ts`의 `GITHUB_REPO_URL`을 채워 주세요.)
- 소스 코드와 함께 `LICENSE`(GPL-3.0 전문), 이 파일, 사용한 정확한 패키지 버전(`package-lock.json`)을 배포합니다.
- GNU LibreDWG와 libredwg-web은 수정하지 않은 원본 npm 패키지 그대로 사용합니다. 재빌드가 필요하면 각각
  https://www.gnu.org/software/libredwg/ , https://github.com/mlightcad/libredwg-web 에서 같은 버전으로 받을 수 있습니다.
- 바이너리 배포(APK·AAB) 시에도 동일한 소스 제공 의무가 적용됩니다.

### MPL-2.0 (dxf-viewer)

- dxf-viewer는 파일 단위 MPL-2.0입니다. 딱도면은 v2.1~v2.4에서 `dxf-viewer@1.0.51`의 다음 13개 파일을 수정해 사용합니다:
  `src/parser/DxfParser.js`, `src/parser/ParseHelpers.js`, `src/parser/entities/{attribute,mtext,polyline,table,text,vertex}.js`, `src/BatchingKey.js`, `src/DxfScene.js`, `src/DxfViewer.js`, `src/TextRenderer.js`, `src/index.d.ts` (v2.4에서 `src/parser/entities/table.js` 신규: ACAD_TABLE 파서).
- 수정한 원본 파일 전체가 저장소 `patches/dxf-viewer-1.0.51/` 에 그대로 공개되어 있고(MPL-2.0 소스 제공 의무 충족), 사람이 읽는 변경 내역은 `patches/dxf-viewer-1.0.51.diff` 에 있습니다. `scripts/apply-patches.mjs`(postinstall·빌드 전)가 `node_modules/dxf-viewer` 로 복사합니다.
- 주요 수정: XCLIP(`SPATIAL_FILTER`) 파싱·클리핑, MINSERT 배열, TEXT/ATTRIB 높이 0 폴백, 장면 통계(`GetStats`), 미사용 블록 배치 정리, 그리기 계층·미러 텍스트 보정, 폴리라인 폭/LTYPE 대시, ACAD_TABLE 표, MTEXT 부착점 계산.
  dxf-viewer의 다른 부분과 라이선스 전문(MPL-2.0)은 수정하지 않았습니다. https://www.mozilla.org/MPL/2.0/

## 빌드 도구 (배포물에 포함되지 않음)

Vite (MIT), TypeScript (Apache-2.0), @vitejs/plugin-react (MIT), Playwright (Apache-2.0, dev 검증용), Python Pillow (HPND, 아이콘 생성 스크립트용).

## 테스트 픽스처 (앱 배포물 아님 · `test-fixtures/`)

`e2e/verify.mjs` 검증 전용으로 저장소에 두지 않아도 되는 공개 테스트 도면입니다: `test-fixtures/README.md` 참고.
`scripts/gen-stress-dxf.mjs` 가 매 검증 때 만드는 `xclip-basic.dxf`·`stress-135layers.dxf`(직접 제작한 합성 도면)와, `--big` 로 만드는 `stress-270k.dxf` 도 여기에 해당하며 저장소에 커밋하지 않습니다. 사용자의 실제 현장 도면·캡처는 저장소에 포함되지 않습니다.
