# 딱도면 v1.0.4 — Android AAB 빌드·서명 가이드

- 앱 이름: **딱도면** · 패키지명: **`com.ttakdomyeon.app`** · `versionCode 5` · `versionName "1.0.4"`
- 구조: **Capacitor 9** (`@capacitor/core` · `@capacitor/cli` · `@capacitor/android`) — `dist/` 웹 자산을 앱 번들 안에 통째로 넣는 **100% 오프라인 자립 번들** (GitHub 저장소가 Private 이어도 그대로 동작)
- 이 폴더의 `android/` 가 곧 Android Studio 프로젝트다.

## 1. 준비물 (PC)

| 항목 | 버전 | 비고 |
| --- | --- | --- |
| Node.js | 20 이상 (LTS) | `node -v` |
| JDK | **21** | Android Studio 내장 JDK(`jbr`) 권장. Capacitor 9 템플릿이 `JavaVersion.VERSION_21` |
| Android Studio | 최신 (SDK Platform **37** · Build-Tools 포함) | 첫 실행 때 SDK 자동 설치 |
| (서명) 업로드 키스토어 | `.jks` 1개 | 아래 4장 참고. **저장소에 넣지 말 것** |

## 2. 한 번에 빌드 (권장)

저장소 루트의 **`AAB_빌드_실행.bat`** 을 더블클릭한다. 순서대로 실행한다.

1. `npm ci` (node_modules 없을 때) → `npm run build` (tsc + vite + sw.js)
2. `npx cap sync android` (dist → `android/app/src/main/assets/public`, 플러그인 동기화)
3. `android/local.properties` 가 없으면 `%ANDROID_HOME%` 로 자동 생성
4. `gradlew.bat bundleRelease`
5. 결과: **`android/app/build/outputs/bundle/release/app-release.aab`**

> `android/keystore.properties` 가 없으면 서명 없이(unsign) 빌드된다. Play Console 업로드용은 4장의 서명 설정을 먼저 넣어야 한다.

## 3. 수동 빌드 (PowerShell / cmd)

```bat
cd C:\path\to\ttakdomyeon
npm ci
npm run build
npx cap sync android
cd android
gradlew.bat bundleRelease
```

- `gradlew.bat` 이 `JAVA_HOME` 을 못 찾으면: `set JAVA_HOME=C:\Program Files\Android\Android Studio\jbr`
- Android Studio 로 열 때: **Open → `android` 폴더** 선택 → Gradle Sync → Build > Generate Signed App Bundle.
- 디버그용 APK 가 필요하면 `gradlew.bat assembleDebug` → `android/app/build/outputs/apk/debug/app-debug.apk` (실기기 설치 테스트용. 단, 서명·설치만 하고 저장소엔 커밋하지 않는다).

## 4. 업로드 키스토어 만들기 · 서명 설정

한 번만 키스토어를 만든다(예: `C:\Users\<사용자>\keys\ttakdomyeon-upload-keystore.jks`).

```bat
keytool -genkeypair -v -keystore "%USERPROFILE%\keys\ttakdomyeon-upload-keystore.jks" ^
  -alias upload -keyalg RSA -keysize 2048 -validity 10000
```

그다음 `android/keystore.properties.example` 를 `android/keystore.properties` 로 복사하고 값을 채운다.

```properties
storeFile=C:/Users/<사용자>/keys/ttakdomyeon-upload-keystore.jks
storePassword=<키스토어 비밀번호>
keyAlias=upload
keyPassword=<키 비밀번호>
```

- `android/app/build.gradle` 이 `android/keystore.properties` 가 있을 때만 `signingConfigs.release` 를 적용한다.
- **`keystore.properties` · `*.jks` · `*.keystore` 는 `.gitignore` 로 제외되어 있다.** 비밀번호·실명·키스토어를 저장소·zip·메신저에 절대 넣지 말 것.
- Play Console 첫 업로드 때 **Play App Signing** 을 켜면 이 키는 "업로드 키"가 된다. 키와 비밀번호를 잃으면 이후 업데이트를 못 올리니 안전한 곳에 따로 보관한다.

## 5. Play Console 업로드 (비공개 테스트)

1. Play Console → 앱 **딱도면** → 테스트 → **비공개 테스트** → 새 버전 만들기
2. `android/app/build/outputs/bundle/release/app-release.aab` 업로드
3. 출시 노트: "v1.0.4 — 카톡·외부 앱에서 도면 열기 수리(확장자 인식·공유 수신·대용량 스트리밍) · 최근 도면 자동 등록 · 도면 폴더 연결 1탭 안내"
4. **결제/후원 없음** (Play Billing 미포함 · 광고 SDK 0) · **전체 저장소 권한(`MANAGE_EXTERNAL_STORAGE`) 없음**
5. 데이터 안전성 양식: "앱이 수집하는 데이터 없음" (도면·파일은 기기 안에서만 처리, 네트워크 전송 없음)
6. v1.0.4 도 **광고 포함 여부: 아니오** (외부 광고 SDK 0 · `딱공수` 자체 배너만)

## 6. v1.0.0 안에 들어간 Android 기능

| 기능 | 구현 |
| --- | --- |
| `.dwg` / `.dxf` 탭 → 딱도면 바로 열기 | `AndroidManifest.xml` `ACTION_VIEW` intent-filter(content:// · file:// · 도면 MIME · 역슬래시 2개 경로패턴 `.*\\.dwg/.dxf`(공식 문서 XML 이스케이프) + pathSuffix · octet-stream) + `ACTION_SEND` 필터 → `TtakFileBridgePlugin.load()`/`handleOnNewIntent()` → 내부 캐시 스트리밍 복사 → JS `fileOpened` 이벤트 |
| 도면 폴더 1회 허용 | `ACTION_OPEN_DOCUMENT_TREE` + `takePersistableUriPermission` → `TtakFileBridgePlugin.pickFolder()` |
| 폴더 내 `.dwg / .dxf` 자동 모아 보기 | `listFolder()` — SAF 하위 폴더까지(최대 500개 · 깊이 6) `DocumentsContract` 쿼리 |
| 파일 수정 날짜 + 용량 표시 · 최신순 정렬 | 목록 행에 `YYYY.MM.DD HH:mm` · `KB/MB` 표기, `lastModified` 내림차순 |
| 오른쪽 ★ 즐겨찾기 (상단 고정) | `FolderPanel.tsx` — `localStorage ttakdomyeon.folder.favorites` (로컬 저장 · 권한 0) → 목록 맨 위 고정 |
| SAF 허용 폴더 안 원본 파일 삭제 | 행 오른쪽 × → **확인 팝업**(`folder-delete-modal`) → `DocumentsContract.deleteDocument` |
| 최근 도면 목록 자동 저장 · 목록에서 빼기 | 기존 IndexedDB 보관함(`ttakdomyeon-local`) — 연 도면 자동 저장 · × 로 목록에서 빼기 · ★ 즐겨찾기 |
| `정보(i)` 창 링크 1줄 | 딱공수 소개 옆 **현장꿀팁연구소** 유튜브 `https://www.youtube.com/@fieldtip_lab` |
| 아이콘·스플래시 | 확정 CAD 아이콘 3종 → `public/icons/` · `android/res/mipmap-*`(적응형 `ic_launcher_foreground` 포함) · 어두운 스플래시 |

- Android 권한: `INTERNET` 만 있다(WebView 로컬 서버용 · 외부 요청 0). **저장소 권한 없음** (`READ_EXTERNAL_STORAGE`/`MANAGE_EXTERNAL_STORAGE` 미선언).

## 6-0. v1.0.4 — 카톡·외부 앱 도면 열기 수리 · 최근 도면 자동 등록 · 도면 폴더 연결 1탭 안내

| 항목 | 값 |
| --- | --- |
| 버전 | `versionCode 5` · `versionName "1.0.4"` · `APP_VERSION = '1.0.4'` |
| Manifest | `pathPattern` 을 공식 문서 기준 역슬래시 2개 `.*\\.dwg` · 다중 점 `.*\\..*\\.dwg` · `.*\\..*\\..*\\.dwg`(대소문자)로 적고 `pathSuffix`(.dwg/.dxf/.DWG/.DXF/.Dwg/.Dxf · API 31+)를 병행. `*/*`·`application/octet-stream` VIEW 필터는 같은 경로 규칙만 받고, 도면 전용 MIME(application/dwg·x-dwg·image/x-dwg·application/x-dxf …)은 경로 무관. `ACTION_SEND`(EXTRA_STREAM) 필터는 도면 MIME + octet-stream 만(`*/*` 없음) |
| 플러그인 | `load()` 콜드 스타트 `getActivity().getIntent()` · `handleOnNewIntent` · 중복 전달 방지(같은 인텐트/1.5초 창) · `OpenableColumns.DISPLAY_NAME` 확장자 검증(대소문자 무시) · 확장자 없는 octet-stream 은 첫 바이트(DWG `AC10` · DXF `0/SECTION`) 판별 · 지원 외 파일은 `fileOpenRejected` 로 안내만(크래시 없음) |
| 대용량 | 128KB 버퍼 스트리밍 복사(작업 스레드) · 전체 `byte[]` 적재 없음 · `fileOpenProgress` 진행률 · 내부 캐시 `opened/` 450MB·12개 LRU 정리 |
| 최근 도면 | 외부에서 연 도면을 `ttakdomyeon.recent.v101` 에 자동 등록(`cachePath` 내부 캐시 사본 경로) — 임시 URI 가 만료돼도 다시 열기 · 캐시가 정리되면 안내 토스트 |
| 폴더 연결 안내 | 홈: 폴더 미연결일 때만 1탭 「도면 폴더 연결하기」 배너(`native-folder-connect-banner`) · 뷰어: 외부에서 연 도면 + 미연결일 때만 얇은 1줄 안내(`viewer-folder-connect`, 닫으면 세션 동안 숨김) — 기존 폴더 설정 안내(Download 힌트) 와 `pickFolder` 재사용 |
| 출시 노트 | "v1.0.4 — 카톡·외부 앱에서 도면 열기 수리(확장자 인식·공유 수신·대용량 스트리밍) · 최근 도면 자동 등록 · 도면 폴더 연결 1탭 안내" |

## 6-0a. v1.0.3 — 레이어 스마트 정렬 · 치수 마스크/글씨 보정 · 로딩 성능 · 닫기 확인 팝업 복원

| 항목 | 값 |
| --- | --- |
| 버전 | `versionCode 4` · `versionName "1.0.3"` · `APP_VERSION = '1.0.3'` |
| 변경 | v1.0.2 + icon62 + v1.0.2 UI 4건 위에 **1-c** 레이어 스마트 정렬(핀·클릭 학습·유채색/객체 수 우선·빈 레이어/DEFPOINTS 접힘·선 탭 레이어 팝업) · **1-d** 치수 배경 마스크 반투명 0.58·여백 최대 8%·글씨 높이(`sCapHeight`·`\H`) 보정 · **1-f** 로딩 진행률 %·DWG→DXF IndexedDB 캐시(120MB·4건 LRU)·XCLIP 배치 스킵 · **도면 닫기 확인 팝업 복원**(`native-close-modal`, 「현재 도면을 닫을까요?」 [취소]/[닫기], 로딩 경고 문구 없음) |
| 출시 노트 | "v1.0.3 — 레이어 스마트 정렬 · 치수 배경 마스크 반투명/글씨 크기 보정 · 로딩 진행률·DWG 캐시 · 도면 닫기 확인 팝업 복원" |

## 6-1. v1.0.2 에서 추가된 기능 — 원터치 측정 · 2점 스냅 필터

| 기능 | 구현 |
| --- | --- |
| **원터치 측정** (`원터치` 칩) | 측정 모드 상단 안내 바 바로 아래 슬림 칩 줄에서 `2점` ↔ `원터치` 전환. 원터치에서는 도면의 선을 한 번 탭하면 **가장 가까운 단일 선분**(폴리라인은 탭한 그 선분 하나)을 골라 정확한 길이·각도(0~360°)·X 증가·Y 증가를 하단 측정 패널에 즉시 표시하고 기록에 바로 추가한다. 탭 허용 반경 18 CSS px · 숨긴 레이어·OFF/동결 레이어 제외 · 스냅 인덱스가 아직 없으면 먼저 만든 뒤 선택 |
| 호·원 원터치 | 호를 탭하면 **호 길이 · 현 방향 각도 · 반지름 · 중심각**, 원을 탭하면 **원 둘레 · 반지름 · 지름(Ø)** 을 표시하고 곡선 오버레이 + 길이 라벨을 그린다. 하단 패널에 `호 · R … · 중심각 …°` / `원 · R … (Ø …)` 한 줄 안내 · 단위 mm/m/in 전환 그대로 |
| 빈 곳 탭 | 가까운 선이 없으면 기록을 만들지 않고 상단 안내에 `가까운 선을 탭해 주세요` 를 잠시 표시 |
| **2점 스냅 필터** | `끝점만` — 끝점(K_END)만 스냅(중간점·중심·교차점·수직·최근접 무시). `같은 레이어` — 첫 점이 스냅된 레이어의 후보에만 스냅(첫 점이 자유점이면 평소대로). 두 필터는 `localStorage ttakdomyeon.snap.endpointOnly` / `ttakdomyeon.snap.sameLayer` 에 저장 |
| 2분할 지원 | 원터치·필터 모두 활성 창(주 창/보조 창) 기준으로 동작. 보조 창은 보조 창 전용 스냅 인덱스를 먼저 만든 뒤 선택 |
| 버전 | `versionCode 3` · `versionName "1.0.2"` · `APP_VERSION = '1.0.2'` (정보 시트·설정 버전 표기 자동 반영) |

## 6-2. v1.0.1 에서 추가된 Android 기능

| 기능 | 구현 |
| --- | --- |
| 네이티브 프로 앱형 홈(v5 시안) | `NativeHome.tsx` — `Capacitor.isNativePlatform() && android` 일 때만: 슬림 앱바(공식 아이콘·검색·설정·정보) · 탭 `전체`/`최근 연 파일` · `파일 열기`/`폴더 설정` · `도면 목록 (N)` + `최신순/이름순/크기순` · ★ 즐겨찾기 맨 위 고정(#111A2C + `일반` 구분선) · 🗑 원본 삭제 확인 팝업 · 빈 상태 + `샘플 도면 보기` 링크 · 하단 딱공수 배너. 웹 화면은 기존 그대로 |
| 파일명 실시간 검색 | 상단 돋보기 → 검색 줄 → 목록 즉시 필터 (양쪽 탭 공통) |
| `파일 열기` (단일 파일) | `TtakFileBridgePlugin.pickFile()` — `ACTION_OPEN_DOCUMENT` + `takePersistableUriPermission` → 복사 없이 URI·파일명·크기·수정일을 `localStorage ttakdomyeon.recent.v101` 에 기록 |
| `폴더 설정` 1회성 안내 + Download 힌트 | 최초 1회만 안내 시트(`ttakdomyeon.folderGuideSeen`) → `ACTION_OPEN_DOCUMENT_TREE` + `DocumentsContract.EXTRA_INITIAL_URI`(Download) · `MANAGE_EXTERNAL_STORAGE` 없음 |
| 삭제 권한 불가 분기 | `deleteDocument` 실패 시 「목록에서만 제거」 안내 모달 → 목록에서만 제거(원본 유지) |
| 네이티브 뷰어 슬림 상단 바 | `NativeViewerHeader.tsx` — ← 뒤로(홈) · 도면 파일명 · ★ · ⋮ 메뉴(다른 파일 열기·설정·정보). 구형 헤더·보관함 FAB·샘플 도면 버튼 제거, 하단 툴바 6개 유지 |
| 뷰어 하단 딱공수 배너 | 높이 50px · [아이콘] 딱공수 + `0.125 공수·실수령 계산기` + `보기 >` · X 닫기는 현재 도면에만 적용(저장 안 함) |
| 네이티브 설정 슬림 | `UI 포인트 색상` 1줄 접힘 → 탭하면 4팔레트 펼침(`앰버 골드` 오타 수정) · 직교 1줄 설명 · 스냅 인덱스 진단 박스 제거 · 맨 아래 `버전 정보 v1.0.1` |
| 네이티브 정보 시트 | `이 기기 보관함(IndexedDB)` 섹션 숨김 · `모두 기기 안에서 실행돼요` · 개발 메모 제거 · `개인정보처리방침` 링크(`https://ttakdev.github.io/ttakdomyeon-privacy/`) · 딱공수 패키지명 1회 |
| 부팅 로딩(스플래시) | `#0B1220` + 공식 아이콘 + `딱도면` + `DWG · DXF 도면 뷰어` — React 오버레이(약 1초 후 페이드아웃, 새 의존성 0) · Android splash 배경/색 `#0B1220` |
| Android 뒤로 가기 | `MainActivity` `OnBackPressedCallback` → `window.__ttakHandleBack()`: 열린 모달/시트/메뉴 닫기 → 측정·2분할 해제 → 「현재 도면을 닫을까요?」 확인 팝업([취소]/[닫기] · 경고 문구 없음) → 홈에서는 「딱도면을 종료할까요?」 → `exitApp` |
| Edge-to-Edge 시스템 바 겹침 수정 | `MainActivity.applyEdgeToEdgeInsets()` — `systemBars + displayCutout` 만큼 decorView padding(배경 `#0B1220`) + 밝은 아이콘 + WebView inset 0(이중 여백 방지), IME 높이 처리 |

## 7. 빌드 환경에서 확인된 것 / 확인 못 한 것

- 이 저장소는 리눅스 샌드박스에서 준비했다. 그 환경에는 **JDK·Android SDK 가 없어** 아래는 **미검증**이다.
  - `gradlew bundleRelease` 실제 컴파일 · `javac` 문법 검증 · 서명 · Play Console 업로드 · 실기기 설치/동작
- 확인된 것: `npm run build` 성공, `npm run verify` 통과, `npx cap sync android` 오류 0건, `dist/` ⊆ `android/app/src/main/assets/public` 일치.
- 첫 PC 빌드에서 컴파일 오류가 나면 오류 메시지를 그대로 알려 주면 바로 고친다.

## 8. 보안 체크리스트

- [ ] `android/keystore.properties` 없음 (예시 파일만 있음)
- [ ] `*.jks` / `*.keystore` 없음
- [ ] 실명·현장 도면·사진 없음
- [ ] `MANAGE_EXTERNAL_STORAGE` 없음 · Play Billing 없음 · 광고 SDK 없음
- [ ] `git status` 에 keystore·local.properties 가 안 보임
