# 딱도면 v1.0.0 — Android AAB 빌드·서명 가이드

- 앱 이름: **딱도면** · 패키지명: **`com.ttakdomyeon.app`** · `versionCode 1` · `versionName "1.0.0"`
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
3. 출시 노트: "첫 비공개 테스트 v1.0.0 — 오프라인 DWG/DXF 뷰어 · 도면 폴더 · 최근 도면 · 즐겨찾기"
4. **결제/후원 없음** (Play Billing 미포함 · 광고 SDK 0) · **전체 저장소 권한(`MANAGE_EXTERNAL_STORAGE`) 없음**
5. 데이터 안전성 양식: "앱이 수집하는 데이터 없음" (도면·파일은 기기 안에서만 처리, 네트워크 전송 없음)
6. 이번 v1.0.0 에는 **광고 포함 여부: 아니오**

## 6. v1.0.0 안에 들어간 Android 기능

| 기능 | 구현 |
| --- | --- |
| `.dwg` / `.dxf` 탭 → 딱도면 바로 열기 | `AndroidManifest.xml` `ACTION_VIEW` intent-filter(content:// · file:// · 도면 MIME · `.*\.dwg/.dxf`) → `TtakFileBridgePlugin.handleOnNewIntent()` → JS `fileOpened` 이벤트 |
| 도면 폴더 1회 허용 | `ACTION_OPEN_DOCUMENT_TREE` + `takePersistableUriPermission` → `TtakFileBridgePlugin.pickFolder()` |
| 폴더 내 `.dwg / .dxf` 자동 모아 보기 | `listFolder()` — SAF 하위 폴더까지(최대 500개 · 깊이 6) `DocumentsContract` 쿼리 |
| 파일 수정 날짜 + 용량 표시 · 최신순 정렬 | 목록 행에 `YYYY.MM.DD HH:mm` · `KB/MB` 표기, `lastModified` 내림차순 |
| 오른쪽 ★ 즐겨찾기 (상단 고정) | `FolderPanel.tsx` — `localStorage ttakdomyeon.folder.favorites` (로컬 저장 · 권한 0) → 목록 맨 위 고정 |
| SAF 허용 폴더 안 원본 파일 삭제 | 행 오른쪽 × → **확인 팝업**(`folder-delete-modal`) → `DocumentsContract.deleteDocument` |
| 최근 도면 목록 자동 저장 · 목록에서 빼기 | 기존 IndexedDB 보관함(`ttakdomyeon-local`) — 연 도면 자동 저장 · × 로 목록에서 빼기 · ★ 즐겨찾기 |
| `정보(i)` 창 링크 1줄 | 딱공수 소개 옆 **현장꿀팁연구소** 유튜브 `https://www.youtube.com/@fieldtip_lab` |
| 아이콘·스플래시 | 확정 CAD 아이콘 3종 → `public/icons/` · `android/res/mipmap-*`(적응형 `ic_launcher_foreground` 포함) · 어두운 스플래시 |

- Android 권한: `INTERNET` 만 있다(WebView 로컬 서버용 · 외부 요청 0). **저장소 권한 없음** (`READ_EXTERNAL_STORAGE`/`MANAGE_EXTERNAL_STORAGE` 미선언).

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
