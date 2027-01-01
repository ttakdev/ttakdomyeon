# 📐 딱도면 — 광고 없는 오프라인 DWG/DXF 웹 뷰어 (PWA)

> 도면 파일은 외부 서버로 전송되지 않고 **기기 안에서만** 열립니다.
> 광고 0 · 팝업 0 · 무로그인 · 오프라인 우선 · 오픈소스(GPL-3.0)

- 🌐 웹에서 바로 열기: **https://ttakdev.github.io/ttakdomyeon/**
- 💻 소스 코드: **https://github.com/ttakdev/ttakdomyeon**

한국 현장(반도체·케미컬 배관 등)에서 쓰기 좋게 만든 1단계 MVP에, **기기 내부 보관함(최근 연 파일·즐겨찾기·마지막 시점/레이어/배경 기억)** 과 샘플 도면 여백·치수선 다듬기를 더한 2단계, 그리고 2026-12-29 **v2.1 긴급 수정(XCLIP·MINSERT·대형 도면 지연 인덱스·레이어 검색)** 과 **v2.2 표시 버그 5종 수정(미러 텍스트·글자 위/선 뒤·굵은 파란 대시 테두리·TrueColor/레이어0 색 상속·글자 폭 계수 41)** · **v2.3 그리기 계층(회색 배경 글자 위에 흰/유채색 글자·선) 과 미러 블록 내부 TEXT 인스턴스별 보정** · **v2.4 ACAD_TABLE 표 렌더링 · 한자(對外秘) 글꼴 · 세로 글자 정렬(MTEXT 부착점·widthFactor)** · **v2.5 숨김 객체(60=1·블록 내부 꺼진 레이어·비가시 ATTRIB/ATTDEF) · 겹침 글자(ATTDEF 비노출·상수 중복 방지) · 치수 마커 ◆ 마름모** · **v2.6 초록 막대 색 상속(레이어 이름 정규화·BYLAYER 폴백·중첩 INSERT 색) · MTEXT 배경 마스크(90/45/63/421) · WIPEOUT · 유채색 채움이 회색선 위** 을 반영했습니다. 그리고 2026-12-30 **v2.7 정밀 측정 UX — 길게 눌러 정밀 포착 돋보기(루페) · OSNAP(끝점□·교차점⊗·중심/중간점○) · 직교(ORTHO) 스냅 · 실시간 길이/각도/ΔX/ΔY** 를 반영했고, 이어서 **v2.8 OSNAP 실기 위치 보정 근본 수리 — INSERT/중첩 블록 내부 기하 스냅 · 스냅 반경 32px · 수직(PERP ⊥)/최근접(NEAR ◇) 보조 스냅 · 루페/도면 스냅 종류 라벨** 을 반영했습니다. 그리고 **v2.9 대형 도면 스냅 진단·수리 — OCS(210) 미러 블록/엔티티 · 2D POLYLINE 헤더 정점 버그 · 스냅 상태 1줄(버전·빌드 실패·상한 초과) · 측정 라벨 겹침 방지 · Service Worker 즉시 갱신** 을 반영했습니다. **v2.10 측정 UI 다이어트 — 슬림 2줄 측정 패널(147→66px) · “1점 선택/2점 선택” 배너 · 스냅 진단 1줄 설정 창 전용 · 이전 측정 “기록 N건 ▾” 접힘 토글** 을 반영했고, 마지막으로 **v2.11 측정 중 1손가락 제스처 분리(제자리 1초 롱프레스 → ×3 루페 · 즉시 드래그 → 도면 이동 Pan · 짧은 탭 → 점 확정 · 두 손가락 핀치) · 뷰포트 우선 스냅 인덱스(대형 도면 상한 초과로 다른 구역이 통째로 누락되던 문제 근본 해소 · OFF/동결 레이어 빌드 제외 · 줌아웃 보조 스냅 후보 절단 제거) · X 증가 5자리 값 잘림 보정** 을 반영했습니다. 그리고 2026-12-30 **v2.12 스냅 자력(민감도) 축소(기본 32→10 CSS px, 설정 창 약 6 / 보통 10 / 강 18) · 보조 스냅(수직·최근접) 반경 0.6×로 허공 자유점 개선 · 굵은 폴리라인(상수폭·가변폭) 헤어라인 보정 “얇은 선” 토글(기본 ON, 리본↔중심선 즉시 전환)** 을 반영했고, 이어서 **v2.13 2분할 보기(하단 바 `분할` 1탭 토글 · 모바일 위/아래·데스크톱 좌/우 50:50 · 두 창 독립 Pan/Zoom · 보조 창 다른 DWG/DXF 동시 열기+파일명 뱃지 · 분할 OFF 즉시 해제) · UI 포인트 색상 4종(기본 `슬레이트` · `엠버 골드` · `안전 주황` · `차분한 블루`, 설정 창·`localStorage`)** 을 반영했습니다. 그리고 **v2.14 루페 롱프레스 0.5초 단축(`LONG_PRESS_MS=500`) · “얇은 선” 항상 ON 고정(설정 창 ON/OFF 토글 제거)** 을 반영했습니다. 그리고 **v2.15 루페(×5) 실제 벡터 재렌더 선명화(픽셀 `drawImage` 확대 제거 — 같은 `dxf-viewer` 씬·렌더러 재사용 · 오프스크린 `WebGLRenderTarget` · 터치 좌표 중심 ×5 `OrthographicCamera` · `requestAnimationFrame` 스로틀 · 실패 시에만 조용히 폴백) · 스냅 자력(민감도) 6px 고정(설정 창 약/보통/강 선택 UI 제거 · 과거 저장값 무시)**** 을 반영했습니다. 그리고 **v2.16 터치 롱프레스 커서 위쪽 오프셋(52px) · ×5 루페 0.5× 미세 조작 감속(마우스·펜은 오프셋 0px·1.0× 유지 · 상단/좌우 경계 클램핑 · 스냅 탐색·진행선 끝점·루페 중심·확정점 동일 좌표)** 을 반영했습니다. 그리고 2026-12-31 **v1.0.2 Android — 원터치 측정(선을 한 번 탭하면 그 선분 하나의 길이·각도를 바로 기록) · 2점 스냅 필터(끝점만 · 같은 레이어) · 호/원 길이** 를 반영했습니다.
같은 `dist/`를 나중에 **Capacitor**로 감싸 Android 앱(`com.ttakdev.ttakdomyeon`)으로 낼 수 있는 구조입니다.

---

## 주요 기능

| 기능 | 내용 |
| --- | --- |
| 파일 열기 | `.dwg` / `.dxf` (버튼·드래그&드롭), 오류 시 친절한 한국어 안내 |
| 기기 보관함 | 연 도면을 **이 기기 브라우저(IndexedDB)에만** 자동 저장 — 최근 연 파일 · ★ 즐겨찾기 · 도면별 마지막 시점/레이어/배경 기억, 즐겨찾기는 목록 상단 고정. 서버 전송 0, 최대 10개 · 총 500MB · 파일당 150MB |
| DWG 파싱 | `@mlightcad/libredwg-web` (GNU LibreDWG **WebAssembly**) — Web Worker 안에서 DWG → DXF 변환 |
| DXF 렌더 | `dxf-viewer` + `three.js` (WebGL) — 한 손가락 이동, 두 손가락 핀치 줌, 마우스 휠 줌, `맞춤` 버튼(도면 둘레 약 8% 여백). **v2.1: XCLIP(SPATIAL_FILTER) 클리핑 · MINSERT 배열 · 60=1 숨김/동결 레이어 필터** 를 패치로 지원. **v2.2: 글자 항상 맨 위 · 미러 텍스트 바로 세움(TEXT/ATTRIB 71 플래그·OCS 음수 법선) · 굵은 폴리라인 리본(40/41/43) · LTYPE 대시 · TrueColor 우선/블록 레이어0 → INSERT 레이어 색 상속 · ATTRIB 글자 폭 계수(41)**. **v2.3: 그리기 계층(중립 채움 < 회색 배경 글자 < 선·유채색 채움 < 흰 글자 < 유채색 글자) · 미러 블록(최상위 INSERT 음수 스케일·반전 OCS·중첩 미러) 안 TEXT/ATTRIB 인스턴스별 바로 세움**. **v2.4: ACAD_TABLE 표(익명 블록 *T… 참조형 + 블록 없는 셀 합성형) · MTEXT 부착점을 글자 높이 기준으로 계산(90°/270° 세로 글자가 선 옆으로 밀리던 문제) · 대각·세로 ALIGNED/FIT 글자 폭(distance) · 정규 웨이트 한글 글꼴 + 한자 대체 글꼴** · **v2.5: 블록 안 꺼진 레이어(자기 레이어 유지)·중첩 블록 60=1 필터·숨긴 INSERT 의 ATTRIB·비가시 ATTRIB/ATTDEF(60·70 OR)·상수 ATTDEF 1회(중복 방지)·점 화살촉 마름모 ◆** · **v2.6: 블록 엔티티 BYLAYER 레이어 이름 대소문자/공백/NFC 정규화 매칭 + 색 없음/미정의 레이어는 INSERT 레이어 색으로 폴백(0=검정→흰색 반전 방지)·중첩 INSERT BYBLOCK 색 상속 · MTEXT 배경 마스크(그룹 90 bit1/bit2·45 여백 배율·63 ACI·421 TrueColor, 마스크는 선 위·글자 아래 tier 2.5, 도면 배경색은 테마 따라감) · WIPEOUT(직사각형/다각형 경계 → 도면 배경색 마스크) · tier 2 안에서 유채색 선·채움을 중립 회색선 뒤에(회색선이 초록 막대를 가르지 않음) · 선 재질 linewidth = 1/픽셀비율(헤어라인 두께 보정)** **v2.12: “얇은 선” 모드 — LWPOLYLINE/POLYLINE 상수폭(43)·가변폭(40/41)·대시 리본을 헤어라인 중심선으로 표시(씬 재빌드 없이 가시성만 전환 · `DxfViewer.SetThinLines`) · 글자/마스크/치수 마커 ◆ 는 그대로** **v2.14: “얇은 선”은 항상 ON 고정 — 설정 창의 ON/OFF 토글 제거 · 과거 `localStorage` 값 무시** |
| 한글 인코딩 | UTF-8(엄격 검출) → `$DWGCODEPAGE`(ANSI_949 등) → euc-kr(CP949) 자동 판별. 번들 TTF(나눔고딕 Regular + Liberation Sans + Noto Sans CJK KR 한자 부분집합)로 렌더 |
| 내장 샘플 | `배관 평면 샘플` DXF — 한글 라벨·치수·5개 레이어(배관·플랜지·치수·문자·중심선). `1,580` 세로 치수 숫자와 치수선을 분리해 겹침 없이 표기 |
| 레이어 | 시트에서 레이어별 ON/OFF + 전체 켜기/끄기. **v2.1: 레이어 이름 검색 + `검색 결과만 켜기/끄기`**(135개 레이어 대응), DXF에서 꺼진 레이어(62<0)는 기본 숨김. **v2.13: 2분할 중에는 활성 창(탭해서 선택)의 레이어를 보여 주고 그 창에만 적용** |
| 2분할 보기 (v2.13) | 하단 탭 바의 **`분할` 1탭 토글** — 켜면 두 창(모바일 기본 **위/아래 50:50**, `@media (min-width: 768px)` **좌/우 50:50**, 얇은 구분선 3px · 활성 창 accent 테두리). 두 창은 **독립적으로 Pan/Zoom**하고, 탭해서 고른 **활성 창**에서 측정·레이어·검색·맞춤이 동작. 보조 창 구석의 **`파일 열기` 버튼 + 현재 파일명 뱃지**로 다른 DWG/DXF를 따로 열어 동시에 비교(보조 창 자체 `snapIndex`·`hiddenLayers`·`units` 독립 · 보조 창 전용 스냅 루페/마커). 같은 파일이면 주 창과 **원본 DXF 바이트를 공유**하고, **분할 OFF 시 보조 뷰어·WebGL·상태를 `Destroy()` 로 즉시 해제** |
| UI 포인트 색상 (v2.13) | 설정 창 안에만 **4종 팔레트** — **`슬레이트`(기본)** 포인트 `#D6DEE8`·배너 `#222936`·보조 `#F1F5F9` / **`엠버 골드`** `#E5A93B`·`#2B2214`·`#FDE68A` / **`안전 주황`** `#E07A38`·`#2B1B12`·`#FED7AA` / **`차분한 블루`** `#5589B8`·`#172536`·`#DBEAFE`. CSS 변수(`--accent`·`--banner-bg`·`--accent-sub`) 기반으로 버튼·배너·측정선·로고에 적용되고 `localStorage ttakdomyeon.palette` 에 저장(기본은 저장값 없이 슬레이트) |
| 측정 | 2점 거리 측정, **mm / m / in** 전환 및 동시 표기, 초기화. **v2.1: 스냅 인덱스는 측정을 처음 켤 때만 생성(진행률 표시)** · **v2.7: 길게 눌러 정밀 포착 루페(3배·십자선·148px 흰 테두리 박스) · OSNAP 끝점□/교차점⊗/중심·중간점○(공간 분할 그리드, OFF·동결·60=1 제외) · 직교(ORTHO) 스냅(±5°, 설정 창 토글·기본 ON) · 실시간 길이/각도/ΔX/ΔY·취소(×)/완료(✓)·상단 안내 바** · **v2.8: 스냅 반경 32 CSS px · INSERT/중첩 블록(BLOCKS) 내부 LINE/LWPOLYLINE/POLYLINE/ARC/CIRCLE/SPLINE/SOLID/3DFACE/POINT 를 삽입점·스케일·회전·기준점·MINSERT·음수 스케일 변환으로 월드에 펼쳐 스냅 인덱스에 반영(중첩 깊이 8·순환 참조 방어·블록 엔티티 600,000 상한·Layer 0 상속·숨김/OFF/동결 제외) · 보조 스냅 수직(PERP ⊥)·최근접(NEAR ◇) · 루페와 도면 양쪽 스냅 종류 라벨** · **v2.9: OCS(210/220/230) 미러 블록·CIRCLE/ARC/LWPOLYLINE/POLYLINE/SOLID 좌표 변환(dxf-viewer 와 일치) · 2D POLYLINE 헤더 (0,0) 자리표시 정점 버그 수정 · 측정 패널/설정 창 `v2.9 · 스냅 준비됨 · 점 … · 선 … · 원 …` 상태 1줄·예외 방어·상한 초과(truncated) 표시 · `1점 · ~` 라벨과 길이 라벨 바운딩 박스 겹침 방지** · **v2.10: 측정 패널 2줄 컴팩트(66px) · 안내문·스냅 진단 1줄 제거(진단은 설정 창 전용) · 상단 안내 바 “1점 선택/2점 선택” · 이전 측정 “기록 N건 ▾” 기본 접힘 토글** · **v2.11: 터치 1손가락 제스처 분리 — 제자리 1초(`LONG_PRESS_MS=1000`) 홀드 → ×3 루페·정밀 포착 / 1초 전 10px 이상 드래그 → 롱프레스 취소 + OrbitControls 1손가락 도면 이동(Pan, 루페 없음) / 짧은 탭 → 점 확정 / 두 손가락 핀치 → 즉시 루페 취소 후 줌·이동 (마우스·펜은 기존 즉시 캡처 유지) · 뷰포트 우선 스냅 인덱스(현재 화면+50% 여유 영역만 수집, 도면 이동 시 자동 재수집, OFF/동결 레이어 빌드 제외) · 최근접·수직 보조 스냅 후보 96개 절단 제거(포인터 32px 반경 안에서 가장 가까운 후보) · X/Y 증가 칸 비례 확장(패널 600px, +12,345.6 mm 까지 잘림 0)** · **v2.12: 스냅 자력(민감도) 3단계 — 약 6px / 보통 10px(기본) / 강 18px(`localStorage ttakdomyeon.snapStrength`, 설정 창 안에서만 선택) · 보조 스냅 수직·최근접 허용 반경 `tol × 0.6`** · **v2.15: 루페 ×5 실제 벡터 재렌더 — 메인 `dxf-viewer` 의 같은 Three.js `scene`·`renderer` 를 재사용해 포인터 중심 ×5 `OrthographicCamera` 로 오프스크린 `WebGLRenderTarget`(백킹 `148 × min(devicePixelRatio, 3)` · MSAA 4×)에 1회 추가 렌더 후 2D 캔버스에 복사(도면 재파싱·두 번째 씬 없음) · `requestAnimationFrame` 스로틀 · 렌더 실패 시에만 `drawImage` 래스터 폴백 · 언마운트/리셋 시 `dispose()` · **스냅 자력 6px 고정**(설정 창 약/보통/강 선택 UI·`localStorage` 읽기/쓰기 제거 · 과거 저장값 무시 · 보조 스냅 `6 × 0.6 = 3.6px`)** · **v2.16: 터치 롱프레스 루페 활성 중 커서 위쪽 52px 오프셋(`TOUCH_OFFSET_Y=52` · 상단/좌우 클램핑) + 드래그 0.5× 미세 조작 감속(`LOUPE_DRAG_SCALE=0.5` · 마우스·펜 0px·1.0×) — 스냅 탐색·진행선 끝점·루페 중심·확정점 동일 좌표** |
| 문자 검색 | TEXT · MTEXT · ATTRIB · DIMENSION 문자열 검색 → 클릭 시 해당 위치로 이동(3초 강조). **v2.1: 문자 인덱스는 검색 시트를 처음 열 때만 생성(로딩·진행률 표시)** |
| 배경 전환 | 검정 ↔ 흰색 (UI도 다크/라이트 테마로 함께 전환, 엔티티 색 대비 자동 보정) |
| PWA | `manifest.webmanifest`, 아이콘 3종, Service Worker 프리캐시(18개 파일, 13MB) → 오프라인 새로고침·오프라인 샘플 열기 동작 |
| 정보 | 개인정보 처리 방식, 라이선스 고지(GPL-3.0 등), GitHub 소스 코드 링크(`ttakdev/ttakdomyeon`), 딱공수 소개 카드 |

### 딱공수 조용한 홍보 (외부 광고 0 · 팝업 0 원칙은 그대로)

| 위치 | 형태 |
| --- | --- |
| ① 빈 화면 하단 | 미니 배너 카드 — `딱공수 · 0.125 공수·실수령 계산기` (`쓰던 어플 공수 옮기기 · 1초 컷 공수 등록 · 예상 실수령액`) |
| ② 도면 열람 화면 | 초슬림 1줄 바(높이 30px, 레이아웃 흐름 안이라 캔버스를 가리지 않음) — `×`로 세션 동안 숨김(`sessionStorage`) |
| ③ 정보 모달 | `딱공수 - 공수계산기·실수령 계산` 소개 카드 + `딱공수 소개 보기` |

- 홍보 문구에는 **"광고 없음" 표현을 쓰지 않습니다**(딱공수에는 실제 하단 배너 광고가 있음).
- 딱공수 소개 팝업의 기능 불릿은 사용자가 확정한 4줄입니다: **쓰던 어플 공수 그대로 옮기기 · 1초 컷 공수 등록 · 예상 실수령액 미리 계산 · 0.125 공수까지 오차 없이** (연간 달력·로컬 백업 같은 기본 기능 문구는 제외).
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
npm install       # postinstall 이 patches/dxf-viewer-1.0.51 를 node_modules 에 자동 적용
npm run patch     # (선택) dxf-viewer 패치만 다시 적용 — 멱등
npm run dev       # 개발 서버 (패치·자산 준비 포함)       http://127.0.0.1:5173
npm run build     # dist/ 생성: 자산 준비 → tsc --noEmit → vite build → sw.js 프리캐시 생성
npm run preview   # dist/ 미리보기 (vite preview)
npm run verify    # dist/ 실측 E2E (Playwright headless Chromium + 내장 HTTP 서버, 종료 시 서버 자동 정리)
```

- **Node 20+** 필요.
- `npm run build` 첫 단계(`scripts/prepare-assets.mjs`)가 아래를 자동 생성합니다.
  - `public/libredwg/libredwg-web.js` + `libredwg-web.wasm` (node_modules의 `@mlightcad/libredwg-web/wasm` 복사)
  - `public/fonts/NanumGothic-Regular.ttf`, `LiberationSans-Regular.ttf`, `NotoSansCJKkr-Hanja-Regular.ttf` (+ `public/licenses/OFL-*.txt`)
  - `public/samples/piping-sample.dxf` (`scripts/gen-sample-dxf.mjs`)
- 샘플 도면을 고치면 `npm run sample` → `npm run build`.
- PWA 아이콘은 `npm run icons` (Python Pillow, `scripts/make-icons.py`).
- `npm run verify` 준비물: `npx playwright install chromium` (또는 `--with-deps`, root 환경). `test-fixtures/*.dwg`가 없으면 DWG 검증 5개는 자동으로 건너뜁니다.
- `npm run verify` 는 시작할 때 `scripts/gen-stress-dxf.mjs` 로 재현 픽스처(`test-fixtures/xclip-basic.dxf`, `test-fixtures/stress-135layers.dxf`, `test-fixtures/v22-display.dxf`, `test-fixtures/v23-display.dxf`, `test-fixtures/v24-display.dxf`, `test-fixtures/v25-display.dxf`, `test-fixtures/v26-display.dxf`, `test-fixtures/v27-display.dxf`, `test-fixtures/v28-display.dxf`, `test-fixtures/v29-display.dxf`, `test-fixtures/v29-large-origin.dxf`, `test-fixtures/v211-huge-snap.dxf`, `test-fixtures/v212-display.dxf`, `test-fixtures/v213-display.dxf`)를 새로 만듭니다. `v213-display.dxf` 는 v2.13 2분할·팔레트 검증용 익명 도면(레이어 `V213-A`/`V213-B`/`V213-C` · 사각 프레임 LINE 4 · 원 · 수평선 · 닫힌 LWPOLYLINE · TEXT `V213 SPLIT` · 엔티티 8 · 문자 1)입니다. `v211-huge-snap.dxf` 는 v2.11 뷰포트 우선 스냅(대형 도면 상한 초과 근본 해소) 검증용으로, 앞쪽(원점 부근)에 더미 LINE 1,200개를 두고 맨 뒤쪽 구역(BX=500000)에 무색·회색 사각 기둥(닫힌 LWPOLYLINE·LINE 4개)·빨간 구조물 교차선·조밀 수평선 150개(최근접 후보 96개 초과)를 익명 도형으로 배치한 파일입니다. `v212-display.dxf` 는 v2.12 스냅 자력 축소(10px)·허공 자유점·얇은 선 검증용 익명 도면으로, 빨간 트러스(레이어 `V212-RED` — 상수폭 43=80/60/50 LWPOLYLINE·가변폭 40/41 300→30·선 굵기 370=211·50 LINE 2개)와 스냅 시험 도형(레이어 `V212-SNAP` — 긴 수평선 `H_LINE`, 원 중심 (1000,-3200), 교차 (3500,-3600), 45° 대각선 `DIAG`)을 담고 있습니다. `v29-display.dxf` 는 v2.9 OCS(210=(0,0,-1)) 미러 INSERT(일반·rot90·중첩)·B_BOLT·B_TEE·B_POLY(2D POLYLINE VERTEX/SEQEND)·BLOCKS 섭션을 ENTITIES 뒤에 둔 파일·대소문자 블록명(`B_LOWER`↔`b_lower`)·최상위 OCS POLYLINE/LWPOLYLINE/CIRCLE/ARC 를 익명 도형(`V29-…`)으로 재현한 검증 전용 도면입니다(v2.10 측정 UI 다이어트 검증도 같은 `v29-display.dxf` 를 사용합니다). `v29-large-origin.dxf` 는 도면 좌표 1,500,000 / 2,300,000 의 큰 원점에서 `GetOrigin()` 보정·OCS 미러 블록·렌더 씬 정점 교차 검증용입니다. `v28-display.dxf` 는 v2.8 블록 내부 스냅(INSERT · 회전 90°×0.5 · 음수 스케일 미러 · 기준점 100,100 중첩 INSERT(2× · 1.5×90°) · MINSERT 2×2 · 순환 참조 블록 · Layer 0 상속 `V28-BLK`/`V28-INNER` · 숨긴 INSERT/60=1/OFF/동결 제외)과 보조 스냅(PERP/NEAR 선분·원·블록 내부)을 익명 도형(`V28-…`, `B1`·`B_NEST_IN`·`B_NEST_OUT`·`B_HIDE`·`B_DOT`·`B_CYCLE`)으로 재현한 검증 전용 도면입니다. `v27-display.dxf` 는 v2.7 정밀 측정(끝점·교차점·중심/중간점 OSNAP, OFF 레이어·동결·숨김 60=1 제외, 직교 축 위 교차 좌표)을 익명 도형(`V27-MAIN`·`V27-OFF`·`V27-FROZ`·`V27-SNAP`)으로 재현한 검증 전용 도면입니다. `v26-display.dxf` 는 v2.6 3종(초록 막대 HATCH 블록 10종 — 레이어 0·BYBLOCK·ACI·TrueColor·대소문자 레이어·색 없는 레이어·미정의 레이어·중첩 INSERT·SOLID·인스턴싱 60회 · MTEXT 배경 마스크 5종(도면 배경색/ACI/TrueColor/회전/없음) · WIPEOUT 직사각형·다각형)을 익명 도형으로 재현한 검증 전용 도면입니다. `v25-display.dxf` 는 v2.5 숨김 객체·겹침 글자·치수 마커 2종(파이프랙 블록 안 60=1 중첩 라벨·블록 내부 꺼진 레이어 글자·ATTRIB 비가시 플래그/60+70 순서/자기 레이어 OFF/숨긴 INSERT·상수·비상수 ATTDEF·`_DOT` 마름모 치수 마커)을 익명 도형(`RACK-A`·`L:500 (Q00/00/2.0)`·`H-OFF-BLK` 등)으로 재현한 검증 전용 도면입니다. `v24-display.dxf` 는 v2.4 3종(ACAD_TABLE 블록 참조형·셀 합성형 · 한자 對外秘/機密/圖面 + 대조군 ??? · 90°/270° 세로 글자 정렬·widthFactor·MTEXT 부착점)을 익명 도형으로 재현한 검증 전용 도면입니다. `v23-display.dxf` 는 v2.3 3종(회색 배경 글자 가림·텍스트 높이 스케일 감사·미러 블록 내부 TEXT)을 익명 도형으로 재현한 검증 전용 도면입니다. `v22-display.dxf` 는 v2.2 표시 버그 5종(미러 텍스트·글자 위/선 뒤·굵은 파란 대시 테두리·TrueColor/레이어0 색·글자 폭 계수)을 모두 익명 도형으로 재현한 검증 전용 도면입니다. `node scripts/gen-stress-dxf.mjs --big` 은 성능 실측용 31.8MB·23만 엔티티 변형(`stress-270k.dxf`)도 만듭니다(모두 `.gitignore` 대상, 커밋 안 함).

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
│  ├─ fonts/                   (prepare-assets 생성) 나눔고딕 Regular, Liberation Sans, Noto Sans CJK KR 한자 부분집합(1.5MB)
│  ├─ libredwg/                (prepare-assets 생성) Emscripten 글루 + WASM 7.7MB
│  ├─ licenses/                OFL 고지
│  └─ samples/piping-sample.dxf (gen-sample-dxf 생성, 8.4KB)
├─ resource/
│  ├─ fonts/                   원본 TTF (public으로 복사됨)
│  └─ licenses/OFL-1.1.txt
├─ patches/
│  ├─ dxf-viewer-1.0.51/       dxf-viewer 원본 수정 파일(MPL-2.0 고지용 소스) — v2.4 기준 src/ 13개 파일(BatchingKey·DxfScene·DxfViewer·TextRenderer·index.d.ts·parser 8개[table.js 신규])
│  └─ dxf-viewer-1.0.51.diff   사람이 읽는 unified diff
├─ scripts/
│  ├─ apply-patches.mjs        위 패치를 node_modules/dxf-viewer 로 복사(postinstall·build 전)
│  ├─ prepare-assets.mjs       자산 복사·생성
│  ├─ gen-sample-dxf.mjs       내장 샘플 배관 평면 DXF 생성기
│  ├─ gen-stress-dxf.mjs       재현 픽스처(XCLIP·MINSERT·135레이어·수만 엔티티 + v2.2 표시 버그 5종 + v2.3 그리기 계층·높이 감사·미러 블록 + v2.4 표·한자·세로 글자) 생성기
│  ├─ postbuild-sw.mjs         dist/sw.js 프리캐시 Service Worker 생성
│  └─ make-icons.py            PWA 아이콘 생성
├─ src/
│  ├─ main.tsx                 테마 초기화 → React 마운트 → SW 등록
│  ├─ App.tsx                  상태·열기 파이프라인·레이아웃
│  ├─ config.ts                ★ TTAKGONGSU_STORE_URL / GITHUB_REPO_URL 상수
│  ├─ types.ts
│  ├─ styles.css               모바일 우선 · 다크/라이트 테마
│  ├─ lib/
│  │  ├─ useDxfViewer.ts       DxfViewer 생성·테마 배경·렌더러 픽셀 비율 상한(setViewerPixelRatio)
│  │  ├─ storage.ts            기기 내부 보관함(IndexedDB `ttakdomyeon-local`) — 최근 파일·즐겨찾기·시점/레이어/배경, 상한·정리
│  │  ├─ dwg.ts                DWG 워커 클라이언트, 스냅 조회 함수, 단위 변환
│  │  ├─ dxfScan.ts            DXF 바이트를 직접 훑는 경량 스캐너 — 스냅/문자 인덱스 지연 생성, 헤더 빠른 읽기
│  │  ├─ snap.ts               OSNAP 공간 분할 그리드·보조 스냅·스냅 자력 3단계(6/10/18px)
│  │  ├─ snapStatus.ts         스냅 상태 1줄 서식
│  │  ├─ theme.ts              v2.13 UI 포인트 색상 팔레트 4종 정의·localStorage 파싱
│  │  ├─ encoding.ts           UTF-8 / $DWGCODEPAGE / EUC-KR 판별, 시그니처 검사
│  │  └─ pwa.ts                Service Worker 등록(프로덕션·비 Capacitor만)
│  ├─ workers/
│  │  ├─ dwg.worker.ts         GNU LibreDWG WASM으로 DWG → DXF
│  │  └─ dxf.worker.ts         dxf-viewer.SetupWorker()
│  └─ components/
│     ├─ Header.tsx  EmptyState.tsx  ViewerStage.tsx  Toolbar.tsx  MeasurePanel.tsx
│     ├─ Vault.tsx  RecentSheet.tsx  빈 화면 보관함 섹션 · 도면 위 보관함 시트
│     ├─ FolderPanel.tsx      Android 앱 전용 도면 폴더(SAF) · ★ 즐겨찾기 상단 고정 · 원본 삭제 확인 팝업
│     ├─ Sheet.tsx  LayersSheet.tsx  SearchSheet.tsx  Modal.tsx  InfoModal.tsx
│     ├─ Promo.tsx             딱공수 ① 미니 배너 · ② 초슬림 바 · ③ 정보 카드 · 소개 팝업 · 스토어 안내
│     └─ Icons.tsx
├─ e2e/verify.mjs              실측 검증 스크립트 (v1.0.0: v2.16 441개 갱신 + v1.0.0 신규)
├─ capacitor.config.ts         Capacitor Android 설정 (com.ttakdomyeon.app · 딱도면 · webDir dist)
├─ android/                    Android Studio 프로젝트 (Capacitor 9 · TtakFileBridgePlugin.java · mipmap/스플래시)
├─ AAB_빌드_실행.bat           PC 원클릭 AAB 빌드 (npm build → cap sync → gradlew bundleRelease)
├─ README_ANDROID_BUILD.md     Android 빌드·서명·Play 업로드 가이드
├─ test-fixtures/              공개 테스트 DWG 3종 + EUC-KR DXF + 잘못된 파일 + 생성 픽스처(xclip-basic·stress-135layers·v22-display, e2e용·gitignored·dist 미포함)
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
   **v2.1**: `retainParsedDxf: false` — 거대한 parsedDxf 객체를 워커→메인으로 복사하지 않는다. 엔티티/문자 수는 씬을 만들며 센 값(`viewer.GetStats()`)을 쓰고, 헤더($ACADVER/$INSUNITS)는 DXF 앞부분에서 읽는다.
   스냅 인덱스(끝점·중점·중심)와 문자 인덱스는 보관한 **DXF 바이트**에서 `src/lib/dxfScan.ts` 로 **필요할 때만**(측정 모드 첫 진입 / 검색 시트 첫 열기) 청크 단위로 생성한다.
   `dxf-viewer` 는 `patches/dxf-viewer-1.0.51` 패치로 XCLIP(SPATIAL_FILTER) 클리핑·MINSERT·텍스트 높이 0 폴백을 적용해 쓴다.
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

## Android 앱 (v1.0.0 · Capacitor) — 완료

- 패키지명 **`com.ttakdomyeon.app`** · 홈 화면 이름 **딱도면** · `versionCode 1` / `versionName "1.0.0"` · **Capacitor 9** (`@capacitor/core` · `@capacitor/cli` · `@capacitor/android`)
- 설정: `capacitor.config.ts` (`appId`, `appName: '딱도면'`, `webDir: 'dist'`) · `android/` Android Studio 프로젝트 · `dist/` 를 앱 번들 안에 통째로 넣는 **100% 오프라인 자립 번들**
- 빌드·서명·Play 업로드 절차: **[`README_ANDROID_BUILD.md`](./README_ANDROID_BUILD.md)** — PC 에서 **`AAB_빌드_실행.bat`** 더블클릭(`npm run build` → `npx cap sync android` → `gradlew.bat bundleRelease`)
- Android 기능 (모두 SAF 기반 · **`MANAGE_EXTERNAL_STORAGE` 없음** · 저장소 권한 미선언):
  - **`.dwg` / `.dxf` 탭 → 딱도면 바로 열기** — `AndroidManifest.xml` `ACTION_VIEW`(content:// · file:// · 도면 MIME · `.*\.dwg/.dxf`) → `TtakFileBridgePlugin.handleOnNewIntent()` → JS `fileOpened` 이벤트 → `nativeReadFile()` → `openFile()`
  - **도면 폴더 1회 허용** — `ACTION_OPEN_DOCUMENT_TREE` + `takePersistableUriPermission` → `listFolder()` 가 폴더(하위 폴더 포함 · 최대 500개 · 깊이 6) 안의 `.dwg / .dxf` 를 모아 `FolderPanel.tsx` 에 표시
  - **파일 수정 날짜 + 용량 표시** (`YYYY.MM.DD HH:mm` · `KB/MB`) · **최신순 기본 정렬**
  - **오른쪽 ★ 즐겨찾기** — 별도 탭 없이 목록 맨 위 고정 · `localStorage ttakdomyeon.folder.favorites`(로컬 저장 · 권한 0)
  - **SAF 허용 폴더 안 원본 파일 삭제** — × → **확인 팝업 필수**(`folder-delete-modal`) → `DocumentsContract.deleteDocument`
  - **최근 도면** — 기존 IndexedDB 보관함(`ttakdomyeon-local`) 자동 저장 · 목록에서 빼기(×) · ★ 즐겨찾기 상단 고정
  - **아이콘** — 확정 CAD 아이콘 3종(`public/icons/`) → Android `mipmap-*`(레거시 · 원형 · 적응형 `ic_launcher_foreground`) + 어두운 스플래시 (`scripts/make-android-icons.py`)
  - **`정보(i)` 창** — 딱공수 소개 옆 **현장꿀팁연구소** 유튜브 1줄 링크(`https://www.youtube.com/@fieldtip_lab`)
  - **결제/후원 없음** (Play Billing · 광고 SDK 미포함)
- GPL-3.0 앱이므로 스토어 등록 시 앱 내 라이선스 고지와 소스 코드 링크(정보 모달)가 유지되어야 합니다.
  스토어 설명/데이터 보안 양식에는 "도면 데이터 수집·전송 없음(기기 내 처리), 광고 없음"으로 기재.

---

## 알려진 한계 (1단계 MVP)

- **SHX 폰트 미지원**: DXF의 TXT/SHX 스타일은 무시되고 번들 TTF(**나눔고딕 Regular → Liberation Sans → Noto Sans CJK KR 한자 부분집합** 순 fallback)로 대체 렌더됩니다.
  글꼴에 없는 글자는 대체 문자 `?` 로 그려지고 경고(토스트/콘솔 warn)만 남습니다. 한글 11,172자(나눔고딕)는 모두 포함, 그리스 문자(Φ 등)는 Liberation Sans가 보완합니다.
  **v2.4 한자**: 한국 도면에 쓰는 KS X 1001 한자(CP949 로 인코딩되는 4,620자, `對外秘`·`機密`·`圖面` 등)와 부호를 담은 1.5MB 경량 부분집합 글꼴을 기본 포함합니다(오프라인 동작, 요청은 로컬 파일뿐). **KS X 1001 밖의 한자(중국 간체·일본 전용 한자 등)는 이 글꼴에 없어** 지금처럼 `?` 로 그려집니다 — 더 넓은 한자권 도면이 필요하면 `scripts/subset-hanja-font.py` 로 전각 CJK(약 7MB) 부분집합을 만들어 `resource/fonts/NotoSansCJKkr-Hanja-Regular.ttf` 를 바꿔치기하면 됩니다(프리캐시 용량을 고려해 기본은 한국 한자만).
  v2.4에서 글꼴을 두꺼운 Bold 에서 **정규 웨이트(NanumGothic Regular)** 로 바꿔 캐드 기본 얇은 글씨에 가깝게 맞췄습니다(글자폭·높이는 그대로, 획만 얇아짐).
- **얇은 선(v2.12, v2.14 항상 ON 고정)**: 굵은 폴리라인(폭 43/40/41·대시 리본)의 폭 정보가 보이지 않고 항상 헤어라인 중심선으로만 보입니다(v2.14: 설정 창 ON/OFF 토글 제거 · 과거 `localStorage` 값과 무관하게 항상 ON — 도면에 지정된 폭 리본대로 보는 방법은 없습니다). 씬에 리본과 중심선을 함께 담으므로 굵은 폴리라인이 많은 도면은 메모리를 더 씁니다. 선 굵기 `lineweight`(370)는 미지원 그대로입니다(굵게 보이던 원인은 폴리라인 폭 리본).
- **루페 벡터 실렌더(v2.15)**: 루페는 같은 `dxf-viewer` 씬·렌더러로 오프스크린 `WebGLRenderTarget`(MSAA 4× · 백킹 `148 × min(devicePixelRatio, 3)`)에 한 번 더 그린 뒤 `readRenderTargetPixels` 로 읽어 2D 캔버스에 복사합니다. 동기 픽셀 읽기라 일부 GPU 드라이버에서 성능 경고가 뜰 수 있고, 렌더러 손실 등으로 실패하면 종전 `drawImage` 래스터 확대로 조용히 폴백합니다. 실물 대형 도면·현장 단말 실기는 익명 소형 픽스처 + 헤드리스 Chromium 기준으로만 검증했습니다.
- **스냅 자력(v2.15)**: 6 CSS px 고정이라 v2.12 의 약(6)/보통(10)/강(18) 선택은 없습니다(더 넓은 자력이 필요해지면 코드 상수 `SNAP_RADIUS_PX` 를 바꿔야 합니다). 보조 스냅(PERP·NEAR)은 3.6px 입니다.
- **터치 오프셋·감속(v2.16, v1.0.0 0.75)**: 52px 위쪽 오프셋과 0.75× 감속은 터치 롱프레스 루페(`pointerType === 'touch'`)에만 적용됩니다. 마우스·펜은 종전처럼 오프셋 0px·1.0× 이고, 짧은 탭·1손가락 Pan은 오프셋 없이 기존과 같습니다. 상수는 `ViewerStage.tsx` 의 `TOUCH_OFFSET_Y`(52) · `LOUPE_DRAG_SCALE`(0.75) 입니다.
- **2분할 보기(v2.13)**: 같은 파일을 두 창에 열 때 원본 DXF 바이트는 공유하지만 `dxf-viewer` 가 뷰어마다 워커 파싱·WebGL 씬을 만들므로 파싱 결과 객체 자체는 공유하지 않습니다 — 21MB급 도면을 2분할하면 메모리·GPU 부하가 그만큼 늘어납니다(실물 대형 도면 실기 미검증). 보조 창에서 따로 연 도면은 보관함(IndexedDB)에 자동 저장하지 않고, 2분할 상태·보조 창 파일·시점은 새로고침 후 유지되지 않습니다. 두 창의 카메라 동기화(함께 이동)는 없습니다(독립 이동만). 보조 창의 문자 검색은 보조 도면의 문자 인덱스를 따로 만듭니다.
- **dxf-viewer 자체 한계**: 선 굵기(lineweight)·투명도 미지원, 텍스트 스타일(굵기·폭·MTEXT 인라인 폰트)·고급 해치 옵션 미지원, Paper space/레이아웃/뷰포트 미지원. **v2.2**: LINE·POLYLINE·ARC·CIRCLE·ELLIPSE 의 LTYPE 대시와 폴리라인 폭(40/41/43)은 지원하지만 선 굵기(370)·문자 포함 복합 LTYPE·MTEXT 배경 마스크·WIPEOUT 은 미지원. **v2.3**: 그리기 순서는 색 분류 기반 고정 계층이다(회색 글자는 모든 선 아래). 미러 블록 안 **MTEXT** 는 바로 세우지 않고 그대로 미러된다(TEXT/ATTRIB 만 인스턴스별 보정). **v2.4**: MTEXT 인라인 높이(`\H`)·폭(`\W`) 코드와 STYLE 글꼴 파일 지정은만). 문자·도형 부착점·줄 간격·방향 벡터·회전은 정확). **MTEXT 부착점 보정**으로 위치가 달라졌다: 예전에는 줄 전체 높이(5/3×글자높이)를 상자로 써서 MIDDLE/BOTTOM 부착 글자가 약 1/3 글자높이만큼 위(90° 회전 시 왼쪽)로 밀려 있었다.
- **미지원/미검증 엔티티**: XREF, IMAGE/OLE, 3D 솔리드·ACIS(REGION/3DSOLID), 일부 동적 블록. DIMENSION은 선형 치수 위주로만 렌더. **v2.4**: `ACAD_TABLE` 표는 DXF 가 담은 익명 블록(`*T…`)을 그대로 그리는 것을 우선하고, 블록이 없으면 열 너비(142)·행 높이(141)·셀 문자(302/300/1)로 테두리와 글자를 합성한다(합성 표의 글자 크기는 행 높이 0.6배·셀 폭 안으로 추정, 병합 셀·셀별 정렬·테두리 스타일은 블록이 있을 때만 정확). `TABLESTYLE` 의 머리글/타이틀 행 구분은 반영하지 않는다.
- **한글 실무 DWG 미검증**: DWG 변환은 공개 테스트 DWG 3종으로 검증했고(아래 표), 한글 텍스트는 DXF(UTF-8·CP949)로 검증했습니다. R2000(ANSI_949) 또는 R2007+ 유니코드 **한글 DWG 실물 도면**으로 추가 확인이 필요합니다.
- **대형 도면(v2.1)**: 파싱·장면 준비는 워커에서 하고, 스냅/문자 인덱스는 측정·검색을 처음 쓸 때만 원본 DXF 바이트에서 만든다(23만 엔티티 기준 스냅 ~0.4초 · 문자 ~0.2초, PC/헤드리스 실측). 그래도 20MB급 DWG는 DXF로 바꾸면 수십~수백 MB이고 **장면 업로드·렌더 비용은 GPU 성능에 좌우**되므로, 어떤 도면이든 브라우저 탭 메모리 한도에 종속됩니다. 모바일 DPR 3에서는 렌더러 픽셀 비율을 도면 크기에 따라 2(소형) / 1.25(6만 엔티티 초과)로 제한합니다.
- **XCLIP 한계(v2.1)**: `SPATIAL_FILTER` 의 평면(XY) 경계(사각형 2점 또는 다각형)만 지원합니다. **반전 클립(Invert clip)은 지원하지 않습니다** — SPATIAL_FILTER 의 290=1 이면 클립을 적용하지 않고 블록 전체를 그립니다. 다만 AutoCAD는 DXF 파일에 반전 여부를 290이 아니라 별도 XRECORD 로 적으므로, AutoCAD가 만든 반전 클립 파일은 이를 감지하지 못해 일반 클립(안쪽만 표시)으로 그려질 수 있습니다. 앞/뒤 깊이 클립(72/73)은 무시합니다. 클립은 최상위 INSERT 에만 적용되고, 블록 안에 중첩된 클립 INSERT 는 클립하지 않습니다. 클립된 블록은 인스턴싱 대신 클립된 지오메트리로 펼쳐 그리므로 같은 블록을 크게 배열한 경우 메모리가 늘 수 있습니다.
- **libredwg DXF 출력 한계**: XCLIP 은 DWG의 확장 사전(`ACAD_XDICTIONARY → ACAD_FILTER → SPATIAL → SPATIAL_FILTER`)이 `dwg_write_dxf` 결과에 그대로 실려야 동작합니다. LibreDWG 의 `SPATIAL_FILTER`·확장 사전 출력은 소스상 지원되지만, **원본 21MB 현장 DWG 파일이 없어 실제 파일로 끝까지 확인하지는 못했습니다**(재현 DXF 픽스처로만 검증).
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

## v1.0.4 (2027-01-01) — 카톡·외부 앱 도면 열기 수리 · 최근 도면 자동 등록 · 도면 폴더 연결 1탭 안내

현장에서 **카카오톡 등 외부 앱에서 받은 .dwg/.dxf 를 탭했을 때 딱도면으로 열리지 않던 문제**(v1.0.0~v1.0.3)를 근본 수리하고, 외부에서 연 도면이 **「최근 연 파일」에 자동으로 남도록** 했습니다. `versionCode 5` · `versionName "1.0.4"` · `APP_VERSION = '1.0.4'`.

### 1) Manifest — 외부 앱에서 .dwg/.dxf 열기 (`android/app/src/main/AndroidManifest.xml`)
- **pathPattern 역슬래시 2개(공식 문서 기준)** — Android 공식 문서(`<data>` 요소 · `pathPattern`)는 XML 에서 리터럴 점(`.`)을 `.` 앞 역슬래시 2개(`.*\\.dwg` 처럼)로 적으라고 못 박고 있다(aapt2 가 XML 리터럴을 풀어 패턴에 `\\.` 로 전달 · 역슬래시 1개는 패턴에서 임의 문자 와일드카드가 되어 버린다). 이름에 점이 여러 개인 파일(`a.b.dwg`)을 위한 `.*\\..*\\.dwg` · `.*\\..*\\..*\\.dwg` 와 대문자 `.DWG`/`.DXF` 패턴을 함께 두었습니다. Android 12(API 31)+ 에서는 역슬래시 없는 **`android:pathSuffix`**(.dwg · .dxf · .DWG · .DXF · .Dwg · .Dxf)를 병행합니다(minSdk 26 은 pathPattern, 31+ 는 pathSuffix 까지 함께 봄).
- **MIME 필터 확장** — 도면 전용 MIME(`application/acad` · `x-acad` · `dwg` · `x-dwg` · `image/vnd.dwg` · `image/x-dwg` · `application/dxf` · `x-dxf` · `image/vnd.dxf`)은 경로와 무관하게, `*/*` 와 `application/octet-stream` 은 **경로가 .dwg/.dxf 로 끝날 때만** 받습니다(과도한 파일 가로채기 방지).
- **공유(ACTION_SEND) 수신 필터 추가** — 도면 전용 MIME + `application/octet-stream` 만(`*/*` 없음). 저장소 권한 추가 0 (`INTERNET` 만).

### 2) TtakFileBridgePlugin — 콜드 스타트·확장자 검증·대용량 스트리밍 (`android/app/src/main/java/com/ttakdomyeon/app/TtakFileBridgePlugin.java`)
- `load()` 에서 `getActivity().getIntent()` 로 **콜드 스타트 진입 인텐트**를 꺼내고 `handleOnNewIntent` 와 같은 창구로 처리합니다. 같은 인텐트 인스턴스·같은 URI 가 1.5초 안에 두 번 오면 무시해 **중복 전달**을 막습니다.
- `ACTION_VIEW`(data) 와 **`ACTION_SEND`(`EXTRA_STREAM`·ClipData)** 를 모두 받습니다.
- `OpenableColumns.DISPLAY_NAME` 의 실제 확장자(.dwg/.dxf, 대소문자 무시)로 검증하고, 확장자 없는 `octet-stream` URI 는 첫 64바이트로 판별합니다(DWG `AC10xx` · DXF `0/SECTION` · `AutoCAD Binary DXF`). 지원 외 파일은 크래시 없이 **`fileOpenRejected`** 이벤트로 「DWG 또는 DXF 파일만 열 수 있어요.」 안내만 보냅니다.
- **내부 캐시(opened/)로 스트리밍 복사** — 128KB 버퍼로 작업 스레드에서 복사합니다(전체 `byte[]` 적재 없음 · UI 멈춤 방지). `fileOpenProgress` 로 진행률을 보내고, 캐시는 **450MB·12개 LRU** 로 정리합니다. 복사한 파일 경로(`path`)를 돌려줘 임시 content URI 가 만료돼도 다시 열 수 있습니다.

### 3) JS — 최근 도면 자동 등록 + 폴더 연결 1탭 안내 (`src/App.tsx` · `NativeHome.tsx` · `lib/native.ts` · `lib/nativeRecent.ts`)
- 외부 앱에서 연 도면을 받으면 **`최근 연 파일`**(`ttakdomyeon.recent.v101`)에 자동 등록합니다(`cachePath` = 내부 캐시 사본 경로). 목록에서 다시 열면 캐시 사본으로 열고, 캐시가 정리됐으면 「캐시가 정리되어 열 수 없어요 … 카톡에서 다시 열어 주세요」 토스트를 보여 줍니다.
- 도면 폴더가 아직 없을 때 — **홈**에는 목록 위 얇은 1탭 「도면 폴더 연결하기」 배너(`native-folder-connect-banner`)를, **외부에서 연 도면을 보는 중**에는 상단 바 아래 얇은 1줄 안내(`viewer-folder-connect`, 닫으면 세션 동안 숨김)를 보여 줍니다. 둘 다 기존 폴더 설정 안내(Download 힌트)·`pickFolder` 를 재사용하며, 파일 1개 열기로 상위 폴더 권한을 자동 획득하는 동작(Scoped Storage 위반)은 넣지 않았습니다.
- 대용량 복사 중에는 「도면을 준비하는 중… N%」 진행률 배너(`open-progress`)를 보여 줍니다.

- **검증(v1.0.4, 2027-01-01)**: `npm run verify` **557 / 557 PASS** (v1.0.4 신규 21건 포함 — Manifest 파싱·pathPattern 역슬래시 2개(공식 문서 기준)·다중 점·pathSuffix/minSdk 26·MIME·ACTION_SEND·권한 7건, 플러그인 콜드 스타트·중복 방지·ACTION_SEND·확장자/첫 바이트 검증·스트리밍·진행률·LRU 3건, 버전 일치 1건, 브라우저 실동작 10건 · 콘솔/페이지 에러 0 · 외부 요청 0) · `verify:v102` 27/27 · `npm test` 22/22 · `cap sync android` 0오류(환경 shim) · 1-c·1-d·1-f·닫기 확인 팝업 회귀 0건. 로그 `tmp/ttak_v104_verify3.log`. Manifest pathPattern 역슬래시 2개 교정에 맞춰 Manifest 검증 3건(파싱·경로패턴·매칭)도 같은 기준으로 갱신(2027-01-01).

## v1.0.3 (2027-01-01) — 레이어 스마트 정렬 · 치수 마스크 반투명/최소 여백 · 글씨 높이 보정 · 로딩 진행률/캐시

현장 지적 3건 — ① 레이어 160개 알파벳 탐색 불편(1-c) ② 확대 시 치수 글씨 과대 + 검정 배경 마스크가 초록 찬넬·치수선을 가림(1-d) ③ 25.3MB 도면 로딩이 오래 걸리고 스피너가 멈춘 듯 보임(1-f) — 과 도면 닫기 확인 팝업 복원(로딩 시간 경고 문구만 제거)을 반영했습니다. 실제 현장 캡처·도면은 저장소에 넣지 않고 익명 합성 픽스처(`v103-layers.dxf` · `v103-dim-mask.dxf`)로만 검증했습니다.

### 1-c 레이어 스마트 정렬 (`src/lib/layerSmart.ts` · `LayersSheet.tsx` · `App.tsx`)
- **별표(핀) 고정** — 레이어 행 오른쪽 ★ 를 누르면 `고정` 그룹 맨 위로(누른 순서). `localStorage ttakdomyeon.layers.pins.v1`.
- **클릭 학습** — 사용자가 실제로 누른 레이어(2점 측정 스냅 · 원터치 선택 · 선 탭 · 레이어 토글)를 `ttakdomyeon.layers.learned.v1` 에 횟수·시각으로 기록해 `자주 본`(최대 8개)에 상단 배치. 시트를 연 순간의 학습 스냅샷으로 정렬하므로 토글할 때마다 목록이 튀지 않는다.
- **2순위 정렬** — 유채색 레이어 우선 → 객체(정점) 수 많은 순 → 이름순. `DxfViewer.GetLayers` 가 레이어별 `objectCount`·`vertexCount` 를 함께 돌려준다.
- **`꺼진 것만` 칩** — 기본 꺼짐. 켜면 꺼진 레이어(빈 레이어 제외)만 스마트 순서로. 처음부터 꺼져 있던 레이어(62<0)는 기본 목록 상단이 아니라 `꺼진 레이어` 그룹에 선다.
- **접힘 섹션** — 빈 레이어(객체 0개)와 `DEFPOINTS` 는 `빈 레이어 · DEFPOINTS` 접힘 섹션(기본 접힘)으로 내린다(`GetLayers(false)` 로 빈 레이어까지 수신).
- **선 콕 탭 → 레이어 액션** — 일반 보기(측정 꺼짐)에서 도면의 선을 짧게 탭하면(끌기·핀치·비활성 창 전환 탭·400ms 초과 제외) 그 선의 레이어 이름과 `이 레이어만 보기` / `이 레이어만 끄기` 팝업. 스냅 인덱스는 처음 탭할 때 지연 생성한다.
- **검색 결과 일괄 켜기/끄기**는 기존 검색 액션 그대로 · `고정·자주 본 초기화` 버튼 추가.
- v1.0.2 UI 4건(설정 3섹션 · 측정 버튼 하단 이동 · 원터치 롱프레스 루페 · 폴더 안내 상시 표시)과 기존 기능은 그대로다.

### 1-d 치수 문자 배경 마스크 반투명 · 최소 여백 · 글씨 높이 보정 (dxf-viewer@1.0.51 패치)
- **마스크 반투명 0.58** — `DxfViewer._MakeMaskMaterialTransparent`: three.js 는 `transparent:true` 재질을 불투명 객체 뒤에 몰아 그려 글자 위로 마스크가 덮이므로, 불투명 목록과 그리기 tier(2.5: 선 < 마스크 < 글자)를 유지한 채 `CustomBlending` 으로 알파 블렌딩한다(프래그먼트 셰이더 `opacity` 균등). MTEXT 배경 채움·WIPEOUT 모두 0.58 → 뒤 선이 42% 로 비쳐 보인다.
- **최소 여백** — `DxfScene._DecomposeMText`: 예전 마스크는 여백을 **상자 폭의 25%** 씩(그룹 45 기본 1.5) 늘려 넓은 검정 띠가 선을 잘랐다. 이제 한 줄 글자 높이의 최대 8%(`MTEXT_MASK_PAD_RATIO`)만 사방에 붙는다(도면이 45 로 더 좁게 요구하면 그만큼).
- **글씨 높이 보정** — ① `TextRenderer.Font` 글리프 배율을 글꼴의 실제 대문자 높이(OS/2 `sCapHeight`, 없으면 0.72em) 기준으로 보정해 DXF 글자 높이 = 캡 높이가 된다(나눔고딕 숫자 기준 기존 약 +4~6% 과대). ② MTEXT 인라인 `\H` 높이 코드(상대 `0.7x` · 절대 `150` · `{…}` 범위 복원)를 구현 — 지금까지 `\H` 를 건너뛰어 `\H0.7x;` 글자가 1.43배 크게 그려졌다.
- **치수 경로 감사** — `DIMTXT × DIMSCALE`(블록 없는 합성 치수) · 블록 안 MTEXT height 는 한 번만 적용(중복 스케일 없음)을 픽스처로 확인했다. 별도 `[문자 숨김]` 토글·버튼은 없다.

### 1-f 로딩 성능 · 진행률 · 닫기 확인 팝업(경고 문구 없음)
- **진행률 %** — `DxfParser`(해석: 줄 위치/전체 줄) · `DxfScene.Build`(그리기: 처리 엔티티/전체) · `DxfViewer.Load`(표시: 배치 수)가 단계별 진행을 보고해 `도면을 해석하는 중 42%` · `도면을 그리는 중 71%` · `도면을 표시하는 중 95%` 와 진행 막대를 보여 준다. 표시 단계는 64배치마다 이벤트 루프에 양보해 화면이 갱신된다.
- **DWG→DXF 변환 캐시** — `src/lib/dwgCache.ts`: 파일 내용 SHA-256 지문으로 변환 결과 DXF 를 IndexedDB(`ttakdomyeon-dwg-cache`, 상한 120MB · 4건 LRU)에 캐시한다. 두 번째 열기(또는 보관함에서 다시 열기)부터 LibreDWG 변환을 건너뛴다(`dwgToDxfMs 0`). 캐시를 못 쓰는 환경에서는 기존 변환 경로로 폴백한다.
- **XCLIP 잘린 영역 밖 배치 스킵** — `DxfScene._ProcessClippedInsert` 가 블록 배치의 블록 좌표 경계 상자를 클립 다각형과 비교해 완전히 바깥인 배치는 건너뛴다(큰 블록을 작은 창으로 자른 경우 배치 전체 정점을 하나씩 클립하던 비용 제거). 숨김(60=1)·동결 레이어 엔티티는 기존처럼 빌드에서 제외된다.
- **닫기 확인 팝업 복원 — 경고 문구만 제거** — 도면을 연 상태에서 안드로이드 뒤로 가기를 누르면 실수로 꺼지지 않도록 `도면 닫기` 확인 팝업(`native-close-modal`)을 띄운다. 본문은 「현재 도면을 닫을까요?」 한 줄뿐이고, 로딩에 시간이 걸린다는 식의 경고 문구는 넣지 않는다. 버튼은 `[취소]` / `[닫기]` — `취소` · Esc · 바깥(백드롭) 탭은 팝업만 닫고 도면을 유지하며, `닫기` 는 도면을 닫고 홈(도면 목록)으로 돌아간다. 상단 ← 뒤로 버튼(의도적 탭)은 종전처럼 바로 홈으로 간다. 로딩 중에만 진행률이 보인다.
- **남은 것** — 꺼진(62<0) 레이어 지오메트리의 지연 생성은 워커 씬 재구성이 필요해 이번에 넣지 못했다(지금은 만들어 두고 숨긴다). 1px 미만 초소형 선/해치 스킵은 확대 시 정확도 문제로 보류했다.

- **검증(v1.0.3, 2027-01-01)**: `npm run verify` **536 / 536 PASS** (v1.0.3 신규 39건 포함 — 1-c·1-d·1-f 34건 + 닫기 확인 팝업 복원 ⑤·Esc·백드롭·취소·닫기·경고 0건·문구 복원 5건 · 콘솔/페이지 에러 0 · 외부 요청 0) · `verify:v102` 27/27 · `npm test` 22/22 · `cap sync android` 0오류(환경 shim). 로그 `tmp/ttak_v103_fix_verify2.log`.
- 픽스처: `test-fixtures/v103-layers.dxf`(레이어 9종: 유채색 대/소 · 무채색 · 학습용 · 꺼짐 2 · 빈 레이어 · DEFPOINTS · 0) · `v103-dim-mask.dxf`(초록 찬넬 선 위 *D 블록 치수 300·3300, 합성 DIMENSION 600(DIMSTYLE V103DIM), `\H` 3종, TEXT HHH) — `scripts/gen-stress-dxf.mjs` 의 `buildV103Layers`/`buildV103DimMask`.

## v1.0.2 UI (2026-12-31) — 설정 정보 3섹션 · 2점/원터치 칩 하단 이동 · 원터치 루페 · 폴더 안내 상시 표시

현장 사용자 UI 요청 2건(`1659` 정정 · `1701`)과 추가 요청 2건(`1702` · `1706`)을 함께 반영했습니다. `APP_VERSION = '1.0.2'` · `versionCode 3` 유지(버전 올림 없음).

- **설정 창에 정보(i) 화면의 3개 섹션만 추가 (`SettingsModal.tsx`, `styles.css`)** — 사용자 말 `"딱도면 정보에 이부분 싹 설정에 같이 넣어달라하자"` → 정정 사진(`1659`) 범위만. `함께 쓰면 좋은 앱` 제목 + 딱공수(`com.ttakgongsu.app`) 소개 카드(`PromoInfoCard` 그대로 재사용: 「딱공수 소개 보기」 버튼 · 「Google Play 출시 준비 중」) · `현장꿀팁연구소 유튜브 · @fieldtip_lab` 링크 · `개인정보처리방침` 버튼을 네이티브·웹 설정 본문 모두에 넣었습니다(`data-testid="settings-info-sections"`, 링크는 정보 화면과 같은 `info-fieldtip-link` · `info-privacy-link`). 버튼을 누르면 딱공수 소개 팝업이 설정 창 위에 뜨고, 닫으면 설정 창이 그대로 남습니다. **버전 그리드(`딱도면 v1.0.2`) · 라이선스(`GPL-3.0`) · 작동 방식(`100% 기기 내 처리`) · 오픈소스 라이선스 고지는 설정에 넣지 않았습니다** (정보(i) 화면 원본은 그대로). 네이티브 슬림 설정의 기존 `버전 정보 v1.0.2` 1줄만 종전대로 맨 아래에 유지됩니다.
- **2점/원터치 칩을 하단 측정 패널 바로 위로 이동 (`App.tsx`, `styles.css`)** — 사용자 말 `"2점 원터치 버튼이 저위에잇은데"` / `"측정 바로위에서 설정할수잇게해줘"`. 상단 우측 클러스터를 없애고, 측정 패널을 `.measure-dock` 으로 감싸 칩 클러스터(`measure-options`)를 패널 **바로 위(4px 간격 · 오른쪽 정렬)** 에 붙였습니다. 360px 폭에서도 4칩(2점 · 원터치 · 끝점만 · 같은 레이어)이 한 줄(높이 34px)로 들어가고, 도면 가림을 최소화합니다. 패널 높이(≤80px) · 하단 툴바와 간격(8px, 겹침 0) · `×`/`✓`/`초기화` 버튼과 `2점`/`원터치` 상태 동기화는 그대로입니다.
- **원터치 측정에도 롱프레스 루페(×5 확대경) (`ViewerStage.tsx`)** — 사용자 말 `"원터치도 꾹누르면 루페 설정가능하게도 부탁해"`. 원터치 모드에서도 터치로 0.5초 꾹 누르면 2점 모드와 똑같이 루페가 켜지고(손가락 52px 위 커서 · 0.5× 미세 이동 · 도면 안 끌림), 손을 떼는 순간 루페 커서 위치에서 가장 가까운 선·호·원 하나를 원터치로 선택합니다. 짧은 탭은 종전처럼 바로 선택, 마우스는 누르는 즉시 루페 캡처(2점 모드 데스크톱과 동일)입니다. 루페 노드(`measure-loupe`)는 원터치에서도 존재하되 꾹 누르기 전에는 `data-active="0"` 으로 숨김입니다.
- **폴더 설정 안내 계속 표시 (`NativeHome.tsx`)** — 사용자 말 `"폴더설정 딱 1회만나오고안나오던데"` / `"안내 계속나오게"`. `localStorage ttakdomyeon.folderGuideSeen` 게이트를 제거해, 「폴더 설정」을 누를 때마다 `도면 폴더 설정` 안내 시트가 먼저 뜨고 「폴더 선택하기」를 누르면 시스템 폴더 선택기가 열립니다(기존 사용자 기기에 플래그 `1` 이 남아 있어도 안내는 계속 나옴).
- **검증** — `npm run verify` · `tests/verify-v102.mjs` · 합성 기하 유닛 테스트 통과 (`npm run build` OK). 익명 픽스처(`v27-display.dxf`)로만 검증하고 현장 스크린샷은 저장소에 넣지 않았습니다.

## v1.0.2 Android 원터치 측정 · 2점 스냅 필터(끝점만 · 같은 레이어) (2026-12-31)

현장 실사용 피드백(`"지금 찬넬 한쪽을 내가 1점을 찍고 반대편 찬넬끝점찍으려는데"`, `"타겟이 너무많아"`, `"실제로 저 저 초록색길이가 알고싶은건데"`, `"선 한번 톡 사기 기능이 될지도"`)을 반영해 **선을 한 번 탭하면 그 선분 하나의 정확한 길이·각도를 바로 기록하는 `원터치 측정`** 과 **2점 스냅 필터** 를 넣었습니다. 현장 도면·스크린샷은 저장소에 넣지 않고 공개 샘플(`piping-sample.dxf`)과 합성 기하 유닛 테스트로만 검증했습니다.

- **원터치 측정 (`snap.ts`, `ViewerStage.tsx`, `App.tsx`, `MeasurePanel.tsx`)** — 처음에는 측정 모드 상단 안내 바 바로 아래 슬림 칩 줄에 두었던 `2점`(기본) · `원터치` 칩을, 위 `v1.0.2 UI`에서 **하단 측정 패널 바로 위**로 옮겼습니다. `원터치` 에서는 도면의 선을 한 번 탭하면 탭 지점 반경 **18 CSS px**(`PICK_TOLERANCE_PX`) 안에서 가장 가까운 **단일 선분**을 골라(폴리라인은 전체가 아니라 **탭한 그 선분 하나**만) 그 선분의 실제 두 끝점에서 길이(`0.0 mm` 정밀도)·각도(`0~360°`)·`ΔX`·`ΔY` 를 계산해 하단 측정 패널에 즉시 표시하고 **기록에 바로 추가**합니다(이어서 다른 선을 바로 탭). 방향은 `+X`(수직이면 `+Y`) 쪽으로 정규화해 같은 선은 도면마다 같은 값이 나옵니다. 숨긴 레이어와 DXF OFF/동결 레이어는 제외하고, 스냅 인덱스가 아직 없으면 먼저 만든 뒤 선택합니다. 빈 곳을 탭하면 기록 없이 상단 안내에 `가까운 선을 탭해 주세요` 를 잠시 표시합니다.
- **호·원 원터치** — 호를 탭하면 **호 길이 · 현 방향 각도 · 반지름 · 중심각**, 원을 탭하면 **원 둘레 · 반지름 · 지름(Ø)** 을 계산해 곡선 오버레이와 길이 라벨을 그리고 하단 패널에 `호 · R … · 중심각 …°` / `원 · R … (Ø …)` 한 줄을 표시합니다. mm / m / in 전환과 `기록 N건` 목록·초기화·×/✓가 그대로 동작합니다.
- **2점 스냅 필터** — `2점` 모드에서 `끝점만`(끝점 `K_END` 만 스냅 — 중간점·중심·교차점·수직·최근접 무시)과 `같은 레이어`(첫 점이 스냅된 레이어의 후보에만 스냅 · 첫 점이 자유점이면 평소대로 · 같은 레이어에 반경 안 후보가 없으면 다른 레이어로 튀지 않고 자유점)를 켜고 끌 수 있습니다. 둘 다 기본 OFF이며 `localStorage ttakdomyeon.snap.endpointOnly` · `ttakdomyeon.snap.sameLayer` 에 저장됩니다.
- **2분할 대응** — 원터치·필터는 활성 창(주 창/보조 창) 기준으로 동작하고, 보조 창은 보조 창 전용 스냅 인덱스를 먼저 만든 뒤 선택합니다.
- **Android 앱 v1.0.2** — `versionCode 3` · `versionName "1.0.2"` · `APP_VERSION = '1.0.2'`(정보 시트·설정 버전 표기 반영). 웹 릴리스 표기 `APP_RELEASE = 'v2.16'` 은 유지합니다.
- **검증** — 합성 기하 유닛 테스트(`tests/snap.test.ts`, `node --test`) 통과 · `npm run build` 성공 · 기존 e2e `npm run verify` 전부 PASS · `npx cap sync android` 오류 0. JDK/Android SDK 가 없는 환경이라 Gradle `.aab` 컴파일·서명·실기기 확인은 PC(`AAB_빌드_실행.bat`)에서 남아 있습니다.

## v1.0.0 Android Capacitor 앱화 (`com.ttakdomyeon.app` · versionCode 1) · LOUPE_DRAG_SCALE 0.75 (2026-12-30)

- **드래그 튜닝** — `src/components/ViewerStage.tsx` `LOUPE_DRAG_SCALE` **`0.5 → 0.75`** 완화(`TOUCH_OFFSET_Y = 52` 유지). 터치 롱프레스 루페 드래그가 포인터 이동의 0.75배로 따라옵니다. 마우스·펜은 종전처럼 1.0×.
- **앱 기본 정보** — `com.ttakdomyeon.app` · 홈 화면 이름 `딱도면` · `versionCode 1` · `versionName "1.0.0"` · `APP_VERSION = '1.0.0'` (웹 릴리스 표기 `APP_RELEASE = 'v2.16'` 은 유지).
- **Capacitor 9 Android 프로젝트** — `capacitor.config.ts` · `android/` (AGP 9.4.1 · Gradle 9.8.2 · compileSdk 37 · minSdk 26 · Java 21) · `TtakFileBridgePlugin.java` 로컬 플러그인 · `MainActivity` 에서 `registerPlugin` · `assets/public` 에 `dist/` 동기화(`npx cap sync android`).
- **Android 파일 관리 (Play 심사 안전형)** — `.dwg/.dxf` `ACTION_VIEW` 바로 열기 · 도면 폴더 1회 허용(`ACTION_OPEN_DOCUMENT_TREE` + `takePersistableUriPermission`) · 폴더 내 `.dwg/.dxf` 모아 보기 · 수정 날짜+용량 · 최신순 정렬 · 오른쪽 ★ 즐겨찾기 상단 고정(로컬 저장) · SAF 허용 폴더 원본 삭제(확인 팝업 필수). **`MANAGE_EXTERNAL_STORAGE`·저장소 권한 없음**(`INTERNET` 만 선언 — WebView 로컬 서버용·외부 요청 0).
- **UI** — `src/lib/native.ts` (브리지 래퍼 · 웹에서는 no-op) · `src/components/FolderPanel.tsx` (Android 앱에서만 노출 · `window.__ttakNativeMock` 검증 목) · `VaultRow` ★ 를 목록 오른쪽으로 이동 · `정보(i)` 창에 **현장꿀팁연구소** 유튜브 링크 1줄.
- **아이콘·스플래시** — 확정 CAD 아이콘 3종을 `public/icons/` 교체 + `scripts/make-android-icons.py` 로 `mipmap-*`/적응형/스플래시 생성.
- **빌드 산출물** — `AAB_빌드_실행.bat` · `README_ANDROID_BUILD.md` · `android/keystore.properties.example`(실제 키·비밀번호·실명은 저장소에 없음 · `.gitignore` 제외).
- **검증** — `npm run build` 성공 · `npm run verify` 결과는 아래 "검증 결과" 참고 · `npx cap sync android` 오류 0 · JDK/Android SDK 가 없는 이 환경에서는 실기기 Gradle/AAB 컴파일·서명·Play Console 업로드는 미검증.

## v2.16 터치 롱프레스 커서 위쪽 오프셋(52px) · ×5 루페 0.75× 미세 조작 감속 (2026-12-30)

사용자 확정(터치 롱프레스 중 커서가 손가락보다 위에 보이길 원함 · `×5` 루페 드래그가 너무 빨라 `0.5배` 감속 확정)을 반영했습니다. 익명 픽스처(`v27-display.dxf`)로만 검증했습니다.

- **터치 롱프레스 커서 위쪽 오프셋 (`ViewerStage.tsx`)** — `TOUCH_OFFSET_Y = 52`. 터치(`pointerType === 'touch'`)로 0.5초 롱프레스해 루페(`×5`)가 활성화된 동안에만 커서를 포인터보다 위쪽 52 CSS px 띄웁니다(`cursorY = clamp(pointerY - 52, 0, canvasH)`). 마우스(`pointerType === 'mouse'`)·펜은 오프셋 `0px` 그대로입니다. 상단/좌우 경계는 `0..canvasW`, `0..canvasH` 로 클램핑해 커서가 뷰포트 밖으로 나가지 않습니다. 1손가락 Pan·짧은 탭 판정(`LONG_PRESS_MOVE_TOL = 10`, `LONG_PRESS_MS = 500`)과 좌상단 고정 루페(좌상단 진입 시 우상단 전환)는 그대로입니다.
- **×5 루페 드래그 0.5× 미세 조작 감속** — `LOUPE_DRAG_SCALE = 0.5`. 터치 롱프레스 진입 순간의 기준 커서 `(anchorCursorX, anchorCursorY)` 와 기준 손가락 `(anchorPointerX, anchorPointerY)` 를 기록하고, 드래그 중에는 `cursorX = clamp(anchorCursorX + (pointerX - anchorPointerX) × 0.5, 0, canvasW)`, `cursorY = clamp(anchorCursorY + (pointerY - anchorPointerY) × 0.5, 0, canvasH)` 를 씁니다. 마우스·펜은 1.0× 그대로입니다.
- **단일 좌표 일관성** — 스냅 탐색 좌표 · 메인 캔버스 미리보기 선 끝점/스냅 마커 · 루페(`×5` 벡터 실렌더) 중심 · 손을 뗐을 때 확정점이 모두 같은 `(cursorX, cursorY)` 에서 계산됩니다(`finishAt` 도 같은 `touchAnchor` 로 확정점을 계산).
- **진단** — `window.__ttakdomyeonLoupe` 에 `lastCursor`, `lastPointerType`, `lastDragScale`, `lastAnchor` 를 추가하고 `getGestureConfig()` 에 `touchOffsetY: 52`, `loupeDragScale: 0.5` 를 노출합니다.
- **버전 표기** — `APP_RELEASE = 'v2.16'`, `sw.js` `RELEASE = "v2.16"` + 새 캐시명(`ttakdomyeon-20261230…`).
- **검증** — `npm run verify` **441 / 441 PASS**, 콘솔 0 · 페이지 에러 0 · 외부 요청 0. 캡처: `downloads/ttakdomyeon-v216-touch-offset.png`(모바일 dpr2 터치 롱프레스 52px 오프셋 ×5 루페 · 교차점 스냅).

## v2.15 루페(×5) 실제 벡터 재렌더 선명화 · 스냅 자력 6px 고정(설정 창 선택 UI 제거) (2026-12-30)

사용자 제보(`"루페 확대시 흐릿해보이는데"`, `"실제로는 깨끗해"`)와 확정 말씀(`"자력민감도는 6으로 고정해주라"`, 배율 `"×5 (볼트·작은 교차점 딱 맞추기 좋은 추천!)"`)을 반영했습니다. 현장 캡처·도면은 저장소에 넣지 않고 익명 픽스처(`v27-display.dxf`, `v212-display.dxf`)로만 검증했습니다.

- **루페 ×5 벡터 실렌더 (`ViewerStage.tsx`)** — 기존 `drawLoupe()` 의 `ctx.drawImage(gl, …)` 래스터 확대를 제거하고, 메인 `dxf-viewer` 와 **같은 Three.js `scene`·`renderer`** 를 재사용해 터치/커서 좌표 중심의 **×5 `OrthographicCamera`** 로 오프스크린 **`WebGLRenderTarget`**(백킹 `148 × min(devicePixelRatio, 3)` — dpr1 148 · dpr2 296 · dpr3 444 · MSAA 4×)에 `renderer.render(scene, loupeCamera)` 를 1회 추가 렌더하고 `readRenderTargetPixels` 로 2D 루페 캔버스에 복사합니다. **도면을 다시 파싱하거나 두 번째 `dxf-viewer` 씬을 만들지 않습니다**(21MB 도면 메모리 2배 방지). 메인 캔버스 버퍼는 건드리지 않습니다.
  - 배율 `LOUPE_ZOOM = 5` · 배지 `×5` · `data-zoom="5"`. 십자선(+, 폭 1.6 CSS px) · 진행 측정선 · 초록 스냅 마커(`□`/`⊗`/`○`/`⊥`/`◇`) · 라벨은 종전처럼 선명한 2D 오버레이로 그 위에 그립니다.
  - **rAF 스로틀** — 포인터 이동 중 루페 갱신은 `requestAnimationFrame` 으로 합쳐 프레임당 1회만 렌더합니다(`cancelAnimationFrame` 정리 포함).
  - **폴백** — 렌더러 손실 등으로 벡터 렌더가 실패할 때만 기존 `drawImage` 래스터 확대로 조용히 폴백합니다(크래시 방지). 복구되면 다음 프레임부터 벡터로 돌아옵니다.
  - **GPU 정리** — 언마운트·뷰어 리셋(2분할 OFF 포함) 시 `WebGLRenderTarget.dispose()` 로 추가 GPU 자원을 해제합니다.
  - 진단용 `window.__ttakdomyeonLoupe`(벡터/폴백 프레임 수 · RenderTarget 생성/해제 수 · 마지막 모드) 및 루페 캔버스 `dataset`(`render`, `zoom`, `backing`, `vectorFrames`, `fallbackFrames`, `sceneShared`)을 함께 노출합니다.
- **스냅 자력 6px 고정 (`snap.ts`, `App.tsx`, `SettingsModal.tsx`)** — `SNAP_RADIUS_PX = 6` 고정. v2.12 의 약 6 / 보통 10 / 강 18 3단계 상태·`localStorage ttakdomyeon.snapStrength` 읽기/쓰기·`getSnapStrength`/`setSnapStrength` 핸들·설정 창의 스냅 자력 라디오(`약 6px / 보통 10px / 강 18px`)와 설명 문구를 제거했습니다. 과거 저장값(`'10'`, `'18'`, `'high'` 등)이 남아 있어도 읽지 않습니다. 보조 스냅(PERP ⊥ · NEAR ◇)은 `6 × 0.6 = 3.6px` 기준입니다. 설정 창에는 UI 포인트 색상 4종 · 직교(ORTHO) · OSNAP 안내(고정 6px) · 스냅 인덱스 진단만 남습니다.
- **버전 표기** — `APP_RELEASE = 'v2.15'`, `sw.js` `RELEASE = "v2.15"` + 새 캐시명(`ttakdomyeon-20261230…`).
- **검증** — `npm run verify` **430 / 430 PASS** (v2.14 423개 중 기존 기대값 갱신 + v2.12 구역 3개를 새 고정 동작 1개로 대체(-2) + 신규 8개 = 430), 콘솔 0 · 페이지 에러 0 · 외부 요청 0. 캡처: `downloads/ttakdomyeon-v215-loupe-vector.png`(모바일 dpr2 0.5초 롱프레스 ×5 벡터 루페 · 교차점 스냅), 비교용 `downloads/ttakdomyeon-v214-loupe-500ms.png`(v2.14 ×3 래스터 확대).
- **알려진 한계** — 루페 벡터 실렌더는 `readRenderTargetPixels` 동기 읽기를 사용하므로 일부 GPU(특히 모바일)에서 성능 경고가 뜰 수 있으나 기능에는 지장이 없습니다. 실기 대형 도면·현장 단말은 익명 소형 픽스처 + 헤드리스 Chromium 기준으로만 검증했습니다.

## v2.14 루페 롱프레스 0.5초 단축 · “얇은 선” 항상 ON 고정(설정 창 토글 제거) (2026-12-30)

사용자 실기 확인(`"0.5초"` 롱프레스 확정 · `"얇은선 온오프는 없애줘도될듯"`, `"그냥 얇은선이 무조건이지~"`)을 반영했습니다. (1점 확정 후에도 루페를 유지하는 안을 먼저 검토했으나 사용자 `"루페고정 빠꾸"`로 취소 — 1점 확정 후에도 **1손가락 이동(Pan) + 0.5초 롱프레스 루페** 기본 동작을 그대로 유지합니다.)

- **루페 롱프레스 0.5초 (`ViewerStage.tsx`)** — `LONG_PRESS_MS` `1000` → **`500`**. `getGestureConfig().longPressMs === 500`. 측정 모드 터치 1손가락은 0점일 때도, 1점 확정 후 2점을 고를 때도 **제자리 0.5초 롱프레스 → ×3 루페 + 정밀 스냅**, 0.5초 전 10px 이상 움직이면 **롱프레스 취소 + 도면 이동(Pan)**, 0.5초 미만 짧은 탭 → 그 위치 점 확정입니다. 두 손가락 핀치 줌/이동은 종전 그대로입니다.
- **“얇은 선” 항상 ON 고정 (`App.tsx`, `SettingsModal.tsx`)** — 굵은 폴리라인은 항상 헤어라인 중심선으로 표시합니다. 과거 `localStorage.ttakdomyeon.thinLines` 에 `0`(OFF)이 남아 있어도 무시하고 항상 ON 으로 동작하며, `설정` 창의 `얇은 선` ON/OFF 스위치와 설명 문구를 제거해 설정 창을 정리했습니다.
- **버전 표기** — `APP_RELEASE = 'v2.14'`, `sw.js` `RELEASE = "v2.14"` + 새 캐시명(`ttakdomyeon-20261230…`).
- **검증** — `npm run verify` **423 / 423 PASS** (v2.13 412개 중 5개 갱신 · 옛 얇은 선 OFF/다시 ON 2개를 항상 ON 1개로 대체(-1) + 신규 12개), 콘솔 0 · 페이지 에러 0 · 외부 요청 0. 캡처: `downloads/ttakdomyeon-v214-loupe-500ms.png`(0.5초 롱프레스 ×3 루페 · 교차점 스냅).
- **알려진 한계** — `얇은 선` OFF 경로가 없어져 도면에 지정된 폴리라인 폭(리본)을 화면에서 볼 수 없습니다. 리본 지오메트리 자체는 씬에 남아 있어(v2.2/v2.3/v2.5 리본 검증은 내부 뷰어 스위치로만 끄고 확인) 메모리 사용은 종전과 같습니다.

## v2.13 2분할 보기(같은 도면 2곳 · 다른 도면 동시 열기) · UI 포인트 색상 4종(기본 슬레이트) (2026-12-30)

현업 배관사 의견(`"2분할!!"`, `"맞아 두곳 동시보는거"`, `"그기능을 몰라서 안쓴대 다들"`, `"잘보이는곳에 배치해야겠네 ㅋ"`, `"글고 우리ui색상이 하늘색이던데"`, `"맞아 눈아파"`, `"색상을 고르게 설정해버리면되지~"`)과 사용자 추가 요청(`"다른도면파일도 동시에 봐야해"`)을 반영했습니다. 현장 캡처·도면은 저장소에 넣지 않고 익명 픽스처(`v213-display.dxf`, `v212-display.dxf`)로만 검증했습니다. v2.12 는 별도 배포 없이 이번 v2.13 과 한 번에 통합 배포됩니다.

- **하단 바 `분할` 1탭 토글 (`Toolbar.tsx`, `App.tsx`)** — `설정` 에 숨기지 않고 하단 탭 바 4번째에 `분할` 버튼(상태 `단일` ↔ `2분할`, `aria-pressed`)을 두었습니다. 한 번 누르면 분할 ON, 다시 누르면 단일 화면 복귀입니다.
- **레이아웃 (`styles.css`)** — 모바일(좁은 화면)은 **위/아래 50:50**(`.split-panes` flex column), `@media (min-width: 768px)` 이상은 **좌/우 50:50**(flex row). 사이에 얇은 구분선 3px, 활성 창에는 2px accent 테두리(`.split-pane.is-active`).
- **보조 창 = 두 번째 `DxfViewer`** — 분할 ON 일 때만 보조 컨테이너에 `DxfViewer` 를 만들고, 기본으로 주 창의 현재 도면을 함께 보여 줍니다(같은 원본 DXF 바이트를 그대로 넘겨 재읽기·DWG 재변환 없음, `subOwnFile=false`). 보조 창 구석에 **현재 파일명 뱃지 + `파일 열기` 버튼**을 두어, 다른 DWG/DXF 파일(예: 평면도 ↔ 상세도/ISO)을 보조 창에 바로 열어 독립적으로 확대·이동·측정할 수 있습니다.
- **독립 동작** — 두 `DxfViewer` 가 각자 OrbitControls 로 **독립 Pan/Zoom** 합니다. 탭해서 고른 **활성 창**의 테두리가 강조되고, 측정·레이어·검색·맞춤·단위가 활성 창에 적용됩니다. 보조 창은 자체 스냅 인덱스(보조 뷰어의 뷰포트 기준 지연 생성·재수집 · 전용 루페/마커 `sub-*`), 자체 `hiddenLayers`, 자체 `units`(`ttakdomyeon.unit.sub`)를 유지합니다.
- **분할 OFF 즉시 해제** — 보조 뷰어를 `Destroy()` 하고 보조 창의 캔버스·인덱스·상태·메모리 참조를 모두 비웁니다(`hasSubViewer=false`, 보조 캔버스 0). 주 창의 도면·시점은 그대로입니다.
- **UI 포인트 색상 4종 (`lib/theme.ts`, `SettingsModal.tsx`, `styles.css`)** — 기본 **`슬레이트`**(`#D6DEE8` / 배너 `#222936` / 보조 `#F1F5F9`)와 **`엠버 골드`**·**`안전 주황`**·**`차분한 블루`**. 선택 UI 는 `설정` 창 안에만 있고, `html[data-palette]` 로 CSS 변수(`--accent`·`--accent-strong`·`--accent-ink`·`--accent-soft`·`--accent-sub`·`--banner-bg`·`--promo-bg`·`--promo-border`·`--logo-*`)가 바뀌며 `localStorage ttakdomyeon.palette` 에 저장됩니다. 기존 밝은 하늘색(`#38bdf8`)은 측정 안내 배너·실시간 측정선·오버레이 라벨에서도 없앴습니다(배너→`--banner-bg`, 선·테두리→`--accent`).
- **버전 표기** — `APP_RELEASE = 'v2.13'`, `sw.js` `RELEASE = "v2.13"` + 새 캐시명(`ttakdomyeon-20261230…`).
- **검증** — `npm run verify` **412 / 412 PASS** (v2.12 388개 유지 — 상태 1줄 버전 문자열 `v2.12 · …` → `v2.13 · …` 35곳만 갱신 + 신규 24개), 콘솔 0 · 페이지 에러 0 · 외부 요청 0. 신규 캡처: `downloads/ttakdomyeon-v213-desktop-split.png`(데스크톱 좌/우 2분할 · 서로 다른 익명 파일 2개 + 파일명 뱃지 + 슬레이트 기본), `ttakdomyeon-v213-mobile-split.png`(모바일 위/아래 2분할), `ttakdomyeon-v213-settings.png`(설정 창 — UI 포인트 색상 4종 · 스냅 자력 6/10/18px · 얇은 선), `ttakdomyeon-v213-amber-theme.png`(엠버 골드 적용 예시).
- **알려진 한계** — 위 “알려진 한계”의 2분할 보기 항목 참고(파싱 결과 객체 미공유 · 보조 창 파일 보관함 미저장 · 새로고침 시 분할 상태 초기화 · 카메라 동기화 없음).


## v2.12 스냅 자력 축소(32→10px) · 허공 자유점 · 얇은 선(굵은 폴리라인 헤어라인 보정) · 설정 창 약/보통/강 (2026-12-30)

v2.11 실기 피드백(`"허공이 잘안찍혀"`, `"자력이 너무강해"`, `"빨간구조물 빨간선이 너무두꺼워서 잘안보영"`)과 사용자 확정(`"14px도 많은거같은데"` → `"6 10 18 좋다"`)을 반영해 **스냅 자력(민감도)을 줄이고, 굵은 폴리라인 선을 헤어라인으로 바꾸는 “얇은 선” 모드(기본 ON)** 를 넣었습니다. 현장 캡처·도면은 저장소에 넣지 않고 익명 픽스처(`v212-display.dxf`)로만 검증했습니다.

- **스냅 반경 축소 (`snap.ts`)** — 기본 반경 `SNAP_RADIUS_PX` **32 → 10 CSS px**. 설정 창에서 **약(6px) / 보통(10px, 기본) / 강(18px)** 을 고르고 `localStorage ttakdomyeon.snapStrength` 에 저장합니다. 보조 스냅(PERP ⊥ · NEAR ◇)은 주 스냅보다 좁은 **`tol × 0.6`**(보통 6px)만 사용해, 빈 공간 근처 선에 억지로 끌리지 않고 10px 넘게 떨어진 허공은 **자유점(free)** 으로 찍힙니다. 직교 축 스냅의 수직 여유(2px)도 실제 현재 반경(`radiusPx`) 기준으로 계산합니다.
- **“얇은 선” 토글 (`DxfScene.js` · `DxfViewer.js`, 기본 ON)** — 리본(삼각형 메시)으로 그리던 굵은 `LWPOLYLINE`/`POLYLINE`(상수폭 43 · 가변폭 40/41 · 대시 리본)에 대해 **같은 기하의 헤어라인 중심선을 함께 만들어** 두고, 보기 모드에 따라 가시성만 바꿉니다(`ribbon=1` 리본 / `ribbon=2` 헤어라인 대체 선, `BatchingKey.ribbon`·`DxfViewer.SetThinLines(on)`). 기본 ON 에서는 빨간 구조물 등 굵은 선이 다른 선과 같은 헤어라인 두께로 보이고, 설정 창에서 끄면 도면에 지정된 폭(리본)대로 보입니다. **색은 바꾸지 않습니다.** 치수 점 마커 ◆ 와 일반 LINE 은 종전 그대로이며, 선 굵기 `lineweight`(370)는 여전히 그리지 않습니다(뷰어 미지원 — 굵게 보이던 원인은 폴리라인 폭 리본).
- **설정 창 UI (`SettingsModal.tsx`, `styles.css`)** — 메인 화면·측정 바는 건드리지 않고 `설정` 창 안에만 **스냅 자력 3단계 세그먼트(약 6px / 보통 10px / 강 18px)** 와 **얇은 선 스위치**를 넣었습니다. 스냅 안내문구도 현재 반경(예: `포인터 10px 안에서 자동 포착, 보조 스냅은 그 60%`)을 따릅니다.
- **버전 표기** — `APP_RELEASE = 'v2.12'`, `sw.js` `RELEASE = "v2.12"` + 새 캐시명(`ttakdomyeon-20261230…`).
- **검증** — `npm run verify` **388 / 388 PASS** (v2.11 367개 중 의미가 바뀐 항목 갱신 + 신규 21개), 콘솔 0 · 페이지 에러 0. 신규 캡처: `downloads/ttakdomyeon-v212-thin-on.png` · `ttakdomyeon-v212-thin-off.png`(빨간 트러스 얇은 선 ON/OFF), `ttakdomyeon-v212-free-point.png`(10px 기본 + 16px 허공 자유점), `ttakdomyeon-v212-settings.png`(약/보통/강 + 얇은 선 + `v2.12 · 스냅 대기`).
- **알려진 한계** — 얇은 선 ON 에서는 굵은 폴리라인의 폭 정보가 보이지 않습니다(ON/OFF 로 확인). 씬에 리본과 중심선을 함께 담으므로 굵은 폴리라인이 많은 도면은 그만큼 메모리를 더 씁니다. 선 굵기 `lineweight`(370)는 미지원 그대로이고, 실물 21MB 도면에서의 얇은 선 체감·자력(6/10/18px) 적정값은 익명 픽스처와 헤드리스 Chromium 기준으로만 검증했습니다.


## v2.11 1초 롱프레스 루페 · 1손가락 도면 이동(Pan) · 뷰포트 우선 스냅(상한 초과 근본 해소) · X 증가 폭 보정 (2026-12-30)

v2.10 실기 피드백(`"확대되는기능은 꾹 2초 눌러야 뜨게"`, `"저거때매 도면 이동이 어려워"`, `"아냐 원래 사용법이 좀 꾸욱 눌러야 루페나와"`, `"다른 부분 못 읽는다"`, `"저거 30 적힌 네모가 기둥이라"`, `"색상이 없더라도 저기도 안 찍혀"`)와 v2.9 진단 줄의 상한 초과(`점 3,394,827 · 선 832,388 · 원 192,248 (스냅 상한 초과·일부 생략)`)를 함께 근본 수리했습니다. 현장 캡처·도면·기둥명은 저장소에 넣지 않고 익명 픽스처(`v27-display.dxf`, `v211-huge-snap.dxf`)로만 검증했습니다.

- **측정 모드 1손가락 터치 제스처 분리 (`ViewerStage.tsx`)** — 상용 CAD 와 같은 사용법으로 맞췄습니다. 마우스·펜은 기존처럼 누르는 즉시 캡처(호버 미리보기·클릭/드래그) 그대로입니다.
  - **제자리 1초(`LONG_PRESS_MS = 1000`) 이상 꾹 누르기** → `×3` 루페 활성 + 정밀 스냅 포착 시작(지원 기기 짧은 햅틱 `navigator.vibrate?.(20)`), 손가락을 움직이면 루페·후보가 따라 이동, 손을 떼면 점 확정.
  - **1초 전에 10px(`LONG_PRESS_MOVE_TOL`) 이상 움직이면** → 롱프레스 타이머 즉시 취소 + `OrbitControls` 1손가락 도면 이동(Pan) — 루페가 뜨지 않습니다. (1손가락 `touchstart` 는 OrbitControls 에 그대로 넘겨 Pan 상태를 만들고, 롱프레스 대기·루페 활성 중에만 window 캡처 단계에서 `touchmove` 를 막아 도면이 끌려가지 않게 했습니다.)
  - **1초 미만 짧은 탭(이동 10px 미만)** → 그 위치 점 확정(스냅 적용).
  - **두 손가락 핀치** → 롱프레스·루페 즉시 취소 후 `OrbitControls` 핀치 줌/이동.
- **뷰포트 우선 스냅 인덱스 (`dxfScan.ts`, `snap.ts`, `App.tsx`, `types.ts`)**
  - 스냅 인덱스를 전체 도면 앞에서부터 상한(`maxTopEntities` 1,500,000 · `maxBlockEntities` 1,000,000 …)으로 자르지 않고, **현재 카메라가 보는 월드 영역 + 50% 여유 마진** 안의 기하만 수집합니다. 상한은 이제 "보고 있는 영역"에만 적용되므로, 21MB급 대형 도면에서도 어느 구역(무색/회색 기둥·빨간 구조물 포함)을 줌인하든 누락 없이 스냅됩니다.
  - 도면을 이동·확대해 현재 뷰가 수집 영역 밖으로 나가면 260ms 디바운스 뒤 그 영역을 자동으로 다시 모읍니다(측정 모드 동안). 측정을 켤 때도 현재 뷰 영역이 기존 인덱스 밖이면 재빌드합니다.
  - **OFF/동결 레이어 엔티티는 빌드 단계에서도 제외**(후보·상한 예산 모두 미소비, 레이어 이름은 진단 `offLayers` 에 유지). 상한 사유·상태 1줄·예외 방어는 v2.9 그대로.
  - **보조 스냅(NEAR·PERP) 후보 96개 절단 제거** — 이전에는 `gatherNear` 순서의 앞 96개만 남겨 줌아웃 시 더 가까운 선을 놓치고 엉뚱한 곳에 마커가 튀었습니다. 이제 보조 스냅은 전수 선형 계산으로 포인터 반경(32 CSS px) 안의 가장 가까운 점을 정확히 고르고, 교차점 후보만 가까운 순으로 상한(96)을 채웁니다. 스냅 결과는 항상 포인터에서 화면 32px 안에 있습니다(십자선↔마커 일관성 검증).
- **X 증가 / Y 증가 5자리 값 잘림 보정 (`styles.css`)** — 측정 패널 폭 540 → 600px, 값 칸을 비례 배분(`0.86fr / 0.64fr / 1.25fr / 1.25fr`)해 `+5,000.0 mm`·`+10,000.0 mm`·`-12,345.6 mm` 까지 `···` 잘림이 없습니다. 높이는 66px(모바일 70px) 그대로입니다.
- **버전 표기** — `APP_RELEASE = 'v2.11'`, `sw.js` `RELEASE = "v2.11"` + 새 캐시명(`ttakdomyeon-20261230…`).
- **검증** — `npm run verify` **367 / 367 PASS** (v2.10 351개 중 의미가 바뀐 1개 갱신 + 신규 16개), 콘솔 0 · 페이지 에러 0. 신규 캡처: `downloads/ttakdomyeon-v211-gesture-pan.png`(터치 드래그 Pan), `downloads/ttakdomyeon-v211-loupe-hold.png`(1초 홀드 루페), `downloads/ttakdomyeon-v211-viewport-snap.png`(뒤쪽 구역 스냅), `downloads/ttakdomyeon-v211-xdelta-wide.png`(1920×945 X 증가 +10,000.0 mm).
- **알려진 한계** — 뷰포트 수집은 측정 모드에서만 동작하며(스냅은 측정 전용), 아주 넓게 줌아웃한 영역 자체가 상한을 넘으면 그 영역 안에서만 truncated 가 됩니다. 실물 21MB 도면의 스냅 빌드 시간·모바일 프레임률은 익명 픽스처 기준으로만 검증했습니다.

## v2.10 측정 UI 다이어트 — 슬림 배너 · 2줄 컴팩트 패널 · 진단 1줄 설정 창 이동 (2026-12-30)

v2.9 실기 성공(`840.0 mm` ⊗↔□ 스냅) 뒤 사용자 제보 `"근데 또 정보가 너무많아요"`(`"길게늘러뭐시기어쩌구"`, `"스냅상한뭐시기"`)를 반영해 측정 화면의 글자·높이만 다이어트했습니다. 스냅 엔진·계산 로직(OCS(210) 미러 · INSERT 블록 스냅 · ORTHO 직교 · ×3 루페 · 라벨 비겹침)은 v2.9 그대로입니다. 현장 캡처·도면은 저장소에 넣지 않고 익명 픽스처 `test-fixtures/v29-display.dxf` 로만 검증했습니다.

- **하단 측정 패널 (`MeasurePanel.tsx`, `styles.css`)** — 기본 높이 **147px → 66px**(1점 찍은 상태 133px → 66px, 측정 1건 유지 상태 170px → 66px), 폭 520 → 540px.
  - 2줄 안내문(`"거리를 잴 두 점을 길게 눌러 정밀 포착하세요 · 점 가까이에서 끝점(□)…"`, `"첫 점을 찍었어요 · 다음 점을 길게 눌러 …"`) 제거.
  - 스냅 진단 1줄(`snap-status-line`, `v2.9 · 스냅 상한 초과(일부 생략) · 점 … · 선 … · 원 …`)을 측정 패널에서 **완전히 제거**하고 **설정 창(`SettingsModal.tsx`) 안으로만 이동**(`settings-snap-status` = `v2.10 · …`, 상세 통계·생략 사유·스택 요약도 설정 창 전용). 스냅 인덱스를 처음 만드는 동안에는 패널 상단에 2px 진행 막대만 표시.
  - 기본 표시 2줄: (1줄) **길이 · 각도 · X 증가 · Y 증가** + **×(취소) / ✓(완료)** — X/Y 값은 접지 않고 그대로 표시. (2줄) **단위 `mm | m | in`** + **기록 N건 ▾** + **초기화**. `"측정 단위"` 제목·`"도면 단위 mm"` 상시 표기는 없애고 도면 단위는 단위 세그먼트의 `aria-label`/`title` 로 유지.
  - 이전 측정 목록은 **기본 접힘** — `기록 N건 ▾` 토글로 펼쳐 항목(주 단위 + m·in 동시 표기)을 본다. 측정이 0건이 되면 자동으로 다시 접힌다.
- **상단 측정 안내 배너 (`App.tsx`, `styles.css`)** — `"첫 번째 점(길게 눌러 정밀하게 포착)을 지정하십시오"` → **`"1점 선택"`**, `"다음 점(…)을 지정하십시오"` → **`"2점 선택"`**. 높이 38 → 26px, 글자 14 → 12px, 닫기 버튼 30 → 22px.
- **버전 표기** — `APP_RELEASE = 'v2.10'`, `sw.js` `RELEASE = "v2.10"` + 새 캐시명(`ttakdomyeon-20261230…`).
- **검증** — 익명 픽스처 `v29-display.dxf` 로 재확인. 패널 기본·측정 중·1건 유지 모두 66px(≤ 80), 배너 26px(≤ 30), `1점 선택`→`2점 선택`, 패널에 `snap-status-line`/안내문 0개, 설정 창 `settings-snap-status` = `v2.10 · 스냅 준비됨 · 점 98 · 선 21 · 원 7`, 기록 토글 접힘/펼침. v2.9 342개 중 UI 기대 문자열(배너 문구·v2.9→v2.10·접힌 기록 목록 펼침)만 갱신하고 신규 9개를 추가해 총 **351개** 전원 통과. 캡처: `downloads/ttakdomyeon-v210-compact-measure.png`, `downloads/ttakdomyeon-v210-settings-status.png`

## v2.9 대형 도면 스냅 진단·수리 — OCS(210) 미러 · 2D POLYLINE · 상태 1줄 · 라벨 겹침 (2026-12-30)

실기 v2.8 제보(`×3` 루페 정중앙을 초록 서포트/볼트 원 중심+수평선 교차점에 맞췄는데 `1점 · 자유점`, 초록 마커 없음, `810.9 mm` 소수점, `1점 · 자유점` 말풍선과 길이 말풍선이 정면으로 겹쳐 앞자리 잘림)를 근본 진단해 수리했습니다. 현장 캡처·도면은 저장소에 넣지 않고 익명 픽스처 `test-fixtures/v29-display.dxf`·`test-fixtures/v29-large-origin.dxf` 로만 검증했습니다.

- **근본 원인 4가지**
  1. **OCS(210/220/230) 미변환** — AutoCAD MIRROR 가 남기는 블록 INSERT(`210=(0,0,-1)` 미러)나 OCS 좌표 `CIRCLE`/`ARC`/`LWPOLYLINE`/`POLYLINE`/`SOLID` 를 dxf-viewer 는 OCS→WCS 로 변환해 그리는데 `dxfScan.ts` 는 OCS 원본 좌표를 그대로 스냅 인덱스에 넣었습니다. 그래서 화면의 미러된 블록 위치에는 스냅 후보가 없어 `자유점`·초록 마커 없음이 됐습니다. dxf-viewer `math/Ocs.js` 와 같은 임의 축 알고리즘으로 변환하고, INSERT 변환은 `OCS · T(삽입점) · R(회전) · S(스케일) · T(-기준점)` 순서로 premultiply 했습니다(중첩 INSERT 포함, MINSERT 간격은 WCS 로 더함).
  2. **2D POLYLINE 헤더 10/20=(0,0) 이 첫 정점으로 새던 버그** — 정점은 VERTEX 가 가지는데 헤더의 자리표시 (0,0) 이 정점으로 들어가 원점까지 가짜 변·끝점·중간점을 만들었습니다. 헤더 10/20 을 무시하고 VERTEX 만 쓰도록 수정했습니다.
  3. **`ensureSnapIndex()` 조용한 실패** — `buildSnapIndexFromDxf()` 예외(대형 도면 메모리·할당 실패 등)가 나면 `snapRef` 가 영원히 null 인 채 `자유점`만 반환하고 화면 어디에도 표시되지 않았습니다. `try/catch` 로 잡아 `error` 상태·메시지·스택 요약을 기록하고 1줄 상태로 보여 줍니다.
  4. **상한 초과의 조용한 생략** — 블록 확장이 600,000 엔티티/200,000 인스턴스에서 뒤 블록을 통째로 버려도 표시가 없었습니다. `truncated` 플래그·사유·통계를 노출하고, FIFO 처리 + 인스턴스당 상한(40,000)으로 한 거대 블록이 전체 예산을 먹지 않게 했으며, 상한을 최상위 1,500,000 · 블록 1,000,000 · 인스턴스 400,000 로 조정했습니다. 누적 배열을 JS `number[]` → `Float64Array`/`Int32Array`/`Uint8Array` 성장 버퍼(`NumBuf`·`IntBuf`·`ByteBuf`)로 바꿔 메모리 사용을 줄였습니다.
- **상태 1줄 표시** — 측정 패널 하단·설정 창에 버전과 스냅 인덱스 상태를 한 줄로 표시합니다: `v2.9 · 스냅 준비됨 · 점 142,300 · 선 85,200 · 원 4,120` / `v2.9 · 스냅 상한 초과(일부 생략) · …` / `v2.9 · 스냅 빌드 실패: <원인>` / `v2.9 · 스냅 생성 중... 42%` / `v2.9 · 스냅 대기`. 설정 창에는 블록 정의·인스턴스·블록 기하·최상위 기하·생략 사유·스택 요약이 상세로 붙습니다. 다음 실기 캡처 1장으로 캐시/빌드 실패/0점/상한 초과/좌표 어긋남을 즉시 구분할 수 있습니다.
- **대소문자/공백 블록명·섹션 순서** — BLOCK 정의·INSERT 이름은 `trim().toUpperCase()` 로 매칭하고, BLOCKS 섹션이 ENTITIES 뒤에 있어도 전체 스캔 뒤에 펼치므로 동작합니다. 미매칭 INSERT 수·블록 정의 수도 통계에 남깁니다.
- **측정 라벨 겹침 방지 (`ViewerStage.tsx`)** — `1점 · ~` 시작점 라벨은 시작점 아래/왼쪽, 길이 라벨은 측정선 중앙 위를 기본으로 하고, 후보 위치(위/아래/양옆/양 끝)를 바운딩 박스로 검사해 이미 놓인 라벨과 겹치면 반대편으로 옮기며 화면 밖으로 나가지 않게 클램프합니다. 짧은 가로·세로·자유점(약 35px)·화면 하단 경계에서 바운딩 박스가 겹치지 않음을 검증했습니다.
- **`sw.js` 즉시 갱신 유도 (`src/lib/pwa.ts`, `scripts/postbuild-sw.mjs`)** — `register(..., { updateViaCache: 'none' })`, 온라인일 때 `registration.update()`, 새 워커 `installed` 시 `SKIP_WAITING` 메시지, 새 캐시명(타임스탬프) + `skipWaiting`/`clients.claim` + 구 캐시 삭제(기존) 조합에 **이미 워커가 제어하던 페이지는 `controllerchange` 에서 한 번 새로고침**해 구버전 캐시 화면이 남지 않게 했습니다. `sw.js` 헤더에 `RELEASE = 'v2.9'` 도 박습니다.
- **렌더 씬 교차 검증** — 익명 픽스처에서 `viewer.GetScene()` 의 실제 그려진 정점(장면 좌표 + `GetOrigin()`)을 읽어 `SnapIndex` 월드 좌표와 직접 대조했습니다(OCS 미러 INSERT·중첩 OCS·OCS LWPOLYLINE/POLYLINE·큰 원점 1,500,000/2,300,000 픽스처). OCS 정점·블록 정점 모두 일치했습니다.
- **알려진 한계**: XCLIP 경계는 스냅 인덱스에 반영하지 않습니다(클립된 블록도 전체 기하가 스냅 후보 — dxf-viewer 표시는 클립됨). 폴리라인 bulge(호)는 직선 변 근사, 비균일 스케일 원/호는 교차 계산용 기하평균 반지름 원 근사. `dxf-viewer` 자체는 블록 이름을 대소문자 구분해 찾으므로(스캐너는 대소문자 무시 매칭) 대소문자가 어긋난 INSERT 는 화면에는 안 그려지지만 스냅 후보에는 들어갑니다. 실물 21MB 도면의 스냅 인덱스 생성 시간·상한 초과 여부는 실기 미확인입니다(다음 제보 캡처의 상태 1줄로 확인 예정).

## v2.8 OSNAP 실기 위치 보정 근본 수리 — INSERT 블록 내부 기하 · 반경 32px · 수직/최근접 (2026-12-30)

현장 실기 제보(`"위치보정이안되네"`, `"측정 할만한위치로 챡 가서 붙어주면좋은데"`)의 근본 원인은 스냅 인덱스가 `ENTITIES` 섹션만 훑어 **INSERT 블록 내부 기하(LINE/CIRCLE/LWPOLYLINE…)를 전혀 펼치지 않고 삽입점 1개만 끝점으로 넣던 것**이었습니다. 실제 배관·플랜트 도면은 선·배관·장비·치수선 대부분이 INSERT·중첩 블록 안에 있습니다. 현장 캡처·도면은 저장소에 넣지 않고 **익명 재현 픽스처 `test-fixtures/v28-display.dxf`** 로만 검증했습니다.

| # | 기능 | 구현 | 검증 |
| --- | --- | --- | --- |
| 1 | **INSERT/중첩 블록 내부 기하 → 월드 좌표 스냅 인덱스** | DXF `BLOCKS` 섹션의 `BLOCK`(기준점 10/20)·`ENDBLK` 기록을 파싱해 정의하고, `ENTITIES` 의 `INSERT` 마다 `world = T(삽입점) · R(50 회전) · S(41/42 스케일) · T(-블록 기준점)` 2D 아핀 변환으로 내부 기하를 펼쳐 `SnapIndex`(포인트 그리드 + 선분·원/호 바운딩박스 그리드)에 넣습니다. 대상: `LINE`·`LWPOLYLINE`·`POLYLINE`·`ARC`·`CIRCLE`·`SPLINE`·`SOLID`·`3DFACE`·`POINT`·`ELLIPSE`(중심)·중첩 `INSERT`, **MINSERT 배열(70/71/44/45 — 회전축 간격)**·**음수 스케일 미러**(호 방향 반전 보정) 포함. **Layer 0 상속**(블록 엔티티가 레이어 `0`이면 부모 INSERT 의 유효 레이어), OFF(62<0)·동결(70&1)·`60=1` 숨김 엔티티와 숨긴 INSERT 제외. 안전 가드: **중첩 깊이 8** + 블록 이름 스택 순환 참조 차단, 블록에서 펼칠 **기하 엔티티 600,000 상한**, MINSERT 포함 **인스턴스 200,000 상한**, 8,192 엔티티마다 `setTimeout(0)` 양보·취소 확인 | v28 픽스처: 엔티티 13·문자 1·경고 0, 스냅 인덱스 포인트 119·선분 21·원/호 10 · INSERT 기본(끝점 (1000,1000)·(2000,1000), 폴리 끝점 (4000,2000)·중간점 (3500,1000), 교차 (1500,1000), 중심 (2500,1000)) · 회전 90°+스케일 0.5(끝점 (10000,1500)·교차 (10000,1250)·중심 (10000,1750)) · 음수 스케일 미러(끝점 (19000,1000)·교차 (19500,1000)·중심 (18500,1000)) · 기준점 100,100 중첩 INSERT(중첩1 끝점 (31700,1000)·중심 (31700,1600), 중첩2 90°×1.5 끝점 (30500,2500)·중심 (30050,2500)) · MINSERT 2×2 중심 (82000,2000) · 순환 참조 블록 끝점 (90000,1000) · Layer 0 상속(레이어 `0` 없음, V28-BLK 끄면 블록 레이어-0 스냅 사라지고 V28-INNER (1000,3000) 유지) · 숨긴 INSERT/숨긴 엔티티/블록 내부 V28-OFF/V28-OFF·V28-FROZ INSERT 제외 |
| 2 | **스냅 반경 확대 32 CSS px** | `SNAP_RADIUS_PX` 20 → **32 CSS px**(28~36 범위). 우선순위: **끝점(□) > 교차점(⊗) > 중간점/중심(○) > 수직(⊥) > 최근접(◇)** | `getSnapRadiusPx()===32` · 원 중심에서 31px 위는 중심 스냅·33px 위는 스냅 없음(보조 스냅까지 확인 → 자유점) |
| 3 | **보조 스냅 PERP(수직발 ⊥) · NEAR(최근접 ◇)** | 끝점/교차점/중점/중심이 반경 안에 없을 때: 첫 점이 있으면 가까운 선분·원/호로의 **수직발(PERP)** 이 반경 안일 때 그 발, 없으면 포인터에서 가장 가까운 **선분·원/호 위 점(NEAR)**. 수직발이 선분 구간 밖이면 NEAR 로 폴백. **ORTHO 와 충돌 방지**: 직교 고정 시 축 위 교차점(⊗) 우선, 직교가 꺼져 있거나 ±5° 밖이면 PERP/NEAR 적용. 종류별 마커: 끝점 □ · 교차점 ⊗ · 중간점/중심 ○ · **수직 ⊥** · **최근접 ◇ 마름모** · 자유점 +, 라벨 `끝점`/`교차점`/`중간점`/`중심`/`수직`/`최근접` | 선분 (1000,-5000) · 원 (2000,-9000)/(3000,-8000) · 블록 내부 선 (1200,1000) 에서 NEAR·PERP 정확 포착 · PERP가 더 가까운 NEAR보다 우선 · 수직발이 선분 밖이면 NEAR 폴백 · 끝점이 반경 안이면 끝점 우선 · ORTHO ON 이면 축(x=1000) 교차점 (1000,-5000) 우선(orthoLocked·axis=v), OFF 면 수직발(⊥) |
| 4 | **루페 + 도면 스냅 종류 라벨** | 스냅이 걸리면 도면 SVG 오버레이에 마커 옆 초록 테두리 라벨(`live-snap-label`)을 띄우고, 루페 캔버스에도 확대 마커와 같은 라벨 알약을 직접 그립니다(`data-snap-label`). 종류별 도형은 도면·루페 동일(□/⊗/○/⊥/◇). | 실제 드래그: 블록 내부 끝점 → 마커 □ + 라벨 `끝점` + 루페 `data-snap=end`/`label=끝점`/초록 픽셀 · 첫 점 (1200,1500) → (1300,1040) 수직발 → ⊥ + `수직` + 루페 `수직` · 첫 점 없이 (1300,1040) → ◇ + `최근접` + 루페 `최근접` · pointerup 확정 좌표·종류 일치. 캡처: `downloads/ttakdomyeon-v28-block-snap.png`, `ttakdomyeon-v28-perp-near.png`, `ttakdomyeon-v28-near-loupe.png` |

- **대형 픽스처 회귀**: `stress-135layers.dxf` 스냅 포인트 84,038 → **86,000**(+1,962). 이제 블록 내부 기하도 들어오기 때문이며(GRID_MASTER 축선 48·원 288, SHEET 15장, BUBBLE_A MINSERT 24개, BP_MODULE 4개, NEST_OUT, TAG_TITLE 등), 기존 v2.7 체크 중 하나는 ORTHO OFF 드래그 지점을 `(2600,100)` → `(4600,300)` 으로 옮겼습니다 — 32px 반경에서 y=0 선이 더 이상 '자유점'이 아니고 NEAR 로 자석 스냅되기 때문입니다. 나머지 기존 272개는 기대값 그대로 통과합니다.
- **알려진 한계**: XCLIP 경계는 스냅 인덱스에 반영하지 않습니다(클립된 블록도 전체 기하가 스냅 후보 — dxf-viewer 표시는 클립됨). 블록 내부 폴리라인 bulge(호)는 직선 변으로 근사합니다. 비균일 스케일(sx≠sy)이 걸린 블록 안 원/호는 교차 계산용으로 기하평균 반지름 원으로 근사합니다(끝점·중심 좌표는 정확). 블록 내부 OCS(210 법선)는 무시합니다(v2.9에서 해소). 블록 상한(엔티티 600,000)에 걸리면 초과분은 스냅에서 빠집니다(v2.9에서 truncated 표시·상한 조정). 실물 21MB 도면 스냅 인덱스 생성 시간·모바일 프레임률은 실기 미측정입니다.

---

## v2.7 정밀 측정 UX — 루페(돋보기) · OSNAP · 직교(ORTHO) · 실시간 길이/각도/ΔX/ΔY (2026-12-30)

v2.6 배포 뒤 상용 CAD 앱의 길이 측정 화면과 비교한 요청서(4대 기능)를 반영했습니다. 현장 캡처·도면은 저장소에 넣지 않고 **익명 재현 픽스처 `test-fixtures/v27-display.dxf`** 로만 검증했습니다.

| # | 기능 | 구현 | 검증 |
| --- | --- | --- | --- |
| 1 | **길게 누르기 정밀 포착 돋보기(루페)** | 측정 모드에서 포인터를 누르면(마우스 왼쪽·터치 한 손가락) 흰 테두리 정사각형 **148×148 박스**(좌상단 고정, 포인터가 좌상단 영역 안이면 반대편 우상단)에 현재 포인터 주변 도면을 **3배** 확대(`viewer.Render()` 프레임을 `drawImage` 로 복사)하고 **중앙 십자선(+)·진행 측정선·초록 OSNAP 마커**를 겹쳐 그립니다. 드래그로 미세 조정하고 **`pointerup` 에서 점 확정** | 루페 표시(148×148·흰 테두리 3px·배율 3·좌상단), 캔버스 십자선 가로 252·세로 250 흰 픽셀, 확대 도면 픽셀 8,380, 초록 교차점 마커, `pointerup` 확정 (2000,0), 포인터가 좌상단이면 우상단(반대편) 배치. 캡처: `ttakdomyeon-v27-loupe-osnap.png` |
| 2 | **OSNAP 자동 스냅** — 끝점 □ · 교차점 ⊗ · 중심/중간점 ○ | 스냅 인덱스를 **포인트 그리드(CSR) + 선분·원/호 바운딩박스 그리드**로 공간 분할해 화면 반경 **20 CSS px** 안 후보만 탐색합니다. 교차점은 포인터 주변 후보끼리 **선분×선분·선분×원/호·원/호×원/호** 교차 계산. **OFF(62<0)·동결(70&1) 레이어**와 **숨김(60=1)** 객체, 앱에서 끈 레이어는 스냅 대상에서 제외합니다. 마커는 종류별 초록 도형(□/⊗/○), 자유점은 + | v27 픽스처(포인트 44·선분 12·원/호 2): 끝점, 교차점(선분×선분·LWPOLYLINE 변×LINE·원×선 2점·호×선), 중간점(폴리라인 변·호), 중심(원·호) 좌표 정확 일치 · 반경 19px 스냅·23px 안 됨 · OFF·동결·60=1·런타임 끈 레이어 제외 |
| 3 | **직교(ORTHO) 스냅** | 첫 점 이후 두 번째 점이 **0° / 90° / 180° / 270° ±5°** 안이면 수평·수직 축에 자동 고정합니다. 고정 중에는 그 축 위의 **OSNAP 교차 좌표(선분·원/호와 축의 교차 포함)를 우선 포착**합니다. **기본 ON**이고 토글은 메인 측정 바가 아니라 **헤더 톱니(설정) 버튼의 `설정` 창** 안에 두었습니다(`ttakdomyeon.ortho` 로 기억) | 0/90/180/270° 고정 · ±5° 밖 미고정 · 축×L6 교차점 (3000,0) 우선 포착 · 설정 창 토글 위치(설정 모달 1개·측정 패널 0개)·기본 ON·저장값 0/1 · OFF 상태 드래그(ΔY +100.0 mm·2.2°). 캡처: `ttakdomyeon-v27-settings-ortho.png` |
| 4 | **실시간 측정 값** | 드래그 중 도면 위 측정선에 **길이 라벨**을 띄우고, 하단 패널에 **길이 · 각도 · X 증가(ΔX) · Y 증가(ΔY)** 와 **취소(×)·완료(✓)** 버튼을 배치합니다. 상단 안내 바는 `첫 번째 점(길게 눌러 정밀하게 포착)을 지정하십시오` → `다음 점(길게 눌러 정밀하게 포착)을 지정하십시오` + 닫기(×). ×는 진행 점 취소/방금 완료한 측정 삭제, ✓는 측정 유지·실시간 값 닫기 | 하단 4값(2,600.0 mm·0.0°·+2,600.0 mm·+0.0 mm / 임의각 2,630.6 mm·8.7°·+2,600.0 mm·+400.0 mm), 도면 위 라벨 2,600.0 mm, ✓·× 동작, 안내 바 문구·닫기. 캡처: `ttakdomyeon-v27-ortho-live.png` |

- **제스처 상태 기계**: 측정 모드의 한 포인터 누르기(마우스 왼쪽·터치 한 손가락)만 캡처 단계(window capture)에서 가로채 정밀 포착 세션을 시작합니다. **두 손가락(핀치·이동)·마우스 휠·Shift+드래그/우클릭**은 OrbitControls 에 그대로 넘겨 팬·줌과 충돌하지 않습니다. 두 번째 손가락이 닿으면 진행 중이던 캡처는 취소하고 핀치에 넘깁니다. 측정 모드를 끄면 캡처·후보·루페를 모두 비우며, 측정 중에는 우상단 보관함 버튼을 가려 안내 바 닫기(×)를 막지 않습니다.
- **성능**: 스냅 후보 탐색을 셀 그리드(CSR)로 바꿔 84,038 포인트 대형 픽스처에서도 포인터 주변 셀만 봅니다(아주 긴 선분·큰 원은 big 목록으로 따로 관리). 루페는 누르고 있는 동안에만 그립니다.
- `scripts/gen-stress-dxf.mjs` 에 **`v27-display.dxf`**(익명: 레이어 `V27-MAIN`·`V27-OFF`(62=-2)·`V27-FROZ`(동결)·`V27-TXT`, 문자열 `V27-SNAP`, 선분·LWPOLYLINE·원(r500)·호(0→180°) — 3-4-5 좌표로 교차점이 정확히 떨어짐) 생성 추가.
- `e2e/verify.mjs` v2.7 신규 43개 체크: 픽스처 로드(엔티티 15·문자 1) / 공간 분할 통계 / OSNAP 끝점·교차점·중간점·중심·반경 20px·OFF·동결·60=1·런타임 끈 레이어 제외 / ORTHO 0·90·180·270°·허용각 밖·축 교차 우선·OFF / 설정 창 토글 위치·기본 ON·저장값·실제 드래그 / 안내 바 / 루페 표시·캔버스 십자선·마커·반대편 배치·pointerup 확정 / 실시간 4값·도면 라벨·ORTHO·임의각 / ✓·× / 모바일 터치 탭 2점·터치 드래그(팬 없음·카메라 고정). 검수 캡처: `downloads/ttakdomyeon-v27-loupe-osnap.png`, `ttakdomyeon-v27-ortho-live.png`, `ttakdomyeon-v27-settings-ortho.png`
- **남은 한계**: 루페는 WebGL 캔버스의 현재 프레임을 `drawImage` 로 확대해 보여 주는 방식이라, 도면 위 SVG 오버레이(이미 저장된 측정선·라벨)는 루페 안에 함께 그려지지 않습니다(진행 측정선·십자선·스냅 마커는 루페 캔버스에 직접 그림). 폴리라인 bulge(곡선 호) 구간은 직선 변으로 근사해 교차 계산합니다. 블록(INSERT) 내부 기하 스냅은 v2.8에서 해소했습니다(이전에는 스냅 인덱스가 ENTITIES 섹션만 훑어 INSERT 삽입점만 스냅). 루페 반대편 전환은 좌상단 영역 기준 한 단계입니다.

---

## v2.6 초록 막대 색 상속 · MTEXT 배경 마스크 · WIPEOUT (2026-12-30)

v2.5 배포 뒤 현장 비교 캡처에서 나온 3가지 — ① 파이프랙 오른쪽 초록 막대가 v2.5 에서 **흰색/회색**으로 빠짐, ② 상용 CAD 는 문자 뒤에 **도면 배경색 마스크**(MTEXT background fill / WIPEOUT)를 깔아 뒤 회색 배관선을 가리는데 딱도면은 투명, ③ 회색 배경선이 더 굵고 빽빽해 보임 — 을 `dxf-viewer@1.0.51` 소스에서 고쳤습니다. 현장 캡처·원본 DWG 는 저장소에 넣지 않고 **익명 재현 픽스처 `test-fixtures/v26-display.dxf`** 로만 검증했습니다.

| # | 증상 | ① 실제 원인 (`dxf-viewer` v1.0.51 + 앱) | ② 수정 | ③ 남은 한계 |
| --- | --- | --- | --- | --- |
| 1 | 파이프랙 오른쪽 해치 막대(초록 HATCH+테두리)들이 v2.5 에서 흰색/회색으로 보임 — 왼쪽 초록 막대는 정상 | v2.5 가 블록 안 엔티티의 **자기 레이어**를 유지하게 바꾸면서, BYLAYER 색을 `this.layers.get(layerName)?.color ?? 0` 으로 계산했다. 레이어 이름이 LAYER 표와 **대소문자·공백·유니코드 정규화(NFC/NFD)·색 없음(62 누락)·미정의** 처럼 한 글자라도 다르면 `Map.get` 이 실패해 `layer` 가 undefined → 색 0(검정) → 어두운 배경 대비 보정(`blackWhiteInversion`)이 **검정을 흰색으로 뒤집었다**. v2.4 는 INSERT 레이어 색을 썼기 때문에 가려져 있던 회귀. 또 중첩 INSERT 안 BYBLOCK 엔티티는 항상 **최상위** INSERT 색을 써서 중첩 INSERT 의 색(초록)을 무시했다 | (a) `DxfScene._CanonicalLayerName()/_GetLayer()` — 레이어 이름을 trim·NFC·대문자 키로 한 번 더 찾아 LAYER 표의 정규 이름으로 돌려준다(`_GetEntityLayer` 가 정규 이름을 반환하므로 배치 키·레이어 토글·색이 모두 같은 레이어를 가리킴). (b) `_FlattenBatch`·`_ProcessClippedInsert`·`_GetInstanceColor` — BYLAYER 를 못 풀면 **INSERT 레이어 색 → 최종 흰색** 순으로 폴백하고 **0(검정)은 절대 쓰지 않는다**. (c) 중첩 블록: `BlockContext.byBlockColor` — 중첩 INSERT 의 색을 자식의 BYBLOCK 에 전달. (d) `DxfViewer._CreateObjects` — tier 2 안에서 **유채색 선·채움을 중립 회색선 뒤에** 그려 회색 배관선이 초록 막대를 가르지 않게 | 원본 21MB DWG 가 없어 어떤 레이어 이름이 LAYER 표와 어긋났는지는 실물 확인 전. 이름 정규화로 매칭되면 레이어 색을, 그래도 없으면 INSERT 레이어 색을 쓴다(둘 다 초록). 레이어 62 색이 아예 없는 레코드는 AutoCAD 기본 흰색 대신 INSERT 레이어 색을 쓴다 |
| 2 | 현장 라벨·치수 글자(익명 표기 예: `PS-00-001 / TOS. FL. 0000 L:0000`, `0000`) 뒤에 검은 배경 마스크가 없어 뒤 회색 배관선이 글자를 가로질러 복잡함 | `dxf-viewer` 에 **MTEXT 배경 마스크(그룹 90/45/63/421)와 WIPEOUT 파서·렌더가 전혀 없었다**(mtext.js 는 90/45/63 만 읽고 쓰지 않았고, WIPEOUT 은 `Unhandled entity`). 그리기 계층(v2.3)에도 마스크 단계가 없었다 | (a) `parser/entities/mtext.js` 그룹 421(TrueColor)·441(투명도) 추가, `parser/entities/wipeout.js`(신규) — 삽입점 10·U/V 벡터 11/12·이미지 크기 13/23·경계 71/91/14/24. (b) `DxfScene._DecomposeMText` — 90 bit1(채움색 63 ACI/421 TrueColor)·bit2(도면 배경색), 45 여백 배율(기본 1.5, `(scale−1)/2` 씩 확장)로 글자 상자 마스크 사각형 생성. `_DecomposeWipeout` — 경계를 WCS 로 옮겨(직사각형 2모서리→4점, 다각형 5점) earcut 삼각형. (c) 마스크는 **`DrawTier.MASK = 2.5`** — 회색선(2) 위·글자(3/4) 아래, `BatchingKey.isMask`/`MaterialKey.isMask` 로 표시하고 색 보정 없이 **도면 배경색(`ColorCode.BACKGROUND`, `SetClearColor` 때 테마 따라 갱신)** 또는 적힌 마스크 색으로 채운다 | 회전 마스크는 글자 상자 기준 사각형이라 원문자(곡선) 경계 마스크는 다각형 근사. 마스크 투명도(441)는 AutoCAD 도 무시하는 값이라 참고만. WIPEOUT 의 이미지 틴트·밝기(281–283)는 무시 |
| 3 | 회색 배경선이 상용 CAD 보다 굵고 빽빽해 보임 | 색은 실측 동일(#808080 = ACI 8, CAD 캡처 128–134) — 차이는 **두께**였다. `three.js` 는 `gl.lineWidth(material.linewidth × pixelRatio)` 를 넘기는데 dxf-viewer 선 재질에는 `linewidth` 가 없어(→1) 고해상도 폰에서 픽셀 비율(2, 대형 도면 1.25)만큼 **1px 선이 2~3배 굵게** 그려진다(넓은 선을 지원하는 GLES 드라이버에서) | `DxfViewer._CreateSimpleColorMaterialInstance`·`_ApplyLineWidth()` — 선 재질 `linewidth = 1 / renderer.getPixelRatio()` → `gl.lineWidth(1)` 헤어라인. 픽셀 비율이 바뀔 때(`SetSize`)마다 다시 적용 | 데스크톱(ANGLE, 선폭 1 고정)에서는 변화 없음. 하단 세로 숫자 글자(익명 처리)의 미세한 위쪽 오프셋은 원본 DWG 없이 재현·정량 확인이 안 돼 손대지 않았다(v2.4 에서 MTEXT 부착점 높이는 이미 AutoCAD 기준으로 교정) |

- `scripts/gen-stress-dxf.mjs` 에 **`v26-display.dxf`**(익명: `BAR-OK`·`BAR-LC`·`BAR-NOCLR`·`BAR-UNK`·`BAR-BYBLOCK`·`BAR-ACI`·`BAR-TC`·`INNER-BAR`/`WRAP`·`BAR-SOLID`·`BAR-MANY`, 레이어 `V26-GRN`·`V26-LC`·`V26-NOCLR`·`V26-GRAY`·`V26-TXT`·`V26-MASK`, 문자열 `V26-BG-MASK`·`V26-ACI-MASK`·`V26-TC-MASK`·`V26-NO-MASK`·`V26-ROT-MASK`·`W2`) 생성 추가 — `hatch()`·`wipeout()` 작성기와 `mtext()` 배경 코드(90/45/63/421/441), `insert()` 색(62/420) 옵션 추가.
- `e2e/verify.mjs` v2.6 신규 19개 체크: 픽스처 로드(엔티티 84·문자 6·경고 0) / 초록 막대 색 상속(레이어 0·BYBLOCK·ACI·중첩 INSERT WRAP → #00ff00) · 레이어 이름 대소문자 정규화(`v26-lc` → `V26-LC`) · 62 색 없음/미정의 레이어 → INSERT 레이어 초록 · TrueColor 우선(`#00c853`) · 인스턴싱 60회 경로 초록 · 흰 막대 0 / 그리기 계층(중립 회색선 pass 0 → 유채색 SOLID pass 1) / 헤어라인(linewidth×pixelRatio=1) / 마스크 3색과 tier 2.5 · 90=0 대조군 마스크 없음 · 씬 순서(선 < 마스크 < 글자) · WIPEOUT 직사각형+다각형 정점 4+5·bbox · 회전 90° 마스크 / 픽셀 — 마스크 색(검정·시안·갈색), 마스크 안 회색선 0·밖은 회색, WIPEOUT 안 회색선 0·밖은 회색, 초록 막대 8종 초록 픽셀>0·흰 픽셀 0, 초록 SOLID 가 회색선을 이김(교차점 초록). 검수 캡처: `downloads/ttakdomyeon-v26-green-bars.png`, `ttakdomyeon-v26-background-mask.png`
- **기존 체크 조정(WIPEOUT 파싱 반영)**: `example_2007.dwg` 엔티티 58 → 60 (이 DWG 에 WIPEOUT 2개 — 이제 `Unhandled entity` 로 버리지 않고 마스크로 그린다). 나머지 210개 회귀는 그대로 통과.

---

## v2.5 숨김 객체 · 겹침 글자 · 치수 마커 ◆ (2026-12-29)

v2.4 배포 뒤 현장 비교 캡처에서 나온 결함 2가지 — ① 원래 CAD 앱에서는 안 보이는 파이프랙 위 노란/흰 겹침 라벨 글자+흰 테두리가 딱도면에서만 노출(Layer 0 OFF 하면 함께 사라짐), ② 분홍 치수 마커가 원래 앱은 마름모 ◆ 인데 딱도면은 원 ● — 을 `dxf-viewer@1.0.51` 소스에서 원인별로 고쳤습니다. 현장 캡처·원본 DWG 는 저장소에 넣지 않고 **익명 재현 픽스처 `test-fixtures/v25-display.dxf`** 로만 검증했습니다.

| # | 증상 | ① 실제 원인 (`dxf-viewer` v1.0.51 + 앱) | ② 수정 | ③ 남은 한계 |
| --- | --- | --- | --- | --- |
| 1 | 원래 CAD 에선 숨는 겹침 라벨 글자(노란/흰 두 겹)+흰 테두리가 딱도면에서 노출, Layer 0 OFF 시 파이프랙과 함께 사라짐 | (a) **블록 내부 레이어 상실**: `_FlattenBatch` 와 `Batch._CreateObjects` 가 INSERT 레이어를 블록 정의 엔티티의 자기 레이어보다 우선해, 블록 안의 꺼진 레이어(62<0) 엔티티가 INSERT 레이어(0)로 옮겨져 보였다 — 그래서 레이어 0 토글로만 꺼졌다. (b) **중첩 블록 필터 누락**: `_ProcessInsert` 중첩 분기가 `_FilterEntity` 를 건너뛰어 블록 속 블록의 `60=1` 숨김 글자·테두리가 그려졌다. (c) **ATTRIB 이 소유 INSERT 를 안 따라감**: ATTRIB 은 group 330 으로 INSERT 에 붙는 별도 최상위 엔티티인데, 숨긴 INSERT 의 ATTRIB 은 그대로 그려지고 자기 레이어도 무시했다. (d) **60 vs 70 덮어쓰기**: `attribute.js`/`attdef.js` 의 70(비가시 플래그)이 `60=1`(그룹 60)을 덮어써 `60=1` 뒤 `70=0` 이면 `hidden=false` 가 됐다. (e) **ATTDEF 미처리**: dxf-viewer 는 ATTDEF 를 아예 그리지 않아 상수(constant, 70&2) 속성 기본값이 빠졌고, ATTDEF 와 ATTRIB 을 함께 그리게 되면 같은 글자가 두 번 겹친다 | (a) 레이어 상속을 AutoCAD 규약대로 — 블록 정의 안 **레이어 0 엔티티만 INSERT 레이어**를 따르고 나머지는 자기 레이어 유지(`_FlattenBatch`, `Batch._CreateObjects`, `_ProcessClippedInsert`). 꺼진 레이어는 기본 숨김 + 레이어 토글 대상. (b) 중첩 분기에 `_FilterEntity` 적용. (c) `allInserts`·`filteredInsertHandles` 로 **숨긴 INSERT(60=1·동결·종이공간)의 ATTRIB 도 함께 숨김**, ATTRIB 자기 레이어(0 이 아니면) 반영. (d) `ParseHelpers` group 60 과 ATTRIB/ATTDEF 70&1 을 분리해 OR 로 `hidden` 유지. (e) `_DecomposeAttDef()` 신규: **비상수 ATTDEF 는 블록 삽입 시 절대 그리지 않고**(ATTRIB 값만), **상수 ATTDEF 는 블록 값으로 한 번**, 같은 태그 ATTRIB 가 함께 오면 중복 제거. 최상위 ATTDEF 는 TEXT 처럼 표시 | 동적 블록 가시성 상태(`BLOCKVISIBILITYPARAMETER`)·`VPLAYER`·`WIPEOUT` 마스크는 여전히 미지원(이번 현장 원인이 그런 구조였는지는 원본 21MB DWG 가 없어 미확인). 꺼진 레이어(OFF)는 지우지 않고 화면 토글(기본 숨김)로 둔다. 원본 DWG 로 최종 대조는 하지 못했다 |
| 2 | 같은 치수선 끝의 분홍 마커가 딱도면은 동그라미 ●, 원래 CAD 앱은 마름모 ◆ | 치수 익명 블록(`*D…`) 안의 표준 `_DOT` 화살촉 블록은 **닫힌 2정점 bulge=1 상수폭 LWPOLYLINE**(AutoCAD 의 채운 점 표현)이고, v2.2 의 굵은 폴리라인 리본 렌더가 이를 10° 각도로 쪼갠 36각형 원반 ●으로 그렸다. 참조 앱은 같은 점을 마름모 ◆ 로 표시한다. 또 `*D…` 블록 없이 합성하는 치수(`LinearDimension.GetArrowHead`)는 `_DOT`·`_DOTSMALL`·`_DOTBLANK`·`_SMALL` 을 인식하지 못해 기본 삼각 화살로 대체했다 | `DxfScene._GetDotArrowDiamond()` — 닫힌 2정점 bulge ±1 상수폭 폴리라인(점 화살촉)을 외접 크기 같은 **마름모 ◆(삼각형 2개)** 로 렌더. `LinearDimension` — `_DOT`/`_DOTSMALL`(채운 마름모)·`_DOTBLANK`/`_SMALL`(빈 마름모) 화살촉 추가. 그 밖의 굵은 폴리라인은 종전 리본 유지 | ◆ 는 참조 앱 표시 기준(classic AutoCAD 는 원 ●). 현장 `_DOT` 블록의 실제 크기·정의는 원본 DWG 없이 미확인(표준 AutoCAD `_DOT` 정의로 익명 재현). 사용자 정의 화살촉 블록은 종전처럼 `*D…` 블록 내용을 그대로 그린다 |
- `scripts/gen-stress-dxf.mjs` 에 **`v25-display.dxf`**(익명: `RACK-BLK`·`LBL-BLK`·`TAG-BLK`·`CONST-BLK`·`_DOT`·`*D1`, 레이어 `H-TXT`·`H-OFF`·`H-OFF-BLK`·`H-FROZ`·`H-DIM`·`H-CTRL`, 문자열 `RACK-A`·`L:500 (Q00/00/2.0)`·`CONST-TEXT`·`VAR-TEXT` 등) 생성 추가 — 매 `npm run verify` 때 재생성.
- `e2e/verify.mjs` v2.5 신규 17개 체크: 픽스처 로드(엔티티 27·문자 5·경고 0) / 중첩 블록 60=1 라벨 정점 0·파이프랙 대조군 존재 / 블록 안 꺼진 레이어 2글자 자기 레이어 유지·visible=false·레이어 0 누출 0 / 최상위 60=1 7종(LINE·CIRCLE·LWPOLYLINE·TEXT·MTEXT·ARC·SOLID) 정점 0 / ATTRIB — 비가시 70&1·`60=1`+`70=0` 순서·자기 레이어 OFF·숨긴 INSERT 소속 비노출 + 보이는 ATTRIB 존재 / ATTDEF — 비상수 비노출 · 상수 1회 표시 · 같은 태그 ATTRIB 중복 0 / 치수 마커 — `_DOT` 2개가 정확히 반지름 25 마름모 정점 4개(`(cx±25,cy)`·`(cx,cy±25)`) · H-DIM 삼각형 정점 12개 · 단독 점 폴리라인 마름모 · 대조군 굵은 폴리라인 리본 8정점 유지 / 픽셀 — 마름모 대각 모서리(0.65r,0.65r) 0·중심/꼭짓점 마젠타(◆ 픽셀) · 숨김 화면 노란 글자 0·흰 테두리 0·파이프랙 초록/`RACK-A` 보임. 검수 캡처: `downloads/ttakdomyeon-v25-hidden-entities.png`, `ttakdomyeon-v25-dim-marker.png`

---

## v2.4 ACAD_TABLE · 한자 글꼴 · 세로 글자 정렬 (2026-12-29)

v2.3 배포 뒤 현장 비교 캡처에서 나온 신규 결함 3가지 — ① AutoCAD 표(`ACAD_TABLE`)가 통째로 사라짐, ② 한자 `對外秘` 가 `???` 로 깨짐, ③ 90°/270° 세로 글자가 치수선·다른 글자 쪽으로 밀리고 두껍게 보임 — 을 원인별로 고쳤습니다. 현장 캡처·도면은 저장소에 넣지 않고 **익명 재현 픽스처 `test-fixtures/v24-display.dxf`** 로만 검증했습니다.

| # | 증상 | ① 실제 원인 (`dxf-viewer` v1.0.51 + 앱) | ② 수정 | ③ 남은 한계 |
| --- | --- | --- | --- | --- |
| 1 | `ACAD_TABLE` 표 전체가 안 보임 (제목 글자만 남음) | `dxf-viewer` 파서에 **ACAD_TABLE 핸들러가 없어** 엔티티를 통째로 `Unhandled entity` 로 버렸다. 표 테두리·셀 문자는 익명 블록(`*T1` …) 안에 LINE·MTEXT 로 있고 ACAD_TABLE 이 그 블록을 참조하는데, INSERT 가 아닌 이 참조를 아무도 그리지 않았다 | (a) `parser/entities/table.js`(신규)로 ACAD_TABLE 파싱 — 블록 이름(2)·삽입점(10)·방향(11)·행/열 수(91/92)·행 높이(141)·열 너비(142)·셀 레코드(171…304, 문자열 302→300→1/2/3)를 읽는다. (b) `DxfScene._DecomposeAcadTable()`: 익명 블록이 있으면 방향(11/21)을 회전으로 INSERT 처럼 배치(블록 사용 횟수에도 등록해 미사용 블록 정리에서 안 잘리게). (c) 블록이 없거나 비어 있는 DXF 는 `_SynthesizeAcadTable()` 로 열 너비·행 높이 격자선(행+1 + 열+1 줄)과 셀 가운데 글자를 합성(글자 높이는 행 높이 0.6배, 셀 폭 90% 를 넘으면 줄임). 공개 테스트 도면의 `*T14` 표도 이제 그려준다 | 합성 표(블록 없는 DXF)는 병합 셀·셀별 정렬/테두리·TABLESTYLE 머리글 행을 반영하지 못한다. ACAD_TABLE 셀 글자는 문자 검색 인덱스(`dxfScan.ts`) 대상에 넣지 않았다 |
| 2 | 한자 `對外秘` 3글자만 `???` 로 깨짐 (한글은 정상) | **글꼴 글리프 부재** — 화면의 `???` 는 `dxf-viewer` 의 `fallbackChar` 로, 번들된 나눔고딕에는 한글·라틴만 있고 **한자(CJK) 글리프가 0자**다(對·外·秘·機·密·圖·面 전부 없음). DWG→DXF 변환(LibreDWG WASM) 쪽은 확인 결과 비-ASCII 를 `\U+XXXX` 로 보존했고(예: `example_2007.dwg`의 `108\U+00B0`), `ParseSpecialChars` 가 이를 유니코드로 되돌린다 — 변환 손실이 아니라 폰트 문제 | **한자 대체 글꼴 추가**: SIL OFL Noto Sans CJK KR Regular 에서 KS X 1001 한자(CP949 로 인코딩되는 4,620자)와 부호를 뽑은 경량 부분집합 `resource/fonts/NotoSansCJKkr-Hanja-Regular.ttf`(1.5MB, 생성기 `scripts/subset-hanja-font.py`, OFL 고지 `public/licenses/OFL-NotoSansCJK.txt`)을 앱에 동봉하고 글꼴 순서를 `NanumGothic-Regular → LiberationSans-Regular → NotoSansCJKkr-Hanja-Regular` 로 지정했다. 앞 글꼴에 없는 글자만 다음 글꼴을 지연 로드하며, 모두 로컬 파일이라 오프라인에서도 동작한다 | 한국 도면에 흔한 KS X 1001 한자는 모두 포함하지만 **중국 간체·일본 전용 한자 등 그 밖의 CJK 는 여전히 `?`** 로 그려진다(`scripts/subset-hanja-font.py` 로 전각 CJK 약 7MB 부분집합으로 교체 가능). DWG→DXF 변환기의 CP949 입력 원본은 원본 DWG 가 없어 실물로 확인하지 못했다(공개 DWG 픽스처로 `\U+00B0` 왕복 확인) |
| 3 | 90°/270° 세로 글자가 치수선·다른 글자 위로 밀리고 획이 두껍게 번져 보임 | (a) **MTEXT 부착점 상자 높이 오류**: `TextRenderer.TextBox.Render` 가 부착점 기준 높이를 줄 수 × 줄 간격(5/3×글자높이)으로 잡아, 글자 띠(첫 줄 꼭대기~마지막 줄 기준선) 중심이 삽입점에서 약 1/3 글자높이만큼 위(90° 회전 시 왼쪽)로 밀렸다. LibreDWG 가 치수 블록(`*D…`)의 글자를 MTEXT(MIDDLE_CENTER, 방향 벡터)로 쓰기 때문에 현장 세로 글자가 전부 이 경로였다. (b) **대각·세로 ALIGNED/FIT 폭**: `endPos.x − startPos.x` 로 폭을 계산해 90° FIT 글자는 폭이 0 으로 취급됐다. (c) **굵음**: 번들 글꼴이 NanumGothic **Bold** 라 CAD 기본 얇은 글씨보다 획이 굵었다 | (a) 박스 높이를 `글자높이 + (줄 수−1)×줄 간격` 으로 바로잡아 MIDDLE/BOTTOM/TOP 부착점이 글자 띠 기준으로 계산된다. (b) FIT/ALIGNED 폭을 `startPos–endPos` 거리(`hypot`)로 계산. (c) 번들 한글 글꼴을 **NanumGothic Regular** 로 교체(같은 글자폭·높이, 획만 얇음). TEXT 의 rotation·hAlign(0/1/2)·vAlign(0/1/2/3)·widthFactor(41) 는 감사 결과 규약대로 동작하고 있었고, 픽스처로 다시 수치 검증했다 | TEXT/FIT/ALIGNED 외에 MTEXT 인라인 `\H`/`\W` 코드와 STYLE 글꼴 파일(SHX) 지정은 미지원(픽스처 검증 범위: TEXT/FIT/ALIGNED·MTEXT 부착점·줄 간격·방향 벡터·회전은 정확). MTEXT 부착점 수정으로 모든 MTEXT(가로 포함) 위치가 글자 높이 기준으로 바뀌었다 — 이전 위치가 더 맞다고 볼 도면은 없음(ezdxf 와 같은 기준). 글꼴 교체로 굵은 Anton/Bold 대비 개인 취향 차이는 있을 수 있다
- `scripts/gen-stress-dxf.mjs` 에 **`v24-display.dxf`**(익명: `T-TBL`·`H-HANJA`·`V-TXT` 레이어, 표 `NO.`·`L`·`QTY`·`T-01`·`3150`·`BOM`·`NAME`·`SIZE`·`P-01`·`DN50` 등) 생성 추가 — 매 `npm run verify` 때 재생성.
- `e2e/verify.mjs` v2.4 신규 19개 체크: 표(블록 참조형 정점 14·합성형 정점 18·셀 17칸 글자 유무·픽셀·격자선 이음새) / 한자(`hasMissingChars=false`·`對外秘` 폭 815 vs `???` 403·정점 379 vs 210·픽셀 2926 vs 620·한자 글꼴 요청 확인) / 세로 글자(열 18개·치수선 침범 0·열 간격≥40·widthFactor 0.800/0.700·90°/270° hAlign·vAlign·MTEXT MIDDLE_CENTER 띠 중심 ±12·BOTTOM_LEFT/TOP_LEFT·2줄 줄간격 133.3·픽셀 두께·치수선 위 흰 픽셀 0). 검수 캡처: `downloads/ttakdomyeon-v24-acad-table.png`, `ttakdomyeon-v24-hanja.png`, `ttakdomyeon-v24-vertical-text.png`
- **기존 체크 조정(글꼴 교체·ACAD_TABLE 파싱 반영)**: v2.2/v2.3 미러 글자 정점 수 고정값(1530/711) → 두 배치 정점 수 비교(정규 웨이트로 글리프 정점 수가 바뀜) / v2.3 픽셀 임계값(흰 11000→6000·노랑 7000→4000, 회색 대비 1.2배) / `example_2007.dwg` 엔티티 57→58 · ink 임계값 4000→3000.

---

## v2.3 그리기 계층 · 미러 블록 내부 TEXT 인스턴스별 보정 (2026-12-29)

v2.2 배포 뒤 현장 스크린샷에서 **거대한 회색 글자(큰 라벨 텍스트)가 흰색·유채색 글자와 마젠타·빨강·흰색 배관/심볼을 덮고**, 하단 노란 `L:500 (...)` 텍스트가 여전히 뒤집혀 보이는 증상 3가지를 `dxf-viewer` v1.0.51 소스에서 원인별로 수정했습니다. 원본 21MB DWG 와 현장 캡처는 작업 환경에 없어 **익명 재현 픽스처 `test-fixtures/v23-display.dxf`**(`ZONE 00`·`PS-00-001`·`TAG 7`·`C-MIR` 등)로 검증했습니다.

| # | 증상 | ① 실제 원인 (`dxf-viewer` v1.0.51 + 앱) | ② 수정 | ③ 남은 한계 |
| --- | --- | --- | --- | --- |
| 1 | 거대한 회색 글자가 흰색·유채색 글자와 도면 선·심볼을 덮어 가림 | v2.2 의 `isText → renderOrder=1` 은 **동작하지 않았다** — 렌더러가 `sortObjects=false` 라 three.js 가 `renderOrder` 정렬을 하지 않고 `scene.children` 추가 순서가 곧 그리기 순서다. 배치 순서는 레이어 이름 → 블록 → 종류 → 색 순이라, 늦게 정렬되는 레이어의 큰 회색 글자 배치가 흰/유채색 글자·선 배치보다 나중에 그려져 그 위에 덮였다(v2.2 검증은 픽스처 레이어 이름이 우연히 유리해 통과함) | 씬 자식 순서를 5단계 그리기 계층으로 한 번 재배열(`DxfViewer._ApplyDrawOrder()`, 안정 정렬): **0 중립(흰·회색) 해치/솔리드/선폭 리본 < 1 회색 배경 글자(무채색 중간회색 ACI 8/9 등) < 2 선·점·유채색 채움(흰색·유채색 모두) < 3 흰/밝은 무채색 글자 < 4 유채색 글자**. `renderOrder` 는 진단용으로 tier 값을 유지 | 고정 계층이라 원 도면의 엔티티 생성 순서(`SORTENTS`)는 따르지 않는다. 중간회색 글자는 크기와 무관하게 배경 글자로 분류돼 모든 선·채움 위(단, 흰/유채색 글자 아래)에 온다. `MTEXT` 배경 마스크·`WIPEOUT` 미지원은 그대로 |
| 2 | 회색 글자가 화면을 덮을 만큼 거대하게 보임 — 도면 자체의 큰 높이인지 스케일 중복 버그인지 판별 | **스케일 중복 버그 없음.** `TEXT`/`ATTRIB`/`MTEXT` 높이(40)는 각각 한 번만 사용되고(블록 TEXT·MTEXT 는 INSERT 변환에서 정확히 1회, ATTRIB 높이는 AutoCAD 가 이미 스케일을 반영해 저장하므로 그대로 사용), 중첩 INSERT(×10×2=20×)도 곱셈 1회씩만 적용됨을 픽스처로 확인했다. 도면 자체의 큰 글자(현장 도면의 치수·라벨 텍스트 높이)가 원인이며, 문제는 **가리는 순서**(#1)였다 | (수정 없음 — 코드 감사·검증으로 중복 스케일 부재 확인) `v23-display.dxf` 높이 감사 체크: 평문 TEXT 100 ≡ MTEXT 100 · 블록 TEXT ×25 → 25.00× · MTEXT 블록 ×25 → 25.00× · 중첩 블록 ×10·×2 → 20.00× · ATTRIB(INSERT ×50) → 1.00× | 원본 21MB DWG 로는 실물 글자 높이를 직접 확인하지 못했다(익명 픽스처로 파이프라인만 검증). 도면 자체가 큰 글자를 쓴 경우라 크기를 줄이려면 해당 레이어를 레이어 시트에서 끄는 것이 정답 |
| 3 | 하단 노란 `L:500 (...)` 텍스트가 여전히 뒤집혀 보임 | v2.2 의 `ReadableTextMirrorFix()` 는 **블록 정의 내부** TEXT 를 만들 때의 컨텍스트 변환만 보고, 최상위 INSERT 의 변환(음수 스케일·반전 OCS(0,0,-1))은 보지 못했다. 블록 정의 배치는 인스턴스끼리 공유하므로 미러된 인스턴스 하나만 글자를 따로 접을 수 없었다 | 미러된 최상위 INSERT(`det < 0`) 이고 블록에 TEXT/ATTRIB 가 있으면 인스턴스별로 블록을 따로 분해(`DxfScene._ProcessMirroredInsertInstance()`) — 분해 컨텍스트 변환으로 최종 행렬을 넘겨 `ReadableTextMirrorFix()` 가 인스턴스마다 바로 세우게 하고, 결과 배치는 평탄화 블록처럼 최상위 배치로 기록. 비텍스트 지오메트리는 그대로 미러, 미러가 아닌 인스턴스는 기존 공유 배치 경로 유지 | 블록 안 **MTEXT** 는 미러 보정 대상이 아니고(TEXT/ATTRIB 만), 미러된 인스턴스는 공유 배치 대신 개별 평탄화되므로 미러 인스턴스가 매우 많은 도면에서는 장면 크기가 늘 수 있다. 현재 픽스처 기준 4개 미러 인스턴스(X 미러·Y 미러·중첩 미러·반전 OCS) 모두 기준 TEXT 와 정점 분포 일치(뒤집힘 0) |

- `scripts/gen-stress-dxf.mjs` 에 **`v23-display.dxf`**(익명: `ZONE 00`·`PS-00-001`·`TAG 7`·`B-*`·`C-MIR`·`C-WRAP`) 생성 추가 — 매 `npm run verify` 때 재생성.
- `e2e/verify.mjs` v2.3 신규 11개 체크: 그리기 계층 tier·트래버스 순서 단조 / **실제 캔버스 픽셀**로 늦은 레이어의 회색 큰 글자 위에 흰 글자(14104 vs 회색 7876)·노란 글자(10413 vs 6683)·마젠타 리본(열 충전율 1.0)이 이김 · 회색 글자 자체는 유지 / 텍스트 높이 감사 5종(±2% 이내) / 미러 블록 내부 TEXT 4개 인스턴스 정점 분포 일치·뒤집힘 0 · 비텍스트 선은 그대로 미러. 검수 캡처: `downloads/ttakdomyeon-v23-layer-order.png`, `ttakdomyeon-v23-text-scale.png`, `ttakdomyeon-v23-mirror-block-text.png`
- **v2.2 체크 문구·기대값 갱신**: `renderOrder===1` 로 글자 배치를 찾던 곳을 새 플래그(`_dxfViewerText`)로 변경(계층 도입으로 글자 renderOrder 가 1~4로 나뉨).

---

## v2.2 표시 버그 5종 수정 (2026-12-29)

현장 21MB·135레이어 도면(v2.1 적용 후)에서 사용자가 화면 캡처로 신고한 표시 문제 5가지를 `dxf-viewer` v1.0.51 소스에서 근본 원인을 찾아 수정했습니다. 회사명·설비 번호가 있는 원본 캡처와 21MB 원본 DWG 는 작업 환경에 없어 **익명 재현 픽스처 `test-fixtures/v22-display.dxf`** 로 검증했습니다.

| # | 증상 | ① 실제 원인 (`dxf-viewer` v1.0.51 + 앱) | ② 수정 | ③ 남은 한계 |
| --- | --- | --- | --- | --- |
| 1 | 노란 텍스트(전례 `L:500 (Q00/00/2.0)`)가 거울처럼 뒤집히고 겸침 | `TEXT`/`ATTRIB` 그룹 71(textGenerationFlags: 2=뒤집힘, 4=상하 뒤집힘)을 **전혀 파싱하지 않았고**(ATTRIB 는 71 을 attachmentPoint 로 잘못 읽음), OCS(210)=(0,0,-1)·회전 180 과 만나면 거꾸로 그려짐. `ATTRIB` 그룹 41(폭 계수)을 높이 배율로 잘못 사용 | (a) `text.js`/`attribute.js` 에서 71 파싱, `TextRenderer` 가 71 비트를 글자 상자 중심선 기준 거울로 적용. (b) 글자 최종 방향(OCS × 회전 × 71 × 블록 변환) 행렬식이 음수면(미러) 글자 상자 중심선 기준 한 번 더 접어 **가장 바로 선 자세**(기준선 -90°~+90°)로 되돌리는 `ReadableTextMirrorFix()` — AutoCAD MIRRTEXT=0 처럼 위치(미러된 글자 상자)는 유지하고 글자만 읽게 세움. (c) `ATTRIB` 41 은 높이가 아니라 `widthFactor` 로 전달(#5) | 블록 **정의 내부** TEXT 가 최상위 INSERT 의 **음수 스케일**로 들어가는 경우는 AutoCAD 와 같이 그 블록 글자도 미러됨(블록 인스턴스가 지오메트리를 공유해 인스턴스별 보정 불가) — 중첩 INSERT 의 음수 변환은 보정됨. 텍스트 비스듬임(51)·MTEXT 인라인 `\W` 폭 계수는 미지원 |
| 2 | 흰 텍스트(`PS-00-001`, `TOS. FL. 3000`, 치수 숫자)가 회색 격자선 뒤에 묻힘 | 모든 재질이 `depthTest:false` 라 그리는 순서가 곧 앞뒤 — 배치는 레이어 이름→지오메트리 종류 순이라 글자 배치가 선 배치보다 먼저 그려지는 경우가 있음 | `BatchingKey` 에 `isText` 추가(글리프 삼각형 배치 분리), `DxfViewer.Batch` 가 `renderOrder=1` 부여 → 레이어와 무관하게 글자가 모든 선·해치·솔리드 위에 그려짐. 레이어 토글·배경 반전·측정 오버레이는 그대로 | `MTEXT` 배경 마스크(90/63/45)·`WIPEOUT` 은 미지원(마스크를 지우지 않고 그대로 위에 씀) |
| 3 | 시트 구획을 가르는 굵은 파란 사각형·파선 테두리가 안 보임 | `LWPOLYLINE`/`POLYLINE` 선폭(43 상수폭, 40/41 시작/끝 폭)을 **전부 무시**하고 1px 중심선만 그림(`_IsPlainLine` 항상 true, `POLYLINE`·`VERTEX` 파서는 40/41 자체를 버림), `LTYPE` 테이블은 파싱만 하고 **대시를 그리지 않음**(`_GetLineType` 항상 0) | 폴리라인 폭을 리본(삼각형 메시, 마이터 조인)으로 그림 — 상수폭 43·가변폭 40/41·불룩(bulge) 포함. `LTYPE` 패턴(49)을 `$LTSCALE`×엔티티 배율(48)로 LINE·POLYLINE·ARC·CIRCLE·ELLIPSE 에 대시 분할 적용(폭 있으면 리본 대시), 정점 수 폭주 방지 상한 포함. 레이어 색 ACI 5(순파랑)는 어두운 배경 대비 보정 1.5 로 유지 | 선 **굵기(lineweight 370)** 기반 두께는 여전히 미지원(폴리라인 폭·LTYPE 만). 문자·도형 포함 복합 LTYPE 은 선분 패턴만 사용. 폭 리본 대시는 변별로 근사(위상은 이어짐) |
| 4 | 배관·지원재가 빨강·초록·흰색 대신 회색으로 눌림 | (a) `ParseHelpers` 가 420 TrueColor 를 `entity.color` 에 넣지만 `_GetEntityColor` 가 `colorIndex=256(ByLayer)`·`0(ByBlock)` 를 먼저 보고 레이어 색을 반환 → **TrueColor 무시**. (b) 블록 정의의 레이어 `0`(ByLayer) 엔티티가 INSERT 레이어가 아니라 레이어 `0` 의 색을 씀(AutoCAD 는 INSERT 레이어 색 상속) | (a) `trueColor` 를 따로 보관해 `_GetEntityColor` 에서 ACI 62 보다 우선. (b) 블록 안 레이어 `0` 엔티티는 `BY_LAYER` 로 두고 레이어·색을 INSERT 레이어에서 해석(보이기 토글도 INSERT 레이어를 따름) | 원본 도면 자체가 ACI 8/9 회색을 쓴 부분은 그대로 회색(억지 색칠 안 함) |
| 5 | 설비 태그 등이 상용 앱보다 넓어 옆 글자와 겸침 | `TEXT` 41 은 `widthFactor` 로 정상 적용되지만 **`ATTRIB` 41 을 `entity.scale` 로 읽어 글자 높이에 곱하고 `widthFactor` 는 넘기지 않음** → 폭 계수 무시 + 높이 왜곡 | `ATTRIB` 파서가 41 을 `widthFactor` 로 읽고 `_DecomposeAttribute` 가 `widthFactor` 로 전달(높이 배율 제거). `TEXT` 경로는 회귀 없음 | `MTEXT` 인라인 `\W` 폭 계수·MTEXT 스타일 폭 계수는 미지원 |

- `scripts/gen-stress-dxf.mjs` 에 **`v22-display.dxf`**(익명: `PS-00-001`, `PS-0A-001`, `V22-*` 레이어) 생성 추가 — 기존 `xclip-basic`·`stress-135layers` 회귀 픽스처와 함께 매 `npm run verify` 때 재생성.
- `e2e/verify.mjs` v2.2 신규 16개 체크: 미러 텍스트 정점 분포 일치(뒤집힘 0) / **실제 캔버스 픽셀 샘플링**으로 회색 띠(폭 120) 안 교차 픽셀이 흰색·대조군은 회색·레이어 OFF 시 띠 소거 / 굵은 파란 테두리 두께 픽셀 11px·대시 충전율 0.785·±40 정점·가변폭 300→30 / TrueColor·블록 레이어0 색(재질 색 + 픽셀) / ATTRIB·TEXT 41 폭 비율 0.65·높이 비 1.0.
- **부수 변경**: 블록 안 레이어 `0` 엔티티가 INSERT 레이어를 따르게 되면서 `xclip-basic.dxf` 의 빈 레이어 `0` 이 레이어 목록에서 빠짐(5개 → 4개, v2.1 검증 체크 문구·기대값 갱신).

---

## v2.1 긴급 수정 (2026-12-29) — 현장 21MB DWG 신고 증상의 근본 원인

사용자가 실제 현장 DWG(21MB · 레이어 135개)를 열었을 때 **도각 밖으로 그리드 선 (10)~(54)와 원형 버블 A·B·C가 수배~수십 배 거대하게 튀어나와 화면을 덮고, 매우 느리고 버벅이는** 증상을 신고해 `node_modules/dxf-viewer`(v1.0.51)와 `libredwg-web` 소스를 직접 열어 조사했습니다.

### 소스에서 확인한 실제 결함과 수정 (`patches/dxf-viewer-1.0.51/`)

| 위치 | 확인한 결함 | 수정 |
| --- | --- | --- |
| `src/parser/DxfParser.js` `_parse()` — 섹션 분기 (HEADER/BLOCKS/ENTITIES/TABLES만 처리, OBJECTS는 `Skipping section` 로그 후 무시) | **XCLIP(`SPATIAL_FILTER`) 전혀 미지원** — OBJECTS 섹션의 필터 정의를 읽지 않음 | OBJECTS 섹션에서 DICTIONARY 항목(3/350/360)과 SPATIAL_FILTER(70·10/20 경계·71 사용·40×24 행렬·210 방향)만 경량 파싱해 `dxf.objects` 로 보관 |
| `src/parser/ParseHelpers.js` `checkCommonEntityProperties()` — 86~130행의 그룹코드 switch에 `102`/`360` 처리 없음 | INSERT의 확장 사전 손잡이(`102 {ACAD_XDICTIONARY 360 … }`)를 버려서, 필터가 있어도 어느 INSERT의 클립인지 연결 불가 | `{ACAD_XDICTIONARY` 다음의 `360` 을 `entity.xdicHandle` 로 기록 |
| `src/DxfScene.js` `_ProcessInsert()` (구 1786~1841행) — 상단에 `//XXX grid instancing not supported yet` 주석, 본문은 복사본 1개만 그림 | `insert.js` 는 70/71/44/45(`columnCount/rowCount/columnSpacing/rowSpacing`)를 파싱하지만 **MINSERT 배열이 전혀 그려지지 않음**(첫 칸만 보임) | 열×행 변환(회전된 축 방향 간격, 스케일 비적용)을 인스턴스 변환·평탄화·경계 상자에 모두 반영, 블록 사용 횟수도 복사본 수만큼 등록 |
| `src/DxfScene.js` `_ProcessInsert()` — 클립 개념 자체가 없음 | **XCLIP 이 무시되어 잘려야 할 대형 블록/외부참조(그리드 마스터 블록 등) 전체가 그대로 그려져** 도각 밖으로 거대한 그리드 선·버블이 쏟아지고 다른 시트를 덮음(신고 스크린샷의 주원인) | `_BuildClipMap()`/`_CreateClip()` 로 INSERT→`ACAD_FILTER`→`SPATIAL`→`SPATIAL_FILTER` 를 연결, 경계를 역행렬(`x'=m0x+m1y+m3, y'=m4x+m5y+m7`)로 블록 좌표로 옮긴 뒤(2점이면 사각형으로 확장) `_ProcessClippedInsert()` 가 선분(폴리곤 클립)·삼각형(글리프·솔리드·해치: 볼록 조각별 Sutherland–Hodgman, 오목 경계는 earcut 분할)·점을 클립해 별도 배치로 기록. 클립 없는 같은 블록의 다른 INSERT 는 그대로 둠. 클립된 블록은 장면 경계도 클립된 정점으로 계산 |
| `src/DxfScene.js` `_GetBatch()`/`_BuildScene()` — 블록 정의 배치를 항상 직렬화 | 클립으로만 쓰이는 거대 블록의 정의 배치가 쓰이지도 않고 워커→메인으로 전송됨 | `_PruneUnusedBlockBatches()` 로 미사용·평탄화된 블록 정의 배치를 직렬화 전에 제거 |
| `src/DxfScene.js` `_DecomposeText()` `fontSize: entity.textHeight ?? (fixedHeight ?? 1)` | TEXT 높이 40 이 `0` 으로 오면 스타일 고정 높이를 쓰지 않고 0 크기로 붕괴(`??` 는 0을 통과) | 높이 ≤0 이면 스타일 고정 높이, 그것도 없으면 1 로 폴백. ATTRIB 도 높이/배율 0 방어 |
| `src/DxfScene.js` `Build()` — 엔티티/문자 수를 알 방법이 parsedDxf 뿐 | `retainParsedDxf` 로 거대 parsedDxf 를 유지해야 개수 표시 가능 | `scene.entityCount/textCount` 를 Build 중 계산, `DxfViewer.GetStats()` 로 노출 |
| `src/DxfScene.js` `GetInsertionTransform()` — `this.origin = block.data.position` 에 `CheckFinitePoint` | (잠재) BLOCK 에 기준점 10 이 없으면 그 블록의 INSERT 전체가 malformed 로 건너뛰어짐 | 확인 결과 libredwg·ezdxf 모두 10/20/30 을 항상 써서 실측 결함은 아님 — 코드 유지 |

**dxf-viewer v1.0.51 에서 이미 정상 동작하던 것(수정 불필요 확인)**: `60=1` 숨김 엔티티(`ParseHelpers.checkCommonEntityProperties` case 60 → `entity.hidden` → `_FilterEntity`), 동결 레이어(70 bit1 → `layer.frozen` → 장면에서 제외), 꺼진 레이어(62<0 → `visible:false` 기본 숨김), 중첩 INSERT 행렬 곱(블록 기준점·음수 스케일·회전 포함), 블록 기준점(basePoint) 빼기, 음수 스케일 미러, OCS 압출 방향, `ATTDEF` 미표시·`ATTRIB` 표시.

### 대형 도면 지연 인덱스 · 렌더 부하 (앱 코드)

- **열 때 만들지 않는다**: 기존 `App.tsx` 는 `retainParsedDxf: true` 로 워커가 파싱한 전체 JS 객체(수십만 엔티티)를 메인 스레드로 구조화 복사한 뒤, `buildIndices()` 로 스냅 인덱스와 문자 목록을 **열 때 무조건** 만들었습니다.
  v2.1 은 `retainParsedDxf: false`, 엔티티/문자 수는 `viewer.GetStats()`, 헤더는 `readDxfHeaderQuick()`, 인덱스는 원본 DXF 바이트를 직접 훑는 `src/lib/dxfScan.ts` 가 **측정 모드 첫 진입 / 검색 시트 첫 열기** 때만 청크(2만 엔티티마다 이벤트 루프 양보)로 생성하며 진행률을 표시합니다.
- **레이어 검색**: `LayersSheet` 상단에 검색 인풋과 `검색 결과만 켜기/끄기` 버튼을 추가(135개 레이어 도면 대응).
- **픽셀 비율 상한**: `dxf-viewer` 는 `renderer.setPixelRatio(window.devicePixelRatio)` 로 모바일 DPR 3 그대로 캔버스를 만듭니다. `setViewerPixelRatio()` 로 최대 2(소형 도면) / 1.25(6만 엔티티 초과) 로 제한합니다.
- **프로모션 문구**: 딱공수 소개 팝업 기능 불릿을 사용자 확정 4줄로 교체(연간 달력·로컬 백업 제거, "광고 없음" 표현 없음).

### 실측 (같은 환경·같은 픽스처, 변경 전 v2 빌드 vs v2.1 빌드, Playwright headless Chromium + SwiftShader)

| 지표 | v2 (변경 전) | v2.1 (변경 후) |
| --- | --- | --- |
| `xclip-basic.dxf` 모델 경계 | minX 100 · maxX **130,100** · maxY **7,000** (클립 무시 + MINSERT 1개) | minX 100 · maxX **131,000**(4열 MINSERT 8개) · maxY **6,100**(회전·스케일 INSERT 클립) |
| `stress-135layers.dxf` (135레이어 · 27,228 엔티티 · 3.8MB) 경계 | minX **-2,400** · maxX **179,571** (거대 그리드가 도각·시트 밖까지) | minX **0** · maxX **127,010** (클립 후 시트 줄 끝) |
| 같은 도면 로드 `loadMs` / 메인스레드 long task 합 | 823ms / 146ms (최대 83ms) | 885ms / 64ms (최대 64ms) — 열 때 인덱스 0회 |
| 열기 직후 스냅/문자 인덱스 | 즉시 84,038 / 5,001 생성 | **없음**(지연) → 측정 첫 진입 88ms · 검색 첫 열기 26ms |
| `stress-270k.dxf` (135레이어 · 232,028 엔티티 · 31.8MB, DPR 3) 로드 | 24,162ms · JS 힙 **215MB** · 캔버스 버퍼 **7.5MPx**(ratio 3) | 22,742ms · JS 힙 **104MB**(-52%) · 캔버스 버퍼 **1.3MPx**(ratio 1.25, -83%) |
| 같은 도면 스냅/문자 지연 생성 | (열 때 이미 생성) | 840,087 포인트 402ms · 10,001건 202ms, 진행률 표시 |

> 헤드리스 환경은 GPU 대신 소프트웨어(SwiftShader)로 1,100만 정점을 화면에 올리느라 로드 시간 대부분이 GPU 업로드에서 나옵니다. 그래서 로드 시간 차이는 작게 보이지만, 실제 기기에서는 (1) 열 때 메인 스레드를 막던 구조화 복사+인덱스 생성이 사라지고, (2) JS 힙과 캔버스 버퍼가 위 표만큼 줄며, (3) 잘못 그려지던 거대 XCLIP 블록이 사라집니다. **원본 21MB DWG 파일은 이 작업 환경에 없어 실물로는 실측하지 못했습니다** — 같은 패턴(135레이어·거대 그리드 블록 XCLIP·MINSERT·비영점 기준점·0.1/10/-1 스케일·회전·중첩 INSERT·60=1·동결/꺼진 레이어·수천 TEXT/CIRCLE)을 모사한 재현 픽스처로 검증했습니다.

---

## 라이선스 · 고지

- 이 프로젝트: **GPL-3.0-or-later** — `LICENSE` (전문)
- GNU LibreDWG(GPL-3.0) 기반 `@mlightcad/libredwg-web`을 사용하므로 전체 앱을 GPL-3.0 조건으로 공개합니다.
  배포 시 소스 코드 제공(저장소 공개), 라이선스 전문·고지 포함, 사용한 라이브러리 버전 표기(`THIRD-PARTY-NOTICES.md`).
- 자세한 제3자 고지는 `THIRD-PARTY-NOTICES.md` 참고.

---

## 검증 결과 (2026-12-30 v1.0.0, `npm run verify`)

- **v1.0.0: 457 / 457 체크 통과** (v2.16 441개 중 `LOUPE_DRAG_SCALE` 0.5→0.75 기대값 갱신 6개 + 신규 16개 = 457), 콘솔 에러 0 · 페이지 에러 0 · 실패 요청 0 · HTTP 4xx/5xx 0 · 외부 도메인 요청 0 · POST/PUT 0. 로그: `work/.verify-v100-2.log`.
- **v1.0.0 갱신 6개**: 제스처 상수 `loupeDragScale=0.75` / 드래그 0.75×(+40,+20px → 커서 +30,+15px) / 4px 미세 이동 0.75×=3px 유지·대각 +30,+30 → +25.5,+22.5px / 상단 클램프 뒤 +40px → +30px / 좌우 클램프 +30px → +22.5px / v2.11 미세 이동 라벨.
- **v1.0.0 신규 16개**: 정보(i) 창 현장꿀팁연구소 유튜브 1줄 링크(`https://www.youtube.com/@fieldtip_lab` · 딱공수 카드 옆) · 앱 버전 v1.0.0 / `ACTION_VIEW` launch 파일 수신(`window.__ttakNativeMock` → `fileOpened` → 자동 열기 launch-sample.dxf) / Android 앱 전용 도면 폴더 섹션 / `ACTION_OPEN_DOCUMENT_TREE` 목으로 폴더 선택 → .dwg/.dxf 3개 최신순 정렬 / 수정 날짜 `YYYY.MM.DD HH:mm` + 용량 + 배지 / 오른쪽 ★ 즐겨찾기 상단 고정 + `localStorage` 저장 / ★ 해제 복귀 / 원본 삭제 확인 팝업(모달 동안 미호출) / 삭제 취소 / 확인 팝업 삭제(`deleteDocument` URI 호출 · 행 제거 · 토스트) / 즐겨찾기 로컬 저장 새로고침 유지 / 폴더에서 도면 열기 → 뷰어 + 최근 도면 IndexedDB 자동 저장 / 보관함 시트에 도면 폴더 + 최근 도면 행 / 최근 도면 목록에서 빼기(원본 유지) / 웹 PWA 에서 도면 폴더 섹션 0개.
- **v2.16: 441 / 441 체크 통과** (v2.15 430개 중 터치 롱프레스 기대값 갱신 — v2.11 루페 롱프레스·미세 이동, v2.14 0점/2점 롱프레스·취소, v2.15 모바일 벡터 루페는 교차점 화면 좌표 52px 아래 터치로 갱신하고 상태 1줄 버전 문자열 `v2.16 · …` 33곳, 정규식 5곳; 신규 11개 추가 = 441), 콘솔 에러 0 · 페이지 에러 0 · 실패 요청 0 · HTTP 4xx/5xx 0 · 외부 도메인 요청 0 · POST/PUT 0
- v2.16 신규 11개: 제스처 상수(`TOUCH_OFFSET_Y=52`·`LOUPE_DRAG_SCALE=0.5`·`LONG_PRESS_MS=500`·`MOVE_TOL=10`) / 터치 롱프레스 52px 오프셋(자유점 → live·루페 중심·메인 마커 일치) / 드래그 0.5× 감속(+40,+20px → 커서 +20,+10px) / 손 뗐을 때 확정점 = 미리보기 live = 루페 중심 / 교차점 스냅·진행선 끝점 일관성(캡처 `downloads/ttakdomyeon-v216-touch-offset.png`) / 0.5× 감속 스냅 적용(4px 이동은 6px 안 유지, +30,+30px 는 이탈) / 두 번째 점 확정 = 미리보기 좌표 · 측정 완료 / 상단 경계 클램핑(y=40 → cursorY 0) / 클램프 뒤 드래그 0.5× / 좌우 경계 클램핑(폭·0) / 마우스 오프셋 0px·1.0× 유지(4곳 일치)

### v2.15 검증 (참고)



- **v2.15: 430 / 430 체크 통과** (v2.14 423개 중 기존 기대값 갱신 — v2.7 루페 배율 ×3→×5(`data-zoom=5`·배지 `×5`)과 십자선 임계 150, v2.7 직교 교차점 드래그 포인터 (3045,80), v2.8 반경 6px(5px 안·7px 밖·보조 3px/4px)·최근접 포인터 (1300,1008), v2.12 스냅 6px 동작·설정 창 자력 UI 제거, v2.13 설정 창 자력 UI 0개, v2.11 루페 미세 이동 3px·2px, 상태 1줄 버전 문자열 `v2.15 · …` 36곳; v2.12 구역 약/강/localStorage 유지 3개를 '옛 저장값 무시·6px 고정' 1개로 대체(-2) + 신규 8개 = 430), 콘솔 에러 0 · 페이지 에러 0 · 실패 요청 0 · HTTP 4xx/5xx 0 · 외부 도메인 요청 0 · POST/PUT 0
- v2.15 신규 8개: 스냅 자력 6px 고정·상태 1줄 `v2.15`·진단 초기 상태 / 루페 ×5 벡터 실렌더 경로 활성(`render=vector`·`sceneShared=1`·`fallbackFrames=0`·백킹 148·초록 교차점 마커) / 같은 씬·렌더러 재사용(메인 캔버스 1개·`renderer.render(scene, 루페 OrthographicCamera)` → 오프스크린 `WebGLRenderTarget` 148×148 MSAA · 카메라 중심=포인터 씬 좌표 · 루페 폭 = 메인 폭 × (148/5) / CSS 폭) / 벡터 선명도 실측(허공 포인터 주변 수평선 단면 유효 폭 1.0px · 밝은 행 1px · 피크 765/765) / 폴백은 실패 시에만(렌더러 `getContext` 실패 시 `render=fallback` · 래스터 선 폭 > 벡터 선 폭 → 복구 후 다시 벡터) / rAF 스로틀(같은 프레임 pointermove 8건 → 벡터 렌더 1회만 추가) / 모바일 dpr2 ×5 벡터 루페(백킹 296 · 교차점 스냅 · 캡처 `downloads/ttakdomyeon-v215-loupe-vector.png`) / 보조 창 벡터 루페 + 분할 OFF 시 `WebGLRenderTarget` dispose(`targetsCreated 2` · `targetsDisposed 1` · 보조 캔버스 0)
- v2.15[기존 갱신] 스냅 자력 6px 고정: 옛 `localStorage ttakdomyeon.snapStrength="high"` 무시(항상 6px · 저장값 그대로) · 설정 창 자력 선택 UI 0개 · 안내 `포인터 6px` · 5px 스냅/7px 자유점 · PERP/NEAR 0.6×=3.6px(3px near · 4px free) · UI 7px 허공 자유점·5px 끝점 스냅

### v2.14 검증 (참고)

- **v2.14: 423 / 423 체크 통과** (v2.13 412개 중 5개 갱신 — v2.11 제스처 설정 `longPressMs=500`, v2.12 설정 창 얇은 선 토글 제거, v2.12 기본값 라벨, v2.12 localStorage 재방문 `lsThin=null`, v2.13 설정 창 상태 줄/토글 0개, 상태 1줄 버전 문자열 `v2.14 · …`; 옛 얇은 선 OFF/다시 ON 2개는 항상 ON 1개로 대체(-1); 신규 12개), 콘솔 에러 0 · 페이지 에러 0 · 실패 요청 0 · HTTP 4xx/5xx 0 · 외부 도메인 요청 0 · POST/PUT 0
- v2.14 신규 12개: `getGestureConfig().longPressMs===500` / 0점 0.5초 롱프레스(300ms loupe 0 → 620ms loupe 1 · 교차점 (2000,0)) / 1점 확정(손 뗌) loupe 닫힘 / 1점 확정 후 루페 고정 없음·1손가락 Pan 유지 / 1점 확정 후 2점도 0.5초 롱프레스 루페(끝점 4000,0) / 2점 확정 완료(측정 1건) / 2점 확정 뒤 기본 제스처 복귀(Pan) / 취소(×) 뒤 기본 복귀 / 초기화(clear) 뒤 기본 복귀 / 측정 모드 해제 뒤 복귀 / 1점 대기 중 두 손가락 핀치 정상(루페 0·줌 1→1.75·pending 유지·점 확정 0) / 실명 0건(저장소 git grep + dist 스캔 — 패턴은 글자 코드로 구성). 캡처: `downloads/ttakdomyeon-v214-loupe-500ms.png`
- v2.14[기존 대체] 얇은 선 항상 ON: 옛 `localStorage ttakdomyeon.thinLines="0"` 컨텍스트에서도 `getThinLines()=true` · 리본 숨김·헤어라인 표시 · 하현 두께 1px · 설정 창에 토글·문구 0개 · 저장값을 읽지 않음(ls "0" 그대로)

### v2.13 검증 (참고)

- **v2.13: 412 / 412 체크 통과** (v2.12 388개 유지 — 상태 1줄 버전 문자열 35곳만 `v2.13 · …` 로 갱신 + 신규 24개), 콘솔 에러 0 · 페이지 에러 0 · 실패 요청 0 · HTTP 4xx/5xx 0 · 외부 도메인 요청 0 · POST/PUT 0
- v2.13 신규 24개: `v213-display.dxf` 로드(엔티티 8·문자 1·경고 0) / 기본 팔레트 슬레이트(`--accent #d6dee8`·`--banner-bg #222936`·`--accent-sub #f1f5f9`·저장값 없음) / 하단 바 분할 버튼(분할·단일·aria-pressed=false·툴바 6버튼·단일 화면 보조 0·메인 화면 색상 UI 0) / 1탭 ON(버튼 2분할·보조 뷰어가 같은 도면 v213-display 8 엔티티·바이트 공유·뱃지+파일 열기·보조 스냅 지연) / 데스크톱 1280×800 좌/우 50:50(flex row·폭 638.5 동일·구분선 3px·활성 창 2px accent 테두리·비활성 none) / 두 창 독립 줌(보조 휠 확대·주 창 카메라 불변) / 두 창 독립 Pan(주 창 드래그·보조 카메라 불변) / 보조 창 다른 도면(v212-display 18 엔티티·뱃지 갱신·주 창 v213 유지·subOwnFile) / 활성 창 탭 전환(테두리 이동) / 보조 창 독립 스냅 인덱스(점 56·선 17·원 1·V212-RED/SNAP·주 창 인덱스는 idle) / 보조 창 측정 UI(전용 루페·마커 end·라벨 끝점·live (2000,-3600)→pending·주 창 측정 상태 비어 있음) / 보조 창 측정 초기화(주 창 무영향) / 보조 창 단위 독립(m ↔ mm, unit.sub vs unit) / 보조 창 레이어 독립(V212 레이어만 표시·V212-RED 끄기 보조만·주 창 hiddenLayers 0) / 주 창 스냅 인덱스 독립(V213-A/B/C·보조 56점 유지) / 분할 OFF 해제(보조 DOM 0·Destroy·상태 초기화·캔버스 1개·맞춤 동작) / 설정 창 색상 4종 + 스냅 자력 6/10/18px + 얇은 선 ON + 상태 1줄 `v2.13 · 스냅 준비됨 …` / 엠버 골드 전환·CSS 변수·저장·aria / 엠버 골드 메인 화면 적용 / 안전 주황 전환 / 차분한 블루 전환 / 새로고침 후 blue·slate 유지 / 모바일 390×844 분할 버튼 보임·위/아래 50:50(높이 351 동일·구분선 3px·보조 캔버스 390×351) / 모바일 분할 OFF 정리. 캡처: `downloads/ttakdomyeon-v213-desktop-split.png`, `ttakdomyeon-v213-mobile-split.png`, `ttakdomyeon-v213-settings.png`, `ttakdomyeon-v213-amber-theme.png`

### v2.12 검증 (참고)

- **v2.12: 388 / 388 체크 통과** (v2.11 367개 중 의미가 바뀐 11개 갱신 + 신규 21개), 콘솔 에러 0 · 페이지 에러 0 · 실패 요청 0 · HTTP 4xx/5xx 0 · 외부 도메인 요청 0 · POST/PUT 0
- v2.12에서 바꾼 기존 기대값(사유): v2.8 스냅 반경 32→10px(반경 검증 9px 안/11px 밖, 보조 스냅 0.6×=6px — 5px 안/7px 밖/16px 자유점) · v2.8 UI 수직발·최근접 포인터를 보조 반경 6px 안으로 이동(수직발 시험은 ORTHO 를 끄고 진행) · v2.8 resolvePoint 보조 스냅 tol 60→80(0.6× 반영) · v2.7 직교 축 교차점 실드래그 포인터 (3100,200)→(3060,150)(10px 안) · v2.11 NEAR 화면 거리 한계 32→6px · v2.11 줌아웃(폭 100,000) 십자선·마커: 12.8px 옆 열 mid 대신 포인터 바로 아래 선 near(≈0.3px) · 상태 1줄 버전 문자열 `v2.11 · 스냅` → `v2.12 · 스냅`(3개 정규식 포함) · v2.2/v2.3/v2.5 리본 두께 검증은 **얇은 선 OFF** 상태로 전환(앱 기본 ON)하고 리본(mesh, `ribbon=1`)만 고르게 수정
- v2.12 신규 21개: 픽스처 로드(엔티티 18·문자 0) / 기본값(10px·보통·얇은 선 ON·저장값 없음) / 얇은 선 ON 기본(리본 숨김·헤어라인 표시·색 ff0000 유지) / lineweight LINE 은 헤어라인 그대로 / 하현 두께 ON 1px·OFF 10px·빨간 픽셀 4배 이상 비율 / 설정 창 약 6px·보통 10px·강 18px 라디오 + 얇은 선 토글(설정 창 전용·ORTHO 유지) / 안내문 10px·60% / 얇은 선 OFF 상태·픽셀 / 다시 ON 즉시 복귀 / 스냅 인덱스(점 56·선 17·원 1) / 10px 기본 스냅(9px 안·11/16/20px 자유점 — 32px 대조는 16px 도 끝점) / 교차점·중심·9px 아래 교차점 / 보조 스냅 6px(5px 안·7/10/25px 자유점·45° 수직발) / UI 16px 허공 자유점(+)·확정 / UI 9px 끝점 스냅·확정 / 약(6px)·강(18px) 선택·localStorage·동작 / 새로고침 후 선택 유지(high 18px → normal 10px)·얇은 선 ON 유지. 캡처: `downloads/ttakdomyeon-v212-thin-on.png`, `downloads/ttakdomyeon-v212-thin-off.png`, `downloads/ttakdomyeon-v212-free-point.png`, `downloads/ttakdomyeon-v212-settings.png`

### v2.11 검증 (참고)

- **v2.11: 367 / 367 체크 통과** (v2.10 351개 유지 — 의미가 바뀐 1개 갱신 + 신규 16개), 콘솔 에러 0 · 페이지 에러 0 · 실패 요청 0 · HTTP 4xx/5xx 0 · 외부 도메인 요청 0 · POST/PUT 0
- v2.11에서 바꾼 기존 기대값(사유): v2.7 모바일 터치 드래그 검증을 새 의미(즉시 드래그 → Pan·루페 0)로 갱신 · v27/v28 스냅 인덱스 통계에서 OFF/동결 레이어 엔티티를 빌드 단계에서 제외한 만큼(44→38·12→10, 119→117) · stress-135layers 지연 스냅 포인트 86,000→85,994(OFF/동결 6점 제외) · 상태 1줄 버전 `v2.10 · 스냅` → `v2.11 · 스냅`
- v2.11 신규 16개: 1손가락 제스처 설정(1000ms·10px) / 누름 320ms 루페 0 → 즉시 드래그 Pan(카메라 이동·루페 0·점 확정 없음) / 제자리 1,120ms 홀드 루페 1·교차점 (2000,0) / 루페 활성 미세 이동 6px·카메라 고정·손 떼면 확정 / 짧은 탭 (0,0) end 확정 / 두 손가락 핀치 → 루페 취소·줌 1.2배 이상 / 대형 픽스처 로드(엔티티 1,357) / 뷰포트 우선 스냅 통계(점 476·선 160·원 0·최상위 157·truncated=false·region 이 더미 제외) / 뒤쪽 구역 100% 스냅(회색·무색 기둥·빨간 교차점) / 옛 FIFO 상한 대조(region:null maxTopEntities 200 → truncated·누락 vs 뷰포트 수집 → ready·포착) / NEAR 후보 상한 제거(y=6074.5 정확) / 줌인 루페↔최근접 마커 화면 거리 1.7px(≤32px)·마커 transform 일치 / 줌아웃(폭 100,000) mid 마커 12.8px(≤32px) / 이동 후 자동 재수집(앞쪽 더미 (0,0) end·뒤쪽 null) / 1920×945 X 증가 +10,000.0 mm 잘림 0(패널 600×66) / +5,000.0 mm·-12,345.6 mm 잘림 0. 캡처: `downloads/ttakdomyeon-v211-gesture-pan.png`, `downloads/ttakdomyeon-v211-loupe-hold.png`, `downloads/ttakdomyeon-v211-viewport-snap.png`, `downloads/ttakdomyeon-v211-xdelta-wide.png`

### v2.10 검증 (참고)

- **v2.10: 351 / 351 체크 통과** (v2.9 342개 유지 + 신규 9개), 콘솔 에러 0 · 페이지 에러 0 · 실패 요청 0 · HTTP 4xx/5xx 0 · 외부 도메인 요청 0 · POST/PUT 0
- v2.10에서 바꾼 v2.9 기대값(사유): 상단 배너 문구 `첫 번째 점(…)을 지정하십시오`/`다음 점(…)을 지정하십시오` → `1점 선택`/`2점 선택`(v2.10 배너 단축) · 상태 1줄 버전 `v2.9 · …` → `v2.10 · …`(APP_RELEASE) · 패널 상태 1줄 읽기 → `snap-status-line` 0개 + `getSnapStatusLine()` 확인(v2.10 진단 줄 제거, 설정 창 전용) · `measure-list`/`measure-value` 읽기 전 `기록 N건 ▾` 토글 클릭(v2.10 목록 기본 접힘)
- v2.10 신규 9개: 빈 상태 패널(안내문·진단 줄·“측정 단위”/“도면 단위” 0 · 길이/각도/X 증가/Y 증가 `—` · mm/m/in·×/✓·초기화 유지) / 컴팩트 높이 기본 66px ≤ 80(v2.9 147px) / 배너 `1점 선택` 26px ≤ 30(v2.9 38px) / 2번째 점 호버(배너 `2점 선택` · 400.0 mm · 0.0° · +400.0 mm · +0.0 mm · 진단 줄 없음) / 컴팩트 높이 측정 중 66px(v2.9 133px) / 기록 목록 기본 접힘 `기록 1건 ▾` 66px(v2.9 170px) / 토글 펼침 measure-list 1건 `400.0 mm` / 토글 다시 접힘 / 설정 창 `settings-snap-status` = `v2.10 · 스냅 준비됨 · 점 98 · 선 21 · 원 7` + 패널 `snap-status-line` 0개. 캡처: `downloads/ttakdomyeon-v210-compact-measure.png`, `downloads/ttakdomyeon-v210-settings-status.png`

### v2.9 검증 (참고)

- **v2.9: 342 / 342 체크 통과** (v2.8 307개 전수 유지 + 신규 35개), 콘솔 에러 0 · 페이지 에러 0 · 실패 요청 0 · HTTP 4xx/5xx 0 · 외부 도메인 요청 0 · POST/PUT 0
- v2.9 신규 35개: `v29-display.dxf` 로 엔티티 12·문자 1·경고 0(BLOCKS 섹션이 ENTITIES 뒤) / 측정 전 idle·상태 1줄 `v2.9 · 스냅 대기` / 스냅 통계(포인트 98·선분 21·원/호 7·truncated=false·블록 정의 5·인스턴스 8·블록 기하 18·최상위 기하 4·미매칭 0) / 측정 패널·설정 창 상태 1줄·상세 / B_BOLT 원 중심+수평선 교차점 / OCS 미러 INSERT(중심·교차×2·끝·중간) / OCS 미러+회전 90° / 평면 대조군 / 중첩 OCS INSERT / 2D POLYLINE(VERTEX/SEQEND)+헤더 (0,0) 가짜 중간점 없음 / 대소문자 블록명 / 최상위 OCS POLYLINE·LWPOLYLINE·CIRCLE·ARC(미러 호 방향 정규화) / 렌더 씬 정점 교차 검증 2개(V29-MAIN·V29-BLK) / 상태 1줄 서식 6종(대기·생성 중 42%·생성 중·준비됨 142,300/85,200/4,120·상한 초과·빌드 실패) / truncated(제한 3 → truncated·`생략 사유: 블록 기하 상한`) / 예외 방어(error 상태·스택 요약·`v2.9 · 스냅 빌드 실패: …`) / 복구 / 라벨 바운딩 박스 비겹침 4종(짧은 가로 400 mm·짧은 세로 400 mm·아주 짧은 자유점 136 mm≈35px·화면 하단 경계) / OCS 미러 블록 UI(초록 ○ `중심`·루페·상태 1줄·pointerup 확정) / `v29-large-origin.dxf` 로드·큰 원점(1504700,2302700) GetOrigin·GetBounds / 큰 원점 스냅 좌표(일반·OCS 미러 블록·OCS LWPOLYLINE·LINE) / 큰 원점 렌더 씬 교차 검증. 캡처: `downloads/ttakdomyeon-v29-label-no-overlap.png`, `downloads/ttakdomyeon-v29-status-bar.png`

### v2.8 검증 (참고)

- **v2.8: 307 / 307 체크 통과** (v2.7 274개 중 2개는 새 동작에 맞춰 기대값 조정(대형 픽스처 포인트 84,038→86,000 · v2.7 ORTHO OFF 드래그 지점 (2600,100)→(4600,300)) + 신규 33개), 콘솔 에러 0 · 페이지 에러 0 · 실패 요청 0 · HTTP 4xx/5xx 0 · 외부 도메인 요청 0 · POST/PUT 0
- v2.8 신규 33개: `v28-display.dxf` 로 엔티티 13·문자 1·경고 0 / 스냅 인덱스(포인트 119·선분 21·원/호 10·Layer 0 상속 — 레이어 `0` 없음) / SNAP_RADIUS_PX=32 · 31px 스냅·33px 안 됨 / INSERT 기본 끝점·폴리 끝점·중간점·교차·중심 / 회전 90°+스케일 0.5 / 음수 스케일 미러 / 기준점 100,100 중첩 INSERT 2단(회전·스케일 포함) / MINSERT 2×2 / 순환 참조 블록 / Layer 0 상속 레이어 토글 / 숨긴 INSERT·60=1·블록 내부 V28-OFF·V28-OFF INSERT·V28-FROZ INSERT 제외 / NEAR·PERP(선분·원·블록 내부) / PERP>NEAR 우선·구간 밖 폴백·끝점 우선 / resolvePoint 원 30° 최근접 / ORTHO 충돌 방지·ORTHO OFF / 실제 드래그 UI 마커 □·⊥·◇ + 라벨 `끝점`·`수직`·`최근접` + 루페 데이터·초록 픽셀 + pointerup 확정. 캡처: `downloads/ttakdomyeon-v28-block-snap.png`, `ttakdomyeon-v28-perp-near.png`, `ttakdomyeon-v28-near-loupe.png`

### v2.7 검증 (참고)

- **v2.7: 274 / 274 체크 통과** (v2.6 231개 전수 유지 + 신규 43개), 콘솔 에러 0 · 페이지 에러 0 · 실패 요청 0 · HTTP 4xx/5xx 0 · 외부 도메인 요청 0 · POST/PUT 0
- v2.7 신규 43개: `v27-display.dxf` 로 엔티티 15·문자 1·경고 0 / 스냅 인덱스 공간 분할(포인트 44·선분 12·원/호 2·그리드 셀 12·OFF/동결 레이어 표시) / OSNAP — 끝점 (4000,0), 교차점 선분×선분 (2000,0)·(3000,0), LWPOLYLINE 변×LINE (7000,1200), 원×선 (1600,5300)·(2300,5400), 호×선 (6300,5400), 중간점 (6000,0)·호 중간점 (6000,5500), 중심 (2000,5000)·(6000,5000), 반경 19px 스냅·23px 안 됨, OFF(62<0)·동결(70&1)·숨김(60=1)·런타임 끈 레이어 제외 / ORTHO 0°·90°·180°·270° 고정, ±5° 밖 미고정, (0,0)→(3100,200) 축×L6 교차점 (3000,0) 우선, OFF / 설정 창 토글 위치(설정 모달 1·측정 패널 0)·기본 ON·저장값 0/1·OFF 드래그 / 상단 안내 바 문구·닫기 / 루페 148×148·흰 테두리·3배·좌상단·캔버스 십자선(가로 252·세로 250 흰 픽셀)·초록 교차점 마커·확대 도면 픽셀 8,380·pointerup 확정·우상단 반대편 배치 / 실시간 4값(2,600.0 mm·0.0°·+2,600.0 mm·+0.0 mm), 도면 위 라벨 2,600.0 mm, 임의각(2,630.6 mm·8.7°·+2,600.0 mm·+400.0 mm) / ✓ 완료·× 취소(방금 측정 삭제·진행 점 취소) / 모바일 터치 탭 2점 2,000.0 mm·터치 드래그(루페 표시·후보 따라움직임·카메라 고정·끝점 확정). 캡처: `downloads/ttakdomyeon-v27-loupe-osnap.png`, `ttakdomyeon-v27-ortho-live.png`, `ttakdomyeon-v27-settings-ortho.png`

### v2.6 검증 (참고)

- **v2.6: 231 / 231 체크 통과** (v2.5 212개 중 2개는 WIPEOUT 반영으로 기대값 58→60 조정 + 신규 19개), 콘솔 에러 0 · 페이지 에러 0 · 실패 요청 0 · HTTP 4xx/5xx 0 · 외부 도메인 요청 0 · POST/PUT 0
- v2.6 신규 19개: `v26-display.dxf` 로 엔티티 84·문자 6·경고 0 / 초록 막대 색 상속(ok 23·byblock 21·aci 21·wrap 21 정점 #00ff00, 레이어 V26-LC 정규화, NOCLR·MISSING 초록, TrueColor #00c853, 인스턴싱 레이어 V26-GRN #00ff00, 흰색 0) / 계층(회색선 order 0 pass 0 < SOLID pass 1) / 헤어라인(linewidth×pixelRatio=1) / 마스크(3색 #000000·#00ffff·#804000 tier 2.5, 90=0 마스크 0, 순서 선[0] < 마스크[16..19] < 글자[20,21], WIPEOUT 정점 9·bbox 100..620×1000..1200, 회전 마스크 높이 1000↑) / 픽셀(마스크 색 검정·[0,255,255]·[128,64,0], 마스크 안 회색 0·밖 5, WIPEOUT 안 0·밖 5, 막대 8종 초록 74~114·흰 0, SOLID 교차점 [0,255], 초록 12269). 캡처: `downloads/ttakdomyeon-v26-green-bars.png`, `ttakdomyeon-v26-background-mask.png`

### v2.5 검증 (참고)


- **v2.5: 212 / 212 체크 통과** (v2.4 195개 유지 + 신규 17개), 콘솔 에러 0 · 페이지 에러 0 · 실패 요청 0 · HTTP 4xx/5xx 0 · 외부 도메인 요청 0 · POST/PUT 0
- v2.5 신규 17개: `v25-display.dxf` 로 엔티티 27·문자 5·경고 0 / 숨김(중첩 60=1 정점 0·파이프랙 대조군·블록 내부 꺼진 레이어 자기 레이어 유지 `offBlkVerts` 1119·`0` 레이어 누출 0·최상위 60=1 7종 정점 0) / ATTRIB(보임 226·70&1 0·60+70 0·자기 레이어 OFF 숨김 593·숨긴 INSERT 0) / ATTDEF(비상수 0·상수 B202 341 정점·B201 ATTDEF 위치 341·ATTRIB 위치 0·ATTRIB 값 192/290) / 치수 마커(`_DOT` 꼭짓점 `[14975,15025]×[975,1025]`·`[16475,16525]×[975,1025]`·삼각형 정점 12·단독 점 폴리라인 4정점·대조군 리본 8정점·픽셀 중심 25/꼭짓점 18·16·대각 모서리 0) / 숨김 화면 픽셀(노란 0·흰 테두리 0·`RACK-A` 흰 1878·초록 2331). 캡처: `downloads/ttakdomyeon-v25-hidden-entities.png`, `ttakdomyeon-v25-dim-marker.png`

### v2.4 검증 (참고)

- **v2.4: 195 / 195 체크 통과** (v2.3 176개 유지 + 신규 19개; 글꼴 교체로 정점 수·픽셀 임계값 일부 조정), 콘솔 에러 0 · 페이지 에러 0 · 실패 요청 0 · HTTP 4xx/5xx 0 · 외부 도메인 요청 0 · POST/PUT 0
- v2.4 신규 19개: `v24-display.dxf` 로 엔티티 42·문자 39(표 셀 17 포함) / ACAD_TABLE — 블록 참조형(*T1) 선 7줄·합성형(블록 없음)테두리 9줄·셀 17칸 글자 유무·픽셀(표1 291 · 표2 4510 · 격자선 충전 1.0) / 한자 — `hasMissingChars=false` · `對外秘` 폭 815·정점 379(대조군 `???` 403·210) · 픽셀 2926 vs 620 · 로컬 한자 글꼴 요청 · Bold 미요청 / 세로 글자 — 열 18개·maxTop 14960≤15000(침범 0)·최소 간격 49.5(겹침 0) · widthFactor 0.800/0.700 · 90° hAlign(우 14960·중앙 14322.5·좌 13000) · vAlign(MIDDLE 6655.8·TOP 6900·BOTTOM 7150) · 270°(중앙 14298·꼭대기 14960·길이비 1.000·띠 중심 8194.3) · MTEXT MIDDLE_CENTER 띠 중심 8501.7/8898.3 · BOTTOM_LEFT/TOP_LEFT · 2줄 간격 133.3 · 픽셀(치수선 위 흰 0·아래 10456·획 두께 중앙값 1px). 검수 캡처: `downloads/ttakdomyeon-v24-acad-table.png`, `ttakdomyeon-v24-hanja.png`, `ttakdomyeon-v24-vertical-text.png`

### v2.3 검증 (참고)

- **176 / 176 체크 통과** (v2.2 165개 그대로 + 신규 11개), 콘솔 에러 0 · 페이지 에러 0 · 실패 요청 0 · HTTP 4xx/5xx 0 · 외부 도메인 요청 0 · POST/PUT 0
- v2.3 신규 11개: `v23-display.dxf` 로 그리기 계층(0 채움 < 1 회색 글자 < 2 선·유채색 < 3 흰 글자 < 4 유채색 글자)·traverse 단조 / 픽셀 — 흰 글자 14104 > 회색 7876 · 노랑 10413 > 회색 6683 · 마젠타 리본 열 충전율 1.0 · 회색 90008 유지 / 텍스트 높이 감사(평문 104.7 · MTEXT 1.00× · 블록 TEXT 25.00× · MTEXT 25.00× · 중첩 20.00× · ATTRIB 1.00×) / 미러 블록 TEXT 4개 인스턴스 match 1.0·flip 0 · 비텍스트 선 4개 미러 위치 유지. 검수 캡처: `downloads/ttakdomyeon-v23-layer-order.png`, `ttakdomyeon-v23-text-scale.png`, `ttakdomyeon-v23-mirror-block-text.png`

### v2.2 검증 (참고)

- **165 / 165 체크 통과**, 콘솔 에러 0 · 페이지 에러 0 · 실패 요청 0 · HTTP 4xx/5xx 0 · 외부 도메인 요청 0 · POST/PUT 0
- v2.2 신규 16개: `v22-display.dxf` 로 미러 텍스트(TEXT+ATTRIB, OCS(0,0,-1)·회전180·71=4) 정점 분포 일치(1530개 중 1519 일치·뒤집힘 0) / **캔버스 픽셀 샘플링** — 가로·세로 회색 띠(폭 120) 안 흰 글자 픽셀(11311·540) vs 대조군 흰 0 · 레이어 OFF 시 회색 24406→233 · 굵은 파란 테두리 두께 11px·대시 충전율 0.785·리본 정점 ±40 · 가변폭 300→30 / TrueColor(420) 우선 빨강·초록·회색 대조군 + 블록 레이어0 INSERT 색 상속 빨강(재질·픽셀) / ATTRIB·TEXT 폭 계수 41 비율 0.65·높이 1.0. 검수 캡처: `downloads/ttakdomyeon-v22-text-over-line.png`, `ttakdomyeon-v22-blue-border.png`, `ttakdomyeon-v22-colors.png`
- v2.1 이전 149개 그대로 유지(레이어 목록 5→4개 기대값만 변경).
- v2.1 신규 27개: 지연 스냅·문자 인덱스(열기 직후 idle → 측정/검색 첫 사용 때 생성, 84,038 포인트·5,001건) / `xclip-basic.dxf` 로 XCLIP(정면·회전 90°·스케일 2) 경계 밖 정점 0 · 같은 블록의 클립 없는 두 번째 INSERT 는 전체 표시 · MINSERT 4×2열 · basePoint(1000,2000)+스케일 0.1/10/거울(-1)/회전 90 · 중첩 INSERT · hidden(60=1)·동결 레이어 미표시 · 꺼진 레이어(X-OFF) 기본 숨김 · ATTRIB 문자 검색 / `stress-135layers.dxf` 135레이어(동결 1 제외 134)·27,228 엔티티·문자 5,001·거대 그리드 XCLIP 경계(maxX 179,571→127,010) · 레이어 검색(`X-OFF` 1개, `S-STR-01` 10개, 결과만 켜기/끄기) · “A동” 검색 / 딱공수 팝업 확정 4줄 문구 + “연간 달력·로컬 백업·광고 없음” 없음
- 기존 64개: 샘플 DXF 렌더(한글 라벨·치수·5개 레이어) / 레이어 OFF·ON·전체 끄기·켜기(픽셀 단위 비교) / 측정 2점 스냅 `5,000.0 mm` → `5.000 m` → `196.85 in` / 검정↔흰색 배경 / 문자 검색 / 정보 모달 / 딱공수 3곳 홍보 + 스토어 준비 중 안내 / 초슬림 바 세션 숨김 / 드래그&드롭 / EUC-KR DXF / 실제 DWG 3종 / 오류 처리 / Service Worker 활성화·오프라인 새로고침·오프라인 샘플 열기 / 390×844 모바일 레이아웃.
- 신규 58개: 샘플 도면 테두리 여백 실측(PC 1440×900 흰 배경 상하 약 6.8% · 모바일 390×844 좌우 약 6.8%) / 보관함 빈 화면·저장 0개 안내 / 로컬 DXF·실제 DWG(`example_2007.dwg`) IndexedDB 자동 저장(원본 바이트 크기 일치) / `bad.dwg`·`.txt`·샘플 미저장 / 새로고침 후 보관함에 연 파일 2개 노출 / ★ 즐겨찾기 토글·상단 고정·새로고침 유지 / 같은 파일 재열기 시 중복 없이 `lastOpenedAt`만 갱신 / **오프라인에서 보관함 행 클릭 → 실제 캔버스 렌더** / 도면 화면 ★·보관함 버튼(390 겹침 0) / 레이어 OFF + 배경 전환 + 줌/팬 → 디바운스 저장 → 새로고침 후 레이어·배경·카메라 복원 / 보관함 시트에서 다른 저장 도면으로 전환·★ 토글·개별 `×` 삭제 / 자동 저장 OFF 시 미저장·다시 ON / 정보 모달 보관함 섹션(스위치·용량·모두 지우기·대형 도면 한계 안내) / `전체 비우기` 확인 모달(취소·확인) / 12개 저장 시도 → 최대 10개 유지 + 즐겨찾기 보존 + 오래된 비즐겨찾기 정리 / 상한 상수(파일당 150MB · 합계 500MB · 10개) / 150MB 초과 거부(`too-large`) / `QuotaExceededError` 처리 / 파일 상한 초과 토스트 / 외부 요청 0 · POST/PUT 0 · 콘솔/페이지 에러 0.
- 검수 스크린샷: `downloads/ttakdomyeon-v2-mobile-recent.png`, `ttakdomyeon-v2-mobile-viewer.png`, `ttakdomyeon-v2-desktop-light.png`, `ttakdomyeon-v2-recent-sheet.png`, **`ttakdomyeon-v2-stress-after-fit.png`**(픽스처 수정 후) — 수정 전 비교는 `ttakdomyeon-v2-stress-before-fit.png`, 레이어 검색창은 `.e2e-out/layers-search-135.png`

| DWG 픽스처 | 버전 | 엔티티 | DWG→DXF | 로드 결과 |
| --- | --- | --- | --- | --- |
| `sample_2000.dwg` (LibreDWG) | AC1015 (2000) | 6 (LINE·CIRCLE·TEXT·LWPOLYLINE) | ~90–110 ms | 렌더 OK, 텍스트 "Jen teksto simpla, cxu ne?" 추출 |
| `leader_2007.dwg` (libredwg-web) | AC1021 (2007) | 3 (MTEXT·LINE·LWPOLYLINE) | ~30 ms | 로드 OK |
| `example_2007.dwg` (LibreDWG) | AC1021 (2007) | 58 (블록 INSERT·DIMENSION·HATCH·SPLINE 등 · ACAD_TABLE(`*T14` 표 포함 v2.4)) | ~240–300 ms | 로드·렌더 OK |

> `example_2007.dwg`는 LibreDWG 프로젝트의 테스트 도면으로, 일부러 아스키 아트 형태의 텍스트/선이 들어 있습니다.
