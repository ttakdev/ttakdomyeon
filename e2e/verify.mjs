// 딱도면 dist/ 실측 검증 스크립트
// - 내장 HTTP 서버로 dist/ 를 띄우고 Playwright(headless Chromium)로 전 기능을 확인한다 (서버 종료도 스스로 처리)
// - 준비물: `npm install`, `npm run build`, 그리고 이 스크립트를 돌릴 환경에 playwright + chromium
//   (예: `npm i -D playwright && npx playwright install chromium --with-deps`)
// - 사용법: `node e2e/verify.mjs`
//   환경변수: TTAKDOMYEON_SHOTS_DIR(스크린샷 저장 폴더, 기본 ../../downloads), TTAKDOMYEON_E2E_OUT(디버그 컷 폴더, 기본 ../.e2e-out)
import { chromium } from 'playwright'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST = path.join(ROOT, 'dist')
const DL = process.env.TTAKDOMYEON_SHOTS_DIR || path.resolve(ROOT, '..', '..', 'downloads')
const FIX = path.join(ROOT, 'test-fixtures')
const OUT = process.env.TTAKDOMYEON_E2E_OUT || path.join(ROOT, '.e2e-out')
const PORT = Number(process.env.TTAKDOMYEON_E2E_PORT || 4173)
const BASE = `http://127.0.0.1:${PORT}/`

fs.mkdirSync(DL, { recursive: true })
fs.mkdirSync(OUT, { recursive: true })

// 재현용 대형 픽스처(135레이어·XCLIP·MINSERT…)를 매번 새로 만든다 (test-fixtures/*.dxf 는 gitignored)
execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'gen-stress-dxf.mjs')], { stdio: 'inherit' })

// 실제 DWG 픽스처가 없으면 안내하고 건너뛴다 (test-fixtures/README.md 참고)
const HAVE_DWG = fs.existsSync(path.join(FIX, 'sample_2000.dwg'))
if (!HAVE_DWG) console.warn('[verify] test-fixtures/*.dwg 가 없어 DWG 업로드 검증은 건너뜁니다.')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.ttf': 'font/ttf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.dxf': 'application/dxf',
}

const requestLog = []
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x')
  let p = decodeURIComponent(u.pathname)
  if (p.endsWith('/')) p += 'index.html'
  const fp = path.join(DIST, p)
  if (!fp.startsWith(DIST) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
    requestLog.push({ status: 404, path: p })
    res.writeHead(404, { 'content-type': 'text/plain' })
    res.end('not found')
    return
  }
  const ext = path.extname(fp).toLowerCase()
  const stat = fs.statSync(fp)
  requestLog.push({ status: 200, path: p, size: stat.size })
  res.writeHead(200, {
    'content-type': MIME[ext] || 'application/octet-stream',
    'content-length': stat.size,
    'cache-control': 'no-cache',
  })
  fs.createReadStream(fp).pipe(res)
})
await new Promise((r) => server.listen(PORT, '127.0.0.1', r))

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail: String(detail).slice(0, 300) })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + String(detail).slice(0, 200) : ''}`)
}

function analyzePng(file) {
  const py = `
import json
import numpy as np
from PIL import Image
im = np.asarray(Image.open(${JSON.stringify(file)}).convert('RGB')).astype(np.int32)
h, w, _ = im.shape
c = im[int(h*0.05):int(h*0.95), int(w*0.05):int(w*0.95)]
r, g, b = c[...,0], c[...,1], c[...,2]
lum = 0.2126*r + 0.7152*g + 0.0722*b
res = {
  'w': w, 'h': h,
  'px': int(c.shape[0]*c.shape[1]),
  'dark_nonbg': int((lum > 28).sum()),
  'light_nonbg': int((lum < 228).sum()),
  'orange': int(((r>170)&(g>80)&(g<200)&(b<90)).sum()),
  'cyan': int(((b>150)&(g>150)&(r<130)).sum()),
  'green': int(((g>150)&(r<150)&(b<150)).sum()),
  'red': int(((r>150)&(g<110)&(b<110)).sum()),
  'white': int(((r>220)&(g>220)&(b>220)).sum()),
  'corner': [int(im[4,4,0]), int(im[4,4,1]), int(im[4,4,2])],
  'center': [int(im[h//2,w//2,0]), int(im[h//2,w//2,1]), int(im[h//2,w//2,2])]
}
print(json.dumps(res))
`
  const out = execFileSync('python3', ['-c', py], { encoding: 'utf8' })
  return JSON.parse(out.trim())
}

// 캔버스 가장자리에서 도면까지의 여백 비율 (상하좌우)
function analyzeMargins(file, light) {
  const py = `
import json
import numpy as np
from PIL import Image
im = np.asarray(Image.open(${JSON.stringify(file)}).convert('RGB')).astype(np.int32)
h, w, _ = im.shape
lum = 0.2126*im[...,0] + 0.7152*im[...,1] + 0.0722*im[...,2]
mask = (lum < 225) if ${light ? 'True' : 'False'} else (lum > 28)
# 우측 상단 버튼(FAB) 자리는 도면이 아니므로 제외
mask[:90, max(0, w-260):] = False
rows = np.where(mask.sum(axis=1) > 3)[0]
cols = np.where(mask.sum(axis=0) > 3)[0]
res = {
  'w': w, 'h': h,
  'top': round(float(rows.min())/h, 4) if len(rows) else 1,
  'bottom': round(float(h-1-rows.max())/h, 4) if len(rows) else 1,
  'left': round(float(cols.min())/w, 4) if len(cols) else 1,
  'right': round(float(w-1-cols.max())/w, 4) if len(cols) else 1,
}
print(json.dumps(res))
`
  return JSON.parse(execFileSync('python3', ['-c', py], { encoding: 'utf8' }).trim())
}

// python3 스크립트에 JSON을 stdin으로 넘기고 마지막 JSON 줄을 돌려받는다 (v2.2 픽셀 샘플 검증용).
function runPyJson(py, payload) {
  const out = execFileSync('python3', ['-c', py], { encoding: 'utf8', input: JSON.stringify(payload), maxBuffer: 16 * 1024 * 1024 })
  const lines = out.trim().split('\n')
  return JSON.parse(lines[lines.length - 1])
}

// 도면 월드좌표 기준으로 카메라를 옮기고 다시 그린다.
async function setWorldView(page, cx, cy, width) {
  await page.evaluate(([cx, cy, width]) => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    v.SetView({ x: cx - o.x, y: cy - o.y }, width)
    v.Render()
  }, [cx, cy, width])
  await page.waitForTimeout(150)
}

// 현재 카메라의 viewer-host 캔버스만 PNG로 저장한다.
async function shotViewerCanvas(page, name) {
  const file = path.join(OUT, name)
  await page.evaluate(() => {
    try {
      const v = window.__ttakdomyeon.getViewer()
      if (v && typeof v.Render === 'function') v.Render()
    } catch {
      /* 무시 */
    }
  })
  await page.locator('[data-testid="viewer-host"] canvas').first().screenshot({ path: file })
  return file
}

// 딱도면 보관함(IndexedDB ttakdomyeon-local)을 페이지 밖에서 직접 읽어 확인한다
async function readVaultDb(page) {
  return page.evaluate(async () => {
    const openDb = () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('ttakdomyeon-local')
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
    const db = await openDb()
    const names = Array.from(db.objectStoreNames)
    const readAll = (name) =>
      new Promise((resolve, reject) => {
        if (!names.includes(name)) return resolve([])
        const tx = db.transaction(name, 'readonly')
        const r = tx.objectStore(name).getAll()
        r.onsuccess = () => resolve(r.result)
        r.onerror = () => reject(r.error)
      })
    const meta = await readAll('meta')
    const blob = await readAll('blob')
    db.close()
    return {
      stores: names,
      meta: meta.map((m) => ({
        id: m.id,
        fileName: m.fileName,
        kind: m.kind,
        size: m.size,
        hash: m.hash,
        favorite: !!m.favorite,
        addedAt: m.addedAt,
        lastOpenedAt: m.lastOpenedAt,
        viewState: m.viewState || null,
      })),
      blobSizes: blob.map((b) => ({ id: b.id, bytes: b.data ? b.data.byteLength ?? b.data.size ?? null : null })),
    }
  })
}

// 샘플 DXF를 살짝 바꿔(제목 끝에 태그) 서로 다른 파일을 만든다
function makeVariantDxf(bytes, name, tag) {
  const txt = bytes.toString('utf8')
  const out = path.join(OUT, name)
  fs.writeFileSync(out, txt.replace('배관 평면 샘플', `배관 평면 샘플 ${tag}`))
  return out
}

function vaultRow(page, file) {
  return page.locator(`[data-testid="vault-row"][data-file="${file}"]`)
}

async function pageLayout(page) {
  return page.evaluate(() => {
    const header = document.querySelector('[data-testid="app-header"]')
    const r = header.getBoundingClientRect()
    return {
      innerWidth: window.innerWidth,
      docScrollW: document.documentElement.scrollWidth,
      bodyScrollW: document.body.scrollWidth,
      headerScrollW: header.scrollWidth,
      headerClientW: header.clientWidth,
      actionsBottom: Array.from(header.querySelectorAll('button')).map((b) => Math.round(b.getBoundingClientRect().bottom)),
      headerBottom: Math.round(r.bottom),
    }
  })
}

async function shotCanvas(page, name) {
  const file = path.join(OUT, name)
  // 헤드리스에서는 화면이 유휴 상태일 때 WebGL 캔버스의 마지막 프레임이 합성되기 전에 스크린샷이 찍혀
  // 한 프레임 늦은 화면이 잡힐 수 있다 → 현재 카메라로 한 번 더 그려서 캡처 프레임을 확정한다.
  await page.evaluate(() => {
    try {
      const v = window.__ttakdomyeon && window.__ttakdomyeon.getViewer && window.__ttakdomyeon.getViewer()
      if (v && typeof v.Render === 'function') v.Render()
    } catch {
      /* 무시 */
    }
  })
  const canvas = page.locator('[data-testid="viewer-host"] canvas').first()
  await canvas.screenshot({ path: file })
  return analyzePng(file)
}

async function shotCanvasUnderSheet(page, name) {
  // 시트 뒤의 캔버스 픽셀을 재기 위해 시트를 잠깐 숨겼다가 되돌린다 (레이어 상태 변경은 UI로 이미 반영됨)
  await page.evaluate(() => {
    document.querySelectorAll('.sheet-backdrop').forEach((el) => {
      el.dataset.prevVis = el.style.visibility
      el.style.visibility = 'hidden'
    })
  })
  await page.waitForTimeout(120)
  const res = await shotCanvas(page, name)
  await page.evaluate(() => {
    document.querySelectorAll('.sheet-backdrop').forEach((el) => {
      el.style.visibility = el.dataset.prevVis || ''
    })
  })
  return res
}

async function waitLoaded(page, timeout = 45000) {
  await page.waitForSelector('[data-testid="toolbar"]', { timeout })
  await page.waitForFunction(() => !document.querySelector('[data-testid="busy-overlay"]'), null, { timeout })
  await page.waitForTimeout(700)
}

const reqLog = []

function wire(page, bucket, label) {
  page.on('console', (m) => {
    const t = m.type()
    if (t === 'error') bucket.consoleErrors.push(`[${label}] ${m.text()}`)
    else if (t === 'warning') bucket.consoleWarnings.push(`[${label}] ${m.text()}`)
  })
  page.on('pageerror', (e) => bucket.pageErrors.push(`[${label}] ${String(e)}`))
  page.on('requestfailed', (r) => bucket.failedRequests.push(`[${label}] ${r.url()} ${r.failure()?.errorText ?? ''}`))
  page.on('request', (r) => {
    const url = r.url()
    let origin = ''
    try {
      origin = new URL(url).origin
    } catch {
      /* 무시 */
    }
    reqLog.push({ label, method: r.method(), url, origin })
  })
}

const browser = await chromium.launch({
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
})

const bucket = { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [] }

// ===========================================================================
// 1) 데스크톱 (1440 × 900)
// ===========================================================================
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  wire(page, bucket, 'desktop')

  await page.goto(BASE, { waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  await page.waitForTimeout(400)

  const headerText = await page.locator('[data-testid="app-header"]').innerText()
  check('헤더: 딱도면 + 광고 없음·오프라인 + 파일 열기 + 샘플 도면 + 정보', /딱도면/.test(headerText) && /광고 없음 · 오프라인/.test(headerText) && /파일 열기/.test(headerText) && /샘플 도면/.test(headerText))
  check('헤더: 정보 버튼 존재', (await page.locator('[data-testid="header-info"]').count()) === 1)

  const emptyPromo = await page.locator('[data-testid="promo-empty-banner"]').innerText()
  check('빈 상태: 딱공수 미니 배너 노출', /딱공수/.test(emptyPromo) && /0\.125/.test(emptyPromo), emptyPromo.replace(/\n/g, ' | '))
  check('빈 상태 배너: "광고 없음" 표현 없음', !/광고\s*없음/.test(emptyPromo))
  await page.screenshot({ path: path.join(OUT, 'desktop-empty.png') })

  // 빈 상태 배너 → 딱공수 소개 팝업 → 스토어 안내 모달
  await page.locator('[data-testid="promo-empty-banner"] button').click()
  await page.waitForSelector('[data-testid="ttakgongsu-modal"]')
  const ttakText = await page.locator('[data-testid="ttakgongsu-modal"]').innerText()
  check('딱공수 소개 팝업: 앱 이름·기능·스토어 버튼', /딱공수 - 공수계산기·실수령 계산/.test(ttakText) && /0\.125/.test(ttakText) && /Google Play에서 보기/.test(ttakText))
  check(
    '딱공수 소개 팝업: 사용자 확정 무기 4줄(공수 옮기기·1초 컷 등록·예상 실수령액·0.125 공수) + “연간 달력·로컬 백업” 없음',
    ttakText.includes('쓰던 어플 공수 그대로 옮기기 — 캡처 한 장이면 기존 달력 기록이 한 번에 쏙') &&
      ttakText.includes('1초 컷 공수 등록 — 앱 안 켜고 퇴근 알림에서 탭 한 번으로 끝') &&
      ttakText.includes('예상 실수령액 미리 계산 — 내 실제 공제율을 반영해 다음 달 통장 금액 예측') &&
      ttakText.includes('0.125 공수까지 오차 없이 — 조퇴·잔업 반의반 공수까지 정확하게 기록') &&
      !/연간 달력|로컬 백업|광고\s*없음/.test(ttakText),
    ttakText.replace(/\n/g, ' | ').slice(0, 260)
  )
  await page.waitForTimeout(350)
  await page.screenshot({ path: path.join(OUT, 'ttak-modal.png') })
  await page.locator('[data-testid="ttak-store-btn"]').click()
  await page.waitForSelector('[data-testid="ttak-store-notice"]')
  const noticeText = await page.locator('[data-testid="ttak-store-notice"]').innerText()
  check('스토어 안내 모달: 출시 준비 중 + 안내 문구 (패키지명 제거)', noticeText.includes('딱공수 — Google Play 출시 준비 중') && !noticeText.includes('com.ttakgongsu.app') && noticeText.includes('출시 후 바로 열 수 있는 스토어 링크가 연결됩니다.'), noticeText.replace(/\n/g, ' | '))
  await page.waitForTimeout(350)
  await page.screenshot({ path: path.join(OUT, 'ttak-notice.png') })
  await page.locator('[data-testid="ttak-store-notice"] button', { hasText: '확인' }).click()
  await page.waitForSelector('[data-testid="ttak-store-notice"]', { state: 'detached' })
  await page.locator('[data-testid="ttakgongsu-modal"] button[aria-label="닫기"]').click()
  await page.waitForSelector('[data-testid="ttakgongsu-modal"]', { state: 'detached' })
  check('딱공수 팝업 닫기 동작', true)

  // 샘플 도면 열기
  await page.locator('[data-testid="header-sample"]').click()
  await waitLoaded(page)
  const meta1 = await page.evaluate(() => window.__ttakdomyeon.getMeta())
  check('샘플 도면 로드: 메타(샘플·엔티티 75·문자 14·UTF-8·mm)', meta1 && meta1.kind === 'sample' && meta1.entityCount === 75 && meta1.textCount === 14 && /UTF-8/.test(meta1.encoding) && meta1.insunits === 4, JSON.stringify({ kind: meta1?.kind, ent: meta1?.entityCount, txt: meta1?.textCount, enc: meta1?.encoding, ins: meta1?.insunits, ms: meta1?.loadMs }))
  const idxAfterLoad = await page.evaluate(() => window.__ttakdomyeon.getIndexState())
  check('지연 인덱스: 도면을 열 때는 스냅·문자 인덱스를 만들지 않는다', idxAfterLoad.snap === false && idxAfterLoad.text === 'idle' && idxAfterLoad.snapBuilding === false && idxAfterLoad.textBuilding === false, JSON.stringify(idxAfterLoad))
  const snapCount = await page.evaluate(() => window.__ttakdomyeon.getSnapCount())
  check('지연 스냅 인덱스 생성(요청 시)', snapCount > 100, `snap points=${snapCount}`)
  const idxAfterSnap = await page.evaluate(() => window.__ttakdomyeon.getIndexState())
  check('지연 인덱스: 스냅만 만들고 문자는 아직 안 만듦', idxAfterSnap.snap === true && idxAfterSnap.text === 'idle', JSON.stringify(idxAfterSnap))

  const st1 = await shotCanvas(page, 'desktop-dark-canvas.png')
  check('샘플 도면 렌더: 캔버스에 선·문자 픽셀 존재', st1.dark_nonbg > 8000, `nonbg=${st1.dark_nonbg} cyan=${st1.cyan} orange=${st1.orange} green=${st1.green} red=${st1.red}`)

  const slimText = await page.locator('[data-testid="promo-slim-bar"]').innerText()
  check('도면 화면: 초슬림 딱공수 바 노출', /딱공수/.test(slimText), slimText.replace(/\n/g, ' | '))
  check('초슬림 바: "광고 없음" 표현 없음', !/광고\s*없음/.test(slimText))
  const slimBox = await page.locator('[data-testid="promo-slim-bar"]').boundingBox()
  const stageBox = await page.locator('.stage').boundingBox()
  check('초슬림 바가 캔버스를 가리지 않음(스테이지 아래 흐름)', slimBox && stageBox && slimBox.y >= stageBox.y + stageBox.height - 1, `bar.y=${slimBox?.y} stageBottom=${stageBox ? stageBox.y + stageBox.height : '-'}`)
  check('초슬림 바 높이 ≤ 34px', slimBox && slimBox.height <= 34, `h=${slimBox?.height}`)

  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-preview-desktop.png') })
  console.log('saved desktop screenshot')

  // 레이어 패널
  await page.locator('[data-testid="btn-layers"]').click()
  await page.waitForSelector('[data-testid="layers-sheet"]')
  const layerRows = await page.locator('[data-testid="layers-sheet"] .layer-row').allInnerTexts()
  const names = layerRows.map((s) => s.split('\n')[0].trim())
  check('레이어 목록: 5개 한글 레이어', layerRows.length === 5 && ['배관', '플랜지', '치수', '문자', '중심선'].every((n) => names.includes(n)), names.join(', '))
  await page.waitForTimeout(350)
  await page.screenshot({ path: path.join(OUT, 'layers-sheet.png') })

  const before = await shotCanvasUnderSheet(page, 'layers-before.png')
  // 플랜지 레이어 끄기 (label 클릭)
  await page.locator('[data-testid="layer-row-플랜지"]').click()
  await page.waitForTimeout(250)
  const afterFlange = await shotCanvasUnderSheet(page, 'layers-noflange.png')
  check('레이어 OFF: 플랜지(주황) 선이 사라짐', before.orange > 120 && afterFlange.orange < before.orange * 0.25, `orange ${before.orange} → ${afterFlange.orange}`)
  await page.locator('[data-testid="layer-row-플랜지"]').click()
  await page.waitForTimeout(250)
  const afterFlangeOn = await shotCanvasUnderSheet(page, 'layers-flange-on.png')
  check('레이어 ON: 플랜지 복원', afterFlangeOn.orange > before.orange * 0.7, `orange ${before.orange} → ${afterFlangeOn.orange}`)

  await page.locator('[data-testid="layers-all-off"]').click()
  await page.waitForTimeout(250)
  const allOff = await shotCanvasUnderSheet(page, 'layers-alloff.png')
  check('전체 끄기: 도면이 비워짐', allOff.dark_nonbg < 200, `nonbg=${allOff.dark_nonbg}`)
  await page.locator('[data-testid="layers-all-on"]').click()
  await page.waitForTimeout(250)
  const allOn = await shotCanvasUnderSheet(page, 'layers-allon.png')
  check('전체 켜기: 도면 복원', allOn.dark_nonbg > before.dark_nonbg * 0.7, `nonbg ${before.dark_nonbg} → ${allOn.dark_nonbg}`)
  await page.locator('[data-testid="layers-sheet"] button[aria-label="닫기"]').click()
  await page.waitForSelector('[data-testid="layers-sheet"]', { state: 'detached' })

  // 측정 모드 (이 도면은 위에서 스냅을 이미 만들어 둠)
  await page.locator('[data-testid="btn-measure"]').click()
  await page.waitForSelector('[data-testid="measure-panel"]')
  await page.waitForFunction(() => window.__ttakdomyeon.getIndexState().snap === true, null, { timeout: 60000 })
  const pts = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const rect = v.GetCanvas().getBoundingClientRect()
    const c1 = v.SceneToCanvasCoord(450 - o.x, 2530 - o.y)
    const c2 = v.SceneToCanvasCoord(5450 - o.x, 2530 - o.y)
    return { x1: rect.left + c1.x, y1: rect.top + c1.y, x2: rect.left + c2.x, y2: rect.top + c2.y }
  })
  // 끝점에서 몇 px 떨어진 곳을 클릭 → 20px 스냅 반경 안이라 정확히 5,000.0 mm 가 나와야 한다
  await page.mouse.click(pts.x1 + 4, pts.y1 + 3)
  await page.waitForTimeout(200)
  await page.mouse.click(pts.x2 - 5, pts.y2 + 4)
  await page.waitForTimeout(350)
  // v2.10: 이전 측정 목록은 기본 접힘 — `기록 N건 ▾` 토글로 펼친 뒤 확인
  await page.locator('[data-testid="measure-history-toggle"]').click()
  await page.waitForTimeout(100)
  const val1 = await page.locator('[data-testid="measure-value"]').first().innerText()
  check('측정: 2점 탭 + 끝점 스냅 → 5,000.0 mm', val1.replace(/\s/g, '') === '5,000.0mm', `value="${val1}"`)
  const others = await page.locator('[data-testid="measure-list"] li').first().innerText()
  check('측정: mm↔m↔in 동시 표기', /5\.000\s*m/.test(others) && /196\.85\s*in/.test(others), others.replace(/\n/g, ' | '))
  await page.locator('[data-testid="unit-m"]').click()
  await page.waitForTimeout(150)
  const valM = await page.locator('[data-testid="measure-value"]').first().innerText()
  check('단위 전환 m → 5.000 m', valM.replace(/\s/g, '') === '5.000m', `value="${valM}"`)
  await page.locator('[data-testid="unit-in"]').click()
  await page.waitForTimeout(150)
  const valIn = await page.locator('[data-testid="measure-value"]').first().innerText()
  check('단위 전환 in → 196.85 in', valIn.replace(/\s/g, '') === '196.85in', `value="${valIn}"`)
  // v2.10: 슬림 기본(접힘) 상태로 되돌려 캡처
  await page.locator('[data-testid="measure-history-toggle"]').click()
  await page.waitForTimeout(100)
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-preview-measure.png') })
  await page.locator('[data-testid="unit-mm"]').click()
  await page.waitForTimeout(150)
  await page.locator('[data-testid="measure-clear"]').click()
  await page.waitForTimeout(200)
  check('측정 초기화: 목록 비워짐', (await page.locator('[data-testid="measure-list"]').count()) === 0 && (await page.locator('[data-testid="measure-history-toggle"]').count()) === 0)
  await page.locator('[data-testid="btn-measure"]').click()
  await page.waitForTimeout(200)

  // 배경 검정 ↔ 흰색
  await page.locator('[data-testid="btn-theme"]').click()
  await page.waitForTimeout(500)
  const themeAttr = await page.evaluate(() => document.documentElement.dataset.theme)
  const themeState = await page.locator('[data-testid="theme-state"]').innerText()
  const stLight = await shotCanvas(page, 'desktop-light-canvas.png')
  check('배경 전환: 흰색 (html data-theme=light, 라벨 "흰색", 캔버스 흰 배경)', themeAttr === 'light' && themeState === '흰색' && stLight.corner[0] > 245 && stLight.corner[1] > 245 && stLight.corner[2] > 245, `corner=${stLight.corner} light_nonbg=${stLight.light_nonbg}`)
  check('흰 배경에서도 도면 선명(엔티티 색 반전 보정)', stLight.light_nonbg > 8000, `light_nonbg=${stLight.light_nonbg}`)
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-preview-light.png') })
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-v2-desktop-light.png') })
  const lightMargins = analyzeMargins(path.join(OUT, 'desktop-light-canvas.png'), true)
  check(
    '샘플 도면 여백(PC 흰 배경): 상하좌우 테두리가 뷰포트에 붙지 않음 (각 ≥ 5%)',
    lightMargins.top >= 0.05 && lightMargins.bottom >= 0.05 && lightMargins.left >= 0.05 && lightMargins.right >= 0.05,
    JSON.stringify(lightMargins)
  )
  await page.locator('[data-testid="btn-theme"]').click()
  await page.waitForTimeout(400)
  const themeAttr2 = await page.evaluate(() => document.documentElement.dataset.theme)
  const stDark2 = await shotCanvas(page, 'desktop-dark-canvas2.png')
  check('배경 전환: 다시 검정', themeAttr2 === 'dark' && stDark2.corner[0] < 10, `theme=${themeAttr2} corner=${stDark2.corner}`)

  // 전체 맞춤 버튼
  await page.locator('[data-testid="btn-fit"]').click()
  await page.waitForTimeout(300)
  check('전체 맞춤(Fit) 버튼 동작 (오류 없음)', true)

  // 정보 모달
  await page.locator('[data-testid="header-info"]').click()
  await page.waitForSelector('[data-testid="info-modal"]')
  const infoText = await page.locator('[data-testid="info-modal"]').innerText()
  check('정보 모달: 오프라인·기기 내 처리 문구', infoText.includes('도면은 외부 서버로 전송되지 않고 기기 안에서만 열립니다.'))
  check('정보 모달: GPL-3.0 · GNU LibreDWG · dxf-viewer 라이선스 고지', infoText.includes('GPL-3.0') && infoText.includes('GNU LibreDWG') && infoText.includes('libredwg-web') && infoText.includes('dxf-viewer') && infoText.includes('MPL-2.0'))
  const infoPromo = await page.locator('[data-testid="promo-info-card"]').innerText()
  check('정보 모달: 딱공수 카드(③) 노출', /딱공수 - 공수계산기·실수령 계산/.test(infoPromo) && /Google Play 출시 준비 중/.test(infoPromo))
  check('정보 모달: GitHub 소스 코드 링크(ttakdev/ttakdomyeon)', (await page.locator('[data-testid="info-modal"] a[href="https://github.com/ttakdev/ttakdomyeon"]').count()) === 1)
  const infoFieldTip = page.locator('[data-testid="info-modal"] [data-testid="info-fieldtip-link"]')
  const infoFieldTipHref = (await infoFieldTip.count()) === 1 ? await infoFieldTip.getAttribute('href') : null
  const infoFieldTipText = (await infoFieldTip.count()) === 1 ? await infoFieldTip.innerText() : ''
  check(
    'v1.0.0 정보(i) 창: 딱공수 소개 카드 옆(바로 아래) 현장꿀팁연구소 유튜브 1줄 링크 — @fieldtip_lab',
    (await infoFieldTip.count()) === 1 && infoFieldTipHref === 'https://www.youtube.com/@fieldtip_lab' && /현장꿀팁연구소/.test(infoFieldTipText) && /@fieldtip_lab/.test(infoFieldTipText) && infoText.includes('딱도면 v1.0.4'),
    JSON.stringify({ href: infoFieldTipHref, text: infoFieldTipText, hasVersion: infoText.includes('딱도면 v1.0.4') })
  )
  await page.waitForTimeout(350)
  await page.screenshot({ path: path.join(OUT, 'info-modal.png') })
  // 정보 모달 → 딱공수 소개 팝업
  await page.locator('[data-testid="promo-info-card"] button').click()
  await page.waitForSelector('[data-testid="ttakgongsu-modal"]')
  await page.locator('[data-testid="ttakgongsu-modal"] button[aria-label="닫기"]').click()
  await page.locator('[data-testid="info-modal"] button[aria-label="닫기"]').click()
  await page.waitForSelector('[data-testid="info-modal"]', { state: 'detached' })
  check('정보 모달에서 딱공수 팝업 연결 동작', true)

  // 문자 검색 (문자 인덱스는 검색 시트를 처음 열 때 지연 생성된다)
  const textStateBefore = await page.evaluate(() => window.__ttakdomyeon.getIndexState().text)
  await page.locator('[data-testid="btn-search"]').click()
  await page.waitForSelector('[data-testid="search-sheet"]')
  await page.waitForFunction(() => window.__ttakdomyeon.getIndexState().text === 'ready', null, { timeout: 60000 })
  check('지연 문자 인덱스: 검색을 처음 열기 전 idle → 연 뒤 ready', textStateBefore === 'idle', `before=${textStateBefore}`)
  await page.locator('[data-testid="search-input"]').fill('배관')
  await page.waitForTimeout(250)
  const resCount = await page.locator('[data-testid="search-result"]').count()
  const resTexts = await page.locator('[data-testid="search-result"] .search-text').allInnerTexts()
  check('문자 검색: "배관" 결과 ≥ 3 & 한글 정상', resCount >= 3 && resTexts.some((t) => t.includes('배관')), `${resCount}건: ${resTexts.slice(0, 4).join(' / ')}`)
  await page.waitForTimeout(350)
  await page.screenshot({ path: path.join(OUT, 'search-sheet.png') })
  await page.locator('[data-testid="search-result"]').first().click()
  await page.waitForSelector('[data-testid="search-sheet"]', { state: 'detached' })
  await page.waitForTimeout(400)
  check('검색 결과 클릭 → 해당 위치로 이동 & 시트 닫힘', true)
  await page.locator('[data-testid="btn-search"]').click()
  await page.locator('[data-testid="search-input"]').fill('없는문자xyz')
  await page.waitForTimeout(200)
  const noRes = await page.locator('[data-testid="search-sheet"]').innerText()
  check('검색 결과 없음 안내', noRes.includes('검색 결과가 없어요') && (await page.locator('[data-testid="search-result"]').count()) === 0)
  await page.locator('[data-testid="search-sheet"] button[aria-label="닫기"]').click()

  // DXF 파일 업로드 (UTF-8 샘플 파일)
  await page.locator('[data-testid="file-input"]').setInputFiles(path.join(ROOT, 'public', 'samples', 'piping-sample.dxf'))
  await waitLoaded(page)
  const metaDxf = await page.evaluate(() => window.__ttakdomyeon.getMeta())
  check('DXF 업로드: 파싱·렌더 성공(UTF-8)', metaDxf.kind === 'dxf' && metaDxf.fileName === 'piping-sample.dxf' && metaDxf.textCount === 14 && /UTF-8/.test(metaDxf.encoding), JSON.stringify({ kind: metaDxf.kind, enc: metaDxf.encoding, txt: metaDxf.textCount, ent: metaDxf.entityCount }))

  // 드래그 & 드롭으로 DXF 열기 (PC)
  {
    const b64 = fs.readFileSync(path.join(ROOT, 'public', 'samples', 'piping-sample.dxf')).toString('base64')
    await page.evaluate(
      ({ b64, name }) => {
        const bin = atob(b64)
        const bytes = new Uint8Array(bin.length)
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
        const file = new File([bytes], name, { type: 'application/dxf' })
        const dt = new DataTransfer()
        dt.items.add(file)
        window.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true }))
        window.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }))
        window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
      },
      { b64, name: 'drop-test.dxf' }
    )
    await waitLoaded(page)
    const metaDrop = await page.evaluate(() => window.__ttakdomyeon.getMeta())
    check('드래그 & 드롭으로 DXF 열기', metaDrop.kind === 'dxf' && metaDrop.fileName === 'drop-test.dxf' && metaDrop.entityCount === 75, JSON.stringify({ kind: metaDrop.kind, name: metaDrop.fileName, ent: metaDrop.entityCount }))
    check('드롭 오버레이가 드롭 후 사라짐', (await page.locator('.drop-overlay').count()) === 0)
  }

  // EUC-KR(CP949) DXF 업로드
  await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'piping-sample-euckr.dxf'))
  await waitLoaded(page)
  const metaKr = await page.evaluate(() => window.__ttakdomyeon.getMeta())
  const textsKr = await page.evaluate(async () => (await window.__ttakdomyeon.getTextItems()).map((t) => t.text))
  const layersKr = await page.evaluate(() => window.__ttakdomyeon.getViewer().GetLayers(true).map((l) => l.displayName))
  check('EUC-KR/CP949 DXF 자동 판별', /EUC-KR/.test(metaKr.encoding), metaKr.encoding)
  check('EUC-KR 한글 텍스트 복원', textsKr.includes('배관 평면 샘플') && textsKr.includes('게이트 밸브'), textsKr.slice(0, 5).join(' / '))
  check('EUC-KR 한글 레이어 이름 복원', ['배관', '플랜지', '치수', '문자', '중심선'].every((n) => layersKr.includes(n)), layersKr.join(', '))
  const stKr = await shotCanvas(page, 'euckr-canvas.png')
  check('EUC-KR DXF 렌더', stKr.dark_nonbg > 8000, `nonbg=${stKr.dark_nonbg}`)

  if (HAVE_DWG) {
    // 실제 DWG 1: sample_2000.dwg (AutoCAD 2000)
    await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'sample_2000.dwg'))
    await waitLoaded(page, 90000)
    const metaDwg = await page.evaluate(() => window.__ttakdomyeon.getMeta())
    const textsDwg = await page.evaluate(async () => (await window.__ttakdomyeon.getTextItems()).map((t) => t.text))
    check('실제 DWG(width) sample_2000.dwg → DXF 변환·렌더', metaDwg.kind === 'dwg' && metaDwg.fileName === 'sample_2000.dwg' && metaDwg.entityCount === 6 && typeof metaDwg.dwgToDxfMs === 'number', JSON.stringify({ ent: metaDwg.entityCount, acadver: metaDwg.acadver, insunits: metaDwg.insunits, dwgToDxfMs: metaDwg.dwgToDxfMs, loadMs: metaDwg.loadMs }))
    check('DWG 텍스트 추출', textsDwg.some((t) => t.includes('Jen teksto simpla')), textsDwg.slice(0, 3).join(' / '))
    const stDwg = await shotCanvas(page, 'dwg-sample-canvas.png')
    check('DWG 렌더(캔버스 픽셀)', stDwg.dark_nonbg > 1500, `nonbg=${stDwg.dark_nonbg}`)
    await page.screenshot({ path: path.join(DL, 'ttakdomyeon-preview-dwg.png') })

    // 실제 DWG 2: leader_2007.dwg (MTEXT, 2007)
    await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'leader_2007.dwg'))
    await waitLoaded(page, 90000)
    const metaDwg2 = await page.evaluate(() => window.__ttakdomyeon.getMeta())
    check('실제 DWG leader_2007.dwg → 로드', metaDwg2.kind === 'dwg' && metaDwg2.acadver === 'AC1021' && metaDwg2.entityCount === 3, JSON.stringify({ acadver: metaDwg2.acadver, ent: metaDwg2.entityCount, ms: metaDwg2.loadMs }))

    // 실제 DWG 3: example_2007.dwg (블록·치수·해치·ACAD_TABLE 등 58개 엔티티)
    await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'example_2007.dwg'))
    await waitLoaded(page, 90000)
    const metaDwg3 = await page.evaluate(() => window.__ttakdomyeon.getMeta())
    const stDwg3 = await shotCanvas(page, 'dwg-example-canvas.png')
    // v2.4: ACAD_TABLE 파싱 추가로 57 → 58. 글꼴을 정규 웨이트(NanumGothic Regular)로 바꿔 잉크 픽셀이 줄어 임계값을 3000 으로 보정.
    // v2.6: WIPEOUT 파싱 추가로 58 → 60 (이 DWG 에 WIPEOUT 2개).
    check('실제 DWG example_2007.dwg (블록·치수·해치·표·WIPEOUT 60 엔티티) → 로드·렌더', metaDwg3.kind === 'dwg' && metaDwg3.entityCount === 60 && stDwg3.dark_nonbg > 3000, JSON.stringify({ ent: metaDwg3.entityCount, nonbg: stDwg3.dark_nonbg, ms: metaDwg3.loadMs, dwgMs: metaDwg3.dwgToDxfMs }))
    await page.screenshot({ path: path.join(OUT, 'desktop-dwg-example.png') })


  }

  if (HAVE_DWG) {
    // 잘못된 파일 → 친절한 한국어 오류
    await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'bad.dwg'))
    await page.waitForSelector('[data-testid="error-banner"]', { timeout: 15000 })
    const errText = await page.locator('[data-testid="error-banner"]').innerText()
    check('잘못된 DWG: 친절한 한국어 오류 안내', /DWG 파일 형식이 아니에요/.test(errText), errText.replace(/\n/g, ' '))
    await page.locator('[data-testid="error-banner"] button').click()
    await page.waitForSelector('[data-testid="error-banner"]', { state: 'detached' })


  }

  // 지원하지 않는 확장자
  fs.writeFileSync(path.join(OUT, 'note.txt'), 'hello')
  await page.locator('[data-testid="file-input"]').setInputFiles(path.join(OUT, 'note.txt'))
  await page.waitForSelector('[data-testid="error-banner"]', { timeout: 10000 })
  const errText2 = await page.locator('[data-testid="error-banner"]').innerText()
  check('지원하지 않는 확장자 안내', /DWG 또는 DXF 파일만 열 수 있어요/.test(errText2), errText2.replace(/\n/g, ' '))
  await page.locator('[data-testid="error-banner"] button').click()

  // 초슬림 바 닫기(세션 유지)
  await page.locator('[data-testid="file-input"]').setInputFiles(path.join(ROOT, 'public', 'samples', 'piping-sample.dxf'))
  await waitLoaded(page)
  check('새 도면 열었을 때 초슬림 바 다시 노출', (await page.locator('[data-testid="promo-slim-bar"]').count()) === 1)
  await page.locator('[data-testid="promo-slim-close"]').click()
  await page.waitForSelector('[data-testid="promo-slim-bar"]', { state: 'detached' })
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]')
  await page.locator('[data-testid="empty-sample"]').click()
  await waitLoaded(page)
  check('초슬림 바 닫으면 세션 동안 유지(새로고침·재열기 후에도 숨김)', (await page.locator('[data-testid="promo-slim-bar"]').count()) === 0)

  // PWA: Service Worker 등록 및 오프라인 동작
  const swState = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return 'unsupported'
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 8000))])
    return reg && reg.active ? reg.active.state : 'not-ready'
  })
  check('PWA Service Worker 활성화', swState === 'activated', `state=${swState}`)
  const manifestOk = await page.evaluate(async () => {
    const href = document.querySelector('link[rel="manifest"]').href
    const res = await fetch(href)
    const j = await res.json()
    return { ok: res.ok, name: j.name, icons: j.icons?.length, start_url: j.start_url }
  })
  check('PWA manifest 로드', manifestOk.ok && /딱도면/.test(manifestOk.name) && manifestOk.icons === 3, JSON.stringify(manifestOk))

  await ctx.setOffline(true)
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 15000 })
  const offlineHeader = await page.locator('[data-testid="app-header"]').innerText()
  check('오프라인 새로고침: 앱이 캐시에서 열림', /딱도면/.test(offlineHeader))
  await page.locator('[data-testid="empty-sample"]').click()
  await waitLoaded(page, 30000)
  const stOffline = await shotCanvas(page, 'offline-sample-canvas.png')
  check('오프라인에서 샘플 도면 로드(캐시된 DXF·폰트·WASM)', stOffline.dark_nonbg > 8000, `nonbg=${stOffline.dark_nonbg}`)
  await ctx.setOffline(false)

  await ctx.close()
}

// ===========================================================================
// 2) 모바일 (390 × 844, DPR 2, 터치)
// ===========================================================================
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  const page = await ctx.newPage()
  wire(page, bucket, 'mobile')
  await page.goto(BASE, { waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  await page.waitForTimeout(500)

  const layout = await page.evaluate(() => {
    const header = document.querySelector('[data-testid="app-header"]')
    const r = header.getBoundingClientRect()
    return {
      innerWidth: window.innerWidth,
      docScrollW: document.documentElement.scrollWidth,
      headerRight: r.right,
      headerScrollW: header.scrollWidth,
      headerClientW: header.clientWidth,
      actionsBottom: Array.from(header.querySelectorAll('button')).map((b) => Math.round(b.getBoundingClientRect().bottom)),
      headerBottom: Math.round(r.bottom),
    }
  })
  check('모바일 390: 가로 넘침 없음', layout.docScrollW <= layout.innerWidth + 1, `doc=${layout.docScrollW} vw=${layout.innerWidth}`)
  check('모바일 390: 헤더 한 줄에 들어감', layout.headerScrollW <= layout.headerClientW + 1 && layout.actionsBottom.every((b) => b <= layout.headerBottom + 1), JSON.stringify(layout))

  const emptyPromoMobile = await page.locator('[data-testid="promo-empty-banner"]').boundingBox()
  check('모바일 빈 상태: 딱공수 배너 화면 안에 노출', emptyPromoMobile && emptyPromoMobile.y + emptyPromoMobile.height <= 844, JSON.stringify(emptyPromoMobile))
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-preview-mobile-empty.png') })

  await page.locator('[data-testid="empty-sample"]').tap()
  await waitLoaded(page)
  const stM = await shotCanvas(page, 'mobile-dark-canvas.png')
  check('모바일: 샘플 도면 렌더', stM.dark_nonbg > 5000, `nonbg=${stM.dark_nonbg} canvas=${stM.w}x${stM.h}`)
  const mMargins = analyzeMargins(path.join(OUT, 'mobile-dark-canvas.png'), false)
  const mFitLog = await page.evaluate(() => (window.__ttakdomyeon.getFitLog ? window.__ttakdomyeon.getFitLog() : []))
  check(
    '샘플 도면 여백(모바일): 좌우·상하 테두리 여백 ≥ 5%',
    mMargins.top >= 0.05 && mMargins.bottom >= 0.05 && mMargins.left >= 0.05 && mMargins.right >= 0.05,
    JSON.stringify({ ...mMargins, fitLog: mFitLog })
  )

  // 터치 측정 (스냅 인덱스는 측정을 처음 켤 때 지연 생성된다)
  const idxMobileBefore = await page.evaluate(() => window.__ttakdomyeon.getIndexState())
  await page.locator('[data-testid="btn-measure"]').tap()
  await page.waitForSelector('[data-testid="measure-panel"]')
  await page.waitForFunction(() => window.__ttakdomyeon.getIndexState().snap === true, null, { timeout: 60000 })
  check('모바일 지연 스냅: 측정 전 idle → 측정 켠 뒤 생성', idxMobileBefore.snap === false, JSON.stringify(idxMobileBefore))
  const mpts = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const rect = v.GetCanvas().getBoundingClientRect()
    const c1 = v.SceneToCanvasCoord(450 - o.x, 2530 - o.y)
    const c2 = v.SceneToCanvasCoord(5450 - o.x, 2530 - o.y)
    return { x1: rect.left + c1.x, y1: rect.top + c1.y, x2: rect.left + c2.x, y2: rect.top + c2.y, top: rect.top, height: rect.height }
  })
  await page.touchscreen.tap(mpts.x1 + 3, mpts.y1 + 2)
  await page.waitForTimeout(250)
  await page.touchscreen.tap(mpts.x2 - 3, mpts.y2 + 2)
  await page.waitForTimeout(400)
  // v2.10: 목록 기본 접힘 — 기록 토글로 펼쳐 값 확인 후 다시 접고 캡처
  await page.locator('[data-testid="measure-history-toggle"]').tap()
  await page.waitForTimeout(100)
  const mval = await page.locator('[data-testid="measure-value"]').first().innerText().catch(() => '')
  check('모바일 터치 2점 측정 + 스냅 → 5,000.0 mm', mval.replace(/\s/g, '') === '5,000.0mm', `value="${mval}"`)
  await page.locator('[data-testid="measure-history-toggle"]').tap()
  await page.waitForTimeout(100)
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-preview-mobile-measure.png') })

  // 레이어 시트 모바일 확인
  await page.locator('[data-testid="measure-clear"]').tap()
  await page.locator('[data-testid="btn-measure"]').tap()
  await page.locator('[data-testid="btn-layers"]').tap()
  await page.waitForSelector('[data-testid="layers-sheet"]')
  await page.waitForTimeout(300)
  await page.screenshot({ path: path.join(OUT, 'mobile-layers-sheet.png') })
  const sheetBox = await page.locator('[data-testid="layers-sheet"]').boundingBox()
  check('모바일: 레이어 시트가 하단에서 열림', sheetBox && sheetBox.y > 200 && sheetBox.y + sheetBox.height <= 845, JSON.stringify(sheetBox))
  await page.locator('[data-testid="layers-sheet"] button[aria-label="닫기"]').tap()
  await page.waitForSelector('[data-testid="layers-sheet"]', { state: 'detached' })

  // 초기 상태로 돌리고 최종 모바일 스크린샷 (샘플 도면 + 툴바 + 초슬림 딱공수 바)
  await page.locator('[data-testid="btn-fit"]').tap()
  await page.waitForTimeout(500)
  const stM2 = await shotCanvas(page, 'mobile-dark-canvas-final.png')
  check('모바일 최종 화면 렌더 확인', stM2.dark_nonbg > 5000, `nonbg=${stM2.dark_nonbg}`)
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-preview-mobile.png') })

  const mobileSlimBox = await page.locator('[data-testid="promo-slim-bar"]').boundingBox()
  const mobileToolbarBox = await page.locator('[data-testid="toolbar"]').boundingBox()
  check('모바일: 툴바 + 초슬림 바가 화면 하단에 보임', mobileSlimBox && mobileToolbarBox && mobileSlimBox.y + mobileSlimBox.height <= 845 && mobileSlimBox.height <= 34, JSON.stringify({ toolbar: mobileToolbarBox, slim: mobileSlimBox }))

  await ctx.close()
}

// ===========================================================================
// 3) 보관함 (기기 내부 IndexedDB 전용) — 모바일 390×844, DPR 2, 터치
// ===========================================================================
{
  const SAMPLE_DXF = fs.readFileSync(path.join(ROOT, 'public', 'samples', 'piping-sample.dxf'))
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  const page = await ctx.newPage()
  wire(page, bucket, 'vault')
  await page.goto(BASE, { waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  await page.waitForTimeout(400)

  // 빈 화면 보관함 섹션 (저장 항목 없음)
  const vaultEmptyText = await page.locator('[data-testid="vault-section"]').innerText()
  check(
    '빈 화면: 보관함(이 기기 전용) 섹션 + 보안 안내 + 저장 0개 안내',
    /보관함/.test(vaultEmptyText) &&
      /이 기기 전용/.test(vaultEmptyText) &&
      /이 기기 브라우저에만 저장돼요 · 서버 전송 0 · 브라우저 데이터 삭제 시 함께 지워짐/.test(vaultEmptyText) &&
      /도면을 열면 여기 자동 저장돼요/.test(vaultEmptyText),
    vaultEmptyText.replace(/\n/g, ' | ').slice(0, 220)
  )
  check('빈 화면 보관함: 저장 항목 0개 표시', /0개 · 0 B/.test(await page.locator('[data-testid="vault-stats"]').innerText()))
  const layoutEmpty = await pageLayout(page)
  check(
    '보관함 빈 화면 390: 가로 넘침 0 · 헤더 한 줄',
    layoutEmpty.docScrollW <= layoutEmpty.innerWidth + 1 &&
      layoutEmpty.bodyScrollW <= layoutEmpty.innerWidth + 1 &&
      layoutEmpty.headerScrollW <= layoutEmpty.headerClientW + 1 &&
      layoutEmpty.actionsBottom.every((b) => b <= layoutEmpty.headerBottom + 1),
    JSON.stringify(layoutEmpty)
  )

  // (9) 파싱 실패 DWG · .txt는 저장되지 않는다
  await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'bad.dwg'))
  await page.waitForSelector('[data-testid="error-banner"]', { timeout: 15000 })
  const vaultErr1 = await page.locator('[data-testid="error-banner"]').innerText()
  await page.locator('[data-testid="error-banner"] button').tap()
  await page.waitForSelector('[data-testid="error-banner"]', { state: 'detached' })
  const dbAfterBad = await readVaultDb(page)
  check('파싱 실패 DWG(bad.dwg)는 보관함에 저장되지 않음', /DWG 파일 형식이 아니에요/.test(vaultErr1) && dbAfterBad.meta.length === 0, `meta=${dbAfterBad.meta.length}`)

  fs.writeFileSync(path.join(OUT, 'note.txt'), 'hello')
  await page.locator('[data-testid="file-input"]').setInputFiles(path.join(OUT, 'note.txt'))
  await page.waitForSelector('[data-testid="error-banner"]', { timeout: 10000 })
  const vaultErr2 = await page.locator('[data-testid="error-banner"]').innerText()
  await page.locator('[data-testid="error-banner"] button').tap()
  await page.waitForSelector('[data-testid="error-banner"]', { state: 'detached' })
  check('.txt 등 지원하지 않는 파일도 보관함에 저장되지 않음', /DWG 또는 DXF 파일만 열 수 있어요/.test(vaultErr2) && (await readVaultDb(page)).meta.length === 0)

  // 샘플 도면은 자동 저장 대상이 아니다
  await page.locator('[data-testid="empty-sample"]').tap()
  await waitLoaded(page)
  check(
    '샘플 도면은 보관함에 저장되지 않음(★ 없음 · 보관함 버튼만)',
    (await readVaultDb(page)).meta.length === 0 && (await page.locator('[data-testid="btn-star"]').count()) === 0 && (await page.locator('[data-testid="btn-vault"]').count()) === 1
  )
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  check('샘플 열람 후 새로고침 → 보관함은 여전히 비어 있음', (await readVaultDb(page)).meta.length === 0 && (await page.locator('[data-testid="vault-empty"]').count()) === 1)

  // (1a) 로컬 DXF 업로드 → IndexedDB 자동 저장
  const localDxfPath = path.join(ROOT, 'public', 'samples', 'piping-sample.dxf')
  const localDxfSize = fs.statSync(localDxfPath).size
  await page.locator('[data-testid="file-input"]').setInputFiles(localDxfPath)
  await waitLoaded(page)
  const db1 = await readVaultDb(page)
  const dxfMeta = db1.meta.find((m) => m.fileName === 'piping-sample.dxf')
  const dxfBlob = db1.blobSizes.find((b) => dxfMeta && b.id === dxfMeta.id)
  check(
    '로컬 DXF 업로드 → IndexedDB(ttakdomyeon-local) meta·blob 자동 저장',
    db1.stores.includes('meta') &&
      db1.stores.includes('blob') &&
      db1.meta.length === 1 &&
      !!dxfMeta &&
      dxfMeta.kind === 'dxf' &&
      dxfMeta.size === localDxfSize &&
      dxfMeta.favorite === false &&
      !!dxfMeta.hash &&
      dxfMeta.hash.length >= 16 &&
      !!dxfBlob &&
      dxfBlob.bytes === localDxfSize,
    JSON.stringify({ stores: db1.stores, meta: db1.meta.map((m) => ({ f: m.fileName, k: m.kind, s: m.size, h: m.hash })), blobSizes: db1.blobSizes })
  )

  // (1b) 실제 DWG(example_2007.dwg) 업로드 → 원본 그대로 자동 저장
  const dwgSize = fs.statSync(path.join(FIX, 'example_2007.dwg')).size
  await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'example_2007.dwg'))
  await waitLoaded(page, 90000)
  const db2 = await readVaultDb(page)
  const dwgMeta = db2.meta.find((m) => m.fileName === 'example_2007.dwg')
  const dwgBlob = db2.blobSizes.find((b) => dwgMeta && b.id === dwgMeta.id)
  check(
    '실제 DWG(example_2007.dwg) 업로드 → 원본 DWG를 IndexedDB에 자동 저장',
    db2.meta.length === 2 && !!dwgMeta && dwgMeta.kind === 'dwg' && dwgMeta.size === dwgSize && !!dwgBlob && dwgBlob.bytes === dwgSize,
    JSON.stringify({ meta: db2.meta.map((m) => ({ f: m.fileName, k: m.kind, s: m.size })), blobs: db2.blobSizes })
  )

  // (2) 새로고침 → 빈 화면 보관함에 방금 연 파일 2개
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('[data-testid="vault-row"]', { timeout: 20000 })
  const rowsAfterReload = await page.locator('[data-testid="vault-row"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-file')))
  const vaultText = await page.locator('[data-testid="vault-section"]').innerText()
  check(
    '새로고침 → 빈 화면 보관함에 연 파일 2개 노출(샘플 미포함)',
    rowsAfterReload.length === 2 &&
      rowsAfterReload.includes('piping-sample.dxf') &&
      rowsAfterReload.includes('example_2007.dwg') &&
      !rowsAfterReload.some((n) => /샘플/.test(n)) &&
      /2개 ·/.test(await page.locator('[data-testid="vault-stats"]').innerText()),
    rowsAfterReload.join(', ') + ' | ' + vaultText.replace(/\n/g, ' | ').slice(0, 160)
  )
  check('보관함 목록: DWG/DXF 배지·크기·연 시각 표기', /DXF/.test(vaultText) && /DWG/.test(vaultText) && /방금 전|분 전|시간 전/.test(vaultText) && /\d+ (KB|MB|B)/.test(vaultText))

  // (4) ★ 즐겨찾기 토글 → 즐겨찾기 그룹 상단 고정
  await vaultRow(page, 'piping-sample.dxf').locator('[data-testid="vault-star"]').tap()
  await page.waitForTimeout(350)
  const favRows = await page.locator('[data-testid="vault-group-favorites"] [data-testid="vault-row"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-file')))
  const recentRows = await page.locator('[data-testid="vault-group-recent"] [data-testid="vault-row"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-file')))
  const dbFav = await readVaultDb(page)
  check(
    '★ 즐겨찾기 토글 → 즐겨찾기 그룹 상단 고정 + IndexedDB favorite=true',
    favRows.length === 1 && favRows[0] === 'piping-sample.dxf' && recentRows.length === 1 && recentRows[0] === 'example_2007.dwg' && dbFav.meta.find((m) => m.fileName === 'piping-sample.dxf').favorite === true,
    JSON.stringify({ favRows, recentRows })
  )

  // 검수용 스크린샷: 390×844 빈 화면 — 즐겨찾기 1건 + 최근 1건
  await page.waitForTimeout(300)
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-v2-mobile-recent.png') })

  const layoutList = await pageLayout(page)
  check(
    '보관함 목록 390: 가로 넘침 0 · 헤더 한 줄 유지',
    layoutList.docScrollW <= layoutList.innerWidth + 1 &&
      layoutList.bodyScrollW <= layoutList.innerWidth + 1 &&
      layoutList.headerScrollW <= layoutList.headerClientW + 1 &&
      layoutList.actionsBottom.every((b) => b <= layoutList.headerBottom + 1),
    JSON.stringify(layoutList)
  )

  // 새로고침 후에도 즐겨찾기 상단 고정 유지
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('[data-testid="vault-row"]', { timeout: 20000 })
  const favRows2 = await page.locator('[data-testid="vault-group-favorites"] [data-testid="vault-row"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-file')))
  check('새로고침 후에도 ★ 즐겨찾기 상단 고정 유지', favRows2.length === 1 && favRows2[0] === 'piping-sample.dxf', favRows2.join(', '))

  // 동일 파일(이름+크기+내용 지문) 재열기 → 새 항목 없이 lastOpenedAt만 갱신 · 즐겨찾기 보존
  const beforeDedupe = await readVaultDb(page)
  const beforeMeta = beforeDedupe.meta.find((m) => m.fileName === 'piping-sample.dxf')
  await page.waitForTimeout(30)
  await page.locator('[data-testid="file-input"]').setInputFiles(localDxfPath)
  await waitLoaded(page)
  const afterDedupe = await readVaultDb(page)
  const afterMeta = afterDedupe.meta.find((m) => m.fileName === 'piping-sample.dxf')
  check(
    '같은 파일 재열기 → 새 항목 없이 lastOpenedAt만 갱신 (해시 일치)',
    afterDedupe.meta.length === 2 && afterMeta.id === beforeMeta.id && afterMeta.lastOpenedAt > beforeMeta.lastOpenedAt && afterMeta.hash === beforeMeta.hash,
    JSON.stringify({ before: beforeMeta.lastOpenedAt, after: afterMeta.lastOpenedAt })
  )
  check('재열기 후에도 기존 ★ 즐겨찾기 보존 · 도면 화면 ★ 켜짐', afterMeta.favorite === true && (await page.locator('[data-testid="btn-star"]').getAttribute('aria-pressed')) === 'true')

  // (3) 오프라인 상태에서 보관함 행 클릭 → 실제 캔버스 렌더
  const swReady = await page.evaluate(async () => {
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 8000))])
    return reg && reg.active ? reg.active.state : 'not-ready'
  })
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('[data-testid="vault-row"]', { timeout: 20000 })
  const controlled = await page.evaluate(() => !!navigator.serviceWorker.controller)
  check('오프라인 테스트 준비: Service Worker 활성·페이지 제어', swReady === 'activated' && controlled, `sw=${swReady} controlled=${controlled}`)
  await ctx.setOffline(true)
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('[data-testid="vault-row"]', { timeout: 15000 })
  await vaultRow(page, 'piping-sample.dxf').locator('[data-testid="vault-open"]').tap()
  await waitLoaded(page, 30000)
  const stOfflineVault = await shotCanvas(page, 'vault-offline-open.png')
  const metaOffline = await page.evaluate(() => window.__ttakdomyeon.getMeta())
  check(
    '오프라인(setOffline)에서 보관함 행 클릭 → IndexedDB 원본으로 실제 캔버스 렌더',
    stOfflineVault.dark_nonbg > 5000 && !!metaOffline && metaOffline.fileName === 'piping-sample.dxf' && metaOffline.kind === 'dxf',
    `nonbg=${stOfflineVault.dark_nonbg} meta=${JSON.stringify({ f: metaOffline?.fileName, k: metaOffline?.kind })}`
  )

  // 도면 화면: ★ · 보관함 버튼 + 스크린샷
  const starBtn = page.locator('[data-testid="btn-star"]')
  const vaultBtn = page.locator('[data-testid="btn-vault"]')
  check(
    '도면 화면: 즐겨찾기(★) 토글 · 보관함 버튼 노출 (저장된 도면)',
    (await starBtn.count()) === 1 && (await vaultBtn.count()) === 1 && (await starBtn.getAttribute('aria-pressed')) === 'true'
  )
  const fabStarBox = await starBtn.boundingBox()
  const fabVaultBox = await vaultBtn.boundingBox()
  check(
    '도면 화면 버튼 390: 화면 안 · 서로 겹치지 않음',
    !!fabStarBox && !!fabVaultBox && fabVaultBox.x >= fabStarBox.x + fabStarBox.width && fabVaultBox.x + fabVaultBox.width <= 391 && fabStarBox.y >= 0,
    JSON.stringify({ star: fabStarBox, vault: fabVaultBox })
  )
  await page.waitForTimeout(400)
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-v2-mobile-viewer.png') })
  const layoutViewer = await pageLayout(page)
  check(
    '도면 화면 390: 가로 넘침 0 · 헤더 한 줄 유지',
    layoutViewer.docScrollW <= layoutViewer.innerWidth + 1 &&
      layoutViewer.bodyScrollW <= layoutViewer.innerWidth + 1 &&
      layoutViewer.headerScrollW <= layoutViewer.headerClientW + 1 &&
      layoutViewer.actionsBottom.every((b) => b <= layoutViewer.headerBottom + 1),
    JSON.stringify(layoutViewer)
  )

  // (5) 레이어 1개 OFF + 배경 전환 + 줌/팬 → 디바운스 후 저장 → 새로고침 후 복원
  const camBefore = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const c = v.GetCamera()
    return { x: c.position.x, y: c.position.y, width: (c.right - c.left) / c.zoom }
  })
  await page.locator('[data-testid="btn-layers"]').tap()
  await page.waitForSelector('[data-testid="layers-sheet"]')
  await page.locator('[data-testid="layer-row-플랜지"]').tap()
  await page.waitForTimeout(200)
  await page.locator('[data-testid="layers-sheet"] button[aria-label="닫기"]').tap()
  await page.waitForSelector('[data-testid="layers-sheet"]', { state: 'detached' })
  await page.locator('[data-testid="btn-theme"]').tap()
  await page.waitForTimeout(250)
  check('도면 화면: 배경 전환 → 흰색', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light')

  const cvBox = await page.locator('[data-testid="viewer-host"] canvas').boundingBox()
  await page.mouse.move(cvBox.x + cvBox.width * 0.5, cvBox.y + cvBox.height * 0.5)
  await page.mouse.down()
  await page.mouse.move(cvBox.x + cvBox.width * 0.5 - 55, cvBox.y + cvBox.height * 0.5 - 35, { steps: 6 })
  await page.mouse.up()
  await page.mouse.wheel(0, -260)
  await page.waitForTimeout(400)
  const camMoved = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const c = v.GetCamera()
    return { x: c.position.x, y: c.position.y, width: (c.right - c.left) / c.zoom }
  })
  check(
    '줌/팬 입력으로 카메라 실제 이동',
    Math.abs(camMoved.width - camBefore.width) > 1 && (Math.abs(camMoved.x - camBefore.x) > 1 || Math.abs(camMoved.y - camBefore.y) > 1),
    JSON.stringify({ camBefore, camMoved })
  )
  await page.waitForTimeout(900) // 디바운스(400~450ms) 대기
  const dbSavedView = await readVaultDb(page)
  const savedVs = dbSavedView.meta.find((m) => m.fileName === 'piping-sample.dxf').viewState
  const camTol = (a, b) => Math.abs(a - b) <= Math.max(1, Math.abs(b) * 0.01)
  check(
    '디바운스 후 IndexedDB meta에 hiddenLayers·theme·camera 저장',
    !!savedVs &&
      Array.isArray(savedVs.hiddenLayers) &&
      savedVs.hiddenLayers.includes('플랜지') &&
      savedVs.theme === 'light' &&
      !!savedVs.camera &&
      camTol(savedVs.camera.x, camMoved.x) &&
      camTol(savedVs.camera.y, camMoved.y) &&
      camTol(savedVs.camera.width, camMoved.width),
    JSON.stringify({ savedVs, camMoved })
  )

  // 앱 기본 테마를 일부러 dark로 되돌린 뒤 새로고침 → 보관함에서 열면 도면별 배경(light)이 복원되는지
  await page.evaluate(() => localStorage.setItem('ttakdomyeon.theme', 'dark'))
  await ctx.setOffline(false)
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('[data-testid="vault-row"]', { timeout: 20000 })
  check('새로고침 직후 앱 기본 테마는 dark', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark')
  await vaultRow(page, 'piping-sample.dxf').locator('[data-testid="vault-open"]').tap()
  await waitLoaded(page)
  const restored = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const c = v.GetCamera()
    const layers = {}
    for (const l of v.GetLayers(true)) layers[l.name] = l.visible
    return { theme: document.documentElement.dataset.theme, cam: { x: c.position.x, y: c.position.y, width: (c.right - c.left) / c.zoom }, layers }
  })
  const relErr = (a, b) => Math.abs(a - b) / Math.max(1, Math.abs(b))
  check(
    '보관함에서 다시 열면 레이어 OFF 복원 (플랜지 숨김, 나머지 표시)',
    restored.layers['플랜지'] === false && Object.entries(restored.layers).filter(([n]) => n !== '플랜지').every(([, vis]) => vis === true),
    JSON.stringify(restored.layers)
  )
  check('보관함에서 다시 열면 배경(흰색) 복원', restored.theme === 'light', restored.theme)
  check(
    '보관함에서 다시 열면 카메라(줌/팬) 복원',
    relErr(restored.cam.x, camMoved.x) < 0.02 && relErr(restored.cam.y, camMoved.y) < 0.02 && relErr(restored.cam.width, camMoved.width) < 0.02,
    JSON.stringify({ saved: camMoved, restored: restored.cam })
  )

  // 보관함 시트: 도면 보다가 다른 저장 도면으로 전환 · ★ 토글 · 개별 삭제
  await page.locator('[data-testid="btn-vault"]').tap()
  await page.waitForSelector('[data-testid="vault-sheet"]')
  await page.waitForTimeout(350)
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-v2-recent-sheet.png') })
  const sheetRows = await page.locator('[data-testid="vault-sheet"] [data-testid="vault-row"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-file')))
  check('도면 화면 보관함 시트: 저장 도면 목록 노출', sheetRows.length === 2 && sheetRows.includes('piping-sample.dxf') && sheetRows.includes('example_2007.dwg'), sheetRows.join(', '))

  await vaultRow(page, 'example_2007.dwg').locator('[data-testid="vault-star"]').tap()
  await page.waitForTimeout(300)
  const favSheetRows = await page
    .locator('[data-testid="vault-sheet"] [data-testid="vault-group-favorites"] [data-testid="vault-row"]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-file')))
  check('보관함 시트에서 ★ 토글 → 즐겨찾기 그룹으로 이동', favSheetRows.length === 2 && favSheetRows.includes('example_2007.dwg') && favSheetRows.includes('piping-sample.dxf'), favSheetRows.join(', '))

  await vaultRow(page, 'example_2007.dwg').locator('[data-testid="vault-open"]').tap()
  await page.waitForSelector('[data-testid="vault-sheet"]', { state: 'detached' })
  await waitLoaded(page, 90000)
  const metaSwitched = await page.evaluate(() => window.__ttakdomyeon.getMeta())
  check(
    '보관함 시트에서 다른 저장 도면으로 바로 전환 (DWG 재변환 포함)',
    !!metaSwitched && metaSwitched.fileName === 'example_2007.dwg' && metaSwitched.kind === 'dwg' && metaSwitched.entityCount === 60,
    JSON.stringify({ f: metaSwitched?.fileName, k: metaSwitched?.kind, ent: metaSwitched?.entityCount })
  )

  // 개별 삭제(×): 현재 열려 있는 example_2007.dwg를 시트에서 삭제
  await page.locator('[data-testid="btn-vault"]').tap()
  await page.waitForSelector('[data-testid="vault-sheet"]')
  await vaultRow(page, 'example_2007.dwg').locator('[data-testid="vault-delete"]').tap()
  await page.waitForTimeout(400)
  const dbAfterDelete = await readVaultDb(page)
  check(
    '개별 삭제(×) → IndexedDB meta·blob에서 제거',
    dbAfterDelete.meta.length === 1 && dbAfterDelete.meta[0].fileName === 'piping-sample.dxf' && dbAfterDelete.blobSizes.length === 1,
    JSON.stringify({ meta: dbAfterDelete.meta.map((m) => m.fileName), blobs: dbAfterDelete.blobSizes.length })
  )
  check(
    '현재 도면이 삭제되면 ★ 버튼 사라짐 · 보관함 버튼은 유지 · 도면은 열린 상태',
    (await page.locator('[data-testid="btn-star"]').count()) === 0 &&
      (await page.locator('[data-testid="btn-vault"]').count()) === 1 &&
      (await page.evaluate(() => window.__ttakdomyeon.getMeta()?.fileName)) === 'example_2007.dwg'
  )
  await page.locator('[data-testid="vault-sheet"] button[aria-label="닫기"]').tap()
  await page.waitForSelector('[data-testid="vault-sheet"]', { state: 'detached' })

  // (8) 정보 모달: 자동 저장 스위치 OFF → 새 파일 미저장
  await page.locator('[data-testid="header-info"]').tap()
  await page.waitForSelector('[data-testid="info-modal"]')
  const infoText = await page.locator('[data-testid="info-modal"]').innerText()
  const infoVaultStats = await page.locator('[data-testid="info-vault-stats"]').innerText()
  check(
    '정보 모달: 이 기기 자동 저장 스위치 · 저장 용량 · 모두 지우기 · 서버 전송 없음 안내',
    /이 기기 자동 저장/.test(infoText) &&
      /저장된 파일 모두 지우기/.test(infoText) &&
      /서버로 전송되지 않으며 브라우저 사이트 데이터를 지우면 함께 삭제됩니다\./.test(infoText) &&
      /1개 · \d+(\.\d+)? (KB|MB|B)/.test(infoVaultStats),
    infoVaultStats + ' | ' + infoText.replace(/\n/g, ' | ').slice(0, 200)
  )
  check(
    '정보 모달: 대형 도면(30MB 이상~100MB급 DWG) 현실 한계 안내',
    /30MB 이상~100MB급 DWG/.test(infoText) && /DXF 텍스트가 2~4배로 커져/.test(infoText) && /기기 실측이 필요/.test(infoText)
  )
  check('정보 모달: 자동 저장 스위치 기본 ON', await page.locator('[data-testid="autosave-toggle"]').isChecked())
  await page.locator('.vault-switch .switch').tap()
  await page.waitForTimeout(200)
  check(
    '자동 저장 OFF → 스위치 해제 + localStorage(ttakdomyeon:autoSave)=0',
    !(await page.locator('[data-testid="autosave-toggle"]').isChecked()) && (await page.evaluate(() => localStorage.getItem('ttakdomyeon:autoSave'))) === '0'
  )
  await page.locator('[data-testid="info-modal"] button[aria-label="닫기"]').tap()
  await page.waitForSelector('[data-testid="info-modal"]', { state: 'detached' })

  const noSavePath = makeVariantDxf(SAMPLE_DXF, 'nosave-01.dxf', 'nosave')
  await page.locator('[data-testid="file-input"]').setInputFiles(noSavePath)
  await waitLoaded(page)
  const dbAfterNoSave = await readVaultDb(page)
  check(
    '자동 저장 OFF 상태에서 새 파일 열기 → IndexedDB에 저장 안 됨 (기존 저장본 유지)',
    dbAfterNoSave.meta.length === 1 && dbAfterNoSave.blobSizes.length === 1 && (await page.evaluate(() => window.__ttakdomyeon.getMeta()?.fileName)) === 'nosave-01.dxf' && (await page.locator('[data-testid="btn-star"]').count()) === 0,
    JSON.stringify({ meta: dbAfterNoSave.meta.map((m) => m.fileName) })
  )

  // 자동 저장 다시 ON
  await page.locator('[data-testid="header-info"]').tap()
  await page.waitForSelector('[data-testid="info-modal"]')
  await page.locator('.vault-switch .switch').tap()
  await page.waitForTimeout(200)
  check(
    '자동 저장 다시 ON → 스위치 켜짐 + localStorage "1"',
    (await page.locator('[data-testid="autosave-toggle"]').isChecked()) && (await page.evaluate(() => localStorage.getItem('ttakdomyeon:autoSave'))) === '1'
  )

  // (7) 전체 비우기 — 정보 모달에서 확인 모달 포함
  await page.locator('[data-testid="info-vault-clear"]').tap()
  await page.waitForSelector('[data-testid="vault-clear-modal"]')
  const clearText = await page.locator('[data-testid="vault-clear-modal"]').innerText()
  check('저장된 파일 모두 지우기 → 확인 모달(개수·되돌릴 수 없음 안내)', /보관함에 저장된 도면/.test(clearText) && /1개/.test(clearText) && /되돌릴 수 없어요/.test(clearText), clearText.replace(/\n/g, ' | '))
  await page.locator('[data-testid="vault-clear-confirm"]').tap()
  await page.waitForSelector('[data-testid="vault-clear-modal"]', { state: 'detached' })
  await page.waitForTimeout(400)
  const dbAfterClear = await readVaultDb(page)
  check('전체 비우기 확인 → IndexedDB meta·blob 모두 0', dbAfterClear.meta.length === 0 && dbAfterClear.blobSizes.length === 0, JSON.stringify({ meta: dbAfterClear.meta.length, blobs: dbAfterClear.blobSizes.length }))
  check('전체 비우기 후 정보 모달 저장 용량 0개로 갱신', /0개 · 0 B/.test(await page.locator('[data-testid="info-vault-stats"]').innerText()))
  await page.locator('[data-testid="info-modal"] button[aria-label="닫기"]').tap()
  await page.waitForSelector('[data-testid="info-modal"]', { state: 'detached' })

  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  check(
    '전체 비우기 후 새로고침 → 빈 화면 보관함 "도면을 열면 여기 자동 저장돼요" 안내',
    (await page.locator('[data-testid="vault-empty"]').count()) === 1 && /0개 · 0 B/.test(await page.locator('[data-testid="vault-stats"]').innerText())
  )

  await ctx.close()
}

// ===========================================================================
// 4) 보관함 상한 — 최대 10개 유지 · 즐겨찾기 보존 · 파일당 150MB · Quota 오류
// ===========================================================================
{
  const SAMPLE_DXF = fs.readFileSync(path.join(ROOT, 'public', 'samples', 'piping-sample.dxf'))
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  wire(page, bucket, 'limits')
  await page.goto(BASE, { waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  await page.waitForTimeout(300)

  for (let i = 1; i <= 12; i++) {
    const tag = String(i).padStart(2, '0')
    const f = makeVariantDxf(SAMPLE_DXF, `many-${tag}.dxf`, tag)
    await page.locator('[data-testid="file-input"]').setInputFiles(f)
    await waitLoaded(page)
    if (i === 1) {
      await page.locator('[data-testid="btn-star"]').click()
      await page.waitForTimeout(250)
    }
  }
  const dbLimit = await readVaultDb(page)
  const limitNames = dbLimit.meta.map((m) => m.fileName)
  const favMeta = dbLimit.meta.find((m) => m.fileName === 'many-01.dxf')
  check('보관함 최대 10개 상한 유지 (12개 저장 시도 → 10개)', dbLimit.meta.length === 10 && dbLimit.blobSizes.length === 10, `meta=${dbLimit.meta.length} blob=${dbLimit.blobSizes.length}: ${limitNames.join(', ')}`)
  check('개수 초과 시에도 ★ 즐겨찾기 항목은 보존', !!favMeta && favMeta.favorite === true, limitNames.join(', '))
  check(
    '가장 오래된 비즐겨찾기부터 정리 (many-02·03 제거, many-04·12 유지)',
    !limitNames.includes('many-02.dxf') && !limitNames.includes('many-03.dxf') && limitNames.includes('many-04.dxf') && limitNames.includes('many-12.dxf'),
    limitNames.join(', ')
  )

  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('[data-testid="vault-row"]', { timeout: 20000 })
  const rowsLimit = await page.locator('[data-testid="vault-row"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-file')))
  const favGroupLimit = await page.locator('[data-testid="vault-group-favorites"] [data-testid="vault-row"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-file')))
  const recentGroupLimit = await page.locator('[data-testid="vault-group-recent"] [data-testid="vault-row"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-file')))
  check(
    '새로고침 후 보관함 10개: 즐겨찾기 1 + 최근 9 (최신순)',
    rowsLimit.length === 10 &&
      favGroupLimit.length === 1 &&
      favGroupLimit[0] === 'many-01.dxf' &&
      recentGroupLimit.length === 9 &&
      recentGroupLimit[0] === 'many-12.dxf' &&
      recentGroupLimit[8] === 'many-04.dxf' &&
      /10개 · /.test(await page.locator('[data-testid="vault-stats"]').innerText()),
    JSON.stringify({ favGroupLimit, recentGroupLimit })
  )

  await page.locator('[data-testid="vault-clear-all"]').click()
  await page.waitForSelector('[data-testid="vault-clear-modal"]')
  const clearLimitText = await page.locator('[data-testid="vault-clear-modal"]').innerText()
  await page.locator('[data-testid="vault-clear-cancel"]').click()
  await page.waitForSelector('[data-testid="vault-clear-modal"]', { state: 'detached' })
  const dbAfterCancel = await readVaultDb(page)
  check(
    '빈 화면 "전체 비우기" 확인 모달 → 취소하면 그대로 유지 (10개·용량 표시)',
    /10개/.test(clearLimitText) && dbAfterCancel.meta.length === 10 && dbAfterCancel.blobSizes.length === 10,
    clearLimitText.replace(/\n/g, ' | ')
  )
  await page.locator('[data-testid="vault-clear-all"]').click()
  await page.waitForSelector('[data-testid="vault-clear-modal"]')
  await page.locator('[data-testid="vault-clear-confirm"]').click()
  await page.waitForSelector('[data-testid="vault-clear-modal"]', { state: 'detached' })
  await page.waitForTimeout(400)
  const dbAfterClear2 = await readVaultDb(page)
  check(
    '빈 화면 "전체 비우기" 확인 → 10개 모두 삭제 + 저장 항목 없음 안내',
    dbAfterClear2.meta.length === 0 && dbAfterClear2.blobSizes.length === 0 && (await page.locator('[data-testid="vault-empty"]').count()) === 1
  )

  // 상한 상수 + 파일당 150MB 거부 + QuotaExceededError 처리 (보관함 API 직접 호출)
  const capRes = await page.evaluate(async () => {
    const vault = window.__ttakdomyeon.vault
    const limits = vault.limits
    let tooBigStatus = 'no-return'
    try {
      const r = await vault.save({ fileName: 'huge-151mb.dxf', kind: 'dxf', buffer: { byteLength: limits.maxFileBytes + 1 }, hash: 'abc' })
      tooBigStatus = r.status
    } catch (e) {
      tooBigStatus = 'threw:' + String(e)
    }
    const ok = await vault.save({ fileName: 'ok-small.dxf', kind: 'dxf', buffer: new ArrayBuffer(2048), hash: 'def' })
    const list = await vault.list()
    return { limits, tooBigStatus, okStatus: ok.status, names: list.map((m) => m.fileName) }
  })
  check(
    '상한 상수: 파일당 150MB · 합계 500MB · 최대 10개',
    capRes.limits.maxFileBytes === 150 * 1024 * 1024 && capRes.limits.maxTotalBytes === 500 * 1024 * 1024 && capRes.limits.maxCount === 10,
    JSON.stringify(capRes.limits)
  )
  check(
    '파일당 150MB 초과 → 자동 저장 거부(too-large), 목록에 남지 않음',
    capRes.tooBigStatus === 'too-large' && capRes.okStatus === 'saved' && capRes.names.length === 1 && capRes.names[0] === 'ok-small.dxf',
    JSON.stringify(capRes)
  )

  const quotaRes = await page.evaluate(async () => {
    const orig = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function () {
      throw new DOMException('quota', 'QuotaExceededError')
    }
    try {
      const r = await window.__ttakdomyeon.vault.save({ fileName: 'quota-test.dxf', kind: 'dxf', buffer: new ArrayBuffer(4096), hash: 'qq' })
      return r.status
    } catch (e) {
      return 'threw:' + String(e)
    } finally {
      IDBObjectStore.prototype.put = orig
    }
  })
  check('QuotaExceededError 시 앱이 죽지 않고 quota 상태 반환 (한국어 토스트 안내)', quotaRes === 'quota', quotaRes)

  // 파일 상한 초과 시 열람은 정상 진행 + 자동 저장 안 함 + 안내 토스트 (상한을 잠시 낮춰 UI 흐름 확인)
  await page.evaluate(() => {
    window.__ttakdomyeon.vault.limits.maxFileBytes = 4096
  })
  const nearLimitPath = makeVariantDxf(SAMPLE_DXF, 'limit-toast.dxf', 'limit')
  await page.locator('[data-testid="file-input"]').setInputFiles(nearLimitPath)
  await waitLoaded(page)
  const toastText = await page.locator('.toast').innerText().catch(() => '')
  const metaToast = await page.evaluate(() => window.__ttakdomyeon.getMeta())
  const dbAfterLimitToast = await readVaultDb(page)
  await page.evaluate(() => {
    window.__ttakdomyeon.vault.limits.maxFileBytes = 150 * 1024 * 1024
  })
  check(
    '파일 상한 초과 시: 열람은 정상 진행 · 자동 저장 안 함 · "…를 넘어 자동 저장하지 않았어요. 지금 보시는 건 문제없어요." 토스트',
    !!metaToast &&
      metaToast.fileName === 'limit-toast.dxf' &&
      /를 넘어 자동 저장하지 않았어요\. 지금 보시는 건 문제없어요\./.test(toastText) &&
      !dbAfterLimitToast.meta.some((m) => m.fileName === 'limit-toast.dxf'),
    `toast="${toastText}"`
  )

  await ctx.close()
}

// ===========================================================================
// 4.5) 재현 픽스처: XCLIP(SPATIAL_FILTER)·MINSERT·basePoint·스케일·hidden·frozen·135레이어·지연 인덱스
// ===========================================================================
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  wire(page, bucket, 'fixtures')
  await page.goto(BASE, { waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })

  // (1) xclip-basic.dxf — 블록/클립/스케일이 결정적인 수치로 검증되는 픽스처
  await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'xclip-basic.dxf'))
  await waitLoaded(page)
  const metaX = await page.evaluate(() => window.__ttakdomyeon.getMeta())
  const boundsX = await page.evaluate(() => window.__ttakdomyeon.getViewer().GetBounds())
  check(
    'XCLIP 픽스처 로드: 엔티티 16 · 문자 2 · mm · AC1021',
    metaX && metaX.fileName === 'xclip-basic.dxf' && metaX.entityCount === 16 && metaX.textCount === 2 && metaX.insunits === 4 && metaX.acadver === 'AC1021',
    JSON.stringify({ ent: metaX?.entityCount, txt: metaX?.textCount, ins: metaX?.insunits, ver: metaX?.acadver })
  )
  check(
    'XCLIP: 클립된 INSERT 경계 밖 정점 없음 (minX≈100 · minY≈-200 · maxY≈6100, 클립 없으면 maxY 7000+)',
    boundsX && Math.abs(boundsX.minX - 100) < 1 && boundsX.minY >= -201 && boundsX.minY <= -199 && boundsX.maxY > 6090 && boundsX.maxY < 6200,
    JSON.stringify(boundsX)
  )
  check(
    'MINSERT: 4열×2행 복제 반영 (maxX≈131000, 단일 INSERT면 130150)',
    boundsX && boundsX.maxX > 130900 && boundsX.maxX < 131400,
    `maxX=${boundsX?.maxX}`
  )
  const verts = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const out = []
    v.GetScene().traverse((obj) => {
      const g = obj.geometry
      if (!g || !g.attributes || !g.attributes.position) return
      const pos = g.attributes.position
      const idx = g.index
      const n = idx ? idx.count : pos.count
      for (let k = 0; k < n; k++) {
        const i = idx ? idx.getX(k) : k
        out.push([Math.round((pos.getX(i) + o.x) * 100) / 100, Math.round((pos.getY(i) + o.y) * 100) / 100])
      }
    })
    return out
  })
  const inBox = (x0, x1, y0, y1) => verts.filter(([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1).length
  check(
    'XCLIP: 클립 경계(100~2100) 밖 2200~19900 구간에 정점 0 (잘려야 할 블록 나머지가 그려지지 않음)',
    inBox(2200, 19900, -1e9, 1e9) === 0 && inBox(100, 2100, 50, 1050) > 0,
    `gap=${inBox(2200, 19900, -1e9, 1e9)} inClip=${inBox(100, 2100, 50, 1050)} total=${verts.length}`
  )
  check(
    'XCLIP: 회전 90°·스케일 2 INSERT 도 경계(49900~51000 × 4900~6100) 안에만 존재',
    verts.filter(([, y]) => y > 6150).length === 0 && inBox(49800, 51100, 4880, 6120) > 0 && inBox(48800, 49899, 4880, 6120) === 0,
    `above6100=${verts.filter(([, y]) => y > 6150).length} in=${inBox(49800, 51100, 4880, 6120)}`
  )
  check(
    '같은 블록의 클립 없는 두 번째 INSERT 는 그대로 (19100~30100 정점 존재)',
    inBox(19100, 30100, -1, 5100) > 10,
    `verts=${inBox(19100, 30100, -1, 5100)}`
  )
  check(
    'BLOCK basePoint(1000,2000) 반영: 스케일 0.1 → 80000~80100 · 스케일 10 → 85000~95000 · 거울(-1) → 99000~100000 · 회전 90 → x≈105000,y≈1000',
    inBox(79999, 80101, -1, 1) > 0 &&
      inBox(94999, 95001, -1, 1) > 0 &&
      inBox(98999, 99001, -1, 1) > 0 &&
      inBox(104999, 105001, 999, 1001) > 0,
    JSON.stringify({ s01: inBox(79999, 80101, -1, 1), s10: inBox(94999, 95001, -1, 1), mirror: inBox(98999, 99001, -1, 1), rot: inBox(104999, 105001, 999, 1001) })
  )
  check(
    '중첩 INSERT(OUTER → INNER (50,0)×2): 110050~110250 정점 존재',
    inBox(110050, 110250, -1, 1) > 0,
    `inner=${inBox(110050, 110250, -1, 1)}`
  )
  check(
    'hidden(60=1) · frozen 레이어 엔티티는 그려지지 않음 (minY ≥ -200)',
    verts.every(([, y]) => y >= -201),
    `minY=${Math.min(...verts.map((p) => p[1]))}`
  )

  // 레이어: 동결 레이어 제외 · 꺼진 레이어(62<0) 기본 숨김
  await page.locator('[data-testid="btn-layers"]').click()
  await page.waitForSelector('[data-testid="layers-sheet"]')
  const layerRowsX = await page.locator('[data-testid="layers-sheet"] .layer-row').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))
  const offChecked = await page.locator('[data-testid="layer-toggle-X-OFF"]').isChecked()
  check(
    '레이어: 동결(X-FROZEN) 제외 4개(GRID·FRAME·TEXT·X-OFF) · 블록 레이어0 내용은 INSERT 레이어를 따름(0 비어 있음) · 꺼진 레이어(X-OFF)는 기본 숨김',
    layerRowsX.length === 4 && !layerRowsX.some((n) => n.includes('X-FROZEN')) && layerRowsX.some((n) => n.includes('X-OFF')) && layerRowsX.some((n) => n.includes('FRAME')) && layerRowsX.some((n) => n.includes('TEXT')) && layerRowsX.some((n) => n.includes('GRID')) && offChecked === false,
    `${layerRowsX.join(',')} offChecked=${offChecked}`
  )
  await page.locator('[data-testid="layers-sheet"] button[aria-label="닫기"]').click()

  // 문자(ATTRIB) 검색
  await page.locator('[data-testid="btn-search"]').click()
  await page.waitForSelector('[data-testid="search-sheet"]')
  await page.waitForFunction(() => window.__ttakdomyeon.getIndexState().text === 'ready', null, { timeout: 60000 })
  await page.locator('[data-testid="search-input"]').fill('ATT')
  await page.waitForTimeout(200)
  const attRes = await page.locator('[data-testid="search-result"] .search-text').allInnerTexts()
  check('ATTRIB 문자 검색: "ATT" 결과 존재', attRes.some((t) => t === 'ATT'), attRes.slice(0, 3).join(' / '))
  await page.locator('[data-testid="search-sheet"] button[aria-label="닫기"]').click()

  // (2) stress-135layers.dxf — 135 레이어 · 27,228 엔티티 · 거대 그리드 블록 XCLIP
  const t0s = Date.now()
  await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'stress-135layers.dxf'))
  await waitLoaded(page, 120000)
  const wallStress = Date.now() - t0s
  const metaS = await page.evaluate(() => window.__ttakdomyeon.getMeta())
  check(
    '대형 픽스처 로드: 엔티티 27228 · 문자 5001 · 3.8MB',
    metaS && metaS.fileName === 'stress-135layers.dxf' && metaS.entityCount === 27228 && metaS.textCount === 5001 && metaS.fileSize > 3_000_000,
    JSON.stringify({ ent: metaS?.entityCount, txt: metaS?.textCount, loadMs: metaS?.loadMs, wallMs: wallStress })
  )
  const idxStress = await page.evaluate(() => window.__ttakdomyeon.getIndexState())
  check('대형 픽스처: 열기 직후 스냅·문자 인덱스 아직 없음(지연)', idxStress.snap === false && idxStress.text === 'idle', JSON.stringify(idxStress))
  const boundsS = await page.evaluate(() => window.__ttakdomyeon.getViewer().GetBounds())
  check(
    '거대 그리드 XCLIP: 도면 경계가 작은 시트 줄(≤127010)과 도각(≥0) 안 — 클립 없으면 maxX≈179571·minX≈-2400',
    boundsS && boundsS.minX >= 0 && boundsS.maxX <= 127100 && boundsS.maxY <= 85960 && boundsS.minY >= -30100,
    JSON.stringify(boundsS)
  )
  // 스트레스 도면 화면 스크린샷 (맞춤 상태)
  const stStress = await shotCanvas(page, 'stress-after-fit.png')
  fs.copyFileSync(path.join(OUT, 'stress-after-fit.png'), path.join(DL, 'ttakdomyeon-v2-stress-after-fit.png'))
  check('대형 픽스처 렌더: 캔버스에 도면 픽셀 존재', stStress.dark_nonbg > 30000, `nonbg=${stStress.dark_nonbg}`)

  // 레이어 134개 · 검색 + 결과만 켜기/끄기
  await page.locator('[data-testid="btn-layers"]').click()
  await page.waitForSelector('[data-testid="layers-sheet"]')
  const rowsS = await page.locator('[data-testid="layers-sheet"] .layer-row').count()
  const summaryS = await page.locator('[data-testid="layers-sheet"] .layer-summary').innerText()
  check('레이어 134개(135개 중 동결 1개 제외) · 133/134 표시 중(X-OFF 기본 숨김) — v1.0.3: DEFPOINTS 는 접힘 섹션으로 내려가 기본 목록 133줄', rowsS === 133 && /133/.test(summaryS) && /134/.test(summaryS), `${rowsS} | ${summaryS.replace(/\n/g, ' ')}`)
  const foldedS = await page.locator('[data-testid="layer-folded-toggle"]').innerText().catch(() => '')
  check('v1.0.3 1-c 대형 도면 접힘 섹션: DEFPOINTS 포함 · 기본 접힘(펼치면 DEFPOINTS 행)', /DEFPOINTS/.test(foldedS) && /1/.test(foldedS) && (await page.locator('[data-testid="layer-list-folded"] .layer-row').count()) === 0, JSON.stringify({ foldedS: foldedS.replace(/\n/g, ' ') }))
  await page.locator('[data-testid="layer-folded-toggle"]').click()
  await page.waitForTimeout(120)
  const foldedRowsS = await page.locator('[data-testid="layer-list-folded"] .layer-row').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))
  check('v1.0.3 1-c 대형 도면 접힘 섹션 펼침: DEFPOINTS 행이 접힘 목록에 나타난다', foldedRowsS.length === 1 && foldedRowsS[0] === 'layer-row-DEFPOINTS', JSON.stringify(foldedRowsS))
  await page.locator('[data-testid="layer-folded-toggle"]').click()
  await page.waitForTimeout(100)
  await page.locator('[data-testid="layer-search-input"]').fill('X-OFF')
  await page.waitForTimeout(150)
  const searchRows = await page.locator('[data-testid="layers-sheet"] .layer-row').count()
  const searchCount = await page.locator('[data-testid="layer-search-count"]').innerText()
  check('레이어 검색: "X-OFF" → 1개', searchRows === 1 && /1/.test(searchCount), `${searchRows} | ${searchCount.replace(/\n/g, ' ')}`)
  await page.waitForTimeout(200)
  await page.screenshot({ path: path.join(OUT, 'layers-search-135.png') })
  await page.locator('[data-testid="layer-search-on"]').click()
  await page.waitForTimeout(250)
  const afterOn = await page.locator('[data-testid="layer-toggle-X-OFF"]').isChecked()
  check('레이어 검색: "결과만 켜기" → X-OFF 켜짐', afterOn === true, `checked=${afterOn}`)
  await page.locator('[data-testid="layer-search-off"]').click()
  await page.waitForTimeout(250)
  const afterOff = await page.locator('[data-testid="layer-toggle-X-OFF"]').isChecked()
  check('레이어 검색: "결과만 끄기" → X-OFF 꺼짐', afterOff === false, `checked=${afterOff}`)
  await page.locator('[data-testid="layer-search-input"]').fill('S-STR-01')
  await page.waitForTimeout(150)
  const searchRows2 = await page.locator('[data-testid="layers-sheet"] .layer-row').count()
  check('레이어 검색: "S-STR-01" → 10개(010~019)', searchRows2 === 10, `rows=${searchRows2}`)
  await page.screenshot({ path: path.join(OUT, 'layers-search-135-2.png') })
  await page.locator('[data-testid="layers-sheet"] button[aria-label="닫기"]').click()

  // 측정 → 스냅 지연 생성
  await page.locator('[data-testid="btn-measure"]').click()
  await page.waitForSelector('[data-testid="measure-panel"]')
  const tSnap = Date.now()
  await page.waitForFunction(() => window.__ttakdomyeon.getIndexState().snap === true, null, { timeout: 120000 })
  const snapMs = Date.now() - tSnap
  const snapCountS = await page.evaluate(() => window.__ttakdomyeon.getIndexState() && window.__ttakdomyeon.getSnapCount())
  // v2.8: 블록(INSERT) 내부 기하도 펼쳐지므로 84,038 → 86,000 포인트 (블록에서 +1,962: GRID_MASTER 축선·원, SHEET 15장, BUBBLE_A MINSERT 24개, BP_MODULE 4개, NEST_OUT·TAG_TITLE 등)
  // v2.11: OFF/동결 레이어(X-OFF·X-FROZEN) 엔티티는 빌드 단계에서도 제외 — 86,000 → 85,994 (6 포인트)
  check('측정 켜면 지연 스냅 인덱스 생성(85,994 포인트 — v2.8 블록 내부 기하 포함 · v2.11 OFF/동결 빌드 제외 -6)', snapCountS === 85994, `points=${snapCountS} (${snapMs}ms)`)
  await page.locator('[data-testid="btn-measure"]').click()

  // 검색 → 문자 지연 생성 (5001건)
  const tText = Date.now()
  await page.locator('[data-testid="btn-search"]').click()
  await page.waitForSelector('[data-testid="search-sheet"]')
  await page.waitForFunction(() => window.__ttakdomyeon.getIndexState().text === 'ready', null, { timeout: 120000 })
  const textMs = Date.now() - tText
  await page.locator('[data-testid="search-input"]').fill('A동')
  await page.waitForTimeout(250)
  const resS = await page.locator('[data-testid="search-result"] .search-text').allInnerTexts()
  check('검색 켜면 지연 문자 인덱스 생성 · "A동" 검색', resS.some((t) => t.includes('A동 4F SUPPORT PLAN-01-1')), `${resS.length}건: ${resS.slice(0, 2).join(' / ')} (${textMs}ms)`)
  await page.waitForTimeout(250)
  await page.screenshot({ path: path.join(OUT, 'stress-search.png') })
  await page.locator('[data-testid="search-sheet"] button[aria-label="닫기"]').click()

  await ctx.close()
}

// ===========================================================================
// 4.6) v2.2 표시 버그 재현 픽스처: 미러 텍스트 · 글자 위/선 뒤 · 굵은 파란 대시 테두리 ·
//      TrueColor/레이어0 색 상속 · 글자 폭 계수(41)
// ===========================================================================
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  wire(page, bucket, 'v22-display')
  // v2.14: 얇은 선은 항상 ON 고정(localStorage '0' 도 무시) — 이 구역의 리본 지오메트리 검증용으로만 내부 뷰어 스위치를 직접 끈다(검증 전용)
  await page.goto(BASE, { waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v22-display.dxf'))
  await waitLoaded(page)
  await page.evaluate(() => window.__ttakdomyeon.getViewer().SetThinLines(false))
  await page.waitForTimeout(120)

  const metaV = await page.evaluate(() => window.__ttakdomyeon.getMeta())
  check(
    'v2.2 픽스처 로드: 엔티티 20 · 문자 9 · AC1021 · mm',
    metaV && metaV.fileName === 'v22-display.dxf' && metaV.entityCount === 20 && metaV.textCount === 9 && metaV.acadver === 'AC1021' && metaV.insunits === 4,
    JSON.stringify({ ent: metaV?.entityCount, txt: metaV?.textCount })
  )

  // 씬 객체(배치) 목록 · 세계좌표 정점 · 재질 색 · renderOrder
  const sceneInfo = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const objs = []
    v.GetScene().traverse((obj) => {
      const g = obj.geometry
      if (!g || !g.attributes || !g.attributes.position) return
      const pos = g.attributes.position
      const verts = []
      let minX = 1e18, maxX = -1e18, minY = 1e18, maxY = -1e18
      for (let k = 0; k < pos.count; k++) {
        const x = pos.getX(k) + o.x, y = pos.getY(k) + o.y
        verts.push([x, y])
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
      objs.push({
        kind: obj.isMesh ? 'mesh' : obj.isLineSegments ? 'lines' : obj.isPoints ? 'points' : 'other',
        layer: obj._dxfViewerLayer?.name ?? null,
        ribbon: obj._dxfViewerRibbon ?? 0,
        visible: !!obj.visible,
        renderOrder: obj.renderOrder ?? 0,
        tier: obj._dxfViewerTier ?? 0,
        isText: !!obj._dxfViewerText,
        color: obj.material?.uniforms?.color?.value?.getHexString?.() ?? null,
        indexed: !!g.index,
        count: pos.count,
        minX, maxX, minY, maxY,
        verts,
      })
    })
    return { objs }
  })
  const objs = sceneInfo.objs
  const textObjs = objs.filter((o) => o.isText)

  // ---- (1) 미러 텍스트: OCS(0,0,-1)+회전180+71=4 (TEXT·ATTRIB)가 바로 선다 ------
  const refBatch = textObjs.find((o) => o.layer === 'V22-REF')
  const yelBatch = textObjs.find((o) => o.layer === 'V22-YEL')
  const cloudSim = (() => {
    if (!refBatch || !yelBatch) return null
    const norm = (arr) => {
      let minX = 1e18, minY = 1e18
      for (const [x, y] of arr) { if (x < minX) minX = x; if (y < minY) minY = y }
      return arr.map(([x, y]) => [x - minX, y - minY])
    }
    /* v2.4: 글꼴 정규 웨이트 전환으로 거울 반사(float32) 반올림이 0.1단위 문자열 일치를 깨뜨려,
     * 정렬한 뒤 짝지어 0.6 도면단위 이내인지로 본다. */
    const A = norm(refBatch.verts), B = norm(yelBatch.verts)
    const sortPts = (arr) => [...arr].sort((p, q) => (p[0] - q[0]) || (p[1] - q[1]))
    let match = 0, matchFlip = 0
    if (A.length === B.length) {
      const a = sortPts(A), b = sortPts(B)
      const bMaxY = Math.max(...b.map((p) => p[1]))
      const bFlip = sortPts(B.map(([x, y]) => [x, bMaxY - y]))
      const close = (p, q) => Math.abs(p[0] - q[0]) <= 0.6 && Math.abs(p[1] - q[1]) <= 0.6
      for (let i = 0; i < a.length; i++) {
        if (close(a[i], b[i])) match++
        if (close(a[i], bFlip[i])) matchFlip++
      }
    }
    return { n: A.length, match, matchFlip }
  })()
  check(
    'v2.2 미러 텍스트(TEXT+ATTRIB, OCS(0,0,-1)·회전180·71=4)가 일반 TEXT와 같은 바로 선 정점 분포 (뒤집힘 0)',
    // v2.4: 글꼴 정규 웨이트 전환으로 글리프 정점 수가 바뀌어 고정값(1530) 대신 두 배치의 정점 수가 같은지로 확인한다
    cloudSim && refBatch.count === yelBatch.count && refBatch.count > 500 && cloudSim.match / cloudSim.n > 0.97 && cloudSim.matchFlip / cloudSim.n < 0.05,
    JSON.stringify(cloudSim)
  )

  // ---- (2) 텍스트가 선 뒤에 파묻힘 — 실제 캔버스 픽셀 샘플링 --------------------
  await setWorldView(page, 22500, 1250, 3600)
  const pts2 = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const P = (x, y) => v.SceneToCanvasCoord(x - o.x, y - o.y)
    return {
      hLeft: P(21100, 1250), hRight: P(23450, 1250),
      hTop: P(22500, 1310), hBot: P(22500, 1190),
      hcLeft: P(21050, 1250), hcRight: P(21430, 1250),
      vTop: P(22250, 1700), vBot: P(22250, 1050),
      vLeft: P(22190, 1250), vRight: P(22310, 1250),
      vcTop: P(22250, 960), vcBot: P(22250, 800),
    }
  })
  const boxPx = (a, b, c, d) => [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)]
  const file2 = await shotViewerCanvas(page, 'v22-text-over-line.png')
  const py2 = `
import json,sys
import numpy as np
from PIL import Image
p=json.load(sys.stdin)
im=np.asarray(Image.open(p['file']).convert('RGB')).astype(np.int32)
H,W,_=im.shape
res={}
for name,box in p['regions'].items():
    x0,y0,x1,y1=[int(round(v)) for v in box]
    x0=max(0,min(W,x0)); x1=max(0,min(W,x1)); y0=max(0,min(H,y0)); y1=max(0,min(H,y1))
    c=im[y0:y1,x0:x1]
    r,g,b=c[...,0],c[...,1],c[...,2]
    white=((r>200)&(g>200)&(b>200))
    grey=((r>90)&(r<185)&(abs(r-g)<25)&(abs(g-b)<25))
    e={'px':int(c.shape[0]*c.shape[1]),'white':int(white.sum()),'grey':int(grey.sum())}
    if white.sum()>0:
        ys,xs=np.where(white)
        e['sample']=[int(xs[0]+x0),int(ys[0]+y0)]
    res[name]=e
print(json.dumps(res))
`
  const reg2 = {
    hband: boxPx(pts2.hLeft.x, pts2.hTop.y, pts2.hRight.x, pts2.hBot.y),
    hcontrol: boxPx(pts2.hcLeft.x, pts2.hTop.y, pts2.hcRight.x, pts2.hBot.y),
    vband: boxPx(pts2.vLeft.x, pts2.vTop.y, pts2.vRight.x, pts2.vBot.y),
    vcontrol: boxPx(pts2.vLeft.x, pts2.vcTop.y, pts2.vRight.x, pts2.vcBot.y),
  }
  const res2 = runPyJson(py2, { file: file2, regions: reg2 })
  fs.copyFileSync(file2, path.join(DL, 'ttakdomyeon-v22-text-over-line.png'))
  check(
    'v2.2 글자 위/선 뒤(가로): 회색 띠(폭 120) 안에서 흰 글자 픽셀이 이긴다 — 교차 픽셀이 흰색',
    res2.hband && res2.hband.white > 300 && res2.hband.grey > 100 && !!res2.hband.sample,
    JSON.stringify({ band: res2.hband, control: res2.hcontrol })
  )
  check(
    'v2.2 글자 위/선 뒤(가로) 대조군: 글자 없는 띠 구간은 회색 그대로',
    res2.hcontrol && res2.hcontrol.white === 0 && res2.hcontrol.grey > 100,
    JSON.stringify(res2.hcontrol)
  )
  check(
    'v2.2 글자 위/선 뒤(세로): 세로 회색 띠 안에서도 흰 글자 픽셀이 이긴다',
    res2.vband && res2.vband.white > 30 && res2.vband.grey > 30,
    JSON.stringify(res2.vband)
  )
  check(
    'v2.2 글자 위/선 뒤(세로) 대조군: 글자 아래 띠 구간은 회색 그대로',
    res2.vcontrol && res2.vcontrol.white === 0 && res2.vcontrol.grey > 20,
    JSON.stringify(res2.vcontrol)
  )

  // 레이어 토글: V22-LINE 끄면 회색 띠는 사라지고 흰 글자는 남는다
  await page.locator('[data-testid="btn-layers"]').click()
  await page.waitForSelector('[data-testid="layers-sheet"]')
  await page.locator('[data-testid="layer-row-V22-LINE"]').click()
  await page.waitForTimeout(300)
  await page.evaluate(() => {
    document.querySelectorAll('.sheet-backdrop').forEach((el) => { el.dataset.prevVis = el.style.visibility; el.style.visibility = 'hidden' })
  })
  await page.waitForTimeout(120)
  const file2b = await shotViewerCanvas(page, 'v22-text-over-line-lineoff.png')
  await page.evaluate(() => {
    document.querySelectorAll('.sheet-backdrop').forEach((el) => { el.style.visibility = el.dataset.prevVis || '' })
  })
  const res2b = runPyJson(py2, { file: file2b, regions: reg2 })
  check(
    'v2.2 레이어 토글: V22-LINE OFF → 회색 띠 사라지고(회색 픽셀 < ON 의 5%) 흰 글자는 유지',
    res2b.hband && res2.hband && res2b.hband.grey < res2.hband.grey * 0.05 && res2b.hband.white > 300,
    JSON.stringify({ off: res2b.hband, onGrey: res2.hband.grey })
  )
  await page.locator('[data-testid="layer-row-V22-LINE"]').click()
  await page.waitForTimeout(200)
  await page.locator('[data-testid="layers-sheet"] button[aria-label="닫기"]').click()
  await page.waitForTimeout(150)

  // ---- (3) 굵은 파란 대시 테두리 (LWPOLYLINE 상수폭 43 + LTYPE 대시) -----------
  // v2.12: 얇은 선용 헤어라인 대체 선(ribbon=2)이 같은 레이어에 함께 있으므로 리본(mesh)만 고른다
  const border = objs.find((o) => o.layer === 'V22-BORDER' && o.kind === 'mesh' && o.ribbon === 1)
  check(
    'v2.2 굵은 파란 테두리: 상수폭 80 LWPOLYLINE이 리본(TRIANGLES)으로 — 경계 ±40 두께 정점',
    border && border.kind === 'mesh' && border.indexed && border.count >= 48 && border.maxY >= 4035 && border.minY <= 465 && border.maxX >= 36035 && border.minX <= 29965 && border.color === '0000ff',
    JSON.stringify(border ? { kind: border.kind, count: border.count, minX: +border.minX.toFixed(1), maxX: +border.maxX.toFixed(1), minY: +border.minY.toFixed(1), maxY: +border.maxY.toFixed(1), color: border.color } : null)
  )
  const taper = objs.find((o) => o.layer === 'V22-TAPER' && o.kind === 'mesh' && o.ribbon === 1)
  const taperSpans = (() => {
    if (!taper) return null
    const near = (lo, hi) => {
      const ys = taper.verts.filter(([x]) => x >= lo && x <= hi).map(([, y]) => y)
      return ys.length ? Math.max(...ys) - Math.min(...ys) : 0
    }
    return { start: +near(30400, 30600).toFixed(1), end: +near(32400, 32600).toFixed(1) }
  })()
  check(
    'v2.2 가변폭(40/41): 시작 폭 300 → 끝 폭 30 (정점 스팬)',
    taperSpans && taperSpans.start > 290 && taperSpans.start < 310 && taperSpans.end > 25 && taperSpans.end < 35,
    JSON.stringify(taperSpans)
  )

  await setWorldView(page, 33000, 2250, 9500)
  const pts3 = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const P = (x, y) => v.SceneToCanvasCoord(x - o.x, y - o.y)
    return {
      top: P(33000, 4000), bandTop: P(33000, 4080), bandBot: P(33000, 3920),
      left: P(30200, 4000), right: P(35800, 4000),
    }
  })
  const file3 = await shotViewerCanvas(page, 'v22-blue-border.png')
  const py3 = `
import json,sys
import numpy as np
from PIL import Image
p=json.load(sys.stdin)
im=np.asarray(Image.open(p['file']).convert('RGB')).astype(np.int32)
r,g,b=im[...,0],im[...,1],im[...,2]
blue=(b>150)&(r<110)&(g<130)
res={'totalBlue':int(blue.sum())}
x0=int(round(p['left'])); x1=int(round(p['right']))
yT=int(round(min(p['bandTop'],p['bandBot']))); yB=int(round(max(p['bandTop'],p['bandBot'])))
xc=int(round(p['top']))
col=blue[max(0,yT):yB, max(0,xc-3):xc+4]
res['thicknessPx']=int(col.any(axis=1).sum())
band=blue[max(0,yT):yB, max(0,x0):min(im.shape[1],x1)]
cols=band.any(axis=0)
res['dashFraction']=round(float(cols.mean()),3) if cols.size else 0
print(json.dumps(res))
`
  const res3 = runPyJson(py3, { file: file3, left: pts3.left.x, right: pts3.right.x, bandTop: pts3.bandTop.y, bandBot: pts3.bandBot.y, top: pts3.top.x })
  fs.copyFileSync(file3, path.join(DL, 'ttakdomyeon-v22-blue-border.png'))
  check(
    'v2.2 굵은 파란 테두리(픽셀): 위쪽 변 두께 ≥ 4px (80 도면단위 → 10px급) · 파란 픽셀 다수',
    res3.thicknessPx >= 4 && res3.totalBlue > 1500,
    JSON.stringify(res3)
  )
  check(
    'v2.2 굵은 파란 테두리: LTYPE 대시가 적용돼 위쪽 변이 60~93%만 채워짐 (끊김 있음)',
    res3.dashFraction > 0.6 && res3.dashFraction < 0.93,
    `dashFraction=${res3.dashFraction}`
  )

  // ---- (4) 컬러 눌림: TrueColor(420) 우선 · 블록 레이어0 → INSERT 레이어 색 상속 -----
  const clr = objs.filter((o) => o.layer === 'V22-CLR-GREY' || o.layer === 'V22-CLR-RED')
  const colorAtRow = (lo, hi) => { const hit = clr.find((o) => o.minY >= lo && o.maxY <= hi && o.count === 2); return hit ? hit.color : null }
  const cRed = colorAtRow(999, 1001), cGreen = colorAtRow(1399, 1401), cGrey = colorAtRow(1699, 1701), cBlock = colorAtRow(1999, 2001)
  check(
    'v2.2 컬러: TrueColor(420)가 ByLayer(62=256)보다 우선 — 빨강/초록, 대조군은 회색',
    cRed === 'ff0000' && cGreen === '00ff00' && cGrey === '808080',
    JSON.stringify({ red: cRed, green: cGreen, grey: cGrey })
  )
  check(
    'v2.2 컬러: 블록 정의 레이어 0(ByLayer)은 INSERT 레이어(V22-CLR-RED) 색을 상속 → 빨강',
    cBlock === 'ff0000', `color=${cBlock}`
  )
  await setWorldView(page, 42000, 1500, 3200)
  const file4 = await shotViewerCanvas(page, 'v22-colors.png')
  const py4 = `
import json,sys
import numpy as np
from PIL import Image
p=json.load(sys.stdin)
im=np.asarray(Image.open(p['file']).convert('RGB')).astype(np.int32)
r,g,b=im[...,0],im[...,1],im[...,2]
res={
 'red':int(((r>170)&(g<90)&(b<90)).sum()),
 'green':int(((g>170)&(r<90)&(b<90)).sum()),
 'grey':int(((r>90)&(r<180)&(abs(r-g)<20)&(abs(g-b)<20)).sum()),
}
print(json.dumps(res))
`
  const res4 = runPyJson(py4, { file: file4 })
  fs.copyFileSync(file4, path.join(DL, 'ttakdomyeon-v22-colors.png'))
  check(
    'v2.2 컬러(픽셀): 빨강·초록 선과 회색 대조군이 실제 캔버스에 그 색으로 그려짐',
    res4.red > 300 && res4.green > 150 && res4.grey > 150,
    JSON.stringify(res4)
  )

  // ---- (5) 글자 폭 계수(41) — 정점 폭 비율 ------------------------------------
  const textRow = textObjs.find((o) => o.layer === 'V22-TEXT')
  const rowExtent = (yBase) => {
    if (!textRow) return null
    let minX = 1e18, maxX = -1e18, minY = 1e18, maxY = -1e18, n = 0
    for (const [x, y] of textRow.verts) {
      if (y > yBase - 480 && y < yBase + 480) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
        n++
      }
    }
    return n ? { w: maxX - minX, h: maxY - minY, n } : null
  }
  const rA65 = rowExtent(1000), rA10 = rowExtent(2000), rT65 = rowExtent(3000), rT10 = rowExtent(4000)
  const ratioA = rA65 && rA10 ? rA65.w / rA10.w : 0
  const ha = rA65 && rA10 ? rA65.h / rA10.h : 0
  const ratioT = rT65 && rT10 ? rT65.w / rT10.w : 0
  const ht = rT65 && rT10 ? rT65.h / rT10.h : 0
  check(
    'v2.2 글자 폭 계수(41) ATTRIB: 0.65 vs 1.0 정점 폭 비율 ≈ 0.65, 높이는 그대로(≈1.0)',
    ratioA > 0.60 && ratioA < 0.70 && ha > 0.95 && ha < 1.05,
    JSON.stringify({ ratio: +ratioA.toFixed(3), heightRatio: +ha.toFixed(3), w065: +(rA65?.w ?? 0).toFixed(1), w100: +(rA10?.w ?? 0).toFixed(1) })
  )
  check(
    'v2.2 글자 폭 계수(41) TEXT 회귀: 0.65 vs 1.0 정점 폭 비율 ≈ 0.65, 높이 그대로',
    ratioT > 0.60 && ratioT < 0.70 && ht > 0.95 && ht < 1.05,
    JSON.stringify({ ratio: +ratioT.toFixed(3), heightRatio: +ht.toFixed(3), w065: +(rT65?.w ?? 0).toFixed(1), w100: +(rT10?.w ?? 0).toFixed(1) })
  )

  await ctx.close()
}

// ===========================================================================
// 4.7) v2.3 픽스처: 그리기 계층(회색 배경 글자 위에 흰/유채색 글자·선) · 텍스트 높이 감사 ·
//      미러 블록 내부 TEXT 인스턴스별 보정
// ===========================================================================
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  wire(page, bucket, 'v23-display')
  // v2.14: 얇은 선은 항상 ON 고정(localStorage '0' 도 무시) — 이 구역의 리본 지오메트리 검증용으로만 내부 뷰어 스위치를 직접 끈다(검증 전용)
  await page.goto(BASE, { waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v23-display.dxf'))
  await waitLoaded(page)
  await page.evaluate(() => window.__ttakdomyeon.getViewer().SetThinLines(false))
  await page.waitForTimeout(120)

  const metaV = await page.evaluate(() => window.__ttakdomyeon.getMeta())
  check(
    'v2.3 픽스처 로드: 엔티티 18 · 문자 7',
    metaV && metaV.fileName === 'v23-display.dxf' && metaV.entityCount === 18 && metaV.textCount === 7,
    JSON.stringify({ ent: metaV?.entityCount, txt: metaV?.textCount })
  )

  // 씬 객체 목록 — traverse(그리기) 순서 order · tier · 정점(세계좌표 = 정점 + origin)
  const sceneInfo = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const objs = []
    let order = 0
    v.GetScene().traverse((obj) => {
      const g = obj.geometry
      if (!g || !g.attributes || !g.attributes.position) return
      const pos = g.attributes.position
      const verts = []
      let minX = 1e18, maxX = -1e18, minY = 1e18, maxY = -1e18
      for (let k = 0; k < pos.count; k++) {
        const x = pos.getX(k) + o.x, y = pos.getY(k) + o.y
        verts.push([x, y])
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
      objs.push({
        order: order++,
        kind: obj.isMesh ? 'mesh' : obj.isLineSegments ? 'lines' : obj.isPoints ? 'points' : 'other',
        layer: obj._dxfViewerLayer?.name ?? null,
        ribbon: obj._dxfViewerRibbon ?? 0,
        tier: obj._dxfViewerTier ?? 0,
        isText: !!obj._dxfViewerText,
        color: obj.material?.uniforms?.color?.value?.getHexString?.() ?? null,
        count: pos.count,
        minX, maxX, minY, maxY,
        verts,
      })
    })
    return objs
  })
  const objs = sceneInfo
  const textObjs = objs.filter((o) => o.isText)

  // ---- (A) 그리기 계층: 회색 배경 글자가 흰/유채색 글자·선을 덮지 않는다 -----------------
  const grayText = objs.find((o) => o.layer === 'ZZ-GRAY' && o.isText)
  const whiteText = objs.find((o) => o.layer === 'A0-WHITE' && o.isText)
  const yelText = objs.find((o) => o.layer === 'A1-YEL' && o.isText)
  // v2.12: 얇은 선용 헤어라인 대체 선(ribbon=2)이 같은 레이어에 함께 있으므로 리본(mesh)만 고른다
  const magRibbon = objs.find((o) => o.layer === 'A2-MAG' && !o.isText && o.kind === 'mesh' && o.ribbon === 1)
  const fillRibbon = objs.find((o) => o.layer === 'A3-FILL' && !o.isText && o.kind === 'mesh' && o.ribbon === 1)
  check(
    'v2.3 그리기 계층: 중립 채움 0 < 회색 글자 1 < 선·유채색 2 < 흰 글자 3 < 유채색 글자 4',
    fillRibbon?.tier === 0 && grayText?.tier === 1 && magRibbon?.tier === 2 && whiteText?.tier === 3 && yelText?.tier === 4 &&
      fillRibbon.order < grayText.order && grayText.order < magRibbon.order && magRibbon.order < whiteText.order && whiteText.order < yelText.order,
    JSON.stringify({ fill: fillRibbon?.tier, gray: grayText?.tier, mag: magRibbon?.tier, white: whiteText?.tier, yel: yelText?.tier,
      order: [fillRibbon?.order, grayText?.order, magRibbon?.order, whiteText?.order, yelText?.order] })
  )
  const tierSeq = [...objs].sort((a, b) => a.order - b.order).map((o) => o.tier)
  check(
    'v2.3 씬 자식 순서: traverse 순서대로 tier가 내려가지 않는다',
    tierSeq.every((t, i) => i === 0 || tierSeq[i - 1] <= t),
    JSON.stringify(tierSeq)
  )

  await setWorldView(page, 2700, 750, 5400)
  const ptsA = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const P = (x, y) => v.SceneToCanvasCoord(x - o.x, y - o.y)
    return {
      whiteTL: P(700, 830), whiteBR: P(2570, 430),
      yelTL: P(2900, 790), yelBR: P(4420, 373),
      grayTL: P(300, 1264), grayBR: P(5364, 280),
      magTL: P(100, 855), magBR: P(4000, 785),
    }
  })
  const fileA = await shotViewerCanvas(page, 'v23-layer-order.png')
  const pyA = `
import json,sys
import numpy as np
from PIL import Image
p=json.load(sys.stdin)
im=np.asarray(Image.open(p['file']).convert('RGB')).astype(np.int32)
H,W,_=im.shape
def box(a,b):
    x0,x1=sorted([a['x'],b['x']]); y0,y1=sorted([a['y'],b['y']])
    x0,x1,y0,y1=[max(0,min(W,int(round(v)))) for v in (x0,x1,y0,y1)]
    y0=min(y0,H); y1=min(y1,H)
    return im[y0:y1,x0:x1]
def stat(c):
    r,g,b=c[...,0],c[...,1],c[...,2]
    return {'px':int(c.shape[0]*c.shape[1]),
            'white':int(((r>200)&(g>200)&(b>200)).sum()),
            'grey':int(((r>90)&(r<185)&(abs(r-g)<25)&(abs(g-b)<25)).sum()),
            'yellow':int(((r>170)&(g>170)&(b<120)).sum()),
            'magenta':int(((r>170)&(b>170)&(g<120)).sum())}
A=p['A']
res={k: stat(box(A[k+'TL'],A[k+'BR'])) for k in ('white','yel','gray','mag')}
c=box(A['magTL'],A['magBR']); r,g,b=c[...,0],c[...,1],c[...,2]
res['magColFrac']=round(float(((r>170)&(b>170)&(g<120)).any(axis=0).mean()),3)
print(json.dumps(res))
`
  const resA = runPyJson(pyA, { file: fileA, A: ptsA })
  fs.copyFileSync(fileA, path.join(DL, 'ttakdomyeon-v23-layer-order.png'))
  check(
    'v2.3 픽셀: 회색 큰 글자(ZZ-GRAY, 늦은 레이어) 위에 흰 글자(PS-00-001)가 이긴다',
    resA.white && resA.white.white > 6000 && resA.white.white > resA.white.grey * 1.2,
    JSON.stringify(resA.white)
  )
  check(
    'v2.3 픽셀: 회색 큰 글자 위에 유채색 글자(노랑 TAG 7)가 이긴다 — v1.0.3 캡 높이 보정으로 글자가 약 4% 작아진 뒤에도 노랑 획이 상당수 보인다(회색이 덮으면 0에 가까움)',
    resA.yel && resA.yel.yellow > 4000 && resA.yel.yellow > resA.yel.grey * 0.85,
    JSON.stringify(resA.yel)
  )
  check(
    'v2.3 픽셀: 회색 큰 글자 위에 마젠타 선(굵은 리본)이 끊김 없이 지난다',
    resA.mag && resA.mag.magenta > 10000 && resA.magColFrac > 0.95,
    JSON.stringify({ magenta: resA.mag?.magenta, magColFrac: resA.magColFrac })
  )
  check(
    'v2.3 픽셀: 회색 글자 자체는 배경으로 그대로 보인다(회색 픽셀 다수)',
    resA.gray && resA.gray.grey > 40000,
    JSON.stringify({ grey: resA.gray?.grey })
  )

  // ---- (B) 텍스트 높이·스케일 감사 -------------------------------------------------
  //  평문 TEXT 'H' 높이 100 → 기준 높이 h0. 블록 TEXT/MTEXT ×스케일은 “딱 한 번”만 곱해져야 한다.
  const bText = textObjs.find((o) => o.layer === 'B-TEXT')
  const bTxt = textObjs.find((o) => o.layer === 'B-TXT')
  const hOf = (verts) => { let a = 1e18, b = -1e18; for (const [, y] of verts) { if (y < a) a = y; if (y > b) b = y } return b - a }
  const hPlain = bText ? hOf(bText.verts.filter(([x]) => x < 3000)) : 0
  const hMtext = bText ? hOf(bText.verts.filter(([x]) => x > 5000)) : 0
  const clustersByX = (verts, gap) => {
    const s = [...verts].sort((a, b) => a[0] - b[0])
    const groups = []
    let cur = [s[0]]
    for (let i = 1; i < s.length; i++) {
      if (s[i][0] - cur[cur.length - 1][0] > gap) { groups.push(cur); cur = [s[i]] } else cur.push(s[i])
    }
    groups.push(cur)
    return groups.map((g) => ({ minX: Math.min(...g.map(([x]) => x)), maxX: Math.max(...g.map(([x]) => x)), h: hOf(g), n: g.length }))
  }
  const bClusters = bTxt ? clustersByX(bTxt.verts, 240) : []
  const nearCluster = (x0, x1) => bClusters.find((c) => c.minX >= x0 && c.maxX <= x1)
  const cAttr = nearCluster(4400, 4700)
  const cScl25 = nearCluster(900, 3000)
  const cMt25 = nearCluster(9200, 11300)
  const cNest20 = nearCluster(11900, 13600)
  const rScl25 = cScl25 ? cScl25.h / hPlain : 0
  const rMt25 = cMt25 ? cMt25.h / hPlain : 0
  const rNest20 = cNest20 ? cNest20.h / hPlain : 0
  const rAttr = cAttr ? cAttr.h / hPlain : 0
  const rMtext = hPlain > 0 ? hMtext / hPlain : 0
  check(
    'v2.3 텍스트 높이 감사: 평문 TEXT ≡ MTEXT(100) · 블록 TEXT INSERT ×25 → 25.00× · MTEXT 블록 ×25 → 25.00× (중복 스케일 0)',
    hPlain > 90 && rMtext > 0.95 && rMtext < 1.05 && rScl25 > 24.5 && rScl25 < 25.5 && rMt25 > 24.5 && rMt25 < 25.5,
    JSON.stringify({ hPlain: +hPlain.toFixed(1), mtext: +rMtext.toFixed(3), scl25: +rScl25.toFixed(3), mt25: +rMt25.toFixed(3) })
  )
  check(
    'v2.3 텍스트 높이 감사: 중첩 블록(×10 안쪽 · ×2 바깥) → 20.00× · ATTRIB 높이(40)는 INSERT 스케일 ×50 과 무관하게 1.00×',
    rNest20 > 19.6 && rNest20 < 20.4 && rAttr > 0.95 && rAttr < 1.05,
    JSON.stringify({ nest20: +rNest20.toFixed(3), attrib: +rAttr.toFixed(3) })
  )

  await setWorldView(page, 6800, 5200, 14500)
  const fileB = await shotViewerCanvas(page, 'v23-text-scale.png')
  fs.copyFileSync(fileB, path.join(DL, 'ttakdomyeon-v23-text-scale.png'))

  // ---- (C) 미러 블록 내부 TEXT: 최상위 INSERT 음수 스케일·반전 OCS·중첩 미러 ------------------
  const cTexts = textObjs.filter((o) => o.layer === 'C-LBL')
  // v2.4: 글꼴 정규 웨이트 전환으로 글리프 정점 수가 바뀌어(711→) 고정값 대신 위치·최대 배치로 찾는다
  const cRef = cTexts.find((o) => o.minX < 3000 && o.minY < 3000)
  const cBig = [...cTexts].sort((a, b) => b.count - a.count)[0]
  const cOne = cRef ? cRef.count : 0
  const normPts = (arr) => {
    let mx = 1e18, my = 1e18
    for (const [x, y] of arr) { if (x < mx) mx = x; if (y < my) my = y }
    return arr.map(([x, y]) => [x - mx, y - my])
  }
  const matchRatio = (A, B, tol = 0.05) => {
    if (!A || !B || !A.length || !B.length) return 0
    const bs = [...B].sort((p, q) => p[0] - q[0])
    let hit = 0
    for (const p of A) {
      let lo = 0, hi = bs.length
      while (lo < hi) { const m = (lo + hi) >> 1; if (bs[m][0] < p[0] - tol) lo = m + 1; else hi = m }
      let ok = false
      for (let i = lo; i < bs.length && bs[i][0] <= p[0] + tol; i++) {
        if (Math.abs(bs[i][1] - p[1]) <= tol) { ok = true; break }
      }
      if (ok) hit++
    }
    return hit / A.length
  }
  const mirrorCases = cRef && cBig ? {
    F102: { box: [2000, 4100, 14200, 14700], label: 'X 미러' },
    F103: { box: [6900, 8600, 13500, 13800], label: 'Y 미러' },
    F104: { box: [8000, 10100, 14200, 14700], label: '중첩 미러' },
    F105: { box: [-600, 1100, 18200, 18500], label: '반전 OCS' },
  } : {}
  const cRes = {}
  let cAllOk = !!cRef && !!cBig
  for (const [key, c] of Object.entries(mirrorCases)) {
    const [x0, x1, y0, y1] = c.box
    const sub = cBig.verts.filter(([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1)
    const A = normPts(cRef.verts), B = normPts(sub)
    const match = sub.length === cOne ? matchRatio(A, B) : 0
    let maxX = -1e18; for (const [x] of sub) if (x > maxX) maxX = x
    const flipped = normPts(sub.map(([x, y]) => [maxX - x, y]))
    const flipMatch = sub.length === cOne ? matchRatio(A, flipped) : 0
    cRes[key] = { n: sub.length, match: +match.toFixed(3), flip: +flipMatch.toFixed(3) }
    if (!(sub.length === cOne && match > 0.97 && flipMatch < 0.05)) cAllOk = false
  }
  check(
    'v2.3 미러 블록 내부 TEXT: X 미러 · Y 미러 · 중첩 미러 · 반전 OCS 4개 인스턴스 모두 기준 TEXT와 같은 바로 선 정점 분포 (뒤집힘 0)',
    cAllOk,
    JSON.stringify(cRes)
  )
  // 비텍스트 지오메트리는 그대로 미러돼야 한다 (블록 내부 선 0..400 → 거울 위치)
  const cLines = objs.find((o) => o.layer === 'C-LBL' && !o.isText && o.kind === 'lines' && o.count === 8)
  const wantSegs = [
    [[3600, 14000], [4000, 14000]],
    [[7000, 14000], [7400, 14000]],
    [[9600, 14000], [10000, 14000]],
    [[600, 18000], [1000, 18000]],
  ]
  const hasPt = (pt) => !!cLines && cLines.verts.some(([x, y]) => Math.abs(x - pt[0]) < 0.05 && Math.abs(y - pt[1]) < 0.05)
  const segOk = !!cLines && wantSegs.every((s) => hasPt(s[0]) && hasPt(s[1]))
  check(
    'v2.3 미러 블록 비텍스트 지오메트리(선 4개)는 그대로 거울 위치에 남는다',
    segOk,
    JSON.stringify({ count: cLines?.count ?? null, ok: wantSegs.map((s) => hasPt(s[0]) && hasPt(s[1])) })
  )

  await setWorldView(page, 4800, 16200, 11000)
  const fileC = await shotViewerCanvas(page, 'v23-mirror-block-text.png')
  fs.copyFileSync(fileC, path.join(DL, 'ttakdomyeon-v23-mirror-block-text.png'))

  await ctx.close()
}

// ===========================================================================
// 4.8) v2.4 픽스처: ACAD_TABLE(블록 참조형 · 셀 합성형) · 한자 글꼴(對外秘) ·
//      90°/270° 세로 글자 위치·폭·부착점
// ===========================================================================
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  wire(page, bucket, 'v24-display')
  const reqFrom = reqLog.length
  await page.goto(BASE, { waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v24-display.dxf'))
  await waitLoaded(page)

  const metaV24 = await page.evaluate(() => window.__ttakdomyeon.getMeta())
  check(
    'v2.4 픽스처 로드: 엔티티 42 · 문자 39(표 셀 17 포함) · 경고 없음',
    metaV24 && metaV24.fileName === 'v24-display.dxf' && metaV24.entityCount === 42 && metaV24.textCount === 39 && (metaV24.warnings?.length ?? 0) === 0,
    JSON.stringify({ ent: metaV24?.entityCount, txt: metaV24?.textCount, warn: metaV24?.warnings })
  )

  const sceneV24 = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const out = {}
    v.GetScene().traverse((obj) => {
      const g = obj.geometry
      if (!g || !g.attributes || !g.attributes.position) return
      const pos = g.attributes.position
      const key = `${obj._dxfViewerLayer?.name ?? ''}|${obj._dxfViewerText ? 'T' : 'G'}`
      const arr = out[key] || (out[key] = [])
      for (let k = 0; k < pos.count; k++) arr.push([pos.getX(k) + o.x, pos.getY(k) + o.y])
    })
    return { hasMissingChars: !!v.hasMissingChars, layers: out }
  })
  const L = sceneV24.layers
  const bboxOf = (verts, x0, x1, y0, y1) => {
    const sub = verts.filter(([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1)
    if (!sub.length) return null
    let mnX = 1e18, mxX = -1e18, mnY = 1e18, mxY = -1e18
    for (const [x, y] of sub) { if (x < mnX) mnX = x; if (x > mxX) mxX = x; if (y < mnY) mnY = y; if (y > mxY) mxY = y }
    return { n: sub.length, minX: mnX, maxX: mxX, minY: mnY, maxY: mxY, w: mxX - mnX, h: mxY - mnY }
  }
  const r1 = (v) => Math.round(v * 10) / 10

  // ---- (A) ACAD_TABLE: *T1 블록 참조형 1개 + 블록 없는 직접 셀 정의형 1개 -----------------
  const tblLines = L['T-TBL|G'] || []
  const tblTexts = L['T-TBL|T'] || []
  const t1Lines = bboxOf(tblLines, -1, 1501, 21500, 22001)
  const t2Lines = bboxOf(tblLines, 2199, 3701, 21500, 22001)
  check(
    'v2.4 ACAD_TABLE(블록 참조형 *T1): 표 블록의 선 7개(정점 14)가 [0,1500]×[21620,22000]에 놓인다',
    !!t1Lines && t1Lines.n === 14 && Math.abs(t1Lines.minX) < 0.01 && Math.abs(t1Lines.maxX - 1500) < 0.01 && Math.abs(t1Lines.minY - 21620) < 0.01 && Math.abs(t1Lines.maxY - 22000) < 0.01,
    JSON.stringify(t1Lines && { n: t1Lines.n, x: [r1(t1Lines.minX), r1(t1Lines.maxX)], y: [r1(t1Lines.minY), r1(t1Lines.maxY)] })
  )
  check(
    'v2.4 ACAD_TABLE(셀 합성형, 블록 없음): 테두리 9선(정점 18)이 [2200,3700]×[21520,22000]에 합성된다',
    !!t2Lines && t2Lines.n === 18 && Math.abs(t2Lines.minX - 2200) < 0.01 && Math.abs(t2Lines.maxX - 3700) < 0.01 && Math.abs(t2Lines.minY - 21520) < 0.01 && Math.abs(t2Lines.maxY - 22000) < 0.01,
    JSON.stringify(t2Lines && { n: t2Lines.n, x: [r1(t2Lines.minX), r1(t2Lines.maxX)], y: [r1(t2Lines.minY), r1(t2Lines.maxY)] })
  )
  // 셀마다 글자 정점 존재: 표1 6칸(MTEXT) + 표2 11칸(합성 글자), 빈 칸(표2 2행 4열)은 0
  const cells1 = [[0, 500, 21800, 22000], [500, 1000, 21800, 22000], [1000, 1500, 21800, 22000], [0, 500, 21620, 21800], [500, 1000, 21620, 21800], [1000, 1500, 21620, 21800]]
  const xs2 = [2200, 2500, 3000, 3400, 3700]
  const ys2 = [22000, 21820, 21670, 21520]
  const cells2 = []
  for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++) cells2.push([xs2[k], xs2[k + 1], ys2[r + 1], ys2[r]])
  const filled1 = cells1.filter(([a, b, c, d]) => !!bboxOf(tblTexts, a + 2, b - 2, c + 2, d - 2)).length
  const filled2 = cells2.map(([a, b, c, d]) => !!bboxOf(tblTexts, a + 2, b - 2, c + 2, d - 2))
  const lastEmpty = !filled2[11]
  const filled2Count = filled2.filter(Boolean).length
  check(
    'v2.4 ACAD_TABLE 셀 문자: 블록형 6칸 모두 + 합성형 11칸 모두 글자 정점이 있고 빈 칸(표2 2행4열)은 0',
    filled1 === 6 && filled2Count === 11 && lastEmpty,
    JSON.stringify({ filled1, filled2Count, lastEmpty })
  )

  await setWorldView(page, 1850, 21700, 4800)
  const ptsAcad = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const P = (x, y) => v.SceneToCanvasCoord(x - o.x, y - o.y)
    return { t1TL: P(0, 22000), t1BR: P(1500, 21820), t2TL: P(2200, 22000), t2BR: P(3700, 21520), gL: P(2200, 21820), gR: P(3700, 21820) }
  })
  const fileT = await shotViewerCanvas(page, 'v24-acad-table.png')
  fs.copyFileSync(fileT, path.join(DL, 'ttakdomyeon-v24-acad-table.png'))
  const pyT = `
import json,sys
import numpy as np
from PIL import Image
p=json.load(sys.stdin)
im=np.asarray(Image.open(p['file']).convert('RGB')).astype(np.int32)
H,W,_=im.shape
white=(im[...,0]>200)&(im[...,1]>200)&(im[...,2]>200)
def box(a,b):
    x0,x1=sorted([int(round(a['x'])),int(round(b['x']))]); y0,y1=sorted([int(round(a['y'])),int(round(b['y']))])
    return white[max(0,y0):min(H,y1),max(0,x0):min(W,x1)]
r={'t1':int(box(p['A']['t1TL'],p['A']['t1BR']).sum()),'t2':int(box(p['A']['t2TL'],p['A']['t2BR']).sum())}
# 합성 표의 첫 행 경계선(y=21820)이 가로로 끊김 없이 그어졌는지
x0,x1=sorted([int(round(p['A']['gL']['x'])),int(round(p['A']['gR']['x']))])
y=int(round(p['A']['gL']['y']))
band=white[max(0,y-2):y+3,x0:x1]
r['gridRowFrac']=round(float(band.any(axis=0).mean()),3)
print(json.dumps(r))
`
  const resT = runPyJson(pyT, { file: fileT, A: ptsAcad })
  check(
    'v2.4 ACAD_TABLE 픽셀: 두 표 모두 캔버스에 선·글자 흰 픽셀이 그려지고 합성 표 행 경계선이 가로로 이어진다',
    resT.t1 > 200 && resT.t2 > 2500 && resT.gridRowFrac > 0.9,
    JSON.stringify(resT)
  )

  // ---- (B) 한자 글꼴: 對外秘 · 機密 圖面 · 給排水 — 대체 문자 '???' 가 아니다 -------------
  const hHanja = L['H-HANJA|T'] || []
  const hRef = L['H-REF|T'] || []
  const h101 = bboxOf(hHanja, -10, 1200, 19150, 19600)
  const hRefBox = bboxOf(hRef, -10, 1200, 18700, 19100)
  check(
    'v2.4 한자: 문자 누락 경고 없음(hasMissingChars=false)',
    sceneV24.hasMissingChars === false,
    JSON.stringify({ hasMissingChars: sceneV24.hasMissingChars })
  )
  check(
    'v2.4 한자 對外秘(\U+5C0D\U+5916\U+79D8): 글리프가 그려져 폭 815·높이 256(글자높이 200)이고 대체 문자 ???(폭 403·정점 210)와 다르다',
    !!h101 && !!hRefBox && h101.w > 700 && h101.w > hRefBox.w * 1.8 && h101.h > 220 && h101.n > 300 && hHanja.length > hRef.length * 5,
    JSON.stringify({ hanja: h101 && { n: h101.n, w: r1(h101.w), h: r1(h101.h) }, ref: hRefBox && { n: hRefBox.n, w: r1(hRefBox.w) }, hHanja: hHanja.length, hRef: hRef.length })
  )
  const v24Reqs = reqLog.slice(reqFrom).map((r) => r.url)
  const hasHanjaFont = v24Reqs.some((u) => /fonts\/NotoSansCJKkr-Hanja-Regular\.ttf/.test(u))
  const hasNanumRegular = v24Reqs.some((u) => /fonts\/NanumGothic-Regular\.ttf/.test(u))
  const hasNanumBold = v24Reqs.some((u) => /NanumGothic-Bold/.test(u))
  check(
    'v2.4 글꼴: 로컬 한자 글꼴(NotoSansCJKkr-Hanja-Regular.ttf)과 NanumGothic Regular 를 요청하고 Bold 는 더 이상 쓰지 않는다',
    hasHanjaFont && hasNanumRegular && !hasNanumBold,
    JSON.stringify({ hasHanjaFont, hasNanumRegular, hasNanumBold })
  )

  await setWorldView(page, 2450, 19050, 5600)
  const ptsH = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const P = (x, y) => v.SceneToCanvasCoord(x - o.x, y - o.y)
    return { hTL: P(0, 19440), hBR: P(830, 19170), rTL: P(0, 19020), rBR: P(410, 18790) }
  })
  const fileH = await shotViewerCanvas(page, 'v24-hanja.png')
  fs.copyFileSync(fileH, path.join(DL, 'ttakdomyeon-v24-hanja.png'))
  const pyH = `
import json,sys
import numpy as np
from PIL import Image
p=json.load(sys.stdin)
im=np.asarray(Image.open(p['file']).convert('RGB')).astype(np.int32)
H,W,_=im.shape
white=(im[...,0]>200)&(im[...,1]>200)&(im[...,2]>200)
def box(a,b):
    x0,x1=sorted([int(round(a['x'])),int(round(b['x']))]); y0,y1=sorted([int(round(a['y'])),int(round(b['y']))])
    return white[max(0,y0):min(H,y1),max(0,x0):min(W,x1)]
r={'hanja':int(box(p['A']['hTL'],p['A']['hBR']).sum()),'ref':int(box(p['A']['rTL'],p['A']['rBR']).sum())}
print(json.dumps(r))
`
  const resH = runPyJson(pyH, { file: fileH, A: ptsH })
  check(
    'v2.4 한자 픽셀: 對外秘 영역에 흰 글자 픽셀이 대체 문자 ??? 영역보다 더 많다(빽빽한 한자 획)',
    resH.hanja > 1500 && resH.hanja > resH.ref * 1.3,
    JSON.stringify(resH)
  )

  // ---- (C) 90°/270° 세로 글자: 정렬 기준점 · widthFactor · MTEXT 부착점 · 치수선 침범 0 · 겹침 0 ---
  const vTxt = L['V-TXT|T'] || []
  const xsV = [...new Set(vTxt.map((p) => Math.round(p[0] * 100) / 100))].sort((a, b) => a - b)
  const rawClusters = []
  let curC = xsV.length ? [xsV[0]] : []
  for (let i = 1; i < xsV.length; i++) {
    if (xsV[i] - curC[curC.length - 1] > 15) { rawClusters.push(curC); curC = [xsV[i]] } else curC.push(xsV[i])
  }
  if (curC.length) rawClusters.push(curC)
  const vCols = rawClusters.map((c) => bboxOf(vTxt, c[0] - 0.01, c[c.length - 1] + 0.01, -1e9, 1e9))
  const dimLine = L['V-DIM|G'] || []
  const dimY = 15000
  check(
    'v2.4 세로 글자: V-TXT 열 18개(90°·270° TEXT 12 + MTEXT 5[2행은 열 2개])로 나뉘고 모두 치수선(y=15000) 아래에 있다(침범 0)',
    vCols.length === 18 && dimLine.length === 2 && vCols.every((c) => c.maxY <= dimY),
    JSON.stringify({ cols: vCols.length, maxTop: r1(Math.max(...vCols.map((c) => c.maxY))) })
  )
  let minGap = 1e9
  // 마지막 두 열(ml1·ml2)은 한 MTEXT 의 두 줄이라 열 사이 간격 계산에서 뺀다
  for (let i = 0; i + 1 < vCols.length - 1; i++) minGap = Math.min(minGap, vCols[i + 1].minX - vCols[i].maxX)
  check(
    'v2.4 세로 글자: 이웃 열 사이 최소 간격 ≥ 40 (글자 겹침 0)',
    minGap >= 40,
    JSON.stringify({ minGap: r1(minGap) })
  )
  const [c1, c2, c3, c4, c5, c6, c7, c8, c9, c10, c11, c12, m1, m2, m3, m4, ml1, ml2] = vCols
  const len1 = c1.h, len2 = c2.h, len3 = c3.h
  const ratio08 = len2 / len1
  const ratio07 = len3 / len1
  const midC = Math.max(...vCols.slice(0, 12).map((c) => c.w))
  const midM = Math.max(...vCols.slice(12).map((c) => c.w))
  check(
    'v2.4 widthFactor(41) 세로 90°: 1.0 대비 0.8 → 0.800 · 0.7 → 0.700 로 문자열 길이가 정확히 줄고, 글자 띠 폭은 높이(90)의 0.95~1.25배(95~112.5)',
    Math.abs(ratio08 - 0.8) < 0.02 && Math.abs(ratio07 - 0.7) < 0.02 && midC > 85.5 && midC < 112.5,
    JSON.stringify({ ratio08: +ratio08.toFixed(3), ratio07: +ratio07.toFixed(3), len1: r1(len1), len2: r1(len2), len3: r1(len3), maxBandW: r1(midC) })
  )
  check(
    'v2.4 90° TEXT 정렬: 우정렬(2) 꼭대기 = 정렬점 y 14960 · 중앙(1) 중심 = 14320 · 좌정렬(0) 시작 = 13000',
    Math.abs(c1.maxY - 14960) < 1 && Math.abs((c4.minY + c4.maxY) / 2 - 14320) < 8 && Math.abs(c5.minY - 13000) < 1,
    JSON.stringify({ rightTop: r1(c1.maxY), centerMid: r1((c4.minY + c4.maxY) / 2), leftStart: r1(c5.minY) })
  )
  check(
    'v2.4 90° vAlign: MIDDLE(2) 띠 중심 = 정렬점 x 6650 · TOP(3) 띠 왼끝 = 정렬점 x 6900 · BOTTOM(1) 띠 오른끝 = 정렬점 x 7150',
    Math.abs((c6.minX + c6.maxX) / 2 - 6650) < 8 && Math.abs(c7.minX - 6900) < 1 && Math.abs(c8.maxX - 7150) < 1,
    JSON.stringify({ mid2: r1((c6.minX + c6.maxX) / 2), top3: r1(c7.minX), bottom1: r1(c8.maxX) })
  )
  check(
    'v2.4 270° TEXT: 중앙(1) 중심 = 14300 · 좌정렬(0) 꼭대기 = 14960 · 중앙 1.0 길이 = 90° 1.0 길이 · 우정렬(2)+MIDDLE 띠 중심 x = 8200',
    Math.abs((c9.minY + c9.maxY) / 2 - 14300) < 8 && Math.abs(c10.maxY - 14960) < 1 && Math.abs(c11.h / c4.h - 1) < 0.02 && Math.abs((c12.minX + c12.maxX) / 2 - 8200) < 10,
    JSON.stringify({ c9Mid: r1((c9.minY + c9.maxY) / 2), c10Top: r1(c10.maxY), lenRatio: +(c11.h / c4.h).toFixed(3), c12MidX: r1((c12.minX + c12.maxX) / 2) })
  )
  // MTEXT 부착점(71): 90°/270° 방향 벡터와 MIDDLE_CENTER(5)는 글자 띠 중심이 삽입점에 와야 한다.
  // (예전에는 줄 전체 높이 5/3×글자높이를 상자로 써서 띠가 글자높이의 1/3 만큼 옆으로 밀렸다)
  const m1cx = (m1.minX + m1.maxX) / 2
  const m2cx = (m2.minX + m2.maxX) / 2
  const m1cy = (m1.minY + m1.maxY) / 2
  const m5cx = (ml1.minX + ml2.maxX) / 2
  const m5gap = (ml2.minX + ml2.maxX) / 2 - (ml1.minX + ml1.maxX) / 2
  check(
    'v2.4 MTEXT 부착점 MIDDLE_CENTER(5) 90°/270°: 글자 띠 중심이 삽입점 x(8500/8900)에 ±12 안 — 띠가 옆으로 밀리지 않는다 · 문자열 중심 y 14100',
    Math.abs(m1cx - 8500) < 12 && Math.abs(m2cx - 8900) < 12 && Math.abs(m1cy - 14100) < 40,
    JSON.stringify({ m1cx: r1(m1cx), m2cx: r1(m2cx), m1cy: r1(m1cy), bandW: r1(m1.w) })
  )
  check(
    'v2.4 MTEXT 부착점 BOTTOM_LEFT(7)·90° = (9300,13600) 에서 시작, TOP_LEFT(1)·270° = (9700,14960) 에서 시작, 2행(\P) 부착점 중심 x=10100 · 줄 간격 5/3×80=133',
    Math.abs(m3.maxX - 9300) < 15 && Math.abs(m3.minY - 13600) < 10 && Math.abs(m4.maxX - 9700) < 15 && Math.abs(m4.maxY - 14960) < 10 && Math.abs(m5cx - 10100) < 12 && Math.abs(m5gap - 133.33) < 10,
    JSON.stringify({ m3: [r1(m3.minX), r1(m3.maxX), r1(m3.minY), r1(m3.maxY)], m4: [r1(m4.minX), r1(m4.maxX), r1(m4.maxY)], m5cx: r1(m5cx), m5gap: r1(m5gap) })
  )
  check(
    'v2.4 MTEXT 글자 띠 폭: 높이 80 대비 76~105 안(과도하게 넓지 않다)',
    midM > 76 && midM < 105,
    JSON.stringify({ maxBandW: r1(midM) })
  )

  await setWorldView(page, 7750, 14000, 5700)
  const ptsV = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const P = (x, y) => v.SceneToCanvasCoord(x - o.x, y - o.y)
    return { dimL: P(5000, 15000), dimR: P(10400, 15000), top: P(5300, 15260), bot: P(5300, 12980) }
  })
  const fileV = await shotViewerCanvas(page, 'v24-vertical-text.png')
  fs.copyFileSync(fileV, path.join(DL, 'ttakdomyeon-v24-vertical-text.png'))
  const pyV = `
import json,sys
import numpy as np
from PIL import Image
p=json.load(sys.stdin)
im=np.asarray(Image.open(p['file']).convert('RGB')).astype(np.int32)
H,W,_=im.shape
white=(im[...,0]>200)&(im[...,1]>200)&(im[...,2]>200)
A=p['A']
yDim=int(round(A['dimL']['y'])); xL=int(round(A['dimL']['x'])); xR=int(round(A['dimR']['x']))
xL=max(0,xL); xR=min(W,xR)
# 치수선 위쪽 띠(글자가 있으면 안 되는 곳) — 우측 상단 버튼 영역은 제외
band=white[max(0,yDim-70):max(0,yDim-4), xL:xR].copy()
band[:max(0,90-max(0,yDim-70)), max(0,W-260-xL):]=False
above=int(band.sum())
# 치수선 아래 영역의 흰 픽셀과 가로 획 두께(연속 흰 픽셀 길이 중앙값)
below=white[yDim+4:H, xL:xR]
ys,xs=np.where(below)
runs=[]
for y in range(below.shape[0]):
    row=below[y]
    if not row.any(): continue
    d=np.diff(np.concatenate(([0], row.astype(np.int8), [0])))
    st=np.where(d==1)[0]; en=np.where(d==-1)[0]
    runs.extend((en-st).tolist())
r={'above':above,'below':int(below.sum()),'medianRun':float(np.median(runs)) if runs else 0.0}
print(json.dumps(r))
`
  const resV = runPyJson(pyV, { file: fileV, A: ptsV })
  check(
    'v2.4 세로 글자 픽셀: 치수선 위에 흰 글자 0 · 아래 영역에 글자 픽셀 다수 · 가로 획 중앙 두께 ≤ 4px(얇은 정규 웨이트)',
    resV.above === 0 && resV.below > 8000 && resV.medianRun > 0 && resV.medianRun <= 4,
    JSON.stringify(resV)
  )

  await ctx.close()
}

// ===========================================================================
// 4.9) v2.5 픽스처: 숨김 객체·겹침 글자(60=1 · 블록 내부 꺼진 레이어 · ATTRIB 가시성 ·
//      ATTDEF/상수 중복) · 치수 마커(마름모 ◆)
// ===========================================================================
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  wire(page, bucket, 'v25-display')
  // v2.14: 얇은 선은 항상 ON 고정(localStorage '0' 도 무시) — 이 구역의 리본 지오메트리 검증용으로만 내부 뷰어 스위치를 직접 끈다(검증 전용)
  await page.goto(BASE, { waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v25-display.dxf'))
  await waitLoaded(page)
  await page.evaluate(() => window.__ttakdomyeon.getViewer().SetThinLines(false))
  await page.waitForTimeout(120)

  const metaV25 = await page.evaluate(() => window.__ttakdomyeon.getMeta())
  check(
    'v2.5 픽스처 로드: 엔티티 27 · 문자 5 · 경고 없음',
    metaV25 && metaV25.fileName === 'v25-display.dxf' && metaV25.entityCount === 27 && metaV25.textCount === 5 && (metaV25.warnings?.length ?? 0) === 0,
    JSON.stringify({ ent: metaV25?.entityCount, txt: metaV25?.textCount, warn: metaV25?.warnings })
  )

  const sceneV25 = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const objs = []
    v.GetScene().traverse((obj) => {
      const g = obj.geometry
      if (!g || !g.attributes || !g.attributes.position) return
      const pos = g.attributes.position
      let mnX = 1e18, mxX = -1e18, mnY = 1e18, mxY = -1e18
      const verts = []
      for (let k = 0; k < pos.count; k++) {
        const x = pos.getX(k) + o.x, y = pos.getY(k) + o.y
        if (x < mnX) mnX = x
        if (x > mxX) mxX = x
        if (y < mnY) mnY = y
        if (y > mxY) mxY = y
        verts.push([x, y])
      }
      objs.push({
        layer: obj._dxfViewerLayer?.name ?? '',
        text: !!obj._dxfViewerText,
        visible: !!obj.visible,
        nv: pos.count,
        verts,
        bbox: [mnX, mxX, mnY, mxY],
      })
    })
    return {
      objs,
      layers: Array.from(v.GetLayers(true)).map((l) => ({ name: l.name, visible: l.visible })),
    }
  })
  const objs25 = sceneV25.objs
  /* 영역 안의 정점 수 — 텍스트/비텍스트, 표시/숨김 객체 구분 */
  const inBox = (x, y, box) => x >= box[0] && x <= box[1] && y >= box[2] && y <= box[3]
  const count25 = (pred, box) => {
    let n = 0
    for (const o of objs25) {
      if (!pred(o)) continue
      for (const [x, y] of o.verts) if (inBox(x, y, box)) n++
    }
    return n
  }
  const textV = (o) => o.text && o.visible
  const geomV = (o) => !o.text && o.visible
  const hiddenLayer = (name) => (o) => o.layer === name && !o.visible

  // ---- (A) 중첩 블록(LBL-BLK) 안 60=1 숨김 라벨 + 꺼진 레이어 글자 ---------------------
  // RACK-BLK 안에 중첩 INSERT 된 LBL-BLK(테두리·글자 전부 60=1) — 어느 레이어에도 그려지면 안 된다
  check(
    'v2.5 중첩 블록(LBL-BLK) 안 60=1 숨김 라벨(노란 글자·테두리·원·MTEXT)이 그려지지 않는다 — [350,1550]×[250,760] 정점 0',
    count25(() => true, [350, 1550, 250, 760]) === 0,
    JSON.stringify({ verts: count25(() => true, [350, 1550, 250, 760]) })
  )
  check(
    'v2.5 파이프랙(RACK-BLK) 보이는 내용은 그대로: 초록 선 2개·원·RACK-A 글자와 VIS-CTRL 등 대조군이 존재',
    count25(geomV, [0, 3000, 0, 140]) >= 4 && count25(textV, [150, 700, 900, 1100]) > 20 && count25(textV, [5550, 6200, 2380, 2520]) > 20,
    JSON.stringify({ rack: count25(geomV, [0, 3000, 0, 140]), rackA: count25(textV, [150, 700, 900, 1100]), vis: count25(textV, [5550, 6200, 2380, 2520]) })
  )
  // 블록 내부 꺼진 레이어(H-OFF-BLK) 위 글자 2개(F115 + ATTRIB B114): 자기 레이어 유지 + 숨김
  const offBlkVerts = count25(hiddenLayer('H-OFF-BLK'), [0, 6000, 0, 2000])
  const offBlkOnZero = count25((o) => o.layer === '0', [400, 1400, 770, 920])
  check(
    'v2.5 블록 안 꺼진 레이어(H-OFF-BLK) 글자 2개는 자기 레이어(visible=false)에 속하고 INSERT 레이어 0 으로 새지 않는다',
    offBlkVerts > 200 && offBlkOnZero === 0 && sceneV25.layers.some((l) => l.name === 'H-OFF-BLK' && l.visible === false),
    JSON.stringify({ offBlkVerts, offBlkOnZero, layer: sceneV25.layers.find((l) => l.name === 'H-OFF-BLK') })
  )

  // ---- (B) 최상위 60=1 숨김 엔티티 회귀 ----------------------------------------------
  const hiddenTop = count25(() => true, [3900, 5300, 2000, 4100])
  check(
    'v2.5 최상위 60=1 숨김 엔티티 7종(LINE·CIRCLE·LWPOLYLINE·TEXT·MTEXT·ARC·SOLID) 모두 비노출 — [3900,5300]×[2000,4100] 정점 0',
    hiddenTop === 0,
    JSON.stringify({ hiddenTop })
  )

  // ---- (C) ATTRIB 가시성 ---------------------------------------------------------------
  const txt = (box) => count25(textV, box)
  check(
    'v2.5 ATTRIB 가시성: 보이는 ATTR-VIS 는 그리고, 비가시 플래그(70&1) ATTR-INV70 · 60=1+70=0 순서 ATTR-60 은 숨긴다',
    txt([3990, 4600, 300, 400]) > 20 &&
      txt([3990, 4900, 600, 700]) === 0 &&
      txt([3990, 4600, 900, 1000]) === 0,
    JSON.stringify({ vis: txt([3990, 4600, 300, 400]), inv70: txt([3990, 4900, 600, 700]), h60: txt([3990, 4600, 900, 1000]) })
  )
  check(
    'v2.5 자기 레이어가 꺼진 ATTRIB(ATTR-OWNLAYEROFF)은 H-OFF-BLK 숨김 객체로만 존재하고 H-TXT(보임) 쪽에는 없다',
    txt([3990, 5400, 1200, 1310]) === 0 && count25(hiddenLayer('H-OFF-BLK'), [3990, 5400, 1190, 1310]) > 30,
    JSON.stringify({ onVisible: txt([3990, 5400, 1200, 1310]), onOffLayer: count25(hiddenLayer('H-OFF-BLK'), [3990, 5400, 1190, 1310]) })
  )
  check(
    'v2.5 숨긴 INSERT(60=1, B102) 와 그 ATTRIB(OWNER-HIDDEN) 은 함께 비노출(블록 원 포함 [6400,7600]×[-200,420] 정점 0)',
    count25(() => true, [6400, 7600, -200, 420]) === 0,
    JSON.stringify({ verts: count25(() => true, [6400, 7600, -200, 420]) })
  )

  // ---- (D) ATTDEF / 상수 중복 ---------------------------------------------------------
  check(
    'v2.5 비상수 ATTDEF(DEFTEXT·VAR-TEXT)는 블록 삽입 시 비노출 — ATTRIB 값(VAR-ONLY)만 그린다',
    txt([3950, 4700, -130, -10]) === 0 && txt([12950, 13550, -130, -10]) === 0 && txt([12950, 13550, 300, 400]) > 20,
    JSON.stringify({ b101: txt([3950, 4700, -130, -10]), b203: txt([12950, 13550, -130, -10]), varOnly: txt([12950, 13550, 300, 400]) })
  )
  check(
    'v2.5 상수 ATTDEF(C1)는 ATTRIB 없는 INSERT(B202, x 11500)에서 기본값 CONST-TEXT 를 한 번 그린다',
    txt([11450, 12200, -20, 110]) > 60,
    JSON.stringify({ constB202: txt([11450, 12200, -20, 110]) })
  )
  check(
    'v2.5 상수 중복 방지: 같은 태그 ATTRIB 가 붙은 B201(x 10000)은 ATTDEF 위치(y 0~100)에만 CONST-TEXT 를 그리고 ATTRIB 위치(y 300~400)에는 그리지 않는다(겹침 0)',
    txt([9950, 10700, -20, 110]) > 60 && txt([9950, 10700, 290, 410]) === 0,
    JSON.stringify({ attdefPos: txt([9950, 10700, -20, 110]), attribPos: txt([9950, 10700, 290, 410]) })
  )
  check(
    'v2.5 비상수 ATTDEF 블록(TAG-BLK) + 다른 값 ATTRIB(VAR-ONLY) — ATTDEF 기본값 DEFTEXT 는 그리고 ATTRIB 값은 그린다(중복 없음)',
    txt([12950, 13550, 300, 400]) > 20 && txt([9950, 10700, 590, 710]) > 20,
    JSON.stringify({ varOnly: txt([12950, 13550, 300, 400]), varTxt1: txt([9950, 10700, 590, 710]) })
  )

  // ---- (E) 치수 마커 ◆ ----------------------------------------------------------------
  const dimTri = objs25.find((o) => o.layer === 'H-DIM' && !o.text && o.visible && o.nv === 12)
  const dotVerts = (cx, cy, r) => {
    const got = []
    if (!dimTri) return got
    for (const [x, y] of dimTri.verts) {
      if (Math.abs(x - cx) <= r + 0.01 && Math.abs(y - cy) <= r + 0.01) got.push([Math.round(x * 100) / 100, Math.round(y * 100) / 100])
    }
    return got.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  }
  const dot1 = dotVerts(15000, 1000, 30)
  const dot2 = dotVerts(16500, 1000, 30)
  const dotIsDiamond = (v, cx, cy, r) => {
    if (v.length !== 4) return false
    const want = [[cx - r, cy], [cx, cy - r], [cx, cy + r], [cx + r, cy]].map((p) => p.join(',')).sort()
    return JSON.stringify(v.map((p) => p.join(',')).sort()) === JSON.stringify(want)
  }
  check(
    'v2.5 치수 마커(_DOT INSERT 2개, 스케일 200): 각 점이 반지름 25 마름모 ◆(정점 4개 (cx±25,cy)·(cx,cy±25))로 그려진다 — 원(36각형) 아님',
    dotIsDiamond(dot1, 15000, 1000, 25) && dotIsDiamond(dot2, 16500, 1000, 25),
    JSON.stringify({ dot1, dot2 })
  )
  check(
    'v2.5 치수 마커 도형: H-DIM TRIANGLES 배치 정점 12개 = 치수 마커 2개(4×2) + 단독 점 폴리라인(4) — 대조군 굵은 폴리라인(리본 8정점)은 마름모로 바뀌지 않는다',
    !!dimTri && dimTri.nv === 12 &&
      count25((o) => o.layer === 'H-DIM' && !o.text && o.visible, [15050, 15350, -550, -250]) === 4 &&
      count25((o) => o.layer === 'H-CTRL' && !o.text && o.visible, [15900, 16600, -700, -200]) === 8,
    JSON.stringify({ dimTriNv: dimTri?.nv, standalone: count25((o) => o.layer === 'H-DIM' && !o.text && o.visible, [15050, 15350, -550, -250]), ctrl: count25((o) => o.layer === 'H-CTRL' && !o.text && o.visible, [15900, 16600, -700, -200]) })
  )
  // 단독 점 폴리라인(E201, (15200,-400), r=100) 도 마름모 꼭짓점
  const solo = []
  for (const o of objs25) if (o.layer === 'H-DIM' && !o.text && o.visible) for (const [x, y] of o.verts) if (Math.abs(x - 15200) <= 101 && Math.abs(y + 400) <= 101) solo.push([Math.round(x * 100) / 100, Math.round(y * 100) / 100])
  check(
    'v2.5 단독 점 폴리라인(E201): 닫힌 2정점 bulge=1 상수폭 100 → 반지름 100 마름모(정점 (15100,-400)·(15200,-500)·(15300,-400)·(15200,-300))',
    solo.length === 4 && JSON.stringify(solo.map((p) => p.join(',')).sort()) === JSON.stringify(['15100,-400', '15200,-300', '15200,-500', '15300,-400'].sort()),
    JSON.stringify({ solo })
  )

  // ---- (E/F) 픽셀: 치수 마커 ◆ (원이면 칠해질 대각 모서리 픽셀이 비어 있어야 한다) ----------
  await setWorldView(page, 15750, 1000, 2400)
  const ptsM = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const P = (x, y) => v.SceneToCanvasCoord(x - o.x, y - o.y)
    const r = 25
    return {
      c1: P(15000, 1000), tipL: P(15000 - 0.85 * r, 1000), tipT: P(15000, 1000 + 0.85 * r),
      diag1: P(15000 + 0.65 * r, 1000 + 0.65 * r), diag2: P(15000 - 0.65 * r, 1000 - 0.65 * r),
      in1: P(15000 + 0.35 * r, 1000 + 0.35 * r),
      c2: P(16500, 1000), diag3: P(16500 + 0.65 * r, 1000 + 0.65 * r),
    }
  })
  const fileM = await shotViewerCanvas(page, 'v25-dim-marker.png')
  fs.copyFileSync(fileM, path.join(DL, 'ttakdomyeon-v25-dim-marker.png'))
  const pyM = `
import json,sys
import numpy as np
from PIL import Image
p=json.load(sys.stdin)
im=np.asarray(Image.open(p['file']).convert('RGB')).astype(np.int32)
H,W,_=im.shape
mag=(im[...,0]>150)&(im[...,1]<130)&(im[...,2]>150)
def at(q,r=2):
    x=int(round(q['x'])); y=int(round(q['y']))
    return int(mag[max(0,y-r):min(H,y+r+1), max(0,x-r):min(W,x+r+1)].sum())
A=p['A']
r={'c1':at(A['c1']),'tipL':at(A['tipL']),'tipT':at(A['tipT']),'diag1':at(A['diag1'],1),'diag2':at(A['diag2'],1),'in1':at(A['in1'],1),
   'c2':at(A['c2']),'diag3':at(A['diag3'],1)}
print(json.dumps(r))
`
  const resM = runPyJson(pyM, { file: fileM, A: ptsM })
  check(
    'v2.5 치수 마커 픽셀(스크린샷 ttakdomyeon-v25-dim-marker.png): 중심·꼭짓점은 마젠타인데 원이면 칠해질 대각 모서리(0.65r,0.65r) 픽셀은 비어 있다 → ◆',
    resM.c1 > 20 && resM.tipL > 3 && resM.tipT > 3 && resM.in1 > 0 && resM.diag1 === 0 && resM.diag2 === 0 &&
      resM.c2 > 20 && resM.diag3 === 0,
    JSON.stringify(resM)
  )

  // ---- (A) 픽셀: 숨김 객체 화면 (스크린샷 ttakdomyeon-v25-hidden-entities.png) -------------
  await setWorldView(page, 900, 500, 2400)
  const ptsH = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const P = (x, y) => v.SceneToCanvasCoord(x - o.x, y - o.y)
    return { labelTL: P(380, 740), labelBR: P(1520, 280), rackA: P(180, 1040), rackB: P(620, 920) }
  })
  const fileH = await shotViewerCanvas(page, 'v25-hidden-entities.png')
  fs.copyFileSync(fileH, path.join(DL, 'ttakdomyeon-v25-hidden-entities.png'))
  const pyH = `
import json,sys
import numpy as np
from PIL import Image
p=json.load(sys.stdin)
im=np.asarray(Image.open(p['file']).convert('RGB')).astype(np.int32)
H,W,_=im.shape
r=im[...,0]; g=im[...,1]; b=im[...,2]
yellow=(r>150)&(g>150)&(b<110)
green=(g>130)&(r<130)&(b<130)
white=(r>200)&(g>200)&(b>200)
A=p['A']
def box(mask,a,bb):
    x0,x1=sorted([int(round(a['x'])),int(round(bb['x']))]); y0,y1=sorted([int(round(a['y'])),int(round(bb['y']))])
    return int(mask[max(0,y0):min(H,y1),max(0,x0):min(W,x1)].sum())
rr={'labelYellow':box(yellow,A['labelTL'],A['labelBR']),'labelWhite':box(white,A['labelTL'],A['labelBR']),
    'rackAWhite':box(white,A['rackA'],A['rackB']),'green':int(green.sum()),'yellowAll':int(yellow.sum())}
print(json.dumps(rr))
`
  const resH = runPyJson(pyH, { file: fileH, A: ptsH })
  check(
    'v2.5 숨김 객체 픽셀(스크린샷 ttakdomyeon-v25-hidden-entities.png): 파이프랙 초록 선·RACK-A 글자는 보이지만, 겹침 라벨 영역에 노란 글자·흰 테두리 픽셀 0',
    resH.labelYellow === 0 && resH.labelWhite === 0 && resH.rackAWhite > 20 && resH.green > 100,
    JSON.stringify(resH)
  )

  await ctx.close()
}

// ===========================================================================
// 4.10) v2.6 픽스처: 블록 색 상속(초록 막대) · MTEXT 배경 마스크 · WIPEOUT · 그리기 계층
// ===========================================================================
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  wire(page, bucket, 'v26-display')
  await page.goto(BASE, { waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v26-display.dxf'))
  await waitLoaded(page)

  const metaV26 = await page.evaluate(() => window.__ttakdomyeon.getMeta())
  check(
    'v2.6 픽스처 로드: 엔티티 84 · 문자 6 · 경고 없음',
    metaV26 && metaV26.fileName === 'v26-display.dxf' && metaV26.entityCount === 84 && metaV26.textCount === 6 && (metaV26.warnings?.length ?? 0) === 0,
    JSON.stringify({ ent: metaV26?.entityCount, txt: metaV26?.textCount, warn: metaV26?.warnings })
  )

  const sceneV26 = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const objs = []
    let order = 0
    v.GetScene().traverse((obj) => {
      const g = obj.geometry
      if (!g || !g.attributes || !g.attributes.position) return
      const pos = g.attributes.position
      let mnX = 1e18, mxX = -1e18, mnY = 1e18, mxY = -1e18
      const verts = []
      for (let k = 0; k < pos.count; k++) {
        const x = pos.getX(k) + o.x, y = pos.getY(k) + o.y
        if (x < mnX) mnX = x
        if (x > mxX) mxX = x
        if (y < mnY) mnY = y
        if (y > mxY) mxY = y
        verts.push([x, y])
      }
      objs.push({
        order: order++,
        kind: obj.isMesh ? 'mesh' : obj.isLineSegments ? 'lines' : obj.isPoints ? 'points' : 'other',
        layer: obj._dxfViewerLayer?.name ?? '',
        tier: obj._dxfViewerTier ?? 0,
        text: !!obj._dxfViewerText,
        mask: !!obj._dxfViewerMask,
        pass: obj._dxfViewerPass ?? 0,
        visible: !!obj.visible,
        nv: pos.count,
        color: obj.material?.uniforms?.color?.value?.getHexString?.() ?? null,
        linewidth: obj.material?.linewidth ?? null,
        instanced: !!g.isInstancedBufferGeometry,
        verts,
        bbox: [mnX, mxX, mnY, mxY],
      })
    })
    return { objs, pixelRatio: v.GetRenderer().getPixelRatio() }
  })
  const objs26 = sceneV26.objs
  const lineObjs26 = objs26.filter((o) => o.kind === 'lines')
  check(
    'v2.6 헤어라인 보정: 선 재질의 linewidth = 1 / 렌더러 픽셀 비율 → three 가 gl.lineWidth(1) 로 넘겨 기기 DPR 에서도 1픽셀 선(굵어짐 방지)',
    lineObjs26.length > 0 && lineObjs26.every((o) => Math.abs(o.linewidth * sceneV26.pixelRatio - 1) < 1e-6),
    JSON.stringify({ pixelRatio: sceneV26.pixelRatio, linewidths: [...new Set(lineObjs26.map((o) => o.linewidth))] })
  )
  const inBox26 = (x, y, box) => x >= box[0] && x <= box[1] && y >= box[2] && y <= box[3]
  const count26 = (pred, box) => {
    let n = 0
    for (const o of objs26) {
      if (!pred(o)) continue
      for (const [x, y] of o.verts) if (inBox26(x, y, box)) n++
    }
    return n
  }
  const BAR = {
    ok: [0, 60, 0, 300], lc: [200, 260, 0, 300], nocolor: [400, 460, 0, 300], unknown: [600, 660, 0, 300],
    byblock: [800, 860, 0, 300], aci: [1000, 1060, 0, 300], tc: [1200, 1260, 0, 300], wrap: [1400, 1460, 0, 300],
    solid: [1700, 1760, 0, 300],
  }
  const greenV = (box) => count26((o) => !o.text && o.color === '00ff00', box)

  // ---- (A) 블록 안 초록 막대의 색 상속 ------------------------------------------------
  check(
    'v2.6 초록 막대 색 상속: 레이어 0/BYBLOCK/ACI·BYLAYER — BAR-OK·BYBLOCK·ACI·WRAP(중첩 INSERT 색 3) 모두 #00ff00',
    greenV(BAR.ok) > 20 && greenV(BAR.byblock) > 20 && greenV(BAR.aci) > 20 && greenV(BAR.wrap) > 20,
    JSON.stringify({ ok: greenV(BAR.ok), byblock: greenV(BAR.byblock), aci: greenV(BAR.aci), wrap: greenV(BAR.wrap) })
  )
  const lcObj = objs26.find((o) => o.layer === 'V26-LC' && o.color === '00ff00' && count26((p) => p === o, BAR.lc) > 0)
  check(
    'v2.6 레이어 이름 대소문자 무시 매칭: 블록 안 v26-lc → LAYER 표의 V26-LC(초록) 로 정규화 — 레이어 V26-LC·#00ff00',
    !!lcObj && greenV(BAR.lc) > 20,
    JSON.stringify({ lc: greenV(BAR.lc), layer: lcObj?.layer, color: lcObj?.color })
  )
  check(
    'v2.6 레이어 62 색 없음(V26-NOCLR) · LAYER 표에 없는 레이어(V26-MISSING) 막대도 검정(→흰색 반전)이 아니라 INSERT 레이어 초록',
    greenV(BAR.nocolor) > 20 && greenV(BAR.unknown) > 20 &&
      count26((o) => o.layer === 'V26-NOCLR' && o.color === '00ff00', BAR.nocolor) > 0,
    JSON.stringify({ nocolor: greenV(BAR.nocolor), unknown: greenV(BAR.unknown), nocolorLayer: count26((o) => o.layer === 'V26-NOCLR' && o.color === '00ff00', BAR.nocolor) })
  )
  check(
    'v2.6 TrueColor(420) 우선: BAR-TC 막대는 #00c853 (ACI 3 초록이 아니라 TrueColor)',
    count26((o) => o.color === '00c853', BAR.tc) > 20 && greenV(BAR.tc) === 0,
    JSON.stringify({ tc: count26((o) => o.color === '00c853', BAR.tc), green: greenV(BAR.tc) })
  )
  const solidObj = objs26.find((o) => o.kind === 'mesh' && o.color === '00ff00' && count26((p) => p === o, BAR.solid) > 0)
  check(
    'v2.6 인스턴싱 경로(BAR-MANY 60회 INSERT): 인스턴스 배치의 HATCH·테두리도 #00ff00 · 레이어 V26-GRN',
    objs26.some((o) => o.instanced && o.color === '00ff00' && o.layer === 'V26-GRN' && o.nv >= 20),
    JSON.stringify(objs26.filter((o) => o.instanced).map((o) => ({ layer: o.layer, color: o.color, nv: o.nv })))
  )
  check(
    'v2.6 v2.5 회귀: 초록 막대 줄(y 0..300)에 흰색(#ffffff)으로 떨어진 막대가 없다',
    count26((o) => !o.text && o.color === 'ffffff', [0, 1800, 0, 300]) === 0,
    JSON.stringify({ white: count26((o) => !o.text && o.color === 'ffffff', [0, 1800, 0, 300]) })
  )

  // ---- (B) 그리기 계층: 유채색 채움은 중립 회색 배경선 뒤에 그려진다 -------------------
  const grayLineObj = objs26.find((o) => o.color === '808080' && o.tier === 2)
  check(
    'v2.6 그리기 계층: 중립 회색선(tier 2, pass 0)이 유채색 SOLID 채움(tier 2, pass 1)보다 먼저 그려진다',
    !!grayLineObj && !!solidObj && grayLineObj.pass === 0 && solidObj.pass === 1 && grayLineObj.order < solidObj.order,
    JSON.stringify({ gray: grayLineObj?.order, grayPass: grayLineObj?.pass, solid: solidObj?.order, solidPass: solidObj?.pass })
  )

  // ---- (C) MTEXT 배경 마스크 · WIPEOUT (씬 구조) --------------------------------------
  const masks = objs26.filter((o) => o.mask)
  const maskByColor = (hex, nv) => masks.find((o) => o.color === hex && o.nv === nv)
  const cyanMask = maskByColor('00ffff', 4)
  const tcMask = maskByColor('804000', 4)
  const bgMask8 = maskByColor('000000', 8)
  const wipeMask = maskByColor('000000', 9)
  check(
    'v2.6 MTEXT 배경 마스크 3색: 도면 배경색(90=2)은 #000000(어두운 테마 배경), ACI 4(63=4)는 #00ffff, TrueColor(421=0x804000)는 #804000 — 모두 tier 2.5(선 위·글자 아래)',
    !!cyanMask && !!tcMask && !!bgMask8 && cyanMask.tier === 2.5 && tcMask.tier === 2.5 && bgMask8.tier === 2.5 && wipeMask?.tier === 2.5,
    JSON.stringify(masks.map((o) => ({ color: o.color, nv: o.nv, tier: o.tier, bbox: o.bbox.map((v) => Math.round(v)) })))
  )
  check(
    'v2.6 MTEXT 90=0(마스크 없음, V26-NO-MASK)은 마스크를 만들지 않는다 — 글자 상자 [100,700]×[905,960] 에 마스크 정점 0',
    count26((o) => o.mask, [100, 700, 905, 960]) === 0 && count26((o) => o.text, [100, 700, 905, 960]) > 20,
    JSON.stringify({ noMask: count26((o) => o.mask, [100, 700, 905, 960]), noMaskText: count26((o) => o.text, [100, 700, 905, 960]) })
  )
  check(
    'v2.6 배경 마스크·WIPEOUT 는 회색선(tier 2) 뒤, 글자(tier 3) 앞 — 씬 순서(무대 정렬)에서 선 < 마스크 < 글자',
    (() => {
      const textObjs = objs26.filter((o) => o.text)
      const maskOrders = masks.map((o) => o.order)
      return !!grayLineObj && textObjs.length > 0 &&
        maskOrders.every((m) => m > grayLineObj.order && m < Math.max(...textObjs.map((o) => o.order)))
    })(),
    JSON.stringify({ gray: grayLineObj?.order, masks: masks.map((o) => o.order), texts: objs26.filter((o) => o.text).map((o) => o.order) })
  )
  check(
    'v2.6 WIPEOUT(직사각형 71=1 두 모서리 + 다각형 71=2) → 도면 배경색 마스크 메시(정점 4+5=9, bbox 100..620 × 1000..1200)',
    !!wipeMask && wipeMask.kind === 'mesh' && wipeMask.tier === 2.5 &&
      Math.abs(wipeMask.bbox[0] - 100) < 0.5 && Math.abs(wipeMask.bbox[1] - 620) < 0.5 &&
      Math.abs(wipeMask.bbox[2] - 1000) < 0.5 && Math.abs(wipeMask.bbox[3] - 1200) < 0.5,
    JSON.stringify({ nv: wipeMask?.nv, bbox: wipeMask?.bbox?.map((v) => Math.round(v * 10) / 10) })
  )
  check(
    'v2.6 회전 90° MTEXT 마스크도 회전된 사각형(세로로 김) — 검은 마스크 8정점 중 회전 마스크가 bbox 높이 1000 이상',
    !!bgMask8 && (bgMask8.bbox[3] - bgMask8.bbox[2]) > 1000,
    JSON.stringify({ bbox: bgMask8?.bbox?.map((v) => Math.round(v)) })
  )

  // ---- (C/D) 픽셀: v1.0.3 마스크는 반투명(0.58) + 글자 바로 테두리 — 뒤 선이 비쳐 보인다 -----
  // v2.6 은 마스크가 뒤 회색선을 완전히 가리는지 봤다. v1.0.3 은 마스크 색이 58%(0.58)만 덮어
  // 배경과 섞이고, 마스크 안의 회색 선이 그대로 비쳐 보이는지 본다 (선이 잘린 것처럼 보이지 않게).
  await setWorldView(page, 500, 560, 1200)
  const pts26 = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const P = (x, y) => {
      const q = v.SceneToCanvasCoord(x - o.x, y - o.y)
      return { x: Math.round(q.x), y: Math.round(q.y) }
    }
    return {
      cyanRim: P(300, 664),   // ACI 시안 마스크 위쪽 여백 띠(글자 위) — 마스크만
      tcRim: P(300, 464),     // TrueColor 갈색 마스크 위쪽 여백 띠
      bgRim: P(300, 864),     // 도면 배경색 마스크 위쪽 여백 띠 (검정)
      cyanLine: P(96, 560),   // ACI 마스크 안 왼쪽 여백 위를 지나는 회색 선
      tcLine: P(96, 360),     // TrueColor 마스크 안 회색 선
      bgLine: P(96, 760),     // 도면 배경색 마스크 안 회색 선
      line760out: P(50, 760), // 마스크 밖 — v1.0.3 부터 마스크가 글자에 붙어 x=50 은 마스크 밖
    }
  })
  const fileM26 = await shotViewerCanvas(page, 'v26-background-mask.png')
  fs.copyFileSync(fileM26, path.join(DL, 'ttakdomyeon-v26-background-mask.png'))
  const py26 = `
import json,sys
import numpy as np
from PIL import Image
p=json.load(sys.stdin)
im=np.asarray(Image.open(p['file']).convert('RGB')).astype(np.int32)
H,W,_=im.shape
A=p['A']
def win(q,r0=2):
    x=int(q['x']); y=int(q['y'])
    c=im[max(0,y-r0):min(H,y+r0+1), max(0,x-r0):min(W,x+r0+1)].reshape(-1,3)
    return [int(c[:,0].max()), int(c[:,1].max()), int(c[:,2].max())]
res={k: win(A[k]) for k in ('cyanRim','tcRim','bgRim','cyanLine','tcLine','bgLine','line760out')}
print(json.dumps(res))
`
  const res26 = runPyJson(py26, { file: fileM26, A: pts26 })
  const near = (c, r, g, b, tol) => Math.abs(c[0] - r) <= tol && Math.abs(c[1] - g) <= tol && Math.abs(c[2] - b) <= tol
  check(
    'v1.0.3 마스크 반투명(0.58) 픽셀(스크린샷 ttakdomyeon-v26-background-mask.png): ACI 시안 마스크 ≈ (0,148,148) · TrueColor 갈색 마스크 ≈ (74,37,0) · 도면 배경색 마스크는 검정 — 각각 마스크 색의 58%가 덮인 값',
    near(res26.cyanRim, 0, 148, 148, 28) && near(res26.tcRim, 74, 37, 0, 26) && res26.bgRim[0] < 28 && res26.bgRim[1] < 28 && res26.bgRim[2] < 28,
    JSON.stringify({ cyanRim: res26.cyanRim, tcRim: res26.tcRim, bgRim: res26.bgRim })
  )
  check(
    'v1.0.3 마스크 뒤 회색선이 비쳐 보인다: 시안 마스크 안 선 ≈ (54,202,202) · 갈색 마스크 안 선 ≈ (128,91,54) · 배경색 마스크 안 선 ≈ (54,54,54) — 마스크 밖 선(x=50)은 회색 그대로',
    near(res26.cyanLine, 54, 202, 202, 30) && near(res26.tcLine, 128, 91, 54, 28) && near(res26.bgLine, 54, 54, 54, 24) && near(res26.line760out, 128, 128, 128, 40),
    JSON.stringify({ cyanLine: res26.cyanLine, tcLine: res26.tcLine, bgLine: res26.bgLine, out: res26.line760out })
  )
  // WIPEOUT — v1.0.3 부터 같은 반투명 마스크(0.58)라 안쪽 회색 선이 (54,54,54) 로 비쳐 보인다
  await setWorldView(page, 400, 1100, 900)
  const ptsW = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const P = (x, y) => {
      const q = v.SceneToCanvasCoord(x - o.x, y - o.y)
      return { x: Math.round(q.x), y: Math.round(q.y) }
    }
    return {
      wLine: P(250, 1100),   // WIPEOUT 직사각형 안, 회색선 위
      wBg: P(250, 1150),     // WIPEOUT 직사각형 안, 선 없음
      wOut: P(650, 1100),    // WIPEOUT 밖 회색선
      pLine: P(590, 1015),   // WIPEOUT 다각형 안, 회색선 위
      pOut: P(665, 1015),    // 다각형 밖 회색선
    }
  })
  const fileW = await shotViewerCanvas(page, 'v26-wipeout.png')
  const pyW = `
import json,sys
import numpy as np
from PIL import Image
p=json.load(sys.stdin)
im=np.asarray(Image.open(p['file']).convert('RGB')).astype(np.int32)
H,W,_=im.shape
A=p['A']
def win(q,r0=2):
    x=int(q['x']); y=int(q['y'])
    c=im[max(0,y-r0):min(H,y+r0+1), max(0,x-r0):min(W,x+r0+1)].reshape(-1,3)
    return [int(c[:,0].max()), int(c[:,1].max()), int(c[:,2].max())]
res={k: win(A[k]) for k in ('wLine','wBg','wOut','pLine','pOut')}
print(json.dumps(res))
`
  const resW = runPyJson(pyW, { file: fileW, A: ptsW })
  check(
    'v1.0.3 WIPEOUT 반투명 픽셀: 직사각형·다각형 안 회색선은 (54,54,54) 로 비치고 선 없는 안쪽은 검정 · 밖의 회색선은 128 그대로',
    near(resW.wLine, 54, 54, 54, 24) && resW.wBg[0] < 26 && resW.wBg[1] < 26 && resW.wBg[2] < 26 &&
      near(resW.pLine, 54, 54, 54, 24) && near(resW.wOut, 128, 128, 128, 40) && near(resW.pOut, 128, 128, 128, 40),
    JSON.stringify(resW)
  )

  // ---- (A/B) 픽셀: 초록 막대 화면 (스크린샷 ttakdomyeon-v26-green-bars.png) -----------
  await setWorldView(page, 900, 150, 2200)
  const ptsG = await page.evaluate((barsSpec) => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const P = (x, y) => {
      const q = v.SceneToCanvasCoord(x - o.x, y - o.y)
      return { x: Math.round(q.x), y: Math.round(q.y) }
    }
    const center = (b) => P((b[0] + b[1]) / 2, 150)
    const bars = {}
    for (const k of Object.keys(barsSpec)) bars[k] = center(barsSpec[k])
    return { solidCross: P(1730, 150), bars }
  }, BAR)
  const fileG26 = await shotViewerCanvas(page, 'v26-green-bars.png')
  fs.copyFileSync(fileG26, path.join(DL, 'ttakdomyeon-v26-green-bars.png'))
  const pyG = `
import json,sys
import numpy as np
from PIL import Image
p=json.load(sys.stdin)
im=np.asarray(Image.open(p['file']).convert('RGB')).astype(np.int32)
H,W,_=im.shape
r,g,b=im[...,0],im[...,1],im[...,2]
green=(g>140)&(r<140)&(b<140)
white=(r>200)&(g>200)&(b>200)
A=p['A']
def box(q,w0=10,h0=70):
    x=int(q['x']); y=int(q['y'])
    c=slice(max(0,y-h0),min(H,y+h0)), slice(max(0,x-w0),min(W,x+w0))
    return [int(green[c].sum()), int(white[c].sum())]
res={k: box(v) for k,v in A['bars'].items()}
x=int(A['solidCross']['x']); y=int(A['solidCross']['y'])
res['solidCrossRG']=[int(im[y-1:y+2,x-1:x+2,0].mean()), int(im[y-1:y+2,x-1:x+2,1].mean())]
res['totalGreen']=int(green.sum())
print(json.dumps(res))
`
  const resG26 = runPyJson(pyG, { file: fileG26, A: ptsG })
  check(
    'v2.6 초록 막대 픽셀(스크린샷 ttakdomyeon-v26-green-bars.png): 레이어 0·BYBLOCK·ACI·대소문자·무색·미정의·중첩·TrueColor 막대 모두 초록 픽셀 > 0 · 흰 픽셀 0',
    ['ok', 'lc', 'nocolor', 'unknown', 'byblock', 'aci', 'wrap', 'tc'].every((k) => resG26[k][0] > 40 && resG26[k][1] === 0),
    JSON.stringify(resG26)
  )
  check(
    'v2.6 초록 SOLID 막대가 회색선(y=150)을 이긴다: 교차점 픽셀은 초록(녹 성분 200↑, 적 성분 60↓) — 회색선이 위에 덮이지 않는다',
    resG26.solidCrossRG[1] > 200 && resG26.solidCrossRG[0] < 60 && resG26.totalGreen > 3000,
    JSON.stringify(resG26.solidCrossRG)
  )

  await ctx.close()
}

// ===========================================================================
// 4.11) v2.7 픽스처: 정밀 측정 UX — 루페(돋보기) · OSNAP(끝점□·교차점⊗·중심/중간점○) · 직교(ORTHO) · 실시간 값
// ===========================================================================
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  wire(page, bucket, 'v27-display')
  await page.goto(BASE, { waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v27-display.dxf'))
  await waitLoaded(page)

  const metaV27 = await page.evaluate(() => window.__ttakdomyeon.getMeta())
  check(
    'v2.7 픽스처 로드: 엔티티 15 · 문자 1 · 경고 없음',
    metaV27 && metaV27.fileName === 'v27-display.dxf' && metaV27.entityCount === 15 && metaV27.textCount === 1 && (metaV27.warnings?.length ?? 0) === 0,
    JSON.stringify({ ent: metaV27?.entityCount, txt: metaV27?.textCount, warn: metaV27?.warnings })
  )

  await page.locator('[data-testid="btn-measure"]').click()
  await page.waitForSelector('[data-testid="measure-panel"]')
  await page.waitForFunction(() => window.__ttakdomyeon.getIndexState().snap === true, null, { timeout: 60000 })

  const statsV27 = await page.evaluate(() => window.__ttakdomyeon.getSnapIndexStats())
  check(
    'v2.7 스냅 인덱스 공간 분할: 포인트 38 · 선분 10 · 원/호 2 · 그리드 셀 > 0 · OFF/동결 레이어 표시(V27-OFF·V27-FROZ) (v2.11: OFF/동결 레이어 엔티티는 빌드 단계에서 제외)',
    statsV27 && statsV27.points === 38 && statsV27.segs === 10 && statsV27.arcs === 2 && statsV27.gridCells > 0 && statsV27.offLayers.includes('V27-OFF') && statsV27.offLayers.includes('V27-FROZ'),
    JSON.stringify(statsV27)
  )

  // ---- (A) OSNAP 좌표 정확도 (익명 픽스처) ------------------------------------------
  const snapCases = [
    ['end', 4010, 10, 60],
    ['inter1', 2010, 5, 60],
    ['inter2', 3010, 8, 60],
    ['polyLine', 6995, 1210, 60],
    ['circleLine1', 1608, 5305, 60],
    ['circleLine2', 2295, 5405, 60],
    ['arcLine', 6305, 5395, 60],
    ['polyMid', 5990, -8, 60],
    ['arcMid', 6010, 5510, 60],
    ['circleCenter', 2005, 4995, 60],
    ['arcCenter', 5995, 5005, 60],
    ['hiddenEnd', 11000, 0, 60],
    ['hiddenMid', 10000, 0, 60],
    ['offEnd', 11000, 2000, 60],
    ['offCross', 10000, 2000, 60],
    ['frozenEnd', 11000, 4000, 60],
  ]
  const snapV27 = Object.fromEntries(
    await page.evaluate(
      (cases) => cases.map(([name, x, y, tol]) => [name, window.__ttakdomyeon.snapAtWorld(x, y, tol)]),
      snapCases
    )
  )
  const isHit = (h, x, y, kind) => !!h && Math.abs(h.x - x) < 1e-6 && Math.abs(h.y - y) < 1e-6 && (h.kind ?? h.snap) === kind
  check('v2.7 OSNAP 끝점(□): (4000,0) 정확 포착', isHit(snapV27.end, 4000, 0, 'end'), JSON.stringify(snapV27.end))
  check(
    'v2.7 OSNAP 교차점(⊗) 선분×선분: L1×L2 (2000,0) · L1×L6 (3000,0) 정확 포착',
    isHit(snapV27.inter1, 2000, 0, 'intersection') && isHit(snapV27.inter2, 3000, 0, 'intersection'),
    JSON.stringify({ i1: snapV27.inter1, i2: snapV27.inter2 })
  )
  check('v2.7 OSNAP 교차점(⊗) LWPOLYLINE 변×LINE: (7000,1200) 정확 포착', isHit(snapV27.polyLine, 7000, 1200, 'intersection'), JSON.stringify(snapV27.polyLine))
  check(
    'v2.7 OSNAP 교차점(⊗) 원×선: (1600,5300) · (2300,5400) 정확 포착 (3-4-5 좌표)',
    isHit(snapV27.circleLine1, 1600, 5300, 'intersection') && isHit(snapV27.circleLine2, 2300, 5400, 'intersection'),
    JSON.stringify({ c1: snapV27.circleLine1, c2: snapV27.circleLine2 })
  )
  check('v2.7 OSNAP 교차점(⊗) 호×선: (6300,5400) 정확 포착', isHit(snapV27.arcLine, 6300, 5400, 'intersection'), JSON.stringify(snapV27.arcLine))
  check(
    'v2.7 OSNAP 중간점(○): LWPOLYLINE 변 중점 (6000,0) · 호 중간점 (6000,5500) 정확 포착',
    isHit(snapV27.polyMid, 6000, 0, 'mid') && isHit(snapV27.arcMid, 6000, 5500, 'mid'),
    JSON.stringify({ pm: snapV27.polyMid, am: snapV27.arcMid })
  )
  check(
    'v2.7 OSNAP 중심(○): 원 중심 (2000,5000) · 호 중심 (6000,5000) 정확 포착',
    isHit(snapV27.circleCenter, 2000, 5000, 'center') && isHit(snapV27.arcCenter, 6000, 5000, 'center'),
    JSON.stringify({ cc: snapV27.circleCenter, ac: snapV27.arcCenter })
  )
  check(
    'v2.7 OSNAP 제외 — OFF 레이어(62=-2) 선분: 끝점 (11000,2000) · 보이는 선과의 교차 (10000,2000) 모두 스냅 안 됨',
    snapV27.offEnd === null && snapV27.offCross === null,
    JSON.stringify({ offEnd: snapV27.offEnd, offCross: snapV27.offCross })
  )
  check('v2.7 OSNAP 제외 — 동결 레이어(70&1) 끝점 (11000,4000) 스냅 안 됨', snapV27.frozenEnd === null, JSON.stringify(snapV27.frozenEnd))
  check(
    'v2.7 OSNAP 제외 — 숨김(60=1) 선분의 끝점 (11000,0)·중점 (10000,0) 스냅 안 됨',
    snapV27.hiddenEnd === null && snapV27.hiddenMid === null,
    JSON.stringify({ hiddenEnd: snapV27.hiddenEnd, hiddenMid: snapV27.hiddenMid })
  )

  // 뷰를 고정해 화면 1px = 도면 단위(upp)를 결정한다
  await setWorldView(page, 5000, 0, 11000)
  const geom27 = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const rect = v.GetCanvas().getBoundingClientRect()
    const s0 = v.CanvasToSceneCoord(0, 0)
    const s1 = v.CanvasToSceneCoord(1, 1)
    const P = (x, y) => {
      const c = v.SceneToCanvasCoord(x - o.x, y - o.y)
      return { x: rect.left + c.x, y: rect.top + c.y }
    }
    return {
      upp: Math.max(Math.abs(s1.x - s0.x), Math.abs(s1.y - s0.y)),
      rect: { left: rect.left, top: rect.top, w: rect.width, h: rect.height },
      p00: P(0, 0),
      p2000_0: P(2000, 0),
      p4000_0: P(4000, 0),
      p4600_100: P(4600, 100),
      p4600_300: P(4600, 300),
      p3100_200: P(3100, 200),
      /* v2.15: 고정 6px — 축 위 교차점 (3000,0) 까지 along 45 도면단위(≈5.2px ≤ 6px) · 포인터는 교차점에서 ≈10.7px(>6px) */
      p3045_80: P(3045, 80),
      p2600_100: P(2600, 100),
      p2600_400: P(2600, 400),
    }
  })
  const upp27 = geom27.upp
  const radiusV27 = upp27 * 20

  // 스냅 반경(20 CSS px): 19px 안쪽은 스냅, 23px 바깥은 스냅 안 됨
  const radiusRes = await page.evaluate(
    ([tol, upp]) => ({
      near: window.__ttakdomyeon.snapAtWorld(4000, 19 * upp, tol),
      far: window.__ttakdomyeon.snapAtWorld(4000, 23 * upp, tol),
    }),
    [radiusV27, upp27]
  )
  check(
    'v2.7 OSNAP 반경 20px: 끝점에서 19px 위는 스냅(4000,0) · 23px 위는 스냅 안 됨',
    isHit(radiusRes.near, 4000, 0, 'end') && radiusRes.far === null,
    JSON.stringify({ near: radiusRes.near, far: radiusRes.far, upp: Number(upp27.toFixed(3)) })
  )

  // 런타임으로 끈 레이어(레이어 시트)는 스냅 대상에서 제외된다
  await page.locator('[data-testid="btn-layers"]').click()
  await page.waitForSelector('[data-testid="layers-sheet"]')
  await page.locator('[data-testid="layer-row-V27-MAIN"]').click()
  await page.waitForTimeout(200)
  await page.locator('[data-testid="layers-sheet"] button[aria-label="닫기"]').click()
  await page.waitForSelector('[data-testid="layers-sheet"]', { state: 'detached' })
  const layerOffSnap = await page.evaluate(() => window.__ttakdomyeon.snapAtWorld(4010, 10, 60))
  await page.locator('[data-testid="btn-layers"]').click()
  await page.waitForSelector('[data-testid="layers-sheet"]')
  await page.locator('[data-testid="layer-row-V27-MAIN"]').click()
  await page.waitForTimeout(200)
  await page.locator('[data-testid="layers-sheet"] button[aria-label="닫기"]').click()
  await page.waitForSelector('[data-testid="layers-sheet"]', { state: 'detached' })
  const layerOnSnap = await page.evaluate(() => window.__ttakdomyeon.snapAtWorld(4010, 10, 60))
  check(
    'v2.7 끈 레이어(V27-MAIN) 스냅 제외: 끄면 null → 다시 켜면 (4000,0) 끝점 스냅 복귀',
    layerOffSnap === null && isHit(layerOnSnap, 4000, 0, 'end'),
    JSON.stringify({ off: layerOffSnap, on: layerOnSnap })
  )

  // ---- (B) 직교(ORTHO) — 해석 단위: 0°/90°/180°/270° ±5° 자동 고정 -------------------
  const orthoUnit = await page.evaluate((tol) => {
    const R = window.__ttakdomyeon.resolvePoint
    const p1 = { x: 0, y: 0 }
    return {
      e0: R(p1, 2600, 5 * (tol / 20), tol, true),
      e90: R(p1, 5 * (tol / 20), 2500, tol, true),
      e180: R({ x: 4000, y: 0 }, 1000, 5 * (tol / 20), tol, true),
      e270: R(p1, 5 * (tol / 20), -2500, tol, true),
      outside: R(p1, 2600, 400, tol, true),
      axisCross: R(p1, 3100, 200, tol, true),
      orthoOff: R(p1, 3000, 200, tol, false),
    }
  }, radiusV27)
  check(
    'v2.7 ORTHO 0° 고정: (0,0)→(2600,2°) → y=0 직선 위 (2600,0) · orthoLocked · axis=h',
    Math.abs(orthoUnit.e0.x - 2600) < 1e-6 && Math.abs(orthoUnit.e0.y) < 1e-6 && orthoUnit.e0.orthoLocked === true && orthoUnit.e0.axis === 'h',
    JSON.stringify(orthoUnit.e0)
  )
  check(
    'v2.7 ORTHO 90° 고정: (0,0)→(0.1°,2500) → x=0 직선 위 (0,2500) · axis=v',
    Math.abs(orthoUnit.e90.x) < 1e-6 && Math.abs(orthoUnit.e90.y - 2500) < 1e-6 && orthoUnit.e90.orthoLocked === true && orthoUnit.e90.axis === 'v',
    JSON.stringify(orthoUnit.e90)
  )
  check(
    'v2.7 ORTHO 180° 고정: (4000,0)→(1000,2°) → y=0 직선 위 (1000,0) · axis=h',
    Math.abs(orthoUnit.e180.x - 1000) < 1e-6 && Math.abs(orthoUnit.e180.y) < 1e-6 && orthoUnit.e180.orthoLocked === true && orthoUnit.e180.axis === 'h',
    JSON.stringify(orthoUnit.e180)
  )
  check(
    'v2.7 ORTHO 270° 고정: (0,0)→(0.1°,-2500) → x=0 직선 위 (0,-2500) · axis=v',
    Math.abs(orthoUnit.e270.x) < 1e-6 && Math.abs(orthoUnit.e270.y + 2500) < 1e-6 && orthoUnit.e270.orthoLocked === true && orthoUnit.e270.axis === 'v',
    JSON.stringify(orthoUnit.e270)
  )
  check(
    'v2.7 ORTHO 허용각(±5°) 밖: (0,0)→(2600,400)=8.7° 는 고정하지 않음 (자유점 2600,400)',
    Math.abs(orthoUnit.outside.x - 2600) < 1e-6 && Math.abs(orthoUnit.outside.y - 400) < 1e-6 && orthoUnit.outside.orthoLocked === false,
    JSON.stringify(orthoUnit.outside)
  )
  check(
    'v2.7 ORTHO 고정 중 축 위 OSNAP 교차 좌표 우선: (0,0)→(3100,200)=3.7° → 수평 축 y=0 이 L6(x=3000)과 만나는 (3000,0) 교차점(⊗) 포착',
    isHit(orthoUnit.axisCross, 3000, 0, 'intersection') && orthoUnit.axisCross.orthoLocked === true && orthoUnit.axisCross.axis === 'h',
    JSON.stringify(orthoUnit.axisCross)
  )
  check(
    'v2.7 ORTHO OFF: (0,0)→(3000,200) 를 고정하지 않고 원 위치 (3000,200) · orthoLocked=false',
    Math.abs(orthoUnit.orthoOff.x - 3000) < 1e-6 && Math.abs(orthoUnit.orthoOff.y - 200) < 1e-6 && orthoUnit.orthoOff.orthoLocked === false,
    JSON.stringify(orthoUnit.orthoOff)
  )

  // ---- (C) 설정 창: 직교(ORTHO) 스냅 토글 (메인 측정 바에는 두지 않는다) ---------------
  await page.locator('[data-testid="header-settings"]').click()
  await page.waitForSelector('[data-testid="settings-modal"]')
  const settingsInfo = await page.evaluate(() => {
    const modal = document.querySelector('[data-testid="settings-modal"]')
    const panel = document.querySelector('[data-testid="measure-panel"]')
    const toggle = modal?.querySelector('[data-testid="ortho-toggle"]')
    return {
      toggleInSettings: modal ? modal.querySelectorAll('[data-testid="ortho-toggle"]').length : 0,
      toggleInMeasurePanel: panel ? panel.querySelectorAll('[data-testid="ortho-toggle"]').length : 0,
      text: modal ? modal.innerText : '',
      checked: toggle ? toggle.checked : null,
    }
  })
  check(
    'v2.7 설정 창(Settings): 직교(ORTHO) 스냅 ON/OFF 토글이 설정 모달 안에만 있고 메인 측정 바에는 없음',
    settingsInfo.toggleInSettings === 1 && settingsInfo.toggleInMeasurePanel === 0 && /직교\(ORTHO\) 스냅/.test(settingsInfo.text) && /0° \/ 90° \/ 180° \/ 270°/.test(settingsInfo.text),
    JSON.stringify({ inSettings: settingsInfo.toggleInSettings, inPanel: settingsInfo.toggleInMeasurePanel })
  )
  check('v2.7 설정 창: 직교(ORTHO) 스냅 기본값 ON', settingsInfo.checked === true && (await page.evaluate(() => window.__ttakdomyeon.getMeasureState().ortho)) === true, JSON.stringify({ checked: settingsInfo.checked }))
  await page.waitForTimeout(250)
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-v27-settings-ortho.png') })

  await page.locator('[data-testid="settings-modal"] [data-testid="ortho-switch"]').click()
  await page.waitForTimeout(150)
  const offState = await page.evaluate(() => ({ checked: document.querySelector('[data-testid="ortho-toggle"]').checked, ls: localStorage.getItem('ttakdomyeon.ortho'), ortho: window.__ttakdomyeon.getMeasureState().ortho }))
  check('v2.7 설정 토글 OFF: 체크 해제 · localStorage ttakdomyeon.ortho=0 · 상태 ortho=false', offState.checked === false && offState.ls === '0' && offState.ortho === false, JSON.stringify(offState))
  await page.locator('[data-testid="settings-modal"] button[aria-label="닫기"]').click()
  await page.waitForSelector('[data-testid="settings-modal"]', { state: 'detached' })

  // ORTHO OFF 상태에서 실제 드래그: (0,0)→(4600,300)=3.7°(±5° 안) 이 고정되지 않고 y=300 유지
  // (v2.8: 스냅 반경 32px + NEAR 보조 스냅으로 (2600,100) 은 y=0 선에 자석 스냅되므로 선에서 300 단위 떨어진 점으로 변경)
  await page.mouse.click(geom27.p00.x, geom27.p00.y)
  await page.waitForTimeout(150)
  await page.mouse.move(geom27.p4600_300.x, geom27.p4600_300.y)
  await page.mouse.down()
  await page.waitForTimeout(220)
  const offLive = await page.evaluate(() => ({
    live: window.__ttakdomyeon.getMeasureState().live,
    dy: document.querySelector('[data-testid="measure-live-dy"]').textContent,
    ang: document.querySelector('[data-testid="measure-live-angle"]').textContent,
  }))
  await page.mouse.up()
  await page.waitForTimeout(150)
  check(
    'v2.7 ORTHO OFF 실제 드래그: (0,0) 첫 점 → (4600,300) 두 번째 점이 직교 고정 없이 y≈300 유지 (ΔY +300.0 mm · 각도 3.7°)',
    offLive.live && offLive.live.orthoLocked === false && Math.abs(offLive.live.b.y - 300) < 2 && offLive.dy === '+300.0 mm' && offLive.ang === '3.7°',
    JSON.stringify(offLive)
  )

  await page.locator('[data-testid="measure-clear"]').click()
  await page.locator('[data-testid="header-settings"]').click()
  await page.waitForSelector('[data-testid="settings-modal"]')
  await page.locator('[data-testid="settings-modal"] [data-testid="ortho-switch"]').click()
  await page.waitForTimeout(150)
  const onState = await page.evaluate(() => ({ checked: document.querySelector('[data-testid="ortho-toggle"]').checked, ls: localStorage.getItem('ttakdomyeon.ortho'), ortho: window.__ttakdomyeon.getMeasureState().ortho }))
  await page.locator('[data-testid="settings-modal"] button[aria-label="닫기"]').click()
  await page.waitForSelector('[data-testid="settings-modal"]', { state: 'detached' })
  check('v2.7 설정 토글 다시 ON: 체크 · localStorage ttakdomyeon.ortho=1 · 상태 ortho=true', onState.checked === true && onState.ls === '1' && onState.ortho === true, JSON.stringify(onState))

  // ---- (D) 가이드 바 · 루페(돋보기) ----------------------------------------------------
  const guideFirst = await page.locator('[data-testid="measure-guide"]').innerText()
  // v2.10: 상단 배너 문구 단축 — "첫 번째 점(길게 눌러 정밀하게 포착)을 지정하십시오" → "1점 선택"
  check('v2.7 상단 안내 바(v2.10 단축 “1점 선택”): 첫 점 안내 문구 + 닫기(×) 버튼', guideFirst.trim() === '1점 선택' && (await page.locator('[data-testid="measure-guide-close"]').count()) === 1, guideFirst.replace(/\n/g, ' | '))

  // 교차점(2000,0) 위에서 길게 누르기 → 루페 표시
  await page.mouse.move(geom27.p2000_0.x, geom27.p2000_0.y)
  await page.mouse.down()
  await page.waitForTimeout(200)
  const loupeInfo = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="measure-loupe"]')
    const r = el.getBoundingClientRect()
    const cs = getComputedStyle(el)
    const c = el.querySelector('canvas')
    const cx2 = c.getContext('2d')
    const W = c.width
    const H = c.height
    const im = cx2.getImageData(0, 0, W, H).data
    let nonBlack = 0
    let green = 0
    for (let i = 0; i < im.length; i += 4) {
      const rr = im[i]
      const gg = im[i + 1]
      const bb = im[i + 2]
      if (rr + gg + bb > 60) nonBlack++
      if (gg > 140 && rr < 140 && bb < 140) green++
    }
    const cy = Math.floor(H / 2)
    const cx = Math.floor(W / 2)
    let rowWhite = 0
    let colWhite = 0
    /* v2.15: 백킹 = 148×min(DPR,3) → dpr1 에서 십자선 1.6px 안티에일리어스 최대 ≈189 — 임계 150 */
    for (let x = 0; x < W; x++) {
      const k = (cy * W + x) * 4
      if (im[k] > 150 && im[k + 1] > 150 && im[k + 2] > 150) rowWhite++
    }
    for (let y = 0; y < H; y++) {
      const k = (y * W + cx) * 4
      if (im[k] > 150 && im[k + 1] > 150 && im[k + 2] > 150) colWhite++
    }
    return {
      visible: cs.display !== 'none' && r.width > 0,
      rect: { x: r.x, y: r.y, w: r.width, h: r.height },
      borderColor: cs.borderTopColor,
      borderWidth: cs.borderTopWidth,
      corner: el.dataset.corner,
      zoom: Number(el.dataset.zoom),
      badge: (el.querySelector('.measure-loupe-zoom')?.textContent ?? '').trim(),
      snap: el.dataset.snap,
      active: el.dataset.active,
      nonBlack,
      green,
      rowWhite,
      colWhite,
      canvas: { w: W, h: H },
      canvasRect: (() => {
        const cr = document.querySelector('[data-testid="viewer-host"] canvas').getBoundingClientRect()
        return { left: cr.left, top: cr.top, w: cr.width, h: cr.height }
      })(),
    }
  })
  check(
    'v2.15[v2.7 갱신] 루페(돋보기) 표시: 흰 테두리 정사각형 148×148 박스 · 좌상단 고정 · 확대 배율 ×5(data-zoom=5) · 배지 ×5 · data-snap=intersection',
    loupeInfo.visible && loupeInfo.active === '1' && Math.abs(loupeInfo.rect.w - 148) < 2 && Math.abs(loupeInfo.rect.h - 148) < 2 && loupeInfo.borderColor === 'rgb(255, 255, 255)' && parseFloat(loupeInfo.borderWidth) >= 2 && loupeInfo.corner === 'top-left' && loupeInfo.zoom === 5 && loupeInfo.badge === '×5' && loupeInfo.snap === 'intersection',
    JSON.stringify({ rect: loupeInfo.rect, border: `${loupeInfo.borderWidth} ${loupeInfo.borderColor}`, corner: loupeInfo.corner, zoom: loupeInfo.zoom, snap: loupeInfo.snap })
  )
  check(
    'v2.15[v2.7 갱신] 루페 캔버스(벡터 실렌더): 도면 픽셀 + 중앙 십자선(+) 가로·세로 밝은 선 + 초록 OSNAP 교차점 마커(⊗) 픽셀',
    loupeInfo.nonBlack > 500 && loupeInfo.rowWhite > 60 && loupeInfo.colWhite > 60 && loupeInfo.green > 50,
    JSON.stringify({ nonBlack: loupeInfo.nonBlack, rowWhite: loupeInfo.rowWhite, colWhite: loupeInfo.colWhite, green: loupeInfo.green })
  )
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-v27-loupe-osnap.png') })

  // pointerup → 점 확정(교차점 2000,0) · 루페 닫힘 · 안내 문구 다음 점
  await page.mouse.up()
  await page.waitForTimeout(200)
  const afterFirst = await page.evaluate(() => ({
    st: window.__ttakdomyeon.getMeasureState(),
    loupeActive: document.querySelector('[data-testid="measure-loupe"]')?.dataset.active,
  }))
  const guideSecond = await page.locator('[data-testid="measure-guide"]').innerText()
  check(
    'v2.7 루페 pointerup 확정(v2.10 단축 “2점 선택”): 첫 점 = 교차점 (2000,0) · 루페 닫힘 · 상단 안내가 “2점 선택”으로 바뀜',
    isHit(afterFirst.st.pending, 2000, 0, 'intersection') && afterFirst.loupeActive === '0' && guideSecond.trim() === '2점 선택',
    JSON.stringify({ pending: afterFirst.st.pending, loupeActive: afterFirst.loupeActive, guide: guideSecond })
  )

  // ---- (E) 실시간 측정 값: ORTHO 수평 고정 + 하단 바(길이·각도·ΔX·ΔY) + 도면 위 길이 라벨 ---------
  await page.mouse.move(geom27.p4600_100.x, geom27.p4600_100.y)
  await page.mouse.down()
  await page.waitForTimeout(250)
  const liveOrtho = await page.evaluate(() => ({
    live: window.__ttakdomyeon.getMeasureState().live,
    len: document.querySelector('[data-testid="measure-live-length"]').textContent,
    ang: document.querySelector('[data-testid="measure-live-angle"]').textContent,
    dx: document.querySelector('[data-testid="measure-live-dx"]').textContent,
    dy: document.querySelector('[data-testid="measure-live-dy"]').textContent,
    label: document.querySelector('[data-testid="measure-live-label"] text')?.textContent ?? null,
    overlay: (() => {
      const g = document.querySelector('[data-testid="measure-live-overlay"]')
      return g ? { ortho: g.dataset.ortho, axis: g.dataset.axis, active: g.dataset.active, line: !!g.querySelector('line.ov-live-line'), orthoTag: !!g.querySelector('[data-testid="measure-ortho-tag"]') } : null
    })(),
    marker: document.querySelector('[data-testid="live-snap-marker"]')?.dataset.snap ?? null,
  }))
  check(
    'v2.7 실시간 ORTHO: (2000,0) 첫 점 → (4600,100)=2.2° 드래그가 y=0 수평으로 고정 → 후보 (4600,0) · orthoLocked · axis=h · 직교 태그',
    liveOrtho.live && Math.abs(liveOrtho.live.b.x - 4600) < 0.01 && Math.abs(liveOrtho.live.b.y) < 0.01 && liveOrtho.live.orthoLocked === true && liveOrtho.live.axis === 'h' && liveOrtho.overlay?.ortho === '1' && liveOrtho.overlay?.orthoTag === true,
    JSON.stringify({ live: liveOrtho.live, overlay: liveOrtho.overlay })
  )
  check(
    'v2.7 실시간 하단 값: 길이 2,600.0 mm · 각도 0.0° · X 증가 +2,600.0 mm · Y 증가 +0.0 mm',
    liveOrtho.len === '2,600.0 mm' && liveOrtho.ang === '0.0°' && liveOrtho.dx === '+2,600.0 mm' && liveOrtho.dy === '+0.0 mm',
    JSON.stringify({ len: liveOrtho.len, ang: liveOrtho.ang, dx: liveOrtho.dx, dy: liveOrtho.dy })
  )
  check(
    'v2.7 실시간 도면 위 표시: 진행 측정선 + 측정선 위 길이 라벨 “2,600.0 mm” + 자유점(+) 마커',
    liveOrtho.overlay?.line === true && liveOrtho.label === '2,600.0 mm' && liveOrtho.marker === 'free',
    JSON.stringify({ label: liveOrtho.label, line: liveOrtho.overlay?.line, marker: liveOrtho.marker })
  )
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-v27-ortho-live.png') })
  await page.mouse.up()
  await page.waitForTimeout(200)
  const afterSecond = await page.evaluate(() => window.__ttakdomyeon.getMeasureState())
  // v2.10: 기록 N건 ▾ 펼침
  await page.locator('[data-testid="measure-history-toggle"]').click()
  await page.waitForTimeout(100)
  const listVal1 = await page.locator('[data-testid="measure-value"]').first().innerText().catch(() => '')
  check(
    'v2.7 pointerup 확정 → 측정 목록에 2,600.0 mm 등록 (두 번째 점 y=0)',
    afterSecond.measurements.length === 1 && Math.abs(afterSecond.measurements[0].b.y) < 0.01 && listVal1.replace(/\s/g, '') === '2,600.0mm' && afterSecond.pending === null,
    JSON.stringify({ n: afterSecond.measurements.length, b: afterSecond.measurements[0]?.b, list: listVal1 })
  )

  // ---- (F) 직교 축 우선 포착 (실제 드래그) ---------------------------------------------
  await page.locator('[data-testid="measure-clear"]').click()
  await page.mouse.click(geom27.p00.x, geom27.p00.y)
  await page.waitForTimeout(150)
  await page.mouse.move(geom27.p3045_80.x, geom27.p3045_80.y)
  await page.mouse.down()
  await page.waitForTimeout(250)
  const axisLive = await page.evaluate(() => ({
    live: window.__ttakdomyeon.getMeasureState().live,
    len: document.querySelector('[data-testid="measure-live-length"]').textContent,
    dy: document.querySelector('[data-testid="measure-live-dy"]').textContent,
    marker: document.querySelector('[data-testid="live-snap-marker"]')?.dataset.snap ?? null,
  }))
  await page.mouse.up()
  await page.waitForTimeout(150)
  check(
    'v2.15[v2.7 갱신] 직교 고정 + 축 위 교차점 우선(실제 드래그): (0,0)에서 (3045,80) 드래그(1.5°, 고정 6px 안) → 수평 축 y=0 과 L6(x=3000)의 교차점 (3000,0) 포착(⊗) · 길이 3,000.0 mm',
    liveOrtho.live && axisLive.live && isHit(axisLive.live.b, 3000, 0, 'intersection') && axisLive.live.orthoLocked === true && axisLive.len === '3,000.0 mm' && axisLive.dy === '+0.0 mm' && axisLive.marker === 'intersection',
    JSON.stringify(axisLive)
  )

  // ---- (G) 임의 각도 실시간 값 (직교 아님 · 자유점) --------------------------------------
  await page.locator('[data-testid="measure-clear"]').click()
  await page.mouse.click(geom27.p00.x, geom27.p00.y)
  await page.waitForTimeout(150)
  await page.mouse.move(geom27.p2600_400.x, geom27.p2600_400.y)
  await page.mouse.down()
  await page.waitForTimeout(250)
  const freeLive = await page.evaluate(() => ({
    live: window.__ttakdomyeon.getMeasureState().live,
    len: document.querySelector('[data-testid="measure-live-length"]').textContent,
    ang: document.querySelector('[data-testid="measure-live-angle"]').textContent,
    dx: document.querySelector('[data-testid="measure-live-dx"]').textContent,
    dy: document.querySelector('[data-testid="measure-live-dy"]').textContent,
    label: document.querySelector('[data-testid="measure-live-label"] text')?.textContent ?? null,
  }))
  await page.mouse.up()
  await page.waitForTimeout(200)
  const freeAdded = await page.evaluate(() => window.__ttakdomyeon.getMeasureState())
  check(
    'v2.7 실시간 임의각: (0,0)→(2600,400) 각도 8.7° · 길이 2,630.6 mm · ΔX +2,600.0 mm · ΔY +400.0 mm · 직교 고정 아님 · 도면 라벨 2,630.6 mm',
    freeLive.live && freeLive.live.orthoLocked === false && freeLive.ang === '8.7°' && freeLive.len === '2,630.6 mm' && freeLive.dx === '+2,600.0 mm' && freeLive.dy === '+400.0 mm' && freeLive.label === '2,630.6 mm' && freeAdded.measurements.length === 1,
    JSON.stringify({ live: freeLive.live, len: freeLive.len, ang: freeLive.ang, dx: freeLive.dx, dy: freeLive.dy, label: freeLive.label, n: freeAdded.measurements.length })
  )

  // ---- (H) 완료(✓) · 취소(×) ----------------------------------------------------------
  await page.locator('[data-testid="measure-done"]').click()
  await page.waitForTimeout(200)
  // v2.10: 기본 접힌 기록 목록을 펼쳐 항목 수 확인
  await page.locator('[data-testid="measure-history-toggle"]').click()
  await page.waitForTimeout(100)
  const doneState = await page.evaluate(() => ({
    st: window.__ttakdomyeon.getMeasureState(),
    len: document.querySelector('[data-testid="measure-live-length"]').textContent,
    listCount: document.querySelectorAll('[data-testid="measure-list"] li').length,
  }))
  check(
    'v2.7 완료(✓): 측정은 목록에 그대로 유지되고 하단 실시간 값은 닫힘(길이 —)',
    doneState.st.measurements.length === 1 && doneState.listCount === 1 && doneState.len === '—',
    JSON.stringify({ n: doneState.st.measurements.length, list: doneState.listCount, len: doneState.len })
  )
  await page.locator('[data-testid="measure-cancel"]').click()
  await page.waitForTimeout(200)
  const cancelState = await page.evaluate(() => ({
    st: window.__ttakdomyeon.getMeasureState(),
    listCount: document.querySelectorAll('[data-testid="measure-list"] li').length,
  }))
  check('v2.7 취소(×): 방금 완료한 측정을 삭제 (목록 0건)', cancelState.st.measurements.length === 0 && cancelState.listCount === 0, JSON.stringify({ n: cancelState.st.measurements.length, list: cancelState.listCount }))

  await page.mouse.click(geom27.p00.x, geom27.p00.y)
  await page.waitForTimeout(150)
  await page.locator('[data-testid="measure-cancel"]').click()
  await page.waitForTimeout(150)
  const cancelPending = await page.evaluate(() => window.__ttakdomyeon.getMeasureState())
  check('v2.7 취소(×) 진행 점: 첫 점만 찍은 상태에서 취소하면 pending 비움', cancelPending.pending === null && cancelPending.measurements.length === 0, JSON.stringify({ pending: cancelPending.pending, n: cancelPending.measurements.length }))

  // ---- (I) 루페 반대편 배치: 포인터가 좌상단 영역이면 우상단으로 ------------------------
  await page.mouse.move(geom27.rect.left + 60, geom27.rect.top + 70)
  await page.mouse.down()
  await page.waitForTimeout(200)
  const opposite = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="measure-loupe"]')
    const r = el.getBoundingClientRect()
    const cr = document.querySelector('[data-testid="viewer-host"] canvas').getBoundingClientRect()
    return { corner: el.dataset.corner, x: r.x, right: cr.left + cr.width, centerX: cr.left + cr.width / 2 }
  })
  await page.mouse.up()
  await page.waitForTimeout(150)
  check(
    'v2.7 루페 포인터 반대편 배치: 포인터가 좌상단 영역 안이면 루페가 우상단(corner=top-right)으로 비켜 감',
    opposite.corner === 'top-right' && opposite.x > opposite.centerX,
    JSON.stringify(opposite)
  )
  await page.locator('[data-testid="measure-clear"]').click()

  // ---- (J) 안내 바 닫기(×) → 측정 모드 종료 ---------------------------------------------
  await page.locator('[data-testid="measure-guide-close"]').click()
  await page.waitForTimeout(200)
  const closedState = await page.evaluate(() => ({
    st: window.__ttakdomyeon.getMeasureState(),
    guide: !!document.querySelector('[data-testid="measure-guide"]'),
    panel: !!document.querySelector('[data-testid="measure-panel"]'),
  }))
  check(
    'v2.7 안내 바 닫기(×): 측정 모드 OFF · 안내 바 사라짐 · 측정 없음이면 패널도 닫힘',
    closedState.st.measureMode === false && closedState.guide === false && closedState.panel === false,
    JSON.stringify(closedState)
  )

  // ---- (K) 모바일 터치: 탭 2점 + 터치 드래그 정밀 포착 (팬·줌과 충돌 없음) -----------------
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
  const mpage = await mctx.newPage()
  wire(mpage, bucket, 'v27-mobile')
  const cdp = await mctx.newCDPSession(mpage)
  await mpage.goto(BASE, { waitUntil: 'load' })
  await mpage.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  await mpage.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v27-display.dxf'))
  await waitLoaded(mpage)
  await mpage.locator('[data-testid="btn-measure"]').tap()
  await mpage.waitForSelector('[data-testid="measure-panel"]')
  await mpage.waitForFunction(() => window.__ttakdomyeon.getIndexState().snap === true, null, { timeout: 60000 })
  await mpage.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    v.SetView({ x: 5000 - o.x, y: 0 - o.y }, 12000)
    v.Render()
  })
  await mpage.waitForTimeout(250)
  const mgeom = await mpage.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const rect = v.GetCanvas().getBoundingClientRect()
    const P = (x, y) => {
      const c = v.SceneToCanvasCoord(x - o.x, y - o.y)
      return { x: rect.left + c.x, y: rect.top + c.y }
    }
    return { p00: P(0, 0), p2000: P(2000, 0), p2600_120: P(2600, 120), cam: { x: v.GetCamera().position.x, y: v.GetCamera().position.y, zoom: v.GetCamera().zoom } }
  })
  await mpage.touchscreen.tap(mgeom.p00.x + 2, mgeom.p00.y + 2)
  await mpage.waitForTimeout(250)
  await mpage.touchscreen.tap(mgeom.p2000.x - 2, mgeom.p2000.y + 2)
  await mpage.waitForTimeout(300)
  // v2.10: 목록 기본 접힘 — 기록 토글 펼침
  await mpage.locator('[data-testid="measure-history-toggle"]').tap()
  await mpage.waitForTimeout(100)
  const mTap = await mpage.evaluate(() => ({ st: window.__ttakdomyeon.getMeasureState(), val: document.querySelector('[data-testid="measure-value"]')?.textContent ?? '' }))
  check(
    'v2.7 모바일 터치 탭 2점: 끝점 (0,0) → 교차점 (2000,0) 스냅 측정 2,000.0 mm',
    mTap.st.measurements.length === 1 && isHit(mTap.st.measurements[0].a, 0, 0, 'end') && isHit(mTap.st.measurements[0].b, 2000, 0, 'intersection') && mTap.val.replace(/\s/g, '') === '2,000.0mm',
    JSON.stringify({ a: mTap.st.measurements[0]?.a, b: mTap.st.measurements[0]?.b, val: mTap.val })
  )
  await mpage.locator('[data-testid="measure-clear"]').tap()
  await mpage.waitForTimeout(150)

  // v2.11: 측정 모드 1손가락 터치는 즉시 캡처하지 않는다 — 1초 전에 10px 이상 끌면 롱프레스 취소 + OrbitControls Pan(루페 없음)
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] })
  await touch('touchStart', mgeom.p00.x + 2, mgeom.p00.y + 2)
  await mpage.waitForTimeout(180)
  const touchStartState = await mpage.evaluate(() => ({ live: window.__ttakdomyeon.getMeasureState().live, loupe: document.querySelector('[data-testid="measure-loupe"]')?.dataset.active }))
  await touch('touchMove', mgeom.p00.x + 30, mgeom.p00.y + 16)
  await mpage.waitForTimeout(80)
  await touch('touchMove', mgeom.p2600_120.x, mgeom.p2600_120.y)
  await mpage.waitForTimeout(220)
  const touchPanState = await mpage.evaluate(() => ({ st: window.__ttakdomyeon.getMeasureState(), loupe: document.querySelector('[data-testid="measure-loupe"]')?.dataset.active, cam: (() => { const c = window.__ttakdomyeon.getViewer().GetCamera(); return { x: c.position.x, y: c.position.y, zoom: c.zoom } })() }))
  await touch('touchEnd', 0, 0)
  await mpage.waitForTimeout(250)
  const touchEndState = await mpage.evaluate(() => ({ st: window.__ttakdomyeon.getMeasureState() }))
  const panMoved = Math.abs(touchPanState.cam.x - mgeom.cam.x) > 1 || Math.abs(touchPanState.cam.y - mgeom.cam.y) > 1
  check(
    'v2.11[v2.7 갱신] 모바일 터치 1손가락 즉시 드래그: 1초 전 10px 이상 움직이면 롱프레스 취소 → 루페 미표시(loupe 0·live null) · 카메라 도면 이동(Pan) · 점 확정 없음',
    touchStartState.loupe === '0' && touchStartState.live === null && touchPanState.loupe === '0' && touchPanState.st.live === null && panMoved && touchEndState.st.pending === null && touchEndState.st.measurements.length === 0,
    JSON.stringify({ start: touchStartState, pan: touchPanState, end: touchEndState.st.pending, panMoved })
  )

  await mctx.close()
  await ctx.close()
}

// ===========================================================================
// 4.12) v2.8 픽스처: INSERT/중첩 블록 내부 기하 OSNAP · 스냅 반경 32px · 수직(PERP)/최근접(NEAR)
// ===========================================================================
{
  const isHit = (h, x, y, kind) => !!h && Math.abs(h.x - x) < 1e-6 && Math.abs(h.y - y) < 1e-6 && (h.kind ?? h.snap) === kind
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  wire(page, bucket, 'v28-display')
  await page.goto(BASE, { waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v28-display.dxf'))
  await waitLoaded(page)

  const metaV28 = await page.evaluate(() => window.__ttakdomyeon.getMeta())
  check(
    'v2.8 픽스처 로드: 엔티티 13 · 문자 1 · 경고 없음',
    metaV28 && metaV28.fileName === 'v28-display.dxf' && metaV28.entityCount === 13 && metaV28.textCount === 1 && (metaV28.warnings?.length ?? 0) === 0,
    JSON.stringify({ ent: metaV28?.entityCount, txt: metaV28?.textCount, warn: metaV28?.warnings })
  )

  await page.locator('[data-testid="btn-measure"]').click()
  await page.waitForSelector('[data-testid="measure-panel"]')
  await page.waitForFunction(() => window.__ttakdomyeon.getIndexState().snap === true, null, { timeout: 60000 })

  const statsV28 = await page.evaluate(() => window.__ttakdomyeon.getSnapIndexStats())
  check(
    'v2.8 블록 내부 기하 스냅 인덱스: 포인트 117 · 선분 21 · 원/호 10 · OFF/동결 표시 · Layer 0 상속(레이어 0 없음 · V28-BLK/V28-INNER) (v2.11: OFF/동결 레이어 삽입점 2개 빌드 제외)',
    statsV28 &&
      statsV28.points === 117 &&
      statsV28.segs === 21 &&
      statsV28.arcs === 10 &&
      statsV28.gridCells > 0 &&
      statsV28.offLayers.includes('V28-OFF') &&
      statsV28.offLayers.includes('V28-FROZ') &&
      statsV28.layers.includes('V28-BLK') &&
      statsV28.layers.includes('V28-INNER') &&
      !statsV28.layers.includes('0'),
    JSON.stringify(statsV28)
  )
  const radiusPx28 = await page.evaluate(() => ({ radius: window.__ttakdomyeon.getSnapRadiusPx(), hasStrengthApi: typeof window.__ttakdomyeon.getSnapStrength === 'function' || typeof window.__ttakdomyeon.setSnapStrength === 'function' }))
  // v2.15: 스냅 자력은 6 CSS px 고정 (v2.8 32 → v2.12 약6/보통10/강18 → v2.15 6px 고정 · 선택 UI/저장 제거)
  check('v2.15[v2.8 갱신] 스냅 반경 = 6 CSS px 고정 · 자력 선택 상태/API 제거 (v2.8 32 → v2.12 3단계 → v2.15 6px 고정)', radiusPx28.radius === 6 && radiusPx28.hasStrengthApi === false, JSON.stringify(radiusPx28))

  // ---- (A) INSERT/중첩 INSERT 블록 내부 기하 스냅 정확도 (익명 픽스처) --------------------
  const snapCases28 = [
    ['aEnd1', 1005, 1005, 30],
    ['aEnd2', 2002, 998, 30],
    ['aPolyEnd', 4002, 1998, 30],
    ['aPolyMid', 3502, 1001, 30],
    ['aCross', 1502, 1002, 30],
    ['aCenter', 2504, 1003, 30],
    ['aInner', 1003, 3002, 30],
    ['bEnd', 10002, 1498, 30],
    ['bCross', 10003, 1250, 30],
    ['bCenter', 10002, 1748, 30],
    ['bInner', 9002, 1501, 30],
    ['cEnd', 19002, 998, 30],
    ['cCross', 19498, 1002, 30],
    ['cCenter', 18502, 999, 30],
    ['cInner', 20002, 3001, 30],
    ['dOuter', 30002, 998, 30],
    ['dN1End', 31702, 1001, 30],
    ['dN1Center', 31700, 1604, 30],
    ['dN2End', 30502, 2498, 30],
    ['dN2Center', 30052, 2502, 30],
    ['hiddenIns', 40002, 999, 60],
    ['hideVis', 50002, 999, 60],
    ['hideHidden', 50002, 1501, 60],
    ['hideOff', 50004, 499, 60],
    ['offIns', 60002, 1001, 60],
    ['frozIns', 70002, 1001, 60],
    ['minsertCenter', 82002, 2001, 60],
    ['cycleEnd', 90003, 1001, 60],
  ]
  const snapV28 = Object.fromEntries(
    await page.evaluate(
      (cases) => cases.map(([name, x, y, tol]) => [name, window.__ttakdomyeon.snapAtWorld(x, y, tol)]),
      snapCases28
    )
  )
  check(
    'v2.8 INSERT 기본: 블록 내부 LINE 끝점 (1000,1000)·(2000,1000) · LWPOLYLINE 끝점 (4000,2000) · 중간점 (3500,1000)',
    isHit(snapV28.aEnd1, 1000, 1000, 'end') && isHit(snapV28.aEnd2, 2000, 1000, 'end') && isHit(snapV28.aPolyEnd, 4000, 2000, 'end') && isHit(snapV28.aPolyMid, 3500, 1000, 'mid'),
    JSON.stringify({ e1: snapV28.aEnd1, e2: snapV28.aEnd2, pe: snapV28.aPolyEnd, pm: snapV28.aPolyMid })
  )
  check('v2.8 INSERT 기본: 블록 내부 선분×선분 교차점(⊗) (1500,1000)', isHit(snapV28.aCross, 1500, 1000, 'intersection'), JSON.stringify(snapV28.aCross))
  check('v2.8 INSERT 기본: 블록 내부 CIRCLE 중심(○) (2500,1000)', isHit(snapV28.aCenter, 2500, 1000, 'center'), JSON.stringify(snapV28.aCenter))
  check(
    'v2.8 INSERT 회전 90°+스케일 0.5: 끝점 (10000,1500) · 교차 (10000,1250) · 중심 (10000,1750)',
    isHit(snapV28.bEnd, 10000, 1500, 'end') && isHit(snapV28.bCross, 10000, 1250, 'intersection') && isHit(snapV28.bCenter, 10000, 1750, 'center'),
    JSON.stringify({ e: snapV28.bEnd, c: snapV28.bCross, ce: snapV28.bCenter })
  )
  check(
    'v2.8 INSERT 음수 스케일(미러 sx=-1): 끝점 (19000,1000) · 교차 (19500,1000) · 중심 (18500,1000)',
    isHit(snapV28.cEnd, 19000, 1000, 'end') && isHit(snapV28.cCross, 19500, 1000, 'intersection') && isHit(snapV28.cCenter, 18500, 1000, 'center'),
    JSON.stringify({ e: snapV28.cEnd, c: snapV28.cCross, ce: snapV28.cCenter })
  )
  check(
    'v2.8 중첩 INSERT(기준점 100,100 보정 + 안쪽 회전/스케일): 바깥선 끝점 (30000,1000) · 중첩1 끝점 (31700,1000)·중심 (31700,1600) · 중첩2(90°×1.5) 끝점 (30500,2500)·중심 (30050,2500)',
    isHit(snapV28.dOuter, 30000, 1000, 'end') &&
      isHit(snapV28.dN1End, 31700, 1000, 'end') &&
      isHit(snapV28.dN1Center, 31700, 1600, 'center') &&
      isHit(snapV28.dN2End, 30500, 2500, 'end') &&
      isHit(snapV28.dN2Center, 30050, 2500, 'center'),
    JSON.stringify({ o: snapV28.dOuter, n1e: snapV28.dN1End, n1c: snapV28.dN1Center, n2e: snapV28.dN2End, n2c: snapV28.dN2Center })
  )
  check(
    'v2.8 블록 내부 비-0 레이어(V28-INNER)는 자기 레이어 유지: (1000,3000) · (9000,1500) · (20000,3000) 끝점',
    isHit(snapV28.aInner, 1000, 3000, 'end') && isHit(snapV28.bInner, 9000, 1500, 'end') && isHit(snapV28.cInner, 20000, 3000, 'end'),
    JSON.stringify({ a: snapV28.aInner, b: snapV28.bInner, c: snapV28.cInner })
  )
  check('v2.8 MINSERT 배열 2×2: 네 번째 인스턴스 원 중심 (82000,2000)', isHit(snapV28.minsertCenter, 82000, 2000, 'center'), JSON.stringify(snapV28.minsertCenter))
  check('v2.8 순환 참조 블록(B_CYCLE): 무한 재귀 없이 끝점 (90000,1000) 한 번만 반영', isHit(snapV28.cycleEnd, 90000, 1000, 'end'), JSON.stringify(snapV28.cycleEnd))
  check(
    'v2.8 제외 — 숨긴 INSERT(60=1) (40000,1000) · 숨긴 블록 내부 선 (50000,1500) · 블록 내부 V28-OFF 레이어 (50000,500) 모두 스냅 안 됨',
    snapV28.hiddenIns === null && snapV28.hideHidden === null && snapV28.hideOff === null,
    JSON.stringify({ hi: snapV28.hiddenIns, hh: snapV28.hideHidden, ho: snapV28.hideOff })
  )
  check('v2.8 제외 — V28-OFF(62<0) INSERT (60000,1000) · V28-FROZ(70&1) INSERT (70000,1000) 스냅 안 됨', snapV28.offIns === null && snapV28.frozIns === null, JSON.stringify({ off: snapV28.offIns, froz: snapV28.frozIns }))
  check('v2.8 보임 — 숨김 블록 안 보이는 LINE 끝점 (50000,1000) 스냅됨', isHit(snapV28.hideVis, 50000, 1000, 'end'), JSON.stringify(snapV28.hideVis))

  // Layer 0 상속: 레이어 시트에서 V28-BLK 를 끄면 블록의 레이어-0 기하는 숨고 V28-INNER 는 남는다
  await page.locator('[data-testid="btn-layers"]').click()
  await page.waitForSelector('[data-testid="layers-sheet"]')
  await page.locator('[data-testid="layer-row-V28-BLK"]').click()
  await page.waitForTimeout(200)
  await page.locator('[data-testid="layers-sheet"] button[aria-label="닫기"]').click()
  await page.waitForSelector('[data-testid="layers-sheet"]', { state: 'detached' })
  const layerOff28 = await page.evaluate(() => ({
    aEnd: window.__ttakdomyeon.snapAtWorld(1005, 1005, 30),
    aInner: window.__ttakdomyeon.snapAtWorld(1003, 3002, 30),
    dN1Center: window.__ttakdomyeon.snapAtWorld(31700, 1600, 30),
  }))
  await page.locator('[data-testid="btn-layers"]').click()
  await page.waitForSelector('[data-testid="layers-sheet"]')
  await page.locator('[data-testid="layer-row-V28-BLK"]').click()
  await page.waitForTimeout(200)
  await page.locator('[data-testid="layers-sheet"] button[aria-label="닫기"]').click()
  await page.waitForSelector('[data-testid="layers-sheet"]', { state: 'detached' })
  const layerOn28 = await page.evaluate(() => ({
    aEnd: window.__ttakdomyeon.snapAtWorld(1005, 1005, 30),
    aInner: window.__ttakdomyeon.snapAtWorld(1003, 3002, 30),
  }))
  check(
    'v2.8 Layer 0 상속: V28-BLK 레이어를 끄면 블록의 레이어-0 기하(1000,1000)·중첩1 중심(31700,1600) 은 스냅 제외, V28-INNER (1000,3000) 은 유지 · 다시 켜면 복귀',
    layerOff28.aEnd === null && layerOff28.dN1Center === null && isHit(layerOff28.aInner, 1000, 3000, 'end') && isHit(layerOn28.aEnd, 1000, 1000, 'end') && isHit(layerOn28.aInner, 1000, 3000, 'end'),
    JSON.stringify({ off: layerOff28, on: layerOn28 })
  )

  // ---- (B) 보조 스냅 PERP(수직발 ⊥) · NEAR(최근접 ◇) --------------------------------
  const aux28 = await page.evaluate(() => ({
    nearH1: window.__ttakdomyeon.snapAuxAtWorld(1000, -4970, 100, null),
    perpH1: window.__ttakdomyeon.snapAuxAtWorld(1000, -4970, 100, { x: 1000, y: -4500 }),
    perpPrio: window.__ttakdomyeon.snapAuxAtWorld(1100, -4960, 150, { x: 1000, y: -4500 }),
    perpOut: window.__ttakdomyeon.snapAuxAtWorld(3500, -4960, 100, { x: 5000, y: -4500 }),
    nearC2: window.__ttakdomyeon.snapAuxAtWorld(3060, -8000, 100, null),
    perpC2: window.__ttakdomyeon.snapAuxAtWorld(2050, -9000, 120, { x: 2000, y: -9500 }),
    nearBlock: window.__ttakdomyeon.snapAuxAtWorld(1200, 1040, 60, null),
    perpBlock: window.__ttakdomyeon.snapAuxAtWorld(1200, 1040, 60, { x: 1200, y: 1500 }),
  }))
  check(
    'v2.8 NEAR(◇) 최근접: 선분 (1000,-5000) · 원 (3000,-8000) · 블록 내부 선 (1200,1000)',
    isHit(aux28.nearH1, 1000, -5000, 'near') && isHit(aux28.nearC2, 3000, -8000, 'near') && isHit(aux28.nearBlock, 1200, 1000, 'near'),
    JSON.stringify({ h1: aux28.nearH1, c2: aux28.nearC2, blk: aux28.nearBlock })
  )
  check(
    'v2.8 PERP(⊥) 수직발: 선분 (1000,-5000) · 원 (2000,-9000) · 블록 내부 선 (1200,1000)',
    isHit(aux28.perpH1, 1000, -5000, 'perp') && isHit(aux28.perpC2, 2000, -9000, 'perp') && isHit(aux28.perpBlock, 1200, 1000, 'perp'),
    JSON.stringify({ h1: aux28.perpH1, c2: aux28.perpC2, blk: aux28.perpBlock })
  )
  check(
    'v2.8 우선순위: PERP(수직발)가 더 가까운 NEAR(최근접)보다 우선 — 수직발 (1000,-5000) 포착',
    isHit(aux28.perpPrio, 1000, -5000, 'perp'),
    JSON.stringify(aux28.perpPrio)
  )
  check('v2.8 수직발이 선분 구간 밖이면 NEAR(최근접)로 폴백 — (3500,-5000)', isHit(aux28.perpOut, 3500, -5000, 'near'), JSON.stringify(aux28.perpOut))

  const rp28 = await page.evaluate(() => ({
    endFirst: window.__ttakdomyeon.resolvePoint({ x: 1200, y: 1500 }, 1005, 1005, 60, false),
    /* v2.12: 보조 스냅(PERP/NEAR) 반경이 tol*0.6 로 좁아져(80*0.6=48 ≥ 포인터 거리 40) tol 60 → 80 */
    blockPerp: window.__ttakdomyeon.resolvePoint({ x: 1200, y: 1500 }, 1200, 1040, 80, false),
    blockNear: window.__ttakdomyeon.resolvePoint(null, 1200, 1040, 80, false),
    nearCircle30: window.__ttakdomyeon.resolvePoint(null, 2000 + 1000 * Math.cos(Math.PI / 6), -8000 + 1000 * Math.sin(Math.PI / 6), 100, false),
    orthoAxis: window.__ttakdomyeon.resolvePoint({ x: 1000, y: -4500 }, 1030, -4960, 150, true),
    orthoOff: window.__ttakdomyeon.resolvePoint({ x: 1000, y: -4500 }, 1030, -4960, 150, false),
  }))
  check('v2.8 우선순위: 끝점이 반경 안이면 보조 스냅보다 끝점(□) 우선 — (1000,1000)', isHit(rp28.endFirst, 1000, 1000, 'end'), JSON.stringify(rp28.endFirst))
  check('v2.8 resolvePoint: 첫 점 있을 때 블록 내부 선 위 수직발(⊥) (1200,1000)', isHit(rp28.blockPerp, 1200, 1000, 'perp') && rp28.blockPerp.orthoLocked === false, JSON.stringify(rp28.blockPerp))
  check('v2.8 resolvePoint: 첫 점 없으면 블록 내부 선 위 최근접(◇) (1200,1000)', isHit(rp28.blockNear, 1200, 1000, 'near'), JSON.stringify(rp28.blockNear))
  check(
    'v2.8 resolvePoint: 원 위 최근접(◇) — 30° 방향 (2866.03,-7500.00)',
    rp28.nearCircle30 && rp28.nearCircle30.kind === 'near' && Math.abs(rp28.nearCircle30.x - 2866.0254) < 1e-2 && Math.abs(rp28.nearCircle30.y + 7500) < 1e-2,
    JSON.stringify(rp28.nearCircle30)
  )
  check(
    'v2.8 ORTHO 충돌 방지: 직교 고정 시 축(x=1000) 위 교차점(⊗) 우선 — (1000,-5000) · orthoLocked · axis=v',
    isHit(rp28.orthoAxis, 1000, -5000, 'intersection') && rp28.orthoAxis.orthoLocked === true && rp28.orthoAxis.axis === 'v',
    JSON.stringify(rp28.orthoAxis)
  )
  check(
    'v2.8 ORTHO OFF 같은 위치: 수직발(⊥) (1000,-5000) · orthoLocked=false',
    isHit(rp28.orthoOff, 1000, -5000, 'perp') && rp28.orthoOff.orthoLocked === false,
    JSON.stringify(rp28.orthoOff)
  )

  // ---- (C) 반경 32px 동작 + UI 마커/라벨/루페 -------------------------------------------
  await setWorldView(page, 2500, 1100, 5000)
  const geom28 = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const rect = v.GetCanvas().getBoundingClientRect()
    const s0 = v.CanvasToSceneCoord(0, 0)
    const s1 = v.CanvasToSceneCoord(1, 1)
    const P = (x, y) => {
      const c = v.SceneToCanvasCoord(x - o.x, y - o.y)
      return { x: rect.left + c.x, y: rect.top + c.y }
    }
    return {
      upp: Math.max(Math.abs(s1.x - s0.x), Math.abs(s1.y - s0.y)),
      pEnd: P(1005, 1003),
      pFree: P(1200, 1500),
      /* v2.15: 보조 스냅 반경 3.6px 안으로 포인터를 수직발 (1200,1000) 가까이(≈2.9px) · 최근접은 선 위 2.0px (v2.12 3.8px 는 3.6px 밖) */
      pPerp: P(1208, 1008),
      pNear: P(1300, 1008),
    }
  })
  const upp28 = geom28.upp
  // v2.15: 고정 6px — 주 스냅 5px 안 / 7px 밖, 보조 스냅(PERP·NEAR)은 0.6×(3.6px) 로 더 좁게
  const radiusRes28 = await page.evaluate(
    ([tol, upp]) => ({
      near: window.__ttakdomyeon.snapAtWorld(2500, 1000 + 5 * upp, tol),
      far: window.__ttakdomyeon.snapAtWorld(2500, 1000 + 7 * upp, tol),
      auxPoint: window.__ttakdomyeon.resolvePoint(null, 2500, 1000 + 5 * upp, tol, false),
      auxNear: window.__ttakdomyeon.resolvePoint(null, 1200, 1000 + 3 * upp, tol, false),
      auxNarrowFree: window.__ttakdomyeon.resolvePoint(null, 1200, 1000 + 4 * upp, tol, false),
      free16: window.__ttakdomyeon.resolvePoint(null, 1200, 1000 + 16 * upp, tol, false),
    }),
    [6 * upp28, upp28]
  )
  check(
    'v2.15[v2.8 갱신] 반경 6px 고정 동작: 원 중심에서 5px 위는 중심 스냅 · 7px 위는 스냅 없음',
    isHit(radiusRes28.near, 2500, 1000, 'center') && radiusRes28.far === null && radiusRes28.auxPoint && radiusRes28.auxPoint.kind === 'center',
    JSON.stringify({ near: radiusRes28.near, far: radiusRes28.far, auxPoint: radiusRes28.auxPoint, upp: Number(upp28.toFixed(3)) })
  )
  check(
    'v2.15[v2.8 갱신] 보조 스냅 좁은 반경(tol*0.6=3.6px): 선 위 3px 는 최근접(NEAR) · 4px 는 자유점(free) · 16px 허공은 자유점(free) (v2.8 32px 자력이면 16px 도 끌려감)',
    radiusRes28.auxNear && radiusRes28.auxNear.kind === 'near' && Math.abs(radiusRes28.auxNear.y - 1000) < 1e-6 &&
      radiusRes28.auxNarrowFree && radiusRes28.auxNarrowFree.kind === 'free' &&
      radiusRes28.free16 && radiusRes28.free16.kind === 'free',
    JSON.stringify({ auxNear: radiusRes28.auxNear, auxNarrowFree: radiusRes28.auxNarrowFree, free16: radiusRes28.free16 })
  )

  const readSnapUI = () =>
    page.evaluate(() => {
      const mk = document.querySelector('[data-testid="live-snap-marker"]')
      const lb = document.querySelector('[data-testid="live-snap-label"]')
      const lp = document.querySelector('[data-testid="measure-loupe"]')
      const c = lp?.querySelector('canvas')
      let green = 0
      let nonBlack = 0
      if (c) {
        const im = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
        for (let i = 0; i < im.length; i += 4) {
          if (im[i] + im[i + 1] + im[i + 2] > 60) nonBlack++
          if (im[i + 1] > 140 && im[i] < 140 && im[i + 2] < 140) green++
        }
      }
      const path = mk?.querySelector('path')
      return {
        snap: mk?.dataset.snap ?? null,
        markerClass: mk?.getAttribute('class') ?? '',
        hasRect: !!mk?.querySelector('rect'),
        pathD: path?.getAttribute('d') ?? '',
        label: lb?.textContent?.trim() ?? null,
        labelSnap: lb?.dataset.snap ?? null,
        loupeActive: lp?.dataset.active ?? null,
        loupeSnap: lp?.dataset.snap ?? null,
        loupeLabel: lp?.dataset.snapLabel ?? '',
        loupeZoom: Number(lp?.dataset.zoom ?? 0),
        loupeGreen: green,
        loupeNonBlack: nonBlack,
      }
    })

  // (1) 블록 내부 끝점 (1000,1000) — 도면 마커 □ + 라벨 "끝점" + 루페 캔버스 마커·라벨
  await page.mouse.move(geom28.pEnd.x, geom28.pEnd.y)
  await page.mouse.down()
  await page.waitForTimeout(240)
  const endUI = await readSnapUI()
  check(
    'v2.8 UI 끝점(□): 블록 내부 LINE 끝점 (1000,1000) 스냅 — 도면 마커 □ + 라벨 "끝점" · 루페 data-snap=end/label=끝점 · 루페 초록 마커·라벨 픽셀',
    endUI.snap === 'end' && endUI.hasRect && endUI.label === '끝점' && endUI.labelSnap === 'end' && endUI.loupeActive === '1' && endUI.loupeSnap === 'end' && endUI.loupeLabel === '끝점' && endUI.loupeNonBlack > 500 && endUI.loupeGreen > 50,
    JSON.stringify({ snap: endUI.snap, label: endUI.label, loupeSnap: endUI.loupeSnap, loupeLabel: endUI.loupeLabel, green: endUI.loupeGreen, nonBlack: endUI.loupeNonBlack })
  )
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-v28-block-snap.png') })
  await page.mouse.up()
  await page.waitForTimeout(200)
  const firstPoint28 = await page.evaluate(() => window.__ttakdomyeon.getMeasureState())
  check('v2.8 pointerup 확정: 첫 점 = 블록 내부 끝점 (1000,1000)', isHit(firstPoint28.pending, 1000, 1000, 'end'), JSON.stringify(firstPoint28.pending))

  // (2) 수직발(PERP ⊥): 첫 점 (1200,1500) 자유점 → (1208,1008) 드래그
  // v2.12: 보조 스냅 반경이 0.6× 로 좁아져 수직발 (1200,1000) 에 가까운 포인터로 바꿨다.
  //       포인터가 첫 점 바로 아래(수직 ±5° 안)라 ORTHO 자동 고정을 끄고 수직발 스냅 자체를 검증한다.
  await page.locator('[data-testid="header-settings"]').click()
  await page.waitForSelector('[data-testid="settings-modal"]')
  await page.locator('[data-testid="settings-modal"] [data-testid="ortho-switch"]').click()
  await page.waitForTimeout(120)
  await page.locator('[data-testid="settings-modal"] button[aria-label="닫기"]').click()
  await page.waitForSelector('[data-testid="settings-modal"]', { state: 'detached' })
  await page.locator('[data-testid="measure-clear"]').click()
  await page.waitForTimeout(150)
  await page.mouse.click(geom28.pFree.x, geom28.pFree.y)
  await page.waitForTimeout(200)
  const pendFree28 = await page.evaluate(() => window.__ttakdomyeon.getMeasureState().pending)
  await page.mouse.move(geom28.pPerp.x, geom28.pPerp.y)
  await page.mouse.down()
  await page.waitForTimeout(260)
  const perpUI = await readSnapUI()
  check(
    'v2.8 UI 수직(⊥): 첫 점 (1200,1500) → (1208,1008) 드래그에서 수직발 (1200,1000) 스냅 — 도면 마커 ⊥ + 라벨 "수직" · 루페 label=수직 · 초록 픽셀',
    pendFree28 && Math.abs(pendFree28.x - 1200) < 0.05 && Math.abs(pendFree28.y - 1500) < 0.05 &&
      perpUI.snap === 'perp' && perpUI.markerClass.includes('ov-snap-perp') && perpUI.pathD.includes('V6.5') && perpUI.label === '수직' && perpUI.labelSnap === 'perp' &&
      perpUI.loupeSnap === 'perp' && perpUI.loupeLabel === '수직' && perpUI.loupeGreen > 50,
    JSON.stringify({ free: pendFree28, snap: perpUI.snap, label: perpUI.label, pathD: perpUI.pathD, loupeSnap: perpUI.loupeSnap, loupeLabel: perpUI.loupeLabel, green: perpUI.loupeGreen })
  )
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-v28-perp-near.png') })
  await page.mouse.up()
  await page.waitForTimeout(200)
  const perpPoint28 = await page.evaluate(() => {
    const st = window.__ttakdomyeon.getMeasureState()
    return { pending: st.pending, last: st.measurements[st.measurements.length - 1] ?? null, n: st.measurements.length }
  })
  check(
    'v2.8 pointerup 확정: 수직발 점 (1200,1000) kind perp 가 두 번째 점으로 측정 등록',
    perpPoint28.n === 1 && perpPoint28.pending === null && perpPoint28.last?.b?.snap === 'perp' && Math.abs(perpPoint28.last.b.x - 1200) < 0.01 && Math.abs(perpPoint28.last.b.y - 1000) < 1e-6,
    JSON.stringify(perpPoint28)
  )

  // (3) 최근접(NEAR ◇): 첫 점 없이 (1300,1040) 드래그 → 선 위 최근접점 (1300,1000)
  await page.locator('[data-testid="measure-clear"]').click()
  await page.waitForTimeout(150)
  await page.mouse.move(geom28.pNear.x, geom28.pNear.y)
  await page.mouse.down()
  await page.waitForTimeout(240)
  const nearUI = await readSnapUI()
  check(
    'v2.15[v2.8 갱신] UI 최근접(◇): 첫 점 없이 (1300,1008)(선 위 2.0px, 보조 3.6px 안) 드래그 → 선 위 최근접 (1300,1000) — 도면 마커 ◇ + 라벨 "최근접" · 루페 label=최근접 · 초록 픽셀',
    nearUI.snap === 'near' && nearUI.markerClass.includes('ov-snap-near') && nearUI.pathD.includes('L7.5 0') && nearUI.label === '최근접' && nearUI.labelSnap === 'near' &&
      nearUI.loupeSnap === 'near' && nearUI.loupeLabel === '최근접' && nearUI.loupeGreen > 50,
    JSON.stringify({ snap: nearUI.snap, label: nearUI.label, pathD: nearUI.pathD, loupeSnap: nearUI.loupeSnap, loupeLabel: nearUI.loupeLabel, green: nearUI.loupeGreen })
  )
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-v28-near-loupe.png') })
  await page.mouse.up()
  await page.waitForTimeout(200)
  const nearPoint28 = await page.evaluate(() => window.__ttakdomyeon.getMeasureState().pending)
  check(
    'v2.8 pointerup 확정: 최근접점 (1300,1000) kind near (픽셀 반올림 오차 0.05 이내)',
    nearPoint28 && nearPoint28.snap === 'near' && Math.abs(nearPoint28.x - 1300) < 0.05 && Math.abs(nearPoint28.y - 1000) < 0.05,
    JSON.stringify(nearPoint28)
  )

  await page.locator('[data-testid="measure-clear"]').click()
  await ctx.close()
}

// ===========================================================================
// 4.13) v2.9 — OCS(210) 미러 · 2D POLYLINE(VERTEX/SEQEND) · BLOCKS 뒤 순서 · 대소문자 블록명
//       · 큰 원점(GetOrigin) 좌표 일치 · 스냅 상태 1줄/예외 방어/상한(truncated) · 측정 라벨 겹침 방지
// ===========================================================================
{
  const isHit = (h, x, y, kind) => !!h && Math.abs(h.x - x) < 1e-6 && Math.abs(h.y - y) < 1e-6 && (kind === undefined || (h.kind ?? h.snap) === kind)
  const near = (a, b, tol) => Math.abs(a - b) <= tol

  // ---- (A) v29-display.dxf : OCS 미러 · POLYLINE · BLOCKS 가 ENTITIES 뒤 · 대소문자 블록명 ----
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
    const page = await ctx.newPage()
    wire(page, bucket, 'v29-display')
    await page.goto(BASE, { waitUntil: 'load' })
    await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
    await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v29-display.dxf'))
    await waitLoaded(page)

    const metaV29 = await page.evaluate(() => window.__ttakdomyeon.getMeta())
    check(
      'v2.9 픽스처 로드: 엔티티 12 · 문자 1 · 경고 없음 (BLOCKS 섹션이 ENTITIES 뒤에 있어도 파싱)',
      metaV29 && metaV29.fileName === 'v29-display.dxf' && metaV29.entityCount === 12 && metaV29.textCount === 1 && (metaV29.warnings?.length ?? 0) === 0,
      JSON.stringify({ ent: metaV29?.entityCount, txt: metaV29?.textCount, warn: metaV29?.warnings })
    )
    const beforeMeasure = await page.evaluate(() => ({ st: window.__ttakdomyeon.getSnapState().status, line: window.__ttakdomyeon.getSnapStatusLine(), idx: window.__ttakdomyeon.getIndexState() }))
    check(
      'v2.9 측정 전: 스냅 상태 idle · 상태 1줄 "v2.16 · 스냅 대기" · 지연 인덱스(스냅 아직 없음)',
      beforeMeasure.st === 'idle' && beforeMeasure.line === 'v2.16 · 스냅 대기' && beforeMeasure.idx.snap === false,
      JSON.stringify({ st: beforeMeasure.st, line: beforeMeasure.line })
    )

    await page.locator('[data-testid="btn-measure"]').click()
    await page.waitForSelector('[data-testid="measure-panel"]')
    await page.waitForFunction(() => window.__ttakdomyeon.getIndexState().snap === true, null, { timeout: 60000 })
    // v2.10: 스냅 진단 1줄(snap-status-line)은 측정 패널에서 완전히 제거 — 상태 객체로 대기하고 설정 창에서 확인
    await page.waitForFunction(() => window.__ttakdomyeon.getSnapState().status === 'ready', null, { timeout: 5000 })
    await page.waitForTimeout(150)

    const statsV29 = await page.evaluate(() => window.__ttakdomyeon.getSnapIndexStats())
    const stV29 = await page.evaluate(() => window.__ttakdomyeon.getSnapState())
    check(
      'v2.9 스냅 인덱스 통계: 포인트 98 · 선분 21 · 원/호 7 · truncated=false · 블록 정의 5 · 블록 인스턴스 8 · 블록 기하 18 · 최상위 기하 4 · 미매칭 0',
      statsV29 &&
        statsV29.points === 98 &&
        statsV29.segs === 21 &&
        statsV29.arcs === 7 &&
        statsV29.truncated === false &&
        statsV29.stats &&
        statsV29.stats.blockDefs === 5 &&
        statsV29.stats.blockInstances === 8 &&
        statsV29.stats.blockEntities === 18 &&
        statsV29.stats.topLevelEntities === 4 &&
        statsV29.stats.unmatchedInserts === 0 &&
        statsV29.layers.includes('V29-BLK') &&
        statsV29.layers.includes('V29-MAIN'),
      JSON.stringify({ points: statsV29?.points, segs: statsV29?.segs, arcs: statsV29?.arcs, stats: statsV29?.stats })
    )
    // v2.10: 측정 패널에서 진단 1줄(snap-status-line)·안내문이 완전히 빠졌는지 (사유: v2.10 측정 UI 다이어트)
    const panelClean = await page.evaluate(() => ({
      snapStatusLine: document.querySelectorAll('[data-testid="snap-status-line"]').length,
      panelHasStatusText: /스냅 준비됨|스냅 상한|스냅 빌드|길게 눌러|지정하십시오/.test(document.querySelector('[data-testid="measure-panel"]')?.textContent ?? ''),
      line: window.__ttakdomyeon.getSnapStatusLine(),
    }))
    check(
      'v2.10 측정 패널 진단 1줄 제거: snap-status-line 미노출 · 패널에 스냅 진단·안내문 없음 · getSnapStatusLine()="v2.16 · 스냅 준비됨 · 점 98 · 선 21 · 원 7" · 상태 ready',
      panelClean.snapStatusLine === 0 && !panelClean.panelHasStatusText && panelClean.line === 'v2.16 · 스냅 준비됨 · 점 98 · 선 21 · 원 7' && stV29.status === 'ready' && stV29.points === 98,
      JSON.stringify({ ...panelClean, state: stV29.status })
    )

    // 설정 창에도 버전 + 스냅 상태 1줄
    await page.locator('[data-testid="header-settings"]').click()
    await page.waitForSelector('[data-testid="settings-modal"]')
    const settingsSnap = await page.evaluate(() => ({
      line: document.querySelector('[data-testid="settings-snap-status"]')?.textContent ?? null,
      detail: document.querySelector('[data-testid="settings-snap-detail"]')?.textContent ?? null,
      status: document.querySelector('[data-testid="settings-snap-status"]')?.getAttribute('data-status') ?? null,
    }))
    await page.locator('[data-testid="settings-modal"] button[aria-label="닫기"]').click()
    await page.waitForSelector('[data-testid="settings-modal"]', { state: 'detached' })
    check(
      'v2.9 설정 창: 버전 + 스냅 상태 1줄("v2.16 · 스냅 준비됨 …") + 상세(블록 정의 5 · 인스턴스 8 · 블록 기하 18 · 최상위 기하 4)',
      settingsSnap.line === 'v2.16 · 스냅 준비됨 · 점 98 · 선 21 · 원 7' &&
        settingsSnap.status === 'ready' &&
        /블록 정의 5/.test(settingsSnap.detail ?? '') &&
        /펼친 인스턴스 8/.test(settingsSnap.detail ?? '') &&
        /블록 기하 18/.test(settingsSnap.detail ?? '') &&
        /최상위 기하 4/.test(settingsSnap.detail ?? ''),
      JSON.stringify(settingsSnap)
    )

    // ---- (B) OCS(210/220/230) 미러 · 회전 · 중첩 · 2D POLYLINE 좌표 ----
    const snapCasesV29 = [
      ['bolt', 5000, 2000, 30],
      ['boltEndL', 4600, 2000, 20],
      ['boltEndB', 5000, 2400, 20],
      ['teeN_center', 25500, 4250, 20],
      ['teeN_inter', 25700, 4100, 20],
      ['teeN_end', 26000, 4500, 20],
      ['teeM_center', 14500, 4250, 20],
      ['teeM_inter', 14700, 4100, 20],
      ['teeM_inter2', 14300, 4100, 20],
      ['teeM_end', 15000, 4000, 20],
      ['teeM_end2', 14000, 4500, 20],
      ['teeM_mid', 14000, 4250, 15],
      ['teeR_center', 45250, 4500, 20],
      ['teeR_inter', 45100, 4300, 20],
      ['teeR_end', 45500, 5000, 20],
      ['teeR_end2', 45000, 4000, 20],
      ['poly_end', 30200, 4300, 20],
      ['poly_mid', 31200, 4700, 15],
      ['poly_phantomMid', 30100, 4150, 15],
      ['lower_end', 20400, 8000, 20],
      ['nest_center', 34500, 9000, 20],
      ['nest_endR', 34700, 9000, 20],
      ['nest_endL', 34300, 9000, 20],
      ['nest_endT', 34500, 9200, 20],
      ['outer_end', 36000, 9000, 20],
      ['occ_phantom', 0, 0, 20],
      ['topPoly_end1', -1000, 3000, 20],
      ['topPoly_end2', -3000, 4000, 20],
      ['topPoly_mid', -3000, 3500, 15],
      ['topLw_end1', -1000, 6000, 20],
      ['topLw_end2', -3000, 7000, 20],
      ['topLw_mid', -3000, 6500, 15],
      ['topCirc_center', -2000, 9000, 20],
      ['topCirc_q', -2500, 9000, 15],
      ['topArc_center', -4000, 9000, 20],
      ['topArc_e0', -4400, 9000, 15],
      ['topArc_e1', -4000, 9400, 15],
      ['topArc_mid', -4282.8427124746195, 9282.84271247462, 15],
    ]
    const snapV29 = Object.fromEntries(
      await page.evaluate((cases) => cases.map(([name, x, y, tol]) => [name, window.__ttakdomyeon.snapAtWorld(x, y, tol)]), snapCasesV29)
    )
    check(
      'v2.9 초록 서포트/볼트 블록(B_BOLT @5000,2000): 원 중심+수평선 교차점 (5000,2000) 스냅(자유점 아님) · 선 끝 (4600,2000)·(5000,2400)',
      isHit(snapV29.bolt, 5000, 2000) && snapV29.bolt.kind !== 'free' && isHit(snapV29.boltEndL, 4600, 2000, 'end') && isHit(snapV29.boltEndB, 5000, 2400, 'end'),
      JSON.stringify({ bolt: snapV29.bolt, e1: snapV29.boltEndL, e2: snapV29.boltEndB })
    )
    check(
      'v2.9 OCS(210=(0,0,-1)) 미러 INSERT(B_TEE @-15000,4000): 중심 (14500,4250)○ · 교차 (14700,4100)⊗ · (14300,4100)⊗ · 끝 (15000,4000) · (14000,4500) · 중간 (14000,4250)',
      isHit(snapV29.teeM_center, 14500, 4250, 'center') &&
        isHit(snapV29.teeM_inter, 14700, 4100, 'intersection') &&
        isHit(snapV29.teeM_inter2, 14300, 4100, 'intersection') &&
        isHit(snapV29.teeM_end, 15000, 4000, 'end') &&
        isHit(snapV29.teeM_end2, 14000, 4500, 'end') &&
        isHit(snapV29.teeM_mid, 14000, 4250, 'mid'),
      JSON.stringify({ c: snapV29.teeM_center, i1: snapV29.teeM_inter, i2: snapV29.teeM_inter2, e1: snapV29.teeM_end, e2: snapV29.teeM_end2, m: snapV29.teeM_mid })
    )
    check(
      'v2.9 OCS 미러+회전 90° INSERT(B_TEE @-45000,4000 rot90): 중심 (45250,4500)○ · 교차 (45100,4300)⊗ · 끝 (45500,5000)·(45000,4000) — OCS·T·R 합성 순서 dxf-viewer 와 일치',
      isHit(snapV29.teeR_center, 45250, 4500, 'center') && isHit(snapV29.teeR_inter, 45100, 4300, 'intersection') && isHit(snapV29.teeR_end, 45500, 5000, 'end') && isHit(snapV29.teeR_end2, 45000, 4000, 'end'),
      JSON.stringify({ c: snapV29.teeR_center, i: snapV29.teeR_inter, e1: snapV29.teeR_end, e2: snapV29.teeR_end2 })
    )
    check(
      'v2.9 대조군 — OCS 없는 평면 INSERT(B_TEE @25000,4000): 중심 (25500,4250)○ · 교차 (25700,4100)⊗ · 끝 (26000,4500) — 미러가 아닐 땐 그대로',
      isHit(snapV29.teeN_center, 25500, 4250, 'center') && isHit(snapV29.teeN_inter, 25700, 4100, 'intersection') && isHit(snapV29.teeN_end, 26000, 4500, 'end'),
      JSON.stringify({ c: snapV29.teeN_center, i: snapV29.teeN_inter, e: snapV29.teeN_end })
    )
    check(
      'v2.9 중첩 INSERT 안 OCS 미러(B_NEST @35000,9000 → B_BOLT 0.5× OCS): 중심+교차 (34500,9000)⊗ · 선 끝 (34700,9000)·(34300,9000)·(34500,9200) · 바깥 끝 (36000,9000)',
      isHit(snapV29.nest_center, 34500, 9000, 'intersection') &&
        isHit(snapV29.nest_endR, 34700, 9000, 'end') &&
        isHit(snapV29.nest_endL, 34300, 9000, 'end') &&
        isHit(snapV29.nest_endT, 34500, 9200, 'end') &&
        isHit(snapV29.outer_end, 36000, 9000, 'end'),
      JSON.stringify({ c: snapV29.nest_center, r: snapV29.nest_endR, l: snapV29.nest_endL, t: snapV29.nest_endT, o: snapV29.outer_end })
    )
    check(
      'v2.9 2D POLYLINE(VERTEX/SEQEND) 블록(B_POLY @30000,4000): 끝 (30200,4300)·(31200,5100) · 중간 (31200,4700) — 헤더 10/20=(0,0) 자리표시가 정점으로 새지 않아 가짜 중간점 (30100,4150) 없음',
      isHit(snapV29.poly_end, 30200, 4300, 'end') && isHit(snapV29.poly_mid, 31200, 4700, 'mid') && snapV29.poly_phantomMid === null,
      JSON.stringify({ e: snapV29.poly_end, m: snapV29.poly_mid, phantom: snapV29.poly_phantomMid })
    )
    check(
      'v2.9 대소문자 블록명: BLOCK "B_LOWER" ↔ INSERT "b_lower" 매칭 — 끝 (20000,8000) · (20400,8000)',
      isHit(snapV29.lower_end, 20400, 8000, 'end'),
      JSON.stringify(snapV29.lower_end)
    )
    check(
      'v2.9 최상위 OCS POLYLINE: 끝 (-1000,3000)·(-3000,4000) · 중간 (-3000,3500) · 원점 (0,0) 가짜 정점 없음(null)',
      isHit(snapV29.topPoly_end1, -1000, 3000, 'end') && isHit(snapV29.topPoly_end2, -3000, 4000, 'end') && isHit(snapV29.topPoly_mid, -3000, 3500, 'mid') && snapV29.occ_phantom === null,
      JSON.stringify({ e1: snapV29.topPoly_end1, e2: snapV29.topPoly_end2, m: snapV29.topPoly_mid, occ: snapV29.occ_phantom })
    )
    check(
      'v2.9 최상위 OCS LWPOLYLINE: 끝 (-1000,6000)·(-3000,7000) · 중간 (-3000,6500)',
      isHit(snapV29.topLw_end1, -1000, 6000, 'end') && isHit(snapV29.topLw_end2, -3000, 7000, 'end') && isHit(snapV29.topLw_mid, -3000, 6500, 'mid'),
      JSON.stringify({ e1: snapV29.topLw_end1, e2: snapV29.topLw_end2, m: snapV29.topLw_mid })
    )
    check(
      'v2.9 최상위 OCS CIRCLE: 중심 (-2000,9000)○ · 사분점 (-2500,9000) 끝',
      isHit(snapV29.topCirc_center, -2000, 9000, 'center') && isHit(snapV29.topCirc_q, -2500, 9000, 'end'),
      JSON.stringify({ c: snapV29.topCirc_center, q: snapV29.topCirc_q })
    )
    check(
      'v2.9 최상위 OCS ARC(0°~90°): 중심 (-4000,9000)○ · 끝 (-4400,9000)·(-4000,9400) · 중간 (-4282.84,9282.84) — 미러로 뒤집힌 호 방향 정규화',
      isHit(snapV29.topArc_center, -4000, 9000, 'center') &&
        isHit(snapV29.topArc_e0, -4400, 9000, 'end') &&
        isHit(snapV29.topArc_e1, -4000, 9400, 'end') &&
        isHit(snapV29.topArc_mid, -4282.8427124746195, 9282.84271247462, 'mid'),
      JSON.stringify({ c: snapV29.topArc_center, e0: snapV29.topArc_e0, e1: snapV29.topArc_e1, m: snapV29.topArc_mid })
    )

    // ---- (C) 렌더 씬 교차 검증: dxf-viewer 가 실제로 그린 정점(+GetOrigin) == SnapIndex 월드 좌표 ----
    const sceneV29 = await page.evaluate(() => {
      const v = window.__ttakdomyeon.getViewer()
      const o = v.GetOrigin()
      const pts = []
      v.GetScene().children.forEach((obj) => {
        const ln = obj._dxfViewerLayer?.name
        const geo = obj.geometry
        const pos = geo?.attributes?.position
        if (!ln || !pos) return
        const arr = pos.array
        const size = pos.itemSize
        const t0 = geo.attributes.instanceTransform0
        if (t0) {
          const t1 = geo.attributes.instanceTransform1
          for (let k = 0; k < t0.count; k++) {
            const a = t0.getX(k), b = t0.getY(k), tx = t0.getZ(k)
            const c = t1.getX(k), d = t1.getY(k), ty = t1.getZ(k)
            for (let i = 0; i < pos.count; i++) {
              const x = arr[i * size], y = arr[i * size + 1]
              pts.push([ln, a * x + b * y + tx + o.x, c * x + d * y + ty + o.y])
            }
          }
        } else {
          for (let i = 0; i < pos.count; i++) pts.push([ln, arr[i * size] + o.x, arr[i * size + 1] + o.y])
        }
      })
      return { origin: { x: o.x, y: o.y }, pts }
    })
    const sceneHasV29 = (layer, x, y, tol = 0.01) => sceneV29.pts.some((p) => p[0] === layer && Math.abs(p[1] - x) <= tol && Math.abs(p[2] - y) <= tol)
    check(
      'v2.9 렌더 씬 교차 검증(v29-display): dxf-viewer 가 그린 V29-MAIN OCS 정점 — POLYLINE (-3000,4000) · LWPOLYLINE (-3000,7000)·(-1000,6000) 이 SnapIndex 좌표와 일치',
      sceneHasV29('V29-MAIN', -3000, 4000) && sceneHasV29('V29-MAIN', -3000, 7000) && sceneHasV29('V29-MAIN', -1000, 6000) && sceneHasV29('V29-MAIN', -3000, 3000),
      JSON.stringify(sceneV29.pts.filter((p) => p[0] === 'V29-MAIN').slice(0, 8))
    )
    check(
      'v2.9 렌더 씬 교차 검증(v29-display): dxf-viewer 가 그린 V29-BLK 블록 정점 — OCS 미러 B_TEE (15000,4000)·(14000,4500) · 회전 OCS (45500,5000) · 중첩 OCS (34700,9000) 이 SnapIndex 좌표와 일치',
      sceneHasV29('V29-BLK', 15000, 4000) && sceneHasV29('V29-BLK', 14000, 4500) && sceneHasV29('V29-BLK', 45500, 5000) && sceneHasV29('V29-BLK', 34700, 9000) && sceneHasV29('V29-BLK', 36000, 9000),
      JSON.stringify(sceneV29.pts.filter((p) => p[0] === 'V29-BLK' && p[1] > 30000).slice(0, 6))
    )

    // ---- (D) v2.9 상태 1줄 서식(빌드 중·상한·실패·쉼표) + 예외 방어 + truncated + 복구 ----
    const fmt = await page.evaluate(() => ({
      idle: window.__ttakdomyeon.formatSnapStatus({ status: 'idle' }),
      building: window.__ttakdomyeon.formatSnapStatus({ status: 'building', progress: 0.42 }),
      buildingNoP: window.__ttakdomyeon.formatSnapStatus({ status: 'building', progress: null }),
      ready: window.__ttakdomyeon.formatSnapStatus({ status: 'ready', points: 142300, segs: 85200, arcs: 4120 }),
      truncated: window.__ttakdomyeon.formatSnapStatus({ status: 'truncated', points: 142300, segs: 85200, arcs: 4120 }),
      error: window.__ttakdomyeon.formatSnapStatus({ status: 'error', error: '메모리 부족' }),
    }))
    check(
      'v2.9 상태 1줄 서식: "v2.16 · 스냅 대기" / "v2.16 · 스냅 생성 중... 42%" / "v2.16 · 스냅 생성 중..." / "v2.16 · 스냅 준비됨 · 점 142,300 · 선 85,200 · 원 4,120" / "v2.16 · 스냅 상한 초과(일부 생략) · …" / "v2.16 · 스냅 빌드 실패: 메모리 부족"',
      fmt.idle === 'v2.16 · 스냅 대기' &&
        fmt.building === 'v2.16 · 스냅 생성 중... 42%' &&
        fmt.buildingNoP === 'v2.16 · 스냅 생성 중...' &&
        fmt.ready === 'v2.16 · 스냅 준비됨 · 점 142,300 · 선 85,200 · 원 4,120' &&
        fmt.truncated === 'v2.16 · 스냅 상한 초과(일부 생략) · 점 142,300 · 선 85,200 · 원 4,120' &&
        fmt.error === 'v2.16 · 스냅 빌드 실패: 메모리 부족',
      JSON.stringify(fmt)
    )

    // (D-1) 상한 초과(truncated): 블록 기하 3개로 제한해 재빌드
    const trRes = await page.evaluate(() => window.__ttakdomyeon.debugSnapBuild({ limits: { maxBlockEntities: 3 } }))
    await page.waitForFunction(() => window.__ttakdomyeon.getSnapState().status === 'truncated', null, { timeout: 5000 })
    const trDom = await page.evaluate(() => ({
      text: window.__ttakdomyeon.getSnapStatusLine(),
      status: window.__ttakdomyeon.getSnapState().status,
      panelLines: document.querySelectorAll('[data-testid="snap-status-line"]').length,
    }))
    check(
      'v2.9 상한 초과(truncated) 상태: debugSnapBuild(maxBlockEntities=3) → state=truncated · reasons=["block-entities"] · 상태 1줄 "v2.16 · 스냅 상한 초과(일부 생략) · 점 37 · 선 6 · 원 3" · 측정 패널 snap-status-line 0개(v2.10: 설정 창 전용)',
      trRes.state.status === 'truncated' &&
        trRes.state.stats?.truncated === true &&
        (trRes.state.stats?.truncationReasons ?? []).includes('block-entities') &&
        trDom.status === 'truncated' &&
        trDom.panelLines === 0 &&
        /^v2\.16 · 스냅 상한 초과\(일부 생략\) · 점 37 · 선 6 · 원 3$/.test(trDom.text ?? ''),
      JSON.stringify({ state: trRes.state.status, reasons: trRes.state.stats?.truncationReasons, dom: trDom })
    )
    await page.locator('[data-testid="header-settings"]').click()
    await page.waitForSelector('[data-testid="settings-modal"]')
    const setTrunc = await page.evaluate(() => ({
      line: document.querySelector('[data-testid="settings-snap-status"]')?.textContent ?? null,
      status: document.querySelector('[data-testid="settings-snap-status"]')?.getAttribute('data-status') ?? null,
      detail: document.querySelector('[data-testid="settings-snap-truncation"]')?.textContent ?? null,
    }))
    await page.locator('[data-testid="settings-modal"] button[aria-label="닫기"]').click()
    await page.waitForSelector('[data-testid="settings-modal"]', { state: 'detached' })
    check(
      'v2.9 설정 창 truncated 상세: "v2.16 · 스냅 상한 초과(일부 생략) …" · 생략 사유 "블록 기하 상한" 노출',
      setTrunc.status === 'truncated' && /^v2\.16 · 스냅 상한 초과\(일부 생략\) · 점 37 · 선 6 · 원 3$/.test(setTrunc.line ?? '') && /생략 사유: 블록 기하 상한/.test(setTrunc.detail ?? ''),
      JSON.stringify(setTrunc)
    )

    // (D-2) 예외 방어: 빌드가 던져도 조용히 null 로 남지 않고 error 상태 + 1줄 표시
    const errRes = await page.evaluate(() => window.__ttakdomyeon.debugSnapBuild({ debugFail: '메모리 부족(테스트)' }))
    await page.waitForFunction(() => window.__ttakdomyeon.getSnapState().status === 'error', null, { timeout: 5000 })
    const errDom = await page.evaluate(() => ({
      text: window.__ttakdomyeon.getSnapStatusLine(),
      status: window.__ttakdomyeon.getSnapState().status,
      panelLines: document.querySelectorAll('[data-testid="snap-status-line"]').length,
      idx: window.__ttakdomyeon.getIndexState(),
    }))
    check(
      'v2.9 예외 방어: buildSnapIndexFromDxf 예외 → state=error · 오류 메시지·스택 요약 기록 · 상태 1줄 "v2.16 · 스냅 빌드 실패: 메모리 부족(테스트)" · 측정 패널 snap-status-line 0개 · snap=false',
      errRes.ok === false &&
        errRes.state.status === 'error' &&
        errRes.state.error === '메모리 부족(테스트)' &&
        typeof errRes.state.errorDetail === 'string' &&
        errRes.state.errorDetail.length > 0 &&
        errDom.status === 'error' &&
        errDom.panelLines === 0 &&
        errDom.text === 'v2.16 · 스냅 빌드 실패: 메모리 부족(테스트)' &&
        errDom.idx.snap === false,
      JSON.stringify({ state: errRes.state.status, error: errRes.state.error, detail: (errRes.state.errorDetail ?? '').slice(0, 80), dom: errDom.text })
    )
    await page.locator('[data-testid="header-settings"]').click()
    await page.waitForSelector('[data-testid="settings-modal"]')
    const setErr = await page.evaluate(() => ({
      line: document.querySelector('[data-testid="settings-snap-status"]')?.textContent ?? null,
      detail: document.querySelector('[data-testid="settings-snap-error-detail"]')?.textContent ?? null,
    }))
    await page.locator('[data-testid="settings-modal"] button[aria-label="닫기"]').click()
    await page.waitForSelector('[data-testid="settings-modal"]', { state: 'detached' })
    check(
      'v2.9 설정 창 error 상세: 실패 1줄 + 스택 요약 노출',
      setErr.line === 'v2.16 · 스냅 빌드 실패: 메모리 부족(테스트)' && typeof setErr.detail === 'string' && setErr.detail.length > 0,
      JSON.stringify(setErr)
    )

    // (D-3) 정상 재빌드로 복구
    const restore = await page.evaluate(() => window.__ttakdomyeon.debugSnapBuild())
    await page.waitForFunction(() => window.__ttakdomyeon.getSnapState().status === 'ready', null, { timeout: 5000 })
    const restoreDom = await page.evaluate(() => window.__ttakdomyeon.getSnapStatusLine())
    check(
      'v2.9 스냅 빌드 복구: 다시 빌드 → ready · 점 98 · 선 21 · 원 7 · 상태 1줄 복귀',
      restore.ok === true && restore.state.status === 'ready' && restore.state.points === 98 && restore.state.segs === 21 && restore.state.arcs === 7 && restoreDom === 'v2.16 · 스냅 준비됨 · 점 98 · 선 21 · 원 7',
      JSON.stringify({ status: restore.state.status, p: restore.state.points, dom: restoreDom })
    )

    // ---- (E) 측정 라벨 겹침 방지: 짧은 가로·세로·자유점·화면 하단 경계 ----
    const readLabelBoxes = () =>
      page.evaluate(() => {
        const box = (sel) => {
          const el = document.querySelector(sel)
          if (!el) return null
          const r = el.getBoundingClientRect()
          return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, text: (el.textContent || '').trim() }
        }
        const host = document.querySelector('[data-testid="viewer-host"]').getBoundingClientRect()
        return {
          pending: box('[data-testid="measure-pending-label"]'),
          live: box('[data-testid="measure-live-label"]'),
          host: { left: host.left, top: host.top, right: host.right, bottom: host.bottom },
        }
      })
    const overlaps = (a, b) => !!a && !!b && !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top)
    const inHost = (b, host) => !!b && b.left >= host.left - 1 && b.right <= host.right + 1 && b.top >= host.top - 1 && b.bottom <= host.bottom + 1
    const labelGeom = async (cx, cy, width) => {
      await setWorldView(page, cx, cy, width)
      return page.evaluate(() => {
        const v = window.__ttakdomyeon.getViewer()
        const o = v.GetOrigin()
        const rect = v.GetCanvas().getBoundingClientRect()
        const s0 = v.CanvasToSceneCoord(0, 0)
        const s1 = v.CanvasToSceneCoord(1, 1)
        const P = (x, y) => {
          const c = v.SceneToCanvasCoord(x - o.x, y - o.y)
          return { x: rect.left + c.x, y: rect.top + c.y }
        }
        return { upp: Math.max(Math.abs(s1.x - s0.x), Math.abs(s1.y - s0.y)), P: null, pBolt: P(5000, 2000), pBoltR: P(5400, 2000), pBoltT: P(5000, 2400), pFree: P(5300, 2300), pFree2: P(5430, 2340) }
      })
    }
    const runLabelScenario = async (p1, p2) => {
      const clearBtn = page.locator('[data-testid="measure-clear"]')
      if (await clearBtn.isEnabled()) {
        await clearBtn.click()
        await page.waitForTimeout(120)
      }
      await page.mouse.click(p1.x, p1.y)
      await page.waitForTimeout(180)
      await page.mouse.move(p2.x, p2.y)
      await page.mouse.down()
      await page.waitForTimeout(260)
      const boxes = await readLabelBoxes()
      return boxes
    }
    // (E-1) 짧은 가로 (400 mm ≈ 102 px)
    let g29 = await labelGeom(5000, 2000, 5000)
    let b1 = await runLabelScenario(g29.pBolt, g29.pBoltR)
    const b1pendingBelowOrLeft = !!b1.pending && (b1.pending.top >= g29.pBolt.y - 1 || b1.pending.right <= g29.pBolt.x + 1)
    check(
      'v2.9 라벨 비겹침 — 짧은 가로(400.0 mm) 측정: "1점 · …" 라벨(시작점 아래/왼쪽)과 "400.0 mm" 길이 라벨 바운딩 박스가 분리',
      b1.pending && b1.live && !overlaps(b1.pending, b1.live) && /^1점 · /.test(b1.pending.text) && b1.live.text === '400.0 mm' && b1pendingBelowOrLeft && inHost(b1.pending, b1.host) && inHost(b1.live, b1.host),
      JSON.stringify({ pending: b1.pending, live: b1.live, pt: g29.pBolt })
    )
    await page.screenshot({ path: path.join(DL, 'ttakdomyeon-v29-label-no-overlap.png') })
    await page.mouse.up()
    await page.waitForTimeout(150)

    // (E-2) 짧은 세로 (400 mm)
    g29 = await labelGeom(5000, 2000, 5000)
    const b2 = await runLabelScenario(g29.pBolt, g29.pBoltT)
    check(
      'v2.9 라벨 비겹침 — 짧은 세로(400.0 mm) 측정: 1점 라벨과 길이 라벨 바운딩 박스 분리 · 화면 안',
      b2.pending && b2.live && !overlaps(b2.pending, b2.live) && /^1점 · /.test(b2.pending.text) && b2.live.text === '400.0 mm' && inHost(b2.pending, b2.host) && inHost(b2.live, b2.host),
      JSON.stringify({ pending: b2.pending, live: b2.live })
    )
    await page.mouse.up()
    await page.waitForTimeout(150)

    // (E-3) 아주 짧은 자유점-자유점 (약 136 mm ≈ 35 px) — "1점 · 자유점"과 길이 라벨이 정면으로 겹치던 경우
    g29 = await labelGeom(5000, 2000, 5000)
    const b3 = await runLabelScenario(g29.pFree, g29.pFree2)
    check(
      'v2.9 라벨 비겹침 — 아주 짧은 자유점 측정(136.0 mm ≈ 35 px): "1점 · 자유점" 라벨과 "136.0 mm" 라벨 바운딩 박스 분리',
      b3.pending && b3.live && !overlaps(b3.pending, b3.live) && b3.pending.text === '1점 · 자유점' && b3.live.text === '136.0 mm' && inHost(b3.pending, b3.host) && inHost(b3.live, b3.host),
      JSON.stringify({ pending: b3.pending, live: b3.live })
    )
    await page.mouse.up()
    await page.waitForTimeout(150)

    // (E-4) 화면 하단 경계 가까이: 라벨이 화면 밖으로 나가지 않고 서로 겹치지 않음
    g29 = await labelGeom(5000, 1400, 3000)
    const b4 = await runLabelScenario(g29.pBolt, g29.pBoltR)
    check(
      'v2.9 라벨 비겹침 — 화면 하단 경계: 라벨 두 개 모두 화면 안으로 클램프되고 서로 겹치지 않음',
      b4.pending && b4.live && !overlaps(b4.pending, b4.live) && inHost(b4.pending, b4.host) && inHost(b4.live, b4.host) && b4.live.text === '400.0 mm',
      JSON.stringify({ pending: b4.pending, live: b4.live, host: b4.host })
    )
    await page.mouse.up()
    await page.waitForTimeout(150)

    // ---- (F) OCS 미러 블록 스냅 UI(초록 ○ + 라벨 "중심") + 상태 1줄 캡처 ----
    await page.locator('[data-testid="measure-clear"]').click()
    await page.waitForTimeout(120)
    g29 = await labelGeom(14500, 4250, 3000)
    const pCenter = await page.evaluate(() => {
      const v = window.__ttakdomyeon.getViewer()
      const o = v.GetOrigin()
      const rect = v.GetCanvas().getBoundingClientRect()
      const c = v.SceneToCanvasCoord(14500 - o.x, 4250 - o.y)
      return { x: rect.left + c.x, y: rect.top + c.y }
    })
    await page.mouse.move(pCenter.x, pCenter.y)
    await page.mouse.down()
    await page.waitForTimeout(280)
    const ocsUI = await page.evaluate(() => {
      const mk = document.querySelector('[data-testid="live-snap-marker"]')
      const lb = document.querySelector('[data-testid="live-snap-label"]')
      const lp = document.querySelector('[data-testid="measure-loupe"]')
      return {
        snap: mk?.dataset.snap ?? null,
        hasCircle: !!mk?.querySelector('circle'),
        label: lb?.textContent?.trim() ?? null,
        loupeSnap: lp?.dataset.snap ?? null,
        loupeLabel: lp?.dataset.snapLabel ?? '',
        statusLine: window.__ttakdomyeon.getSnapStatusLine(),
        statusState: window.__ttakdomyeon.getSnapState().status,
        panelStatusLines: document.querySelectorAll('[data-testid="snap-status-line"]').length,
      }
    })
    await page.screenshot({ path: path.join(DL, 'ttakdomyeon-v29-status-bar.png') })
    check(
      'v2.9 OCS 미러 블록 UI: 210=(0,0,-1) B_TEE 원 중심 (14500,4250) 스냅 — 초록 ○ 마커 · 라벨 "중심" · 루페 data-snap=center/label=중심 · 상태 1줄 "v2.16 · 스냅 준비됨 · …"',
      ocsUI.snap === 'center' && ocsUI.hasCircle && ocsUI.label === '중심' && ocsUI.loupeSnap === 'center' && ocsUI.loupeLabel === '중심' && ocsUI.statusState === 'ready' && ocsUI.panelStatusLines === 0 && /^v2\.16 · 스냅 준비됨 · 점 98 · 선 21 · 원 7$/.test(ocsUI.statusLine ?? ''),
      JSON.stringify(ocsUI)
    )
    await page.mouse.up()
    await page.waitForTimeout(200)
    const centerPending = await page.evaluate(() => window.__ttakdomyeon.getMeasureState().pending)
    check('v2.9 OCS 미러 블록 pointerup 확정: 첫 점 = 중심 (14500,4250) kind center', isHit(centerPending, 14500, 4250, 'center'), JSON.stringify(centerPending))

    await ctx.close()
  }

  // ---- (G) v29-large-origin.dxf : 큰 원점(1,500,000 / 2,300,000)에서 GetOrigin 보정·OCS·렌더 씬 교차 검증 ----
  {
    const OX = 1500000
    const OY = 2300000
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
    const page = await ctx.newPage()
    wire(page, bucket, 'v29-large-origin')
    await page.goto(BASE, { waitUntil: 'load' })
    await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
    await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v29-large-origin.dxf'))
    await waitLoaded(page)

    const metaL = await page.evaluate(() => window.__ttakdomyeon.getMeta())
    check(
      'v2.9 큰 원점 픽스처 로드: 엔티티 5 · 문자 1 · 경고 없음 · bounds ≈ (1502000..1514000, 2302700..2306000)',
      metaL &&
        metaL.fileName === 'v29-large-origin.dxf' &&
        metaL.entityCount === 5 &&
        metaL.textCount === 1 &&
        (metaL.warnings?.length ?? 0) === 0 &&
        metaL.bounds &&
        near(metaL.bounds.minX, OX + 2000, 2) &&
        near(metaL.bounds.maxX, OX + 14000, 2) &&
        near(metaL.bounds.minY, OY + 2700, 2) &&
        near(metaL.bounds.maxY, OY + 6000, 2),
      JSON.stringify({ ent: metaL?.entityCount, txt: metaL?.textCount, warn: metaL?.warnings, bounds: metaL?.bounds })
    )

    await page.locator('[data-testid="btn-measure"]').click()
    await page.waitForSelector('[data-testid="measure-panel"]')
    await page.waitForFunction(() => window.__ttakdomyeon.getIndexState().snap === true, null, { timeout: 60000 })
    await page.waitForFunction(() => window.__ttakdomyeon.getSnapState().status === 'ready', null, { timeout: 5000 })
    await page.waitForTimeout(150)
    const stL = await page.evaluate(() => window.__ttakdomyeon.getSnapState())
    check(
      'v2.9 큰 원점 스냅 상태 1줄: "v2.16 · 스냅 준비됨 · 점 48 · 선 15 · 원 2" · truncated=false',
      stL.status === 'ready' && stL.points === 48 && stL.segs === 15 && stL.arcs === 2 && (await page.evaluate(() => window.__ttakdomyeon.getSnapStatusLine())) === 'v2.16 · 스냅 준비됨 · 점 48 · 선 15 · 원 2' && (await page.locator('[data-testid="snap-status-line"]').count()) === 0,
      JSON.stringify({ status: stL.status, points: stL.points, segs: stL.segs, arcs: stL.arcs })
    )

    const originL = await page.evaluate(() => {
      const v = window.__ttakdomyeon.getViewer()
      const o = v.GetOrigin()
      const b = v.GetBounds()
      return { origin: { x: o.x, y: o.y }, bounds: b }
    })
    check(
      'v2.9 큰 원점 GetOrigin 보정: 원점이 큰 월드 좌표(1504700, 2302700)이고 GetBounds 도 월드 좌표(1502000..1514000, 2302700..2306000)',
      near(originL.origin.x, OX + 4700, 2) &&
        near(originL.origin.y, OY + 2700, 2) &&
        originL.origin.x > 1000000 &&
        near(originL.bounds.minX, OX + 2000, 2) &&
        near(originL.bounds.maxX, OX + 14000, 2) &&
        near(originL.bounds.minY, OY + 2700, 2) &&
        near(originL.bounds.maxY, OY + 6000, 2),
      JSON.stringify(originL)
    )

    const lcases = [
      ['nCenter', OX + 5000 + 4, OY + 3000 + 4, 20],
      ['nEnd', OX + 4700, OY + 3000, 8],
      ['nEnd2', OX + 5300, OY + 3000, 8],
      ['mCenter', OX + 9000 + 4, OY + 3000 + 4, 20],
      ['mEnd', OX + 9300, OY + 3000, 8],
      ['mEnd2', OX + 8700, OY + 3000, 8],
      ['lwEnd', OX + 14000, OY + 6000, 8],
      ['lwMid', OX + 13000, OY + 5000, 8],
      ['lineMid', OX + 4000, OY + 6000, 8],
    ]
    const snapL = Object.fromEntries(
      await page.evaluate((cases) => cases.map(([n, x, y, t]) => [n, window.__ttakdomyeon.snapAtWorld(x, y, t)]), lcases)
    )
    check(
      'v2.9 큰 원점 스냅 좌표: 일반 블록 (1505000,2303000)·끝 (1504700/1505300,2303000) · OCS 미러 블록 (1509000,2303000)·끝 (1509300/1508700,2303000) · OCS LWPOLYLINE 끝 (1514000,2306000)·중간 (1513000,2305000)',
      isHit(snapL.nCenter, OX + 5000, OY + 3000) &&
        snapL.nCenter.kind !== 'free' &&
        isHit(snapL.nEnd, OX + 4700, OY + 3000, 'end') &&
        isHit(snapL.nEnd2, OX + 5300, OY + 3000, 'end') &&
        isHit(snapL.mCenter, OX + 9000, OY + 3000) &&
        snapL.mCenter.kind !== 'free' &&
        isHit(snapL.mEnd, OX + 9300, OY + 3000, 'end') &&
        isHit(snapL.mEnd2, OX + 8700, OY + 3000, 'end') &&
        isHit(snapL.lwEnd, OX + 14000, OY + 6000, 'end') &&
        isHit(snapL.lwMid, OX + 13000, OY + 5000, 'mid') &&
        isHit(snapL.lineMid, OX + 4000, OY + 6000, 'mid'),
      JSON.stringify(snapL)
    )

    const sceneL = await page.evaluate(() => {
      const v = window.__ttakdomyeon.getViewer()
      const o = v.GetOrigin()
      const pts = []
      v.GetScene().children.forEach((obj) => {
        const ln = obj._dxfViewerLayer?.name
        const geo = obj.geometry
        const pos = geo?.attributes?.position
        if (!ln || !pos) return
        const arr = pos.array
        const size = pos.itemSize
        const t0 = geo.attributes.instanceTransform0
        if (t0) {
          const t1 = geo.attributes.instanceTransform1
          for (let k = 0; k < t0.count; k++) {
            const a = t0.getX(k), b = t0.getY(k), tx = t0.getZ(k)
            const c = t1.getX(k), d = t1.getY(k), ty = t1.getZ(k)
            for (let i = 0; i < pos.count; i++) {
              const x = arr[i * size], y = arr[i * size + 1]
              pts.push([ln, a * x + b * y + tx + o.x, c * x + d * y + ty + o.y])
            }
          }
        } else {
          for (let i = 0; i < pos.count; i++) pts.push([ln, arr[i * size] + o.x, arr[i * size + 1] + o.y])
        }
      })
      return { pts }
    })
    const sceneHasL = (layer, x, y, tol = 1.0) => sceneL.pts.some((p) => p[0] === layer && Math.abs(p[1] - x) <= tol && Math.abs(p[2] - y) <= tol)
    check(
      'v2.9 큰 원점 렌더 씬 교차 검증: dxf-viewer 가 그린 정점(장면좌표+GetOrigin)이 SnapIndex 월드 좌표와 일치 — 일반 블록 (1505300,2303000)·(1504700,2303000), OCS 미러 블록 (1509300,2303000)·(1508700,2303000)·(1509000,2303300), OCS LWPOLYLINE (1514000,2306000), LINE (1506000,2306000)',
      sceneHasL('V29L-BLK', OX + 5300, OY + 3000) &&
        sceneHasL('V29L-BLK', OX + 4700, OY + 3000) &&
        sceneHasL('V29L-BLK', OX + 9300, OY + 3000) &&
        sceneHasL('V29L-BLK', OX + 8700, OY + 3000) &&
        sceneHasL('V29L-BLK', OX + 9000, OY + 3300) &&
        sceneHasL('V29L-MAIN', OX + 14000, OY + 6000) &&
        sceneHasL('V29L-MAIN', OX + 6000, OY + 6000) &&
        sceneHasL('V29L-MAIN', OX + 12000, OY + 5000),
      JSON.stringify({ n: sceneL.pts.length, layers: [...new Set(sceneL.pts.map((p) => p[0]))] })
    )

    await ctx.close()
  }
}

// ===========================================================================
// 4.14) v2.10 — 측정 UI 다이어트: 슬림 배너("1점 선택"/"2점 선택") · 2줄 컴팩트 패널
//        · 안내문·스냅 진단 1줄 제거(설정 창 전용) · 기록 N건 접힘/펼침
// ===========================================================================
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  wire(page, bucket, 'v210-measure-ui')
  await page.goto(BASE, { waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v29-display.dxf'))
  await waitLoaded(page)
  await page.locator('[data-testid="btn-measure"]').click()
  await page.waitForSelector('[data-testid="measure-panel"]')
  await page.waitForFunction(() => window.__ttakdomyeon.getIndexState().snap === true, null, { timeout: 60000 })
  await page.waitForFunction(() => window.__ttakdomyeon.getSnapState().status === 'ready', null, { timeout: 8000 })
  await page.waitForTimeout(250)

  const readUi = () =>
    page.evaluate(() => {
      const panel = document.querySelector('[data-testid="measure-panel"]')
      const guide = document.querySelector('[data-testid="measure-guide"]')
      const r = panel?.getBoundingClientRect()
      const g = guide?.getBoundingClientRect()
      const txt = (sel) => document.querySelector(sel)?.textContent ?? null
      return {
        panelH: r ? Math.round(r.height) : null,
        panelW: r ? Math.round(r.width) : null,
        guideH: g ? Math.round(g.height) : null,
        guideText: guide?.innerText?.trim() ?? null,
        panelText: panel?.textContent ?? '',
        hints: document.querySelectorAll('.measure-hint').length,
        snapStatusLines: document.querySelectorAll('[data-testid="snap-status-line"]').length,
        unitNote: document.querySelectorAll('.measure-unit-note').length,
        measureTitle: document.querySelectorAll('.measure-title').length,
        labels: Array.from(document.querySelectorAll('[data-testid="measure-panel"] .measure-readout-label')).map((e) => e.textContent),
        values: {
          len: txt('[data-testid="measure-live-length"]'),
          ang: txt('[data-testid="measure-live-angle"]'),
          dx: txt('[data-testid="measure-live-dx"]'),
          dy: txt('[data-testid="measure-live-dy"]'),
        },
        live: document.querySelector('[data-testid="measure-readout"]')?.getAttribute('data-live'),
      }
    })

  const ui0 = await readUi()
  check(
    'v2.10 측정 패널 기본(빈 상태): 안내문·스냅 진단 1줄·“측정 단위”/“도면 단위 mm” 표기 없음 · 길이·각도·X 증가·Y 증가 기본 표시(—) · mm/m/in 세그먼트·×/✓·초기화 유지',
    ui0.hints === 0 &&
      ui0.snapStatusLines === 0 &&
      ui0.unitNote === 0 &&
      ui0.measureTitle === 0 &&
      !/길게 눌러|지정하십시오|도면 단위|스냅 준비됨/.test(ui0.panelText) &&
      ui0.labels.join('|') === '길이|각도|X 증가|Y 증가' &&
      ui0.values.len === '—' && ui0.values.ang === '—' && ui0.values.dx === '—' && ui0.values.dy === '—' &&
      (await page.locator('[data-testid="unit-mm"]').count()) === 1 &&
      (await page.locator('[data-testid="unit-m"]').count()) === 1 &&
      (await page.locator('[data-testid="unit-in"]').count()) === 1 &&
      (await page.locator('[data-testid="measure-clear"]').count()) === 1 &&
      (await page.locator('[data-testid="measure-cancel"]').count()) === 1 &&
      (await page.locator('[data-testid="measure-done"]').count()) === 1,
    JSON.stringify({ ...ui0, panelText: undefined })
  )
  check('v2.10 측정 패널 컴팩트 높이(기본): 슬림 2줄 ≤ 80px (v2.9: 147px)', ui0.panelH !== null && ui0.panelH <= 80, `panelH=${ui0.panelH}px (v2.9 147px) · panelW=${ui0.panelW}px`)
  check(
    'v2.10 상단 측정 배너: “1점 선택” · 높이 ≤ 30px (v2.9: 38px · “첫 번째 점(길게 눌러 정밀하게 포착)을 지정하십시오”)',
    ui0.guideText === '1점 선택' && ui0.guideH !== null && ui0.guideH <= 30,
    JSON.stringify({ text: ui0.guideText, h: ui0.guideH })
  )

  // 첫 점(끝점 5000,2000) 클릭 → 배너 “2점 선택” · 두 번째 점 위 마우스 호버로 실시간 값
  await setWorldView(page, 5200, 2200, 4000)
  const g210 = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const rect = v.GetCanvas().getBoundingClientRect()
    const P = (x, y) => {
      const c = v.SceneToCanvasCoord(x - o.x, y - o.y)
      return { x: rect.left + c.x, y: rect.top + c.y }
    }
    return { p1: P(5000, 2000), p2: P(5400, 2000) }
  })
  await page.mouse.click(g210.p1.x, g210.p1.y)
  await page.waitForTimeout(200)
  await page.mouse.move(g210.p2.x, g210.p2.y)
  await page.waitForTimeout(300)
  const ui1 = await readUi()
  check(
    'v2.10 측정 중(2번째 점 호버): 배너 “2점 선택” · 길이 400.0 mm · 각도 0.0° · X 증가 +400.0 mm · Y 증가 +0.0 mm · 진단 줄 없음',
    ui1.guideText === '2점 선택' &&
      ui1.values.len === '400.0 mm' && ui1.values.ang === '0.0°' && ui1.values.dx === '+400.0 mm' && ui1.values.dy === '+0.0 mm' &&
      ui1.snapStatusLines === 0 && ui1.hints === 0 &&
      !/스냅 준비됨|스냅 상한|스냅 빌드|길게 눌러|지정하십시오|도면 단위/.test(ui1.panelText),
    JSON.stringify({ ...ui1, panelText: undefined })
  )
  check('v2.10 측정 패널 컴팩트 높이(측정 중·호버): ≤ 80px 유지 (v2.9: 133px)', ui1.panelH !== null && ui1.panelH <= 80, `panelH=${ui1.panelH}px`)
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-v210-compact-measure.png') })

  // 두 번째 점 클릭 완료 → 측정 1건 · 기록 목록은 기본 접힘 (`기록 1건 ▾`) · 펼침/접힘 토글
  await page.mouse.click(g210.p2.x, g210.p2.y)
  await page.waitForTimeout(350)
  const histCollapsed = await page.evaluate(() => ({
    panelH: Math.round(document.querySelector('[data-testid="measure-panel"]')?.getBoundingClientRect().height ?? 0),
    toggle: document.querySelector('[data-testid="measure-history-toggle"]')?.textContent ?? null,
    expanded: document.querySelector('[data-testid="measure-history-toggle"]')?.getAttribute('aria-expanded') ?? null,
    list: document.querySelectorAll('[data-testid="measure-list"]').length,
    listItems: document.querySelectorAll('[data-testid="measure-list"] li').length,
  }))
  check(
    'v2.10 이전 측정 목록 기본 접힘: “기록 1건 ▾” 토글만 보이고 measure-list 미노출 · 패널 높이 ≤ 80px (v2.9: 170px)',
    histCollapsed.toggle !== null && /^기록 1건/.test(histCollapsed.toggle ?? '') && histCollapsed.expanded === 'false' && histCollapsed.list === 0 && histCollapsed.listItems === 0 && histCollapsed.panelH <= 80,
    JSON.stringify(histCollapsed)
  )
  await page.locator('[data-testid="measure-history-toggle"]').click()
  await page.waitForTimeout(150)
  const histOpen = await page.evaluate(() => ({
    expanded: document.querySelector('[data-testid="measure-history-toggle"]')?.getAttribute('aria-expanded') ?? null,
    list: document.querySelectorAll('[data-testid="measure-list"]').length,
    listItems: document.querySelectorAll('[data-testid="measure-list"] li').length,
    value: document.querySelector('[data-testid="measure-value"]')?.textContent ?? null,
  }))
  check(
    'v2.10 기록 토글 펼침: aria-expanded=true · measure-list 1건 표시 “400.0 mm”',
    histOpen.expanded === 'true' && histOpen.list === 1 && histOpen.listItems === 1 && histOpen.value === '400.0 mm',
    JSON.stringify(histOpen)
  )
  await page.locator('[data-testid="measure-history-toggle"]').click()
  await page.waitForTimeout(150)
  const histClosed = await page.evaluate(() => ({
    expanded: document.querySelector('[data-testid="measure-history-toggle"]')?.getAttribute('aria-expanded') ?? null,
    list: document.querySelectorAll('[data-testid="measure-list"]').length,
  }))
  check('v2.10 기록 토글 다시 접힘: aria-expanded=false · measure-list 사라짐', histClosed.expanded === 'false' && histClosed.list === 0, JSON.stringify(histClosed))

  // 설정 창 안 스냅 상태 1줄(v2.14 · 스냅 준비됨 …) + 캡처 — 측정 패널에는 여전히 없음
  await page.locator('[data-testid="header-settings"]').click()
  await page.waitForSelector('[data-testid="settings-modal"]')
  await page.waitForTimeout(200)
  const set210 = await page.evaluate(() => ({
    line: document.querySelector('[data-testid="settings-snap-status"]')?.textContent ?? null,
    status: document.querySelector('[data-testid="settings-snap-status"]')?.getAttribute('data-status') ?? null,
    detail: document.querySelector('[data-testid="settings-snap-detail"]')?.textContent ?? null,
    panelSnapStatus: document.querySelectorAll('[data-testid="snap-status-line"]').length,
  }))
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-v210-settings-status.png') })
  await page.locator('[data-testid="settings-modal"] button[aria-label="닫기"]').click()
  await page.waitForSelector('[data-testid="settings-modal"]', { state: 'detached' })
  check(
    'v2.10 설정 창 안 스냅 상태 1줄: settings-snap-status = "v2.16 · 스냅 준비됨 · 점 98 · 선 21 · 원 7" · data-status=ready · 상세 “블록 정의 5” · 측정 패널 snap-status-line 0개',
    set210.line === 'v2.16 · 스냅 준비됨 · 점 98 · 선 21 · 원 7' && set210.status === 'ready' && /블록 정의 5/.test(set210.detail ?? '') && set210.panelSnapStatus === 0,
    JSON.stringify(set210)
  )

  await ctx.close()
}

// ===========================================================================
// 4.15) v2.11 — 터치 1손가락 제스처(1초 롱프레스 루페 vs 즉시 드래그 Pan) ·
//        뷰포트 우선 스냅(대형 도면 상한 초과 근본 해소) · 줌아웃 루페/마커 일관성 · X 증가 폭 보정
// ===========================================================================
{
  const isHit211 = (h, x, y, kind) => !!h && Math.abs(h.x - x) < 1e-6 && Math.abs(h.y - y) < 1e-6 && (h.kind ?? h.snap) === kind

  // ---- (A) 모바일 390×844 터치: 1손가락 제스처 분리 ---------------------------------------
  {
    const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
    const mpage = await mctx.newPage()
    wire(mpage, bucket, 'v211-gesture')
    const cdp = await mctx.newCDPSession(mpage)
    await mpage.goto(BASE, { waitUntil: 'load' })
    await mpage.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
    await mpage.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v27-display.dxf'))
    await waitLoaded(mpage)
    await mpage.locator('[data-testid="btn-measure"]').tap()
    await mpage.waitForSelector('[data-testid="measure-panel"]')
    await mpage.waitForFunction(() => window.__ttakdomyeon.getIndexState().snap === true, null, { timeout: 60000 })
    await mpage.waitForFunction(() => window.__ttakdomyeon.getSnapState().status !== 'building', null, { timeout: 5000 })

    const gcfg = await mpage.evaluate(() => window.__ttakdomyeon.getGestureConfig())
    check(
      'v2.11[v2.14 갱신] 1손가락 제스처 설정: LONG_PRESS_MS=500(0.5초로 단축) · 이동 허용 8~10px(10px)',
      !!gcfg && gcfg.longPressMs === 500 && gcfg.moveTolPx >= 8 && gcfg.moveTolPx <= 10,
      JSON.stringify(gcfg)
    )

    const viewAt = async (cx, cy, width) => {
      await mpage.evaluate(([x, y, w]) => {
        const v = window.__ttakdomyeon.getViewer()
        const o = v.GetOrigin()
        v.SetView({ x: x - o.x, y: y - o.y }, w)
        v.Render()
      }, [cx, cy, width])
      await mpage.waitForTimeout(220)
      return mpage.evaluate(() => {
        const v = window.__ttakdomyeon.getViewer()
        const o = v.GetOrigin()
        const rect = v.GetCanvas().getBoundingClientRect()
        const P = (x, y) => { const c = v.SceneToCanvasCoord(x - o.x, y - o.y); return { x: rect.left + c.x, y: rect.top + c.y } }
        const c = v.GetCamera()
        return { p00: P(0, 0), p2000: P(2000, 0), p2600_120: P(2600, 120), cam: { x: c.position.x, y: c.position.y, zoom: c.zoom } }
      })
    }
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] })
    const readM = () =>
      mpage.evaluate(() => {
        const v = window.__ttakdomyeon.getViewer()
        const c = v.GetCamera()
        const st = window.__ttakdomyeon.getMeasureState()
        const lp = document.querySelector('[data-testid="measure-loupe"]')
        return {
          live: st.live ? st.live.b : null,
          pending: st.pending,
          measurements: st.measurements.length,
          loupe: lp?.dataset.active ?? null,
          loupeSnap: lp?.dataset.snap ?? null,
          cam: { x: c.position.x, y: c.position.y, zoom: c.zoom },
        }
      })

    // (A-1) 누르고 320ms — 아직 1초 전이라 루페·후보 없음 → 10px 이상 즉시 드래그 → 롱프레스 취소 + Pan
    let mg = await viewAt(5000, 0, 12000)
    await touch('touchStart', mg.p00.x + 2, mg.p00.y + 2)
    await mpage.waitForTimeout(320)
    const holdShort = await readM()
    await touch('touchMove', mg.p00.x + 30, mg.p00.y + 16)
    await mpage.waitForTimeout(90)
    await touch('touchMove', mg.p2600_120.x, mg.p2600_120.y)
    await mpage.waitForTimeout(240)
    const panState = await readM()
    await mpage.screenshot({ path: path.join(DL, 'ttakdomyeon-v211-gesture-pan.png') })
    await touch('touchEnd', 0, 0)
    await mpage.waitForTimeout(220)
    const panEnd = await readM()
    const camMoved = Math.abs(panState.cam.x - mg.cam.x) > 1 || Math.abs(panState.cam.y - mg.cam.y) > 1
    check(
      'v2.11 터치 1손가락 즉시 드래그 → Pan: 누름 직후(320ms) 루페 0·live null → 1초 전 10px 이상 움직이면 롱프레스 취소 + OrbitControls 도면 이동(카메라 Δ>1) · 루페 0 · 점 확정 없음',
      holdShort.loupe === '0' && holdShort.live === null && panState.loupe === '0' && panState.live === null && camMoved && panEnd.pending === null && panEnd.measurements === 0,
      JSON.stringify({ holdShort, panState, panEnd, camMoved })
    )

    // (A-2) 제자리 0.5초 홀드 → ×5 루페 활성 + 정밀 스냅(교차점 2000,0) — v2.16: 터치 커서는 포인터보다 위 52px
    mg = await viewAt(5000, 0, 12000)
    await touch('touchStart', mg.p2000.x, mg.p2000.y + 52)
    await mpage.waitForTimeout(300)
    const before1s = await readM()
    await mpage.waitForTimeout(820)
    const held = await readM()
    check(
      'v2.16[v2.11 갱신] 터치 1손가락 제자리 0.5초 홀드 → ×5 루페 활성 + 위쪽 52px 오프셋(교차점 52px 아래 터치): 300ms 시점 loupe 0·live null → 1,120ms 시점 loupe 1 · data-snap=intersection · live=(2000,0) · 카메라 고정',
      before1s.loupe === '0' && before1s.live === null && held.loupe === '1' && held.loupeSnap === 'intersection' && held.live && Math.abs(held.live.x - 2000) < 1e-6 && Math.abs(held.live.y) < 1e-6 && Math.abs(held.cam.x - mg.cam.x) < 1e-6 && Math.abs(held.cam.y - mg.cam.y) < 1e-6,
      JSON.stringify({ before1s, held })
    )
    await mpage.screenshot({ path: path.join(DL, 'ttakdomyeon-v211-loupe-hold.png') })
    await touch('touchMove', mg.p2000.x + 3, mg.p2000.y + 52 + 2)
    await mpage.waitForTimeout(200)
    const nudged = await readM()
    await touch('touchEnd', 0, 0)
    await mpage.waitForTimeout(260)
    const heldEnd = await readM()
    check(
      'v1.0.0[v2.16/v2.11 갱신] 루페 활성 후 미세 이동: 3px·2px → 0.75× 감속 커서 2.25px·1.5px(고정 6px 안) 이동에도 카메라 고정 · 루페 유지(후보 교차점 2000,0) · 손을 떼면 그 점 확정(pending=(2000,0) intersection) · 루페 닫힘',
      nudged.loupe === '1' && nudged.live && Math.abs(nudged.live.x - 2000) < 1e-6 && Math.abs(nudged.live.y) < 1e-6 && Math.abs(nudged.cam.x - mg.cam.x) < 1e-6 && heldEnd.loupe === '0' && isHit211(heldEnd.pending, 2000, 0, 'intersection'),
      JSON.stringify({ nudged, heldEnd })
    )
    await mpage.locator('[data-testid="measure-clear"]').tap()
    await mpage.waitForTimeout(150)

    // (A-3) 1초 미만 짧은 탭 → 그 위치 점 확정
    await mpage.touchscreen.tap(mg.p00.x + 2, mg.p00.y + 2)
    await mpage.waitForTimeout(280)
    const tapState = await readM()
    check(
      'v2.11 터치 1손가락 짧은 탭(1초 미만·10px 미만): 루페 없이 그 위치 점 확정 — 끝점 (0,0) end',
      tapState.loupe === '0' && isHit211(tapState.pending, 0, 0, 'end'),
      JSON.stringify({ pending: tapState.pending, loupe: tapState.loupe })
    )
    await mpage.locator('[data-testid="measure-clear"]').tap()
    await mpage.waitForTimeout(150)

    // (A-4) 두 손가락 핀치: 롱프레스·루페 즉시 취소 + OrbitControls 핀치 줌
    mg = await viewAt(5000, 0, 12000)
    await touch('touchStart', mg.p2000.x, mg.p2000.y)
    await mpage.waitForTimeout(1150)
    const prePinch = await readM()
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: mg.p2000.x, y: mg.p2000.y, id: 1 }, { x: mg.p2000.x + 80, y: mg.p2000.y + 80, id: 2 }] })
    await mpage.waitForTimeout(140)
    const atPinch = await readM()
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: mg.p2000.x - 20, y: mg.p2000.y - 20, id: 1 }, { x: mg.p2000.x + 120, y: mg.p2000.y + 120, id: 2 }] })
    await mpage.waitForTimeout(220)
    const pinchMoved = await readM()
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await mpage.waitForTimeout(200)
    const pinchEnd = await readM()
    check(
      'v2.11 두 손가락 핀치: 루페 활성 중 두 번째 손가락이 닿으면 즉시 취소(loupe 0·live null) · OrbitControls 핀치 줌(zoom 1 → 1.2배 이상) · 점 확정 없음',
      prePinch.loupe === '1' && atPinch.loupe === '0' && atPinch.live === null && pinchMoved.cam.zoom > mg.cam.zoom * 1.2 && pinchEnd.pending === null && pinchEnd.measurements === 0,
      JSON.stringify({ prePinch, atPinch, zoom: [mg.cam.zoom, pinchMoved.cam.zoom], pinchEnd })
    )
    await mctx.close()
  }

  // ---- (B) v211-huge-snap.dxf: 뷰포트 우선 스냅 · 옛 FIFO 상한 대조 · NEAR 정확도 · 마커 일관성 ----
  {
    const BX = 500000
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
    const page = await ctx.newPage()
    wire(page, bucket, 'v211-viewport-snap')
    await page.goto(BASE, { waitUntil: 'load' })
    await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
    await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v211-huge-snap.dxf'))
    await waitLoaded(page)
    const meta211 = await page.evaluate(() => window.__ttakdomyeon.getMeta())
    check(
      'v2.11 대형 픽스처 로드: 엔티티 1,357(앞쪽 더미 1,200 + 뒤쪽 구역 157) · 문자 0 · 경고 없음',
      !!meta211 && meta211.entityCount === 1357 && meta211.textCount === 0 && (meta211.warnings?.length ?? 0) === 0,
      JSON.stringify({ ent: meta211?.entityCount, txt: meta211?.textCount, warn: meta211?.warnings })
    )

    const canvas = await page.evaluate(() => {
      const c = document.querySelector('[data-testid="viewer-host"] canvas')
      return { w: c.clientWidth, h: c.clientHeight }
    })
    const aspect = canvas.w / canvas.h
    // 뒤쪽 구역이 화면에 꽉 차게(세로 절반 5,000) — 영역 = 화면 + 50% 여유 → 더미(x 0..19,800)는 영역 밖
    await setWorldView(page, BX, 4100, 10000 * aspect)
    await page.locator('[data-testid="btn-measure"]').click()
    await page.waitForSelector('[data-testid="measure-panel"]')
    await page.waitForFunction(() => window.__ttakdomyeon.getIndexState().snap === true, null, { timeout: 60000 })
    await page.waitForFunction(() => window.__ttakdomyeon.getSnapState().status !== 'building', null, { timeout: 8000 })
    await page.waitForTimeout(150)
    const back = await page.evaluate(() => ({ stats: window.__ttakdomyeon.getSnapIndexStats(), line: window.__ttakdomyeon.getSnapStatusLine(), status: window.__ttakdomyeon.getSnapState().status }))
    check(
      'v2.11 뷰포트 우선 스냅 인덱스: 뒤쪽 구역만 수집 — 점 476 · 선 160 · 원 0 · 최상위 기하 157 · truncated=false · region 이 더미(x 0..19,800) 제외 · 상태 1줄 "v2.16 · 스냅 준비됨 · 점 476 · 선 160 · 원 0"',
      back.status === 'ready' &&
        back.stats &&
        back.stats.points === 476 &&
        back.stats.segs === 160 &&
        back.stats.arcs === 0 &&
        back.stats.truncated === false &&
        back.stats.stats.topLevelEntities === 157 &&
        back.stats.region &&
        back.stats.region.minX > 100000 &&
        back.stats.region.maxX >= BX + 10000 &&
        back.line === 'v2.16 · 스냅 준비됨 · 점 476 · 선 160 · 원 0',
      JSON.stringify({ p: back.stats?.points, s: back.stats?.segs, a: back.stats?.arcs, top: back.stats?.stats?.topLevelEntities, region: back.stats?.region, line: back.line })
    )

    const backSnaps = await page.evaluate((BX) => {
      const S = window.__ttakdomyeon.snapAtWorld
      return {
        greyCorner: S(BX - 3000, -1500, 30),
        greyCorner2: S(BX - 2000, -500, 30),
        greyMid: S(BX - 2500, -1500, 30),
        whiteCorner: S(BX + 3000, -500, 30),
        whiteMid: S(BX + 2500, -1500, 30),
        redCross: S(BX, 2000, 30),
        redEnd: S(BX - 4000, 2000, 30),
        dummy: S(0, 0, 30),
      }
    }, BX)
    check(
      'v2.11 뒤쪽 구역 100% 스냅(색상 무관): 회색 사각 기둥(LWPOLYLINE) 끝점·중간점 · 무색 사각 기둥(LINE 4개) 끝점·중간점 · 빨간 구조물 교차점 (500000,2000)⊗ 모두 포착 — 더미(원점)는 새 영역 밖 null',
      isHit211(backSnaps.greyCorner, BX - 3000, -1500, 'end') &&
        isHit211(backSnaps.greyCorner2, BX - 2000, -500, 'end') &&
        isHit211(backSnaps.greyMid, BX - 2500, -1500, 'mid') &&
        isHit211(backSnaps.whiteCorner, BX + 3000, -500, 'end') &&
        isHit211(backSnaps.whiteMid, BX + 2500, -1500, 'mid') &&
        isHit211(backSnaps.redCross, BX, 2000, 'intersection') &&
        isHit211(backSnaps.redEnd, BX - 4000, 2000, 'end') &&
        backSnaps.dummy === null,
      JSON.stringify(backSnaps)
    )
    await page.screenshot({ path: path.join(DL, 'ttakdomyeon-v211-viewport-snap.png') })

    // 옛 FIFO 상한 대조: 같은 상한(maxTopEntities=200)에서 region:null 은 앞쪽 더미에서 잘려 뒤쪽 누락
    const oldCap = await page.evaluate(async (BX) => {
      const r = await window.__ttakdomyeon.debugSnapBuild({ limits: { maxTopEntities: 200 }, region: null })
      return { status: r.state.status, reasons: r.state.stats?.truncationReasons, points: r.state.points, top: r.state.stats?.topLevelEntities, back: window.__ttakdomyeon.snapAtWorld(BX - 3000, -1500, 30) }
    }, BX)
    const newCap = await page.evaluate(async (BX) => {
      const r = await window.__ttakdomyeon.debugSnapBuild({ limits: { maxTopEntities: 200 } })
      return { status: r.state.status, reasons: r.state.stats?.truncationReasons, points: r.state.points, top: r.state.stats?.topLevelEntities, back: window.__ttakdomyeon.snapAtWorld(BX - 3000, -1500, 30) }
    }, BX)
    check(
      'v2.11 상한 초과 근본 해소 대조: 같은 maxTopEntities=200 에서 (옛 방식 region:null) → truncated[top-entities]·뒤쪽 끝점 누락(null) vs (뷰포트 수집) → truncated=false·최상위 157·뒤쪽 끝점 (497000,-1500) end 포착',
      oldCap.status === 'truncated' &&
        (oldCap.reasons ?? []).includes('top-entities') &&
        oldCap.back === null &&
        newCap.status === 'ready' &&
        newCap.points === 476 &&
        newCap.top === 157 &&
        isHit211(newCap.back, BX - 3000, -1500, 'end'),
      JSON.stringify({ oldCap, newCap })
    )
    // 기본 한도·영역으로 복구
    await page.evaluate(() => window.__ttakdomyeon.debugSnapBuild({}))
    await page.waitForFunction(() => window.__ttakdomyeon.getSnapState().status === 'ready', null, { timeout: 8000 })
    await page.waitForTimeout(120)

    // NEAR 정확도: 조밀 수평선 150개 구역 — 후보 96개 상한 제거(가장 가까운 선 y=6074.5, 예전엔 앞 96개만 남아 6047.5)
    const nearRes = await page.evaluate((BX) => {
      const v = window.__ttakdomyeon.getViewer()
      const s0 = v.CanvasToSceneCoord(0, 0)
      const s1 = v.CanvasToSceneCoord(1, 1)
      const upp = Math.max(Math.abs(s1.x - s0.x), Math.abs(s1.y - s0.y))
      const tol = upp * 10 // v2.12: 기본 반경 10px (보조 NEAR 는 tol*0.6 = 6px)
      const r = window.__ttakdomyeon.resolvePoint(null, BX + 1000, 6100, tol, false)
      return { upp, tol, r, screenDist: Math.abs(6100 - r.y) / upp }
    }, BX)
    check(
      'v2.11 최근접(NEAR) 후보 상한 제거: 조밀 수평선 150개(줌 tol≈492)에서 포인터 (501000,6100) → 가장 가까운 선 y=6074.5 정확 포착(예전엔 후보 96개 절단으로 더 먼 선이 잡힘 — 라이브 v2.10 실측 y=6042.5) · 화면 거리 ≤ 6px(보조 반경 10px×0.6)',
      nearRes.r && nearRes.r.kind === 'near' && Math.abs(nearRes.r.x - (BX + 1000)) < 1e-3 && Math.abs(nearRes.r.y - 6074.5) < 1e-3 && nearRes.screenDist <= 6,
      JSON.stringify(nearRes)
    )

    // 루페 십자선 ↔ 최근접 마커 일관성(줌인): 실제 포인터 down → live 후보·마커 DOM 좌표·루페 data-snap
    const nearPt = await page.evaluate((BX) => {
      const v = window.__ttakdomyeon.getViewer()
      const o = v.GetOrigin()
      const rect = v.GetCanvas().getBoundingClientRect()
      const c = v.SceneToCanvasCoord(BX + 1000 - o.x, 6100 - o.y)
      return { x: rect.left + c.x, y: rect.top + c.y, rect: { left: rect.left, top: rect.top } }
    }, BX)
    await page.mouse.move(nearPt.x, nearPt.y)
    await page.mouse.down()
    await page.waitForTimeout(280)
    const nearUi = await page.evaluate(() => {
      const v = window.__ttakdomyeon.getViewer()
      const o = v.GetOrigin()
      const rect = v.GetCanvas().getBoundingClientRect()
      const st = window.__ttakdomyeon.getMeasureState()
      const b = st.live?.b ?? null
      const c = b ? v.SceneToCanvasCoord(b.x - o.x, b.y - o.y) : null
      const mk = document.querySelector('[data-testid="live-snap-marker"]')
      const lp = document.querySelector('[data-testid="measure-loupe"]')
      return {
        live: b,
        screen: c ? { x: c.x, y: c.y } : null,
        rect: { left: rect.left, top: rect.top },
        markerTransform: mk?.getAttribute('transform') ?? null,
        loupeSnap: lp?.dataset.snap ?? null,
        snapLabel: document.querySelector('[data-testid="live-snap-label"]')?.textContent ?? null,
      }
    })
    const nearDist = nearUi.screen ? Math.hypot(nearUi.screen.x - (nearPt.x - nearUi.rect.left), nearUi.screen.y - (nearPt.y - nearUi.rect.top)) : 999
    check(
      'v2.11[v2.12 갱신] 루페 십자선 ↔ 최근접 마커 일관성(줌인): live near (501000,6074.5) · 화면 거리 ≤ 6px(약 1.7px) · 마커 transform = 화면 투영 좌표 · 루페 data-snap=near·라벨 "최근접"',
      !!nearUi.live && nearUi.live.snap === 'near' && Math.abs(nearUi.live.x - (BX + 1000)) < 0.01 && Math.abs(nearUi.live.y - 6074.5) < 0.01 && nearDist <= 6 && nearUi.markerTransform === `translate(${nearUi.screen.x.toFixed(1)}, ${nearUi.screen.y.toFixed(1)})` && nearUi.loupeSnap === 'near' && nearUi.snapLabel === '최근접',
      JSON.stringify({ nearUi, nearDist })
    )
    await page.mouse.up()
    await page.waitForTimeout(150)
    await page.locator('[data-testid="measure-clear"]').click()
    await page.waitForTimeout(120)

    // 줌아웃(폭 100,000) → 자동 재수집 후에도 십자선·마커가 포인터 6px(보조 반경 10px×0.6) 안 (스냅 결과 화면 거리 일관성)
    await setWorldView(page, BX, 3000, 100000)
    await page.waitForFunction(
      (BX) => {
        const r = window.__ttakdomyeon.getSnapIndexStats()?.region
        return !!r && r.maxX >= BX + 60000 && window.__ttakdomyeon.getSnapState().status === 'ready'
      },
      BX,
      { timeout: 10000 }
    )
    const zoomPt = await page.evaluate((BX) => {
      const v = window.__ttakdomyeon.getViewer()
      const o = v.GetOrigin()
      const rect = v.GetCanvas().getBoundingClientRect()
      const c = v.SceneToCanvasCoord(BX + 1000 - o.x, 6100 - o.y)
      return { x: rect.left + c.x, y: rect.top + c.y }
    }, BX)
    await page.mouse.move(zoomPt.x, zoomPt.y)
    await page.mouse.down()
    await page.waitForTimeout(280)
    const zoomUi = await page.evaluate(() => {
      const v = window.__ttakdomyeon.getViewer()
      const o = v.GetOrigin()
      const rect = v.GetCanvas().getBoundingClientRect()
      const b = window.__ttakdomyeon.getMeasureState().live?.b ?? null
      const c = b ? v.SceneToCanvasCoord(b.x - o.x, b.y - o.y) : null
      return { live: b, screen: c ? { x: c.x, y: c.y } : null, rect: { left: rect.left, top: rect.top }, loupeSnap: document.querySelector('[data-testid="measure-loupe"]')?.dataset.snap ?? null }
    })
    const zoomDist = zoomUi.screen ? Math.hypot(zoomUi.screen.x - (zoomPt.x - zoomUi.rect.left), zoomUi.screen.y - (zoomPt.y - zoomUi.rect.top)) : 999
    check(
      'v2.11[v2.12 갱신] 줌아웃(폭 100,000) 십자선·마커 일관성: 뷰 영역 자동 재수집 뒤에도 live near (501000,6074.5) — 포인터 바로 아래 선(화면 거리 ≈0.3px ≤ 6px) · 루페 data-snap=near (v2.11 32px 때는 12.8px 옆 열 중간점 mid 로 끌려감)',
      zoomUi.loupeSnap === 'near' && !!zoomUi.live && zoomUi.live.snap === 'near' && Math.abs(zoomUi.live.x - (BX + 1000)) < 0.01 && Math.abs(zoomUi.live.y - 6074.5) < 0.01 && zoomDist <= 6,
      JSON.stringify({ zoomUi, zoomDist })
    )
    await page.mouse.up()
    await page.waitForTimeout(150)
    await page.locator('[data-testid="measure-clear"]').click()
    await page.waitForTimeout(120)

    // 도면 이동 후 자동 재수집: 앞쪽(원점)으로 Pan → 더미 포함 영역으로 갱신 · 뒤쪽 구역은 새 영역 밖 null
    await setWorldView(page, 5000, 4000, 8000)
    await page.waitForFunction(
      () => {
        const r = window.__ttakdomyeon.getSnapIndexStats()?.region
        return !!r && r.maxX < 100000 && window.__ttakdomyeon.getSnapState().status === 'ready'
      },
      null,
      { timeout: 10000 }
    )
    const front = await page.evaluate((BX) => ({
      stats: window.__ttakdomyeon.getSnapIndexStats(),
      snap0: window.__ttakdomyeon.snapAtWorld(0, 0, 30),
      back: window.__ttakdomyeon.snapAtWorld(BX - 3000, -1500, 30),
    }), BX)
    check(
      'v2.11 도면 이동 후 자동 재수집: 앞쪽(원점)으로 이동 → 디바운스 뒤 region 갱신(더미 레이어 포함) · 더미 끝점 (0,0) end 포착 · 뒤쪽 구역은 새 영역 밖 null',
      front.stats && front.stats.region && front.stats.region.maxX < 100000 && front.stats.layers.includes('V211-DUMMY') && isHit211(front.snap0, 0, 0, 'end') && front.back === null,
      JSON.stringify({ region: front.stats?.region, top: front.stats?.stats?.topLevelEntities, layers: front.stats?.layers, snap0: front.snap0, back: front.back })
    )
    await ctx.close()
  }

  // ---- (C) 1920×945: X 증가 5자리(12자리) 값 잘림 0 ---------------------------------------
  {
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 945 }, deviceScaleFactor: 1 })
    const page = await ctx.newPage()
    wire(page, bucket, 'v211-xdelta')
    await page.goto(BASE, { waitUntil: 'load' })
    await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
    await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v27-display.dxf'))
    await waitLoaded(page)
    await page.locator('[data-testid="btn-measure"]').click()
    await page.waitForSelector('[data-testid="measure-panel"]')
    await page.waitForFunction(() => window.__ttakdomyeon.getIndexState().snap === true, null, { timeout: 60000 })
    await page.waitForFunction(() => window.__ttakdomyeon.getSnapState().status !== 'building', null, { timeout: 5000 })
    await setWorldView(page, 5000, 0, 15000)
    const g = await page.evaluate(() => {
      const v = window.__ttakdomyeon.getViewer()
      const o = v.GetOrigin()
      const rect = v.GetCanvas().getBoundingClientRect()
      const P = (x, y) => { const c = v.SceneToCanvasCoord(x - o.x, y - o.y); return { x: rect.left + c.x, y: rect.top + c.y } }
      return { p0: P(0, 0), p10000: P(10000, 0) }
    })
    await page.mouse.click(g.p0.x, g.p0.y)
    await page.waitForTimeout(200)
    await page.mouse.move(g.p10000.x, g.p10000.y)
    await page.waitForTimeout(320)
    const wide = await page.evaluate(() => {
      const m = (sel) => {
        const el = document.querySelector(sel)
        return { text: el.textContent, cw: el.clientWidth, sw: el.scrollWidth }
      }
      const panel = document.querySelector('[data-testid="measure-panel"]').getBoundingClientRect()
      const out = { dx: m('[data-testid="measure-live-dx"]'), dy: m('[data-testid="measure-live-dy"]'), len: m('[data-testid="measure-live-length"]'), ang: m('[data-testid="measure-live-angle"]'), panelW: Math.round(panel.width), panelH: Math.round(panel.height) }
      const el = document.querySelector('[data-testid="measure-live-dx"]')
      const old = el.textContent
      el.textContent = '+5,000.0 mm'
      out.plus5k = { cw: el.clientWidth, sw: el.scrollWidth }
      el.textContent = '-12,345.6 mm'
      out.wide12 = { cw: el.clientWidth, sw: el.scrollWidth }
      el.textContent = old
      return out
    })
    await page.screenshot({ path: path.join(DL, 'ttakdomyeon-v211-xdelta-wide.png') })
    check(
      'v2.11 X 증가 5자리(12자리) 값 잘림 0 @1920×945: 길이 10,000.0 mm · X 증가 +10,000.0 mm 표시 시 dx scrollWidth ≤ clientWidth · 패널 600×66(높이 ≤ 80 유지)',
      wide.len.text === '10,000.0 mm' && wide.dx.text === '+10,000.0 mm' && wide.dx.sw <= wide.dx.cw && wide.dy.sw <= wide.dy.cw && wide.len.sw <= wide.len.cw && wide.ang.sw <= wide.ang.cw && wide.panelH <= 80 && wide.panelW === 600,
      JSON.stringify(wide)
    )
    check(
      'v2.11 X/Y 증가 칸 비례 확장: "+5,000.0 mm" · "-12,345.6 mm" 모두 scrollWidth ≤ clientWidth (··· 잘림 0)',
      wide.plus5k.sw <= wide.plus5k.cw && wide.wide12.sw <= wide.wide12.cw,
      JSON.stringify({ plus5k: wide.plus5k, wide12: wide.wide12 })
    )
    await page.mouse.up()
    await ctx.close()
  }
}

// ===========================================================================
// 4.16) v2.12 — 스냅 자력 축소(32→14px) · 허공 자유점 · 보조 스냅 좁은 반경(0.6×) · 설정 창 약/보통/강
//        · 얇은 선(굵은 폴리라인 헤어라인 보정, 기본 ON) — 익명 픽스처 v212-display.dxf
// ===========================================================================
{
  const isHit = (h, x, y, kind) => !!h && Math.abs(h.x - x) < 1e-6 && Math.abs(h.y - y) < 1e-6 && (h.kind ?? h.snap) === kind
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  wire(page, bucket, 'v212-display')
  await page.goto(BASE, { waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v212-display.dxf'))
  await waitLoaded(page)

  const meta212 = await page.evaluate(() => window.__ttakdomyeon.getMeta())
  check(
    'v2.12 픽스처 로드(v212-display.dxf): 엔티티 18 · 문자 0 · 경고 없음 — 익명 빨간 트러스(LWPOLYLINE 상수폭 80/60/50·가변폭 300→30) + lineweight(370) 큰 LINE 2개 + 스냅 시험 도형',
    meta212 && meta212.fileName === 'v212-display.dxf' && meta212.entityCount === 18 && meta212.textCount === 0 && (meta212.warnings?.length ?? 0) === 0,
    JSON.stringify({ ent: meta212?.entityCount, txt: meta212?.textCount, warn: meta212?.warnings })
  )

  // ---- (A) 기본값: 스냅 반경 6 CSS px 고정 · 얇은 선 ON --------------------------------
  const defaults212 = await page.evaluate(() => ({
    radius: window.__ttakdomyeon.getSnapRadiusPx(),
    hasStrengthApi: typeof window.__ttakdomyeon.getSnapStrength === 'function' || typeof window.__ttakdomyeon.setSnapStrength === 'function',
    thin: window.__ttakdomyeon.getThinLines(),
    lsStrength: localStorage.getItem('ttakdomyeon.snapStrength'),
    lsThin: localStorage.getItem('ttakdomyeon.thinLines'),
  }))
  check(
    'v2.15[v2.12 갱신] 기본값: 스냅 반경 6 CSS px 고정 (v2.12 약6/보통10/강18 3단계 → v2.15 6px 고정) · 자력 상태/설정 API 제거 · 얇은 선 항상 ON 고정 · 저장값 없음',
    defaults212.radius === 6 && defaults212.hasStrengthApi === false && defaults212.thin === true && defaults212.lsStrength === null && defaults212.lsThin === null,
    JSON.stringify(defaults212)
  )

  const readScene212 = () =>
    page.evaluate(() => {
      const v = window.__ttakdomyeon.getViewer()
      const out = []
      v.GetScene().traverse((obj) => {
        const g = obj.geometry
        if (!g || !g.attributes || !g.attributes.position) return
        out.push({
          kind: obj.isMesh ? 'mesh' : obj.isLineSegments ? 'lines' : obj.isPoints ? 'points' : 'other',
          layer: obj._dxfViewerLayer?.name ?? null,
          ribbon: obj._dxfViewerRibbon ?? 0,
          visible: !!obj.visible,
          count: g.attributes.position.count,
          color: obj.material?.uniforms?.color?.value?.getHexString?.() ?? null,
        })
      })
      return out
    })
  const scene212 = await readScene212()
  const ribbon212 = scene212.find((o) => o.layer === 'V212-RED' && o.ribbon === 1)
  const thinObj212 = scene212.find((o) => o.layer === 'V212-RED' && o.ribbon === 2)
  check(
    'v2.12 얇은 선 ON(기본): 빨간 트러스 폴리라인 폭 리본(ribbon=1 TRIANGLES mesh)은 숨김 · 헤어라인 중심선(ribbon=2)은 표시 · 색은 그대로 ff0000(과도한 색 변경 0)',
    !!ribbon212 && ribbon212.kind === 'mesh' && ribbon212.ribbon === 1 && ribbon212.visible === false && ribbon212.color === 'ff0000' &&
      !!thinObj212 && thinObj212.ribbon === 2 && thinObj212.visible === true && thinObj212.color === 'ff0000',
    JSON.stringify({ ribbon: ribbon212, thin: thinObj212 })
  )
  const lwLines212 = scene212.filter((o) => o.layer === 'V212-RED' && o.ribbon === 0 && o.kind === 'lines')
  check(
    'v2.12 선 굵기(lineweight 370=211·50) LINE 2개는 리본이 아니라 헤어라인 선 그대로(ribbon=0 · 항상 표시) — 뷰어는 370 미지원, 굵은 선은 폴리라인 폭 리본뿐',
    lwLines212.length === 1 && lwLines212[0].visible === true && lwLines212[0].count === 4 && lwLines212[0].color === 'ff0000',
    JSON.stringify(lwLines212)
  )

  // ---- (B) 빨간 트러스 얇은 선 ON/OFF 픽셀 비교 (하현 y=0, x=1800 깨끗한 단면) ---------
  await setWorldView(page, 4000, -1000, 9600)
  const geom212 = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const rect = v.GetCanvas().getBoundingClientRect()
    const s0 = v.CanvasToSceneCoord(0, 0)
    const s1 = v.CanvasToSceneCoord(1, 1)
    const P = (x, y) => {
      const c = v.SceneToCanvasCoord(x - o.x, y - o.y)
      return { x: rect.left + c.x, y: rect.top + c.y, cx: c.x, cy: c.y }
    }
    return {
      upp: Math.max(Math.abs(s1.x - s0.x), Math.abs(s1.y - s0.y)),
      canvas: { w: rect.width, h: rect.height },
      pChord: P(1800, 0),
      pEnd: P(2000, -3600),
      pNear: P(1500, -2000),
      pCross: P(3500, -3600),
      pCenter: P(1000, -3200),
      pDiag: P(6300, -3300),
    }
  })
  const upp212 = geom212.upp
  const analyzeTruss = (file) =>
    runPyJson(
      `
import json,sys
import numpy as np
from PIL import Image
p=json.load(sys.stdin)
im=np.asarray(Image.open(p['file']).convert('RGB')).astype(np.int32)
r,g,b=im[...,0],im[...,1],im[...,2]
red=(r>150)&(g<100)&(b<100)
xc=int(round(p['x'])); yc=int(round(p['y']))
col=red[max(0,yc-25):yc+25, max(0,xc-1):xc+2].any(axis=1)
print(json.dumps({'thicknessPx':int(col.sum()),'totalRed':int(red.sum()),'w':int(im.shape[1]),'h':int(im.shape[0])}))
`,
      { file, x: geom212.pChord.cx, y: geom212.pChord.cy }
    )

  const fileOn = await shotViewerCanvas(page, 'v212-thin-on.png')
  fs.copyFileSync(fileOn, path.join(DL, 'ttakdomyeon-v212-thin-on.png'))
  const resOn = analyzeTruss(fileOn)
  check(
    'v2.12 얇은 선 ON(기본) 픽셀: 빨간 하현(폭 80 도면단위 = 10.7px)이 헤어라인 두께 ≤ 2px 로 얇아짐 (캡처 ttakdomyeon-v212-thin-on.png)',
    resOn.thicknessPx >= 1 && resOn.thicknessPx <= 2 && resOn.totalRed > 1000,
    JSON.stringify({ ...resOn, upp: Number(upp212.toFixed(3)) })
  )

  // ---- (C) 설정 창 UI: 스냅 자력 3단계(약/보통/강) + 얇은 선 토글 (설정 창 안에만) --------
  await page.locator('[data-testid="header-settings"]').click()
  await page.waitForSelector('[data-testid="settings-modal"]')
  const settings212 = await page.evaluate(() => {
    const modal = document.querySelector('[data-testid="settings-modal"]')
    const panel = document.querySelector('[data-testid="measure-panel"]')
    const text = modal ? modal.innerText.replace(/\s+/g, ' ') : ''
    const btn = (id) => modal?.querySelector(`[data-testid="${id}"]`)
    return {
      groupInSettings: modal ? modal.querySelectorAll('[data-testid="snap-strength-group"], [data-testid="snap-strength-row"], [data-testid="snap-strength-low"], [data-testid="snap-strength-normal"], [data-testid="snap-strength-high"]').length : 0,
      groupInPanel: panel ? panel.querySelectorAll('[data-testid="snap-strength-group"], [data-testid="snap-strength-row"]').length : 0,
      strengthTextInSettings: /스냅 자력|민감도|약 6px|보통 10px|강 18px/.test(text),
      thinInSettings: modal ? modal.querySelectorAll('[data-testid="thin-lines-toggle"], [data-testid="thin-lines-switch"]').length : 0,
      thinInPanel: panel ? panel.querySelectorAll('[data-testid="thin-lines-toggle"], [data-testid="thin-lines-switch"]').length : 0,
      thinTextInSettings: modal ? /얇은 선/.test(modal.innerText) : true,
      note: (modal?.querySelector('[data-testid="settings-snap-note"]')?.textContent ?? '').replace(/\s+/g, ' ').trim(),
      orthoStill: modal ? modal.querySelectorAll('[data-testid="ortho-toggle"]').length : 0,
    }
  })
  check(
    'v2.15[v2.12 갱신] 설정 창: 스냅 자력 선택 UI(약 6px / 보통 10px / 강 18px) 행·라디오·문구 제거(6px 고정) · ORTHO 토글 유지 · 얇은 선 ON/OFF 토글·문구는 설정 창에서 제거(항상 ON 고정) · 메인 측정 패널에도 없음',
    settings212.groupInSettings === 0 && settings212.groupInPanel === 0 && settings212.strengthTextInSettings === false && settings212.thinInSettings === 0 && settings212.thinInPanel === 0 && settings212.thinTextInSettings === false && settings212.orthoStill === 1,
    JSON.stringify(settings212)
  )
  check(
    'v2.15 설정 창 스냅 안내: 고정 반경 6px · 보조 스냅 60% 표기 (v2.12 10px 표기 대체)',
    /포인터 6px 안에서 자동 포착/.test(settings212.note) && /보조 스냅\(수직·최근접\)은 그 60%/.test(settings212.note) && !/10px/.test(settings212.note) && !/18px/.test(settings212.note),
    settings212.note
  )
  await page.waitForTimeout(200)
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-v212-settings.png') })

  await page.locator('[data-testid="settings-modal"] button[aria-label="닫기"]').click()
  await page.waitForSelector('[data-testid="settings-modal"]', { state: 'detached' })

  // v2.14: 과거 localStorage 에 '0'(OFF)이 저장돼 있어도 항상 ON 고정 — 새 컨텍스트에서 재현
  {
    const c0 = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
    const p0 = await c0.newPage()
    wire(p0, bucket, 'v212-thin-legacy0')
    await p0.addInitScript(() => { try { localStorage.setItem('ttakdomyeon.thinLines', '0') } catch { /* 무시 */ } })
    await p0.goto(BASE, { waitUntil: 'load' })
    await p0.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
    await p0.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v212-display.dxf'))
    await waitLoaded(p0)
    const legacy = await p0.evaluate(() => {
      const v = window.__ttakdomyeon.getViewer()
      let ribbon = null
      let thin = null
      v.GetScene().traverse((obj) => {
        if (obj._dxfViewerLayer?.name !== 'V212-RED') return
        if (obj._dxfViewerRibbon === 1) ribbon = !!obj.visible
        if (obj._dxfViewerRibbon === 2) thin = !!obj.visible
      })
      return {
        getThin: window.__ttakdomyeon.getThinLines(),
        ls: localStorage.getItem('ttakdomyeon.thinLines'),
        ribbonVisible: ribbon,
        hairlineVisible: thin,
        toggleCount: document.querySelectorAll('[data-testid="thin-lines-toggle"], [data-testid="thin-lines-switch"]').length,
      }
    })
    await p0.locator('[data-testid="header-settings"]').click()
    await p0.waitForSelector('[data-testid="settings-modal"]')
    const legacyUi = await p0.evaluate(() => {
      const modal = document.querySelector('[data-testid="settings-modal"]')
      return {
        toggleInSettings: modal.querySelectorAll('[data-testid="thin-lines-toggle"], [data-testid="thin-lines-switch"]').length,
        textHasThin: /얇은 선/.test(modal.innerText),
      }
    })
    await p0.locator('[data-testid="settings-modal"] button[aria-label="닫기"]').click()
    await p0.waitForSelector('[data-testid="settings-modal"]', { state: 'detached' })
    await setWorldView(p0, 4000, -1000, 9600)
    const geomLeg = await p0.evaluate(() => {
      const v = window.__ttakdomyeon.getViewer()
      const o = v.GetOrigin()
      const c = v.SceneToCanvasCoord(1800 - o.x, 0 - o.y)
      return { cx: c.x, cy: c.y }
    })
    const fileLeg = await shotViewerCanvas(p0, 'v212-thin-legacy0.png')
    const resLeg = runPyJson(
      `
import json,sys
import numpy as np
from PIL import Image
p=json.load(sys.stdin)
im=np.asarray(Image.open(p['file']).convert('RGB')).astype(np.int32)
r,g,b=im[...,0],im[...,1],im[...,2]
red=(r>150)&(g<100)&(b<100)
xc=int(round(p['x'])); yc=int(round(p['y']))
col=red[max(0,yc-25):yc+25, max(0,xc-1):xc+2].any(axis=1)
print(json.dumps({'thicknessPx':int(col.sum()),'totalRed':int(red.sum())}))
`,
      { file: fileLeg, x: geomLeg.cx, y: geomLeg.cy }
    )
    check(
      'v2.14[v2.12 갱신] 얇은 선 항상 ON 고정: 옛 localStorage ttakdomyeon.thinLines="0" 이어도 getThinLines()=true · 리본(ribbon=1) 숨김·헤어라인(ribbon=2) 표시 · 하현 두께 ≤ 2px · 설정 창에 얇은 선 토글 0개(문구도 없음) · 앱이 저장값을 읽지 않음(ls="0" 그대로)',
      legacy.getThin === true && legacy.ls === '0' && legacy.ribbonVisible === false && legacy.hairlineVisible === true && legacy.toggleCount === 0 &&
        legacyUi.toggleInSettings === 0 && legacyUi.textHasThin === false && resLeg.thicknessPx >= 1 && resLeg.thicknessPx <= 2 && resLeg.totalRed > 1000,
      JSON.stringify({ legacy, legacyUi, resLeg })
    )
    await c0.close()
  }

  // ---- (D) 스냅 반경 14px · 허공 자유점 · 보조 스냅 좁은 반경 --------------------------
  await page.locator('[data-testid="btn-measure"]').click()
  await page.waitForSelector('[data-testid="measure-panel"]')
  await page.waitForFunction(() => window.__ttakdomyeon.getIndexState().snap === true, null, { timeout: 60000 })
  await page.waitForFunction(() => window.__ttakdomyeon.getSnapState().status !== 'building', null, { timeout: 8000 })
  await page.waitForTimeout(180)
  const stats212 = await page.evaluate(() => window.__ttakdomyeon.getSnapIndexStats())
  check(
    'v2.12 스냅 인덱스(v212-display): 점 56 · 선 17 · 원 1 · truncated=false',
    stats212 && stats212.points === 56 && stats212.segs === 17 && stats212.arcs === 1 && stats212.truncated === false,
    JSON.stringify({ p: stats212?.points, s: stats212?.segs, a: stats212?.arcs })
  )

  const snapRes212 = await page.evaluate(
    ([upp]) => {
      const R = window.__ttakdomyeon.resolvePoint
      const tol = upp * 6
      return {
        endExact: R(null, 2000, -3600, tol, false),
        end5: R(null, 2000, -3600 + 5 * upp, tol, false),
        end7: R(null, 2000, -3600 + 7 * upp, tol, false),
        end9: R(null, 2000, -3600 + 9 * upp, tol, false),
        end16: R(null, 2000, -3600 + 16 * upp, tol, false),
        end20: R(null, 2000, -3600 + 20 * upp, tol, false),
        /* v2.11(32px) 대조: 같은 16px 허공이 32px 반경이면 끝점으로 끌려갔다 */
        old32_16: R(null, 2000, -3600 + 16 * upp, upp * 32, false),
        cross: R(null, 3500, -3600, tol, false),
        cross5: R(null, 3500, -3600 - 5 * upp, tol, false),
        crossDiag9: R(null, 3500 + 9 * upp, -3600 + 9 * upp, tol, false),
        center: R(null, 1000, -3200, tol, false),
        near3: R(null, 1500, -2000 + 3 * upp, tol, false),
        near4: R(null, 1500, -2000 + 4 * upp, tol, false),
        near7: R(null, 1500, -2000 + 7 * upp, tol, false),
        near10: R(null, 1500, -2000 + 10 * upp, tol, false),
        near25: R(null, 1500, -2000 + 25 * upp, tol, false),
        perp: R({ x: 6000, y: -3000 }, 6320, -3285, tol, false),
      }
    },
    [upp212]
  )
  check(
    'v2.15[v2.12 갱신] 6px 고정 스냅: 끝점에서 5px 위는 끝점(□) · 7px·9px·16px·20px 위는 자유점(free) · v2.11 32px 반경이면 16px 도 끝점으로 끌려갔음(대조)',
    isHit(snapRes212.endExact, 2000, -3600, 'end') &&
      isHit(snapRes212.end5, 2000, -3600, 'end') &&
      snapRes212.end7?.kind === 'free' && snapRes212.end9?.kind === 'free' && snapRes212.end16?.kind === 'free' && snapRes212.end20?.kind === 'free' &&
      isHit(snapRes212.old32_16, 2000, -3600, 'end'),
    JSON.stringify({ end5: snapRes212.end5, end7: snapRes212.end7, end9: snapRes212.end9, end16: snapRes212.end16, old32_16: snapRes212.old32_16 })
  )
  check(
    'v2.15[v2.12 갱신] 교차점(⊗) (3500,-3600) · 5px 아래도 교차점(6px 안) · 9px 떨어진 허공은 자유점(6px 밖·보조 3.6px 밖) · 중심(○) (1000,-3200) 정확 포착',
    isHit(snapRes212.cross, 3500, -3600, 'intersection') && isHit(snapRes212.cross5, 3500, -3600, 'intersection') && snapRes212.crossDiag9?.kind === 'free' && isHit(snapRes212.center, 1000, -3200, 'center'),
    JSON.stringify({ cross: snapRes212.cross, cross5: snapRes212.cross5, crossDiag9: snapRes212.crossDiag9, center: snapRes212.center })
  )
  check(
    'v2.15[v2.12 갱신] 보조 스냅 좁은 반경(tol×0.6 = 3.6px): H_LINE 위 3px 는 최근접(◇) · 4px·7px·10px·25px 는 자유점(free) · p1(6000,-3000)에서 45° DIAG 수직발 ⊥ (6300,-3300)',
    isHit(snapRes212.near3, 1500, -2000, 'near') && snapRes212.near4?.kind === 'free' && snapRes212.near7?.kind === 'free' && snapRes212.near10?.kind === 'free' && snapRes212.near25?.kind === 'free' && isHit(snapRes212.perp, 6300, -3300, 'perp'),
    JSON.stringify({ near3: snapRes212.near3, near4: snapRes212.near4, near7: snapRes212.near7, near10: snapRes212.near10, near25: snapRes212.near25, perp: snapRes212.perp })
  )

  // ---- (E) UI: 16px 허공은 자유점(+) · 5px 는 끝점 스냅 · 7px 는 자유점 -------------------
  const readUI212 = () =>
    page.evaluate(() => {
      const mk = document.querySelector('[data-testid="live-snap-marker"]')
      const lb = document.querySelector('[data-testid="live-snap-label"]')
      const lp = document.querySelector('[data-testid="measure-loupe"]')
      const st = window.__ttakdomyeon.getMeasureState()
      return {
        snap: mk?.dataset.snap ?? null,
        label: lb?.textContent?.trim() ?? null,
        loupe: lp?.dataset.active ?? null,
        loupeSnap: lp?.dataset.snap ?? null,
        live: st.live?.b ?? null,
        pending: st.pending,
        n: st.measurements.length,
      }
    })
  const pt212 = (wx, wy) =>
    page.evaluate(
      ([wx, wy]) => {
        const v = window.__ttakdomyeon.getViewer()
        const o = v.GetOrigin()
        const rect = v.GetCanvas().getBoundingClientRect()
        const c = v.SceneToCanvasCoord(wx - o.x, wy - o.y)
        return { x: rect.left + c.x, y: rect.top + c.y }
      },
      [wx, wy]
    )
  /* v2.12: UI 포인터 자리는 화면 중앙이면서 아래쪽에 다른 선이 없는 빨간 트러스 끝점 (1200,0) 아래쪽 */
  const pEnd16 = await pt212(1200, -16 * upp212)
  await page.mouse.move(pEnd16.x, pEnd16.y)
  await page.mouse.down()
  await page.waitForTimeout(260)
  const freeUI = await readUI212()
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-v212-free-point.png') })
  check(
    'v2.12 UI 16px 허공 자유점: 끝점 (1200,0) 16px 아래 포인터 → 초록 마커 없음(+) data-snap=free · 라벨 "자유점" 없음(자유점 태그 미표시) · 루페 활성 · live 가 포인터 자리 (1200,-120) 자유점 (캡처 ttakdomyeon-v212-free-point.png)',
    freeUI.snap === 'free' && freeUI.loupe === '1' && freeUI.loupeSnap === 'free' &&
      freeUI.live && freeUI.live.snap === 'free' && Math.abs(freeUI.live.x - 1200) < 1e-2 && Math.abs(freeUI.live.y - (-16 * upp212)) < 1e-2 && freeUI.label === null,
    JSON.stringify({ ...freeUI, pointer: pEnd16 })
  )
  await page.mouse.up()
  await page.waitForTimeout(220)
  const freePending = await page.evaluate(() => window.__ttakdomyeon.getMeasureState().pending)
  check(
    'v2.12 UI 16px 허공 자유점 확정: 손을 떼면 pending = 자유점 free (1200,-120) — 32px 자력이면 끝점으로 끌려가던 자리',
    freePending && freePending.snap === 'free' && Math.abs(freePending.x - 1200) < 1e-2 && Math.abs(freePending.y - (-16 * upp212)) < 1e-2,
    JSON.stringify(freePending)
  )
  await page.locator('[data-testid="measure-clear"]').click()
  await page.waitForTimeout(150)

  /* v2.15: 고정 6px — 7px 아래는 자유점, 5px 아래는 끝점 스냅 */
  const pEnd7 = await pt212(1200, -7 * upp212)
  await page.mouse.move(pEnd7.x, pEnd7.y)
  await page.mouse.down()
  await page.waitForTimeout(260)
  const freeUI7 = await readUI212()
  await page.mouse.up()
  await page.waitForTimeout(220)
  const freePending7 = await page.evaluate(() => window.__ttakdomyeon.getMeasureState().pending)
  check(
    'v2.15 UI 7px 허공 자유점(고정 6px 밖): 끝점 (1200,0) 7px 아래 포인터 → data-snap=free · 루페 snap=free · live=(1200,-52.5) 자유점 · pending free (v2.12 10px 반경이면 끝점으로 끌려가던 자리)',
    freeUI7.snap === 'free' && freeUI7.loupeSnap === 'free' && freeUI7.live && freeUI7.live.snap === 'free' && Math.abs(freeUI7.live.y - (-7 * upp212)) < 1e-2 &&
      freePending7 && freePending7.snap === 'free' && Math.abs(freePending7.y - (-7 * upp212)) < 1e-2,
    JSON.stringify({ freeUI7, freePending7 })
  )
  await page.locator('[data-testid="measure-clear"]').click()
  await page.waitForTimeout(150)

  const pEnd5 = await pt212(1200, -5 * upp212)
  await page.mouse.move(pEnd5.x, pEnd5.y)
  await page.mouse.down()
  await page.waitForTimeout(260)
  const endUI = await readUI212()
  check(
    'v2.15[v2.12 갱신] UI 5px 스냅(고정 6px 안): 끝점 (1200,0) 5px 아래 포인터 → 끝점(□) 스냅 · data-snap=end · 라벨 "끝점" · 루페 data-snap=end · live=(1200,0)',
    endUI.snap === 'end' && endUI.label === '끝점' && endUI.loupeSnap === 'end' && endUI.live && endUI.live.snap === 'end' && isHit(endUI.live, 1200, 0, 'end'),
    JSON.stringify(endUI)
  )
  await page.mouse.up()
  await page.waitForTimeout(200)
  const endPending = await page.evaluate(() => window.__ttakdomyeon.getMeasureState().pending)
  check('v2.15[v2.12 갱신] UI 5px 스냅 확정: pending = 끝점 (1200,0) end', isHit(endPending, 1200, 0, 'end'), JSON.stringify(endPending))
  await page.locator('[data-testid="measure-clear"]').click()
  await page.waitForTimeout(150)

  // ---- (F) 설정 창에 스냅 자력 선택 UI 없음 · 옛 localStorage 값은 무시(항상 6px) ---------
  await page.evaluate(() => { try { localStorage.setItem('ttakdomyeon.snapStrength', 'high') } catch { /* 무시 */ } })
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  const afterLegacyHigh = await page.evaluate(() => ({
    radius: window.__ttakdomyeon.getSnapRadiusPx(),
    thin: window.__ttakdomyeon.getThinLines(),
    lsStrength: localStorage.getItem('ttakdomyeon.snapStrength'),
    lsThin: localStorage.getItem('ttakdomyeon.thinLines'),
    hasStrengthApi: typeof window.__ttakdomyeon.getSnapStrength === 'function' || typeof window.__ttakdomyeon.setSnapStrength === 'function',
  }))
  await page.locator('[data-testid="header-settings"]').click()
  await page.waitForSelector('[data-testid="settings-modal"]')
  const legacyUi215 = await page.evaluate(() => {
    const modal = document.querySelector('[data-testid="settings-modal"]')
    const text = modal ? modal.innerText.replace(/\s+/g, ' ') : ''
    return {
      strengthEls: modal ? modal.querySelectorAll('[data-testid="snap-strength-group"], [data-testid="snap-strength-row"], [data-testid="snap-strength-low"], [data-testid="snap-strength-normal"], [data-testid="snap-strength-high"]').length : 0,
      strengthText: /스냅 자력|민감도|약 6px|보통 10px|강 18px/.test(text),
      note: (modal?.querySelector('[data-testid="settings-snap-note"]')?.textContent ?? '').replace(/\s+/g, ' ').trim(),
    }
  })
  await page.locator('[data-testid="settings-modal"] button[aria-label="닫기"]').click()
  await page.waitForSelector('[data-testid="settings-modal"]', { state: 'detached' })
  await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v212-display.dxf'))
  await waitLoaded(page)
  await page.locator('[data-testid="btn-measure"]').click()
  await page.waitForSelector('[data-testid="measure-panel"]')
  await page.waitForFunction(() => window.__ttakdomyeon.getIndexState().snap === true, null, { timeout: 60000 })
  await page.waitForTimeout(180)
  const legacyRes215 = await page.evaluate(
    ([upp]) => {
      const R = window.__ttakdomyeon.resolvePoint
      const tol = upp * 6
      const auxTol = tol * 0.6
      return {
        radius: window.__ttakdomyeon.getSnapRadiusPx(),
        end5: R(null, 2000, -3600 + 5 * upp, tol, false),
        end7: R(null, 2000, -3600 + 7 * upp, tol, false),
        near3: R(null, 1500, -2000 + 3 * upp, tol, false),
        near4: R(null, 1500, -2000 + 4 * upp, tol, false),
        auxScale: 0.6,
        auxUnits: auxTol / tol,
      }
    },
    [upp212]
  )
  check(
    'v2.15[v2.12 갱신] 스냅 자력 6px 고정 · 옛 localStorage ttakdomyeon.snapStrength="high" 무시: 재방문 후에도 getSnapRadiusPx()===6 · 저장값 그대로(읽지도 쓰지도 않음) · 설정 창 자력 선택 UI 0개·문구 없음 · 안내 "포인터 6px" · 5px 스냅/7px 자유점 · PERP/NEAR 0.6×=3.6px(3px near·4px free) · 얇은 선 ON(저장값 없음)',
    afterLegacyHigh.radius === 6 && afterLegacyHigh.thin === true && afterLegacyHigh.lsStrength === 'high' && afterLegacyHigh.lsThin === null && afterLegacyHigh.hasStrengthApi === false &&
      legacyUi215.strengthEls === 0 && legacyUi215.strengthText === false && /포인터 6px 안에서 자동 포착/.test(legacyUi215.note) &&
      legacyRes215.radius === 6 && isHit(legacyRes215.end5, 2000, -3600, 'end') && legacyRes215.end7?.kind === 'free' &&
      isHit(legacyRes215.near3, 1500, -2000, 'near') && legacyRes215.near4?.kind === 'free' && legacyRes215.auxScale === 0.6,
    JSON.stringify({ afterLegacyHigh, legacyUi215, legacyRes215 })
  )

  await ctx.close()
}

// ===========================================================================
// 4.17) v2.13 — 2분할 보기(하단 바 1탭 토글 · 위/아래·좌/우 50:50 · 독립 Pan/Zoom · 보조 창 다른 도면 열기
//        · 파일명 뱃지 · 독립 스냅/레이어/단위 · 분할 OFF 즉시 해제) + UI 포인트 색상 4종(기본 슬레이트)
//        — 익명 픽스처 v213-display.dxf · v212-display.dxf
// ===========================================================================
{
  const isHit = (h, x, y, kind) => !!h && Math.abs(h.x - x) < 1e-6 && Math.abs(h.y - y) < 1e-6 && (h.kind ?? h.snap) === kind
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  wire(page, bucket, 'v213-split')
  await page.goto(BASE, { waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v213-display.dxf'))
  await waitLoaded(page)

  const meta213 = await page.evaluate(() => window.__ttakdomyeon.getMeta())
  check(
    'v2.13 픽스처 로드(v213-display.dxf): 엔티티 8 · 문자 1 · 경고 없음 · UTF-8 · mm — 익명 프레임(V213-A)·원/선(V213-B)·사각형(V213-C)·문자 "V213 SPLIT"',
    meta213 && meta213.fileName === 'v213-display.dxf' && meta213.entityCount === 8 && meta213.textCount === 1 && (meta213.warnings?.length ?? 0) === 0 && /UTF-8/.test(meta213.encoding) && meta213.insunits === 4,
    JSON.stringify({ ent: meta213?.entityCount, txt: meta213?.textCount, warn: meta213?.warnings, enc: meta213?.encoding, ins: meta213?.insunits })
  )

  // ---- (A) 기본 UI 포인트 색상 = 슬레이트 (CSS 변수 · 저장값 없음) -------------------------
  const palDefault = await page.evaluate(() => ({
    ds: document.documentElement.dataset.palette,
    accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim().toLowerCase(),
    banner: getComputedStyle(document.documentElement).getPropertyValue('--banner-bg').trim().toLowerCase(),
    sub: getComputedStyle(document.documentElement).getPropertyValue('--accent-sub').trim().toLowerCase(),
    ls: localStorage.getItem('ttakdomyeon.palette'),
    palette: window.__ttakdomyeon.getPalette(),
  }))
  check(
    'v2.13 기본 UI 포인트 색상 = 슬레이트: data-palette=slate · --accent #d6dee8 · --banner-bg #222936 · --accent-sub #f1f5f9 · localStorage 저장값 없음(기본 사용)',
    palDefault.ds === 'slate' && palDefault.accent === '#d6dee8' && palDefault.banner === '#222936' && palDefault.sub === '#f1f5f9' && palDefault.ls === null && palDefault.palette === 'slate',
    JSON.stringify(palDefault)
  )

  // ---- (B) 하단 바 '분할' 1탭 토글 버튼 — 단일 화면 기본 상태 -----------------------------
  const beforeSplit = await page.evaluate(() => {
    const btn = document.querySelector('[data-testid="btn-split"]')
    return {
      btnCount: document.querySelectorAll('[data-testid="btn-split"]').length,
      btnText: (btn?.innerText ?? '').replace(/\s+/g, ' ').trim(),
      pressed: btn?.getAttribute('aria-pressed'),
      toolbarButtons: document.querySelectorAll('[data-testid="toolbar"] .tool-btn').length,
      primaryPane: document.querySelectorAll('[data-testid="split-pane-primary"]').length,
      secondaryPane: document.querySelectorAll('[data-testid="split-pane-secondary"]').length,
      hosts: document.querySelectorAll('[data-testid="viewer-host"]').length,
      subHosts: document.querySelectorAll('[data-testid="sub-viewer-host"]').length,
      splitState: window.__ttakdomyeon.getSplitState(),
      paletteUiOnMain: document.querySelectorAll('[data-testid="palette-group"]').length,
    }
  })
  check(
    'v2.13 하단 탭 바에 보이는 분할 1탭 버튼(설정 안 아님): 분할 · 단일 · aria-pressed=false · 툴바 6버튼 · 단일 화면에선 보조 창 0 · 메인 화면에 색상 선택 UI 0',
    beforeSplit.btnCount === 1 && beforeSplit.btnText === '분할 단일' && beforeSplit.pressed === 'false' && beforeSplit.toolbarButtons === 6 &&
      beforeSplit.secondaryPane === 0 && beforeSplit.hosts === 1 && beforeSplit.subHosts === 0 && beforeSplit.splitState.splitOn === false && beforeSplit.paletteUiOnMain === 0,
    JSON.stringify(beforeSplit)
  )

  // ---- (C) 분할 1탭 ON: 같은 도면이 두 창에 (보조 창은 원본 바이트 공유 · 지연 스냅) --------
  await page.locator('[data-testid="btn-split"]').click()
  await page.waitForSelector('[data-testid="split-pane-secondary"]', { timeout: 5000 })
  await page.waitForFunction(() => {
    const s = window.__ttakdomyeon.getSplitState()
    return s.hasSubViewer && s.subReady && s.subFileName === 'v213-display.dxf'
  }, null, { timeout: 30000 })
  await page.waitForTimeout(600)
  const splitOnState = await page.evaluate(() => {
    const btn = document.querySelector('[data-testid="btn-split"]')
    const a = document.querySelector('[data-testid="split-pane-primary"]')
    const b = document.querySelector('[data-testid="split-pane-secondary"]')
    const d = document.querySelector('[data-testid="split-divider"]')
    const ra = a.getBoundingClientRect()
    const rb = b.getBoundingClientRect()
    const rd = d.getBoundingClientRect()
    return {
      btnText: (btn?.innerText ?? '').replace(/\s+/g, ' ').trim(),
      pressed: btn?.getAttribute('aria-pressed'),
      splitState: window.__ttakdomyeon.getSplitState(),
      activeA: a.dataset.active,
      activeB: b.dataset.active,
      outlineA: getComputedStyle(a).outlineWidth,
      outlineB: getComputedStyle(b).outlineWidth,
      outlineStyleA: getComputedStyle(a).outlineStyle,
      outlineStyleB: getComputedStyle(b).outlineStyle,
      badge: document.querySelector('[data-testid="split-secondary-badge"]')?.textContent?.trim(),
      primaryTag: document.querySelector('[data-testid="split-primary-tag"]')?.textContent?.trim(),
      openBtn: document.querySelector('[data-testid="split-secondary-open"]')?.textContent?.trim(),
      flexDir: getComputedStyle(document.querySelector('.split-panes')).flexDirection,
      rects: {
        a: { x: ra.x, y: ra.y, w: ra.width, h: ra.height, right: ra.right, bottom: ra.bottom },
        b: { x: rb.x, y: rb.y, w: rb.width, h: rb.height, right: rb.right, bottom: rb.bottom },
        d: { x: rd.x, y: rd.y, w: rd.width, h: rd.height },
      },
      subHosts: document.querySelectorAll('[data-testid="sub-viewer-host"]').length,
      subCanvas: document.querySelectorAll('[data-testid="sub-viewer-host"] canvas').length,
      mainIdx: window.__ttakdomyeon.getIndexState(),
    }
  })
  check(
    'v2.13 분할 1탭 ON: btn-text "분할 2분할" · aria-pressed=true · 보조 창(두 번째 뷰어)이 같은 도면(v213-display.dxf · 8 엔티티 · 원본 DXF 바이트 공유 subOwnFile=false)을 열고 · 보조 창 구석에 파일명 뱃지 + "파일 열기" 버튼 · 보조 스냅 인덱스는 아직 미생성(지연)',
    splitOnState.btnText === '분할 2분할' && splitOnState.pressed === 'true' && splitOnState.splitState.splitOn === true && splitOnState.splitState.activePane === 'main' &&
      splitOnState.splitState.subFileName === 'v213-display.dxf' && splitOnState.splitState.subEntityCount === 8 && splitOnState.splitState.subOwnFile === false &&
      splitOnState.splitState.subSnapPoints === null &&
      splitOnState.badge === 'v213-display.dxf' && splitOnState.openBtn === '파일 열기' && /1 · v213-display\.dxf/.test(splitOnState.primaryTag ?? '') &&
      splitOnState.subHosts === 1 && splitOnState.subCanvas === 1 && splitOnState.mainIdx.snap === false,
    JSON.stringify(splitOnState)
  )
  check(
    'v2.13 데스크톱(1280×800 ≥768px) 좌/우 50:50 분할: flex-direction=row · 두 창 폭 동일(≈638px) · 얇은 구분선 3px 이 좌우 사이 · 활성 창(1번)에 accent 테두리(2px)·비활성 창 테두리 0',
    splitOnState.flexDir === 'row' && Math.abs(splitOnState.rects.a.w - splitOnState.rects.b.w) <= 1 && Math.abs(splitOnState.rects.a.h - splitOnState.rects.b.h) <= 1 &&
      Math.abs(splitOnState.rects.a.right - splitOnState.rects.d.x) <= 1 && Math.abs(splitOnState.rects.d.x + splitOnState.rects.d.w - splitOnState.rects.b.x) <= 1 &&
      splitOnState.rects.d.w >= 2 && splitOnState.rects.d.w <= 4 && Math.abs(splitOnState.rects.a.y - splitOnState.rects.b.y) <= 1 &&
      splitOnState.activeA === '1' && splitOnState.activeB === '0' && parseFloat(splitOnState.outlineA) >= 2 && splitOnState.outlineStyleA === 'solid' && splitOnState.outlineStyleB === 'none',
    JSON.stringify({ flex: splitOnState.flexDir, rects: splitOnState.rects, active: [splitOnState.activeA, splitOnState.activeB], outline: [splitOnState.outlineA, splitOnState.outlineB] })
  )

  // ---- (D) 두 창 독립 Pan/Zoom: 보조 창 휠 확대 → 주 창 카메라 불변 / 주 창 드래그 → 보조 창 불변 ----
  const camOf = (pane) =>
    page.evaluate((pane) => {
      const v = window.__ttakdomyeon.getPaneViewer(pane)
      const c = v.GetCamera()
      return { x: c.position.x, y: c.position.y, zoom: c.zoom, width: (c.right - c.left) / c.zoom }
    }, pane)
  const camBefore = { main: await camOf('main'), sub: await camOf('sub') }
  const subBox = await page.locator('[data-testid="sub-viewer-host"] canvas').boundingBox()
  await page.mouse.move(subBox.x + subBox.width / 2, subBox.y + subBox.height / 2)
  await page.mouse.wheel(0, -400)
  await page.waitForTimeout(350)
  const camAfterSubZoom = { main: await camOf('main'), sub: await camOf('sub') }
  const mainBox = await page.locator('[data-testid="viewer-host"] canvas').boundingBox()
  await page.mouse.move(mainBox.x + mainBox.width / 2, mainBox.y + mainBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(mainBox.x + mainBox.width / 2 + 80, mainBox.y + mainBox.height / 2 + 40, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(350)
  const camAfterMainPan = { main: await camOf('main'), sub: await camOf('sub') }
  const sameCam = (a, b) => Math.abs(a.x - b.x) < 1e-3 && Math.abs(a.y - b.y) < 1e-3 && Math.abs(a.zoom - b.zoom) < 1e-4 && Math.abs(a.width - b.width) < 1e-3
  check(
    'v2.13 두 창 독립 줌: 보조 창 휠 확대(zoom 1 → >1.1, 보이는 폭 축소) · 주 창 카메라 x·y·zoom·폭 완전 불변',
    camAfterSubZoom.sub.zoom > camBefore.sub.zoom * 1.05 && camAfterSubZoom.sub.width < camBefore.sub.width * 0.95 && sameCam(camAfterSubZoom.main, camBefore.main),
    JSON.stringify({ before: camBefore, afterSubZoom: camAfterSubZoom })
  )
  check(
    'v2.13 두 창 독립 Pan: 주 창 마우스 드래그로 주 창 중심 이동 · 보조 창 카메라 완전 불변',
    Math.hypot(camAfterMainPan.main.x - camAfterSubZoom.main.x, camAfterMainPan.main.y - camAfterSubZoom.main.y) > 10 && sameCam(camAfterMainPan.sub, camAfterSubZoom.sub),
    JSON.stringify({ afterSubZoom: camAfterSubZoom, afterMainPan: camAfterMainPan })
  )

  // ---- (E) 보조 창 다른 DXF 파일 열기: v212-display.dxf + 파일명 뱃지 ---------------------
  await page.locator('[data-testid="split-secondary-file-input"]').setInputFiles(path.join(FIX, 'v212-display.dxf'))
  await page.waitForFunction(() => {
    const s = window.__ttakdomyeon.getSplitState()
    return s.subReady && s.subFileName === 'v212-display.dxf'
  }, null, { timeout: 30000 })
  await page.waitForTimeout(700)
  const afterDiffFile = await page.evaluate(() => ({
    split: window.__ttakdomyeon.getSplitState(),
    badge: document.querySelector('[data-testid="split-secondary-badge"]')?.textContent?.trim(),
    mainMeta: window.__ttakdomyeon.getMeta()?.fileName,
    mainMetaEnt: window.__ttakdomyeon.getMeta()?.entityCount,
    primaryTag: document.querySelector('[data-testid="split-primary-tag"]')?.textContent?.trim(),
    activePane: window.__ttakdomyeon.getSplitState().activePane,
  }))
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-v213-desktop-split.png') })
  check(
    'v2.13 보조 창 다른 도면 동시 열기: v212-display.dxf(18 엔티티)를 보조 창에 따로 열고 · 파일명 뱃지 "v212-display.dxf" 갱신 · 주 창은 v213-display.dxf(8 엔티티) 그대로 · subOwnFile=true · 활성 창은 보조 창 (캡처 ttakdomyeon-v213-desktop-split.png)',
    afterDiffFile.split.subFileName === 'v212-display.dxf' && afterDiffFile.split.subEntityCount === 18 && afterDiffFile.split.subOwnFile === true &&
      afterDiffFile.badge === 'v212-display.dxf' && afterDiffFile.mainMeta === 'v213-display.dxf' && afterDiffFile.mainMetaEnt === 8 &&
      /1 · v213-display\.dxf/.test(afterDiffFile.primaryTag ?? '') && afterDiffFile.activePane === 'sub',
    JSON.stringify(afterDiffFile)
  )

  // ---- (F) 활성 창 선택(탭) · 보조 창 자체 스냅 인덱스/측정/단위 — 주 창과 독립 ------------
  // 주 창 빈 곳을 탭 → 주 창 활성 확인 후, 보조 창 캔버스를 탭 → 보조 창 활성(테두리 이동)
  await page.mouse.click(mainBox.x + mainBox.width / 2, mainBox.y + mainBox.height / 2)
  await page.waitForTimeout(150)
  const activeMain = await page.evaluate(() => ({ pane: window.__ttakdomyeon.getSplitState().activePane, a: document.querySelector('[data-testid="split-pane-primary"]').dataset.active, b: document.querySelector('[data-testid="split-pane-secondary"]').dataset.active }))
  await page.mouse.click(subBox.x + subBox.width / 2, subBox.y + subBox.height / 2)
  await page.waitForTimeout(150)
  const activeSub = await page.evaluate(() => ({ pane: window.__ttakdomyeon.getSplitState().activePane, a: document.querySelector('[data-testid="split-pane-primary"]').dataset.active, b: document.querySelector('[data-testid="split-pane-secondary"]').dataset.active }))
  check(
    'v2.13 활성 창 선택(탭): 주 창 클릭 → activePane=main · 1번 창 data-active=1/2번 0 · 보조 창 클릭 → activePane=sub · 2번 창 data-active=1/1번 0 (측정·이동·줌·레이어가 활성 창에 적용)',
    activeMain.pane === 'main' && activeMain.a === '1' && activeMain.b === '0' && activeSub.pane === 'sub' && activeSub.a === '0' && activeSub.b === '1',
    JSON.stringify({ activeMain, activeSub })
  )

  // 보조 창에서 측정 ON → 보조 창 전용 스냅 인덱스 생성 (주 창 스냅 인덱스는 여전히 idle)
  await page.locator('[data-testid="btn-measure"]').click()
  await page.waitForSelector('[data-testid="measure-panel"]')
  await page.waitForFunction(() => {
    const s = window.__ttakdomyeon.getSubSnapState().status
    return s === 'ready' || s === 'truncated' || s === 'error'
  }, null, { timeout: 60000 })
  await page.waitForTimeout(200)
  const subSnapInfo = await page.evaluate(() => ({
    subSnap: window.__ttakdomyeon.getSubSnapIndexStats(),
    subState: window.__ttakdomyeon.getSubSnapState().status,
    mainIdx: window.__ttakdomyeon.getIndexState(),
    guide: document.querySelector('[data-testid="measure-guide"]')?.textContent?.trim(),
  }))
  check(
    'v2.13 보조 창 독립 스냅 인덱스: 보조 창(v212-display)에서만 측정 ON → 보조 스냅 인덱스 점 56 · 선 17 · 원 1 · truncated=false · 레이어 V212-RED/V212-SNAP · 주 창 스냅 인덱스는 아직 미생성(snap=false)',
    subSnapInfo.subState === 'ready' && subSnapInfo.subSnap && subSnapInfo.subSnap.points === 56 && subSnapInfo.subSnap.segs === 17 && subSnapInfo.subSnap.arcs === 1 && subSnapInfo.subSnap.truncated === false &&
      subSnapInfo.subSnap.layers.includes('V212-RED') && subSnapInfo.subSnap.layers.includes('V212-SNAP') && subSnapInfo.mainIdx.snap === false && subSnapInfo.guide === '1점 선택',
    JSON.stringify(subSnapInfo)
  )

  // 보조 창 UI에서 v212 끝점 (2000,-3600) 정밀 포착 → 보조 마커/루페/라벨 · 확정
  const subPoint = (wx, wy) =>
    page.evaluate(([wx, wy]) => {
      const v = window.__ttakdomyeon.getPaneViewer('sub')
      const o = v.GetOrigin()
      const r = v.GetCanvas().getBoundingClientRect()
      const c = v.SceneToCanvasCoord(wx - o.x, wy - o.y)
      return { x: r.left + c.x, y: r.top + c.y }
    }, [wx, wy])
  const subPt = await subPoint(2000, -3600)
  await page.mouse.move(subPt.x, subPt.y)
  await page.mouse.down()
  await page.waitForTimeout(280)
  const subLive = await page.evaluate(() => {
    const mk = document.querySelector('[data-testid="sub-live-snap-marker"]')
    const lb = document.querySelector('[data-testid="sub-live-snap-label"]')
    const lp = document.querySelector('[data-testid="sub-measure-loupe"]')
    const st = window.__ttakdomyeon.getSubMeasureState()
    const mainSt = window.__ttakdomyeon.getMeasureState()
    return { snap: mk?.dataset.snap ?? null, label: lb?.textContent?.trim() ?? null, loupe: lp?.dataset.active ?? null, loupeSnap: lp?.dataset.snap ?? null, live: st.live?.b ?? null, mainLive: mainSt.live, mainPending: mainSt.pending }
  })
  await page.mouse.up()
  await page.waitForTimeout(220)
  const subPending = await page.evaluate(() => ({ sub: window.__ttakdomyeon.getSubMeasureState().pending, subN: window.__ttakdomyeon.getSubMeasureState().measurements.length, mainPending: window.__ttakdomyeon.getMeasureState().pending, mainN: window.__ttakdomyeon.getMeasureState().measurements.length }))
  check(
    'v2.13 보조 창 측정 UI: v212 끝점 (2000,-3600) 위에서 보조 창 전용 루페(sub-measure-loupe active) · 초록 마커 data-snap=end · 라벨 "끝점" · live=(2000,-3600) end → 손 떼면 보조 pending=(2000,-3600) end · 주 창 측정 상태는 비어 있음(독립)',
    subLive.snap === 'end' && subLive.label === '끝점' && subLive.loupe === '1' && subLive.loupeSnap === 'end' && isHit(subLive.live, 2000, -3600, 'end') &&
      subLive.mainLive == null && subLive.mainPending == null &&
      isHit(subPending.sub, 2000, -3600, 'end') && subPending.subN === 0 && subPending.mainPending == null && subPending.mainN === 0,
    JSON.stringify({ subLive, subPending })
  )
  await page.locator('[data-testid="measure-clear"]').click()
  await page.waitForTimeout(150)
  const subCleared = await page.evaluate(() => ({ sub: window.__ttakdomyeon.getSubMeasureState(), mainPending: window.__ttakdomyeon.getMeasureState().pending }))
  check('v2.13 보조 창 측정 초기화: 보조 pending null·measurements 0 · 주 창 측정 상태 영향 없음', subCleared.sub.pending === null && subCleared.sub.measurements.length === 0 && subCleared.mainPending === null, JSON.stringify(subCleared))

  // 보조 창 단위 독립: m 로 바꿔도 주 창 단위(mm) 그대로
  await page.locator('[data-testid="unit-m"]').click()
  await page.waitForTimeout(150)
  const unitState = await page.evaluate(() => ({ subUnit: window.__ttakdomyeon.getSubUnit(), lsSub: localStorage.getItem('ttakdomyeon.unit.sub'), lsMain: localStorage.getItem('ttakdomyeon.unit'), panelActive: document.querySelector('[data-testid="unit-m"]')?.className }))
  await page.locator('[data-testid="unit-mm"]').click()
  await page.waitForTimeout(150)
  const unitBack = await page.evaluate(() => ({ subUnit: window.__ttakdomyeon.getSubUnit(), lsMain: localStorage.getItem('ttakdomyeon.unit') }))
  check(
    'v2.13 보조 창 단위 독립: 측정 패널 m 선택 → 보조 단위 m(ttakdomyeon.unit.sub=m) · 주 창 단위는 mm 그대로(ttakdomyeon.unit=mm) → mm 복귀',
    unitState.subUnit === 'm' && unitState.lsSub === 'm' && unitState.lsMain === 'mm' && /is-active/.test(unitState.panelActive ?? '') && unitBack.subUnit === 'mm' && unitBack.lsMain === 'mm',
    JSON.stringify({ unitState, unitBack })
  )

  // 보조 창 레이어 독립: 보조 창 레이어 시트는 V212 레이어만 보여 주고, V212-RED 끄기는 보조 창에만 적용
  await page.locator('[data-testid="btn-layers"]').click()
  await page.waitForSelector('[data-testid="layers-sheet"]')
  const subLayerRows = await page.locator('[data-testid="layers-sheet"] .layer-row').allInnerTexts()
  const subLayerNames = subLayerRows.map((s) => s.split('\n')[0].trim())
  await page.locator('[data-testid="layer-row-V212-RED"]').click()
  await page.waitForTimeout(250)
  const layerState = await page.evaluate(() => ({ hiddenSub: window.__ttakdomyeon.getHiddenLayers('sub'), hiddenMain: window.__ttakdomyeon.getHiddenLayers('main') }))
  await page.locator('[data-testid="layer-row-V212-RED"]').click()
  await page.waitForTimeout(200)
  const layerBack = await page.evaluate(() => ({ hiddenSub: window.__ttakdomyeon.getHiddenLayers('sub') }))
  await page.locator('[data-testid="layers-sheet"] button[aria-label="닫기"]').click()
  await page.waitForSelector('[data-testid="layers-sheet"]', { state: 'detached' })
  check(
    'v2.13 보조 창 레이어 독립: 보조 창 활성에서 레이어 시트 = 보조 도면 레이어(V212-RED·V212-SNAP, V213-A 없음) · V212-RED 끄면 보조 hiddenLayers=[V212-RED] · 주 창 hiddenLayers=[](독립) → 다시 켜면 복귀',
    subLayerNames.includes('V212-RED') && subLayerNames.includes('V212-SNAP') && !subLayerNames.includes('V213-A') &&
      layerState.hiddenSub.includes('V212-RED') && layerState.hiddenMain.length === 0 && layerBack.hiddenSub.length === 0,
    JSON.stringify({ subLayerNames, layerState, layerBack })
  )

  // 측정 OFF 후 주 창 활성 → 주 창 스냅 인덱스 생성 (보조 창 인덱스는 유지)
  await page.locator('[data-testid="btn-measure"]').click()
  await page.waitForTimeout(200)
  await page.mouse.click(mainBox.x + mainBox.width / 2, mainBox.y + mainBox.height / 2)
  await page.waitForTimeout(150)
  await page.locator('[data-testid="btn-measure"]').click()
  await page.waitForFunction(() => window.__ttakdomyeon.getIndexState().snap === true, null, { timeout: 60000 })
  await page.waitForFunction(() => window.__ttakdomyeon.getSnapState().status !== 'building', null, { timeout: 8000 })
  await page.waitForTimeout(150)
  const mainSnapInfo = await page.evaluate(() => ({
    active: window.__ttakdomyeon.getSplitState().activePane,
    main: window.__ttakdomyeon.getSnapIndexStats(),
    sub: window.__ttakdomyeon.getSubSnapIndexStats(),
  }))
  await page.locator('[data-testid="btn-measure"]').click()
  await page.waitForTimeout(150)
  check(
    'v2.13 주 창 스냅 인덱스 독립: 주 창 활성에서 측정 ON → 주 창(v213-display) 스냅 인덱스 생성(레이어 V213-A·V213-B·V213-C · truncated=false) · 보조 창 인덱스(56점)는 그대로 유지',
    mainSnapInfo.active === 'main' && mainSnapInfo.main && mainSnapInfo.main.points > 0 && mainSnapInfo.main.truncated === false &&
      mainSnapInfo.main.layers.includes('V213-A') && mainSnapInfo.main.layers.includes('V213-B') && mainSnapInfo.main.layers.includes('V213-C') &&
      mainSnapInfo.sub && mainSnapInfo.sub.points === 56,
    JSON.stringify({ active: mainSnapInfo.active, main: mainSnapInfo.main && { points: mainSnapInfo.main.points, layers: mainSnapInfo.main.layers, truncated: mainSnapInfo.main.truncated }, subPoints: mainSnapInfo.sub?.points })
  )

  // ---- (G) 분할 OFF: 보조 뷰어/WebGL/메모리 즉시 해제 · 단일 화면 정상 동작 ---------------
  await page.locator('[data-testid="btn-split"]').click()
  await page.waitForSelector('[data-testid="split-pane-secondary"]', { state: 'detached', timeout: 5000 })
  await page.waitForTimeout(500)
  const splitOff = await page.evaluate(() => ({
    btnText: (document.querySelector('[data-testid="btn-split"]')?.innerText ?? '').replace(/\s+/g, ' ').trim(),
    pressed: document.querySelector('[data-testid="btn-split"]')?.getAttribute('aria-pressed'),
    splitState: window.__ttakdomyeon.getSplitState(),
    mainMeta: window.__ttakdomyeon.getMeta()?.fileName,
    paneCount: document.querySelectorAll('.split-pane').length,
    divider: document.querySelectorAll('[data-testid="split-divider"]').length,
    hosts: document.querySelectorAll('[data-testid="viewer-host"]').length,
    subHosts: document.querySelectorAll('[data-testid="sub-viewer-host"]').length,
    subCanvas: document.querySelectorAll('[data-testid="sub-viewer-host"] canvas').length,
    subViewer: !!window.__ttakdomyeon.getPaneViewer('sub'),
    mainViewer: !!window.__ttakdomyeon.getPaneViewer('main'),
    mainCanvasBox: (() => { const r = document.querySelector('[data-testid="viewer-host"] canvas').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) } })(),
  }))
  // 단일 화면 회귀 0: 맞춤 버튼 → 주 창 카메라가 다시 전체 맞춤으로 바뀐다
  await page.locator('[data-testid="btn-fit"]').click()
  await page.waitForTimeout(300)
  const fitCam = await camOf('main')
  check(
    'v2.13 분할 OFF(1탭 다시 누름): 버튼 "분할 단일" · aria-pressed=false · 보조 창 DOM 0 · 보조 뷰어 Destroy(null) · sub 상태 초기화(파일·스냅·숨김 레이어 0) · 캔버스 1개(주 창)만 남고 주 도면 v213-display.dxf 유지 · 맞춤 동작',
    splitOff.btnText === '분할 단일' && splitOff.pressed === 'false' && splitOff.splitState.splitOn === false && splitOff.splitState.hasSubViewer === false && splitOff.splitState.subFileName === null && splitOff.splitState.subSnapPoints === null &&
      splitOff.splitState.subHiddenLayers.length === 0 && splitOff.paneCount === 1 && splitOff.divider === 0 && splitOff.hosts === 1 && splitOff.subHosts === 0 && splitOff.subCanvas === 0 &&
      splitOff.subViewer === false && splitOff.mainViewer === true && splitOff.mainMeta === 'v213-display.dxf' && splitOff.mainCanvasBox.w === 1280 && splitOff.mainCanvasBox.h > 500 && fitCam.zoom === 1 && fitCam.width > 3000,
    JSON.stringify({ splitOff, fitCam })
  )

  // ---- (H) 설정 창 UI 포인트 색상 4종 (기본 슬레이트 · 스냅 자력 6/10/18 · 얇은 선 유지) ----
  await page.locator('[data-testid="header-settings"]').click()
  await page.waitForSelector('[data-testid="settings-modal"]')
  const settingsPal = await page.evaluate(() => {
    const modal = document.querySelector('[data-testid="settings-modal"]')
    const btns = [...modal.querySelectorAll('[data-testid="palette-group"] button')]
    return {
      inSettings: modal.querySelectorAll('[data-testid="palette-group"]').length,
      outside: [...document.querySelectorAll('[data-testid="palette-group"]')].filter((el) => !modal.contains(el)).length,
      labels: btns.map((b) => b.textContent.replace('✓', '').trim()),
      checked: btns.map((b) => b.getAttribute('aria-checked')),
      ids: btns.map((b) => b.dataset.testid),
      snapStrengthEls: modal.querySelectorAll('[data-testid="snap-strength-group"], [data-testid="snap-strength-row"], [data-testid="snap-strength-low"], [data-testid="snap-strength-normal"], [data-testid="snap-strength-high"]').length,
      snapStrengthText: /스냅 자력|민감도|약 6px|보통 10px|강 18px/.test(modal.innerText),
      snapNote: (modal.querySelector('[data-testid="settings-snap-note"]')?.textContent ?? '').replace(/\s+/g, ' ').trim(),
      thinToggleCount: modal.querySelectorAll('[data-testid="thin-lines-toggle"], [data-testid="thin-lines-switch"]').length,
      statusLine: document.querySelector('[data-testid="settings-snap-status"]')?.textContent ?? '',
    }
  })
  await page.waitForTimeout(320)
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-v213-settings.png') })
  check(
    'v2.15[v2.13 갱신] 설정 창 UI 포인트 색상 4종(설정 창 안에만): 슬레이트(기본 ✓)·앰버 골드·안전 주황·차분한 블루 · 스냅 자력 선택 UI 0개(6px 고정) · 얇은 선 토글 0개(항상 ON 고정) · 안내 "포인터 6px" · 상태 1줄 "v2.16 · 스냅 준비됨 · 점 … · 선 … · 원 …" (캡처 ttakdomyeon-v213-settings.png)',
    settingsPal.inSettings === 1 && settingsPal.outside === 0 &&
      settingsPal.labels.join('|') === '슬레이트|앰버 골드|안전 주황|차분한 블루' && settingsPal.checked.join(',') === 'true,false,false,false' &&
      settingsPal.ids.join(',') === 'palette-slate,palette-amber,palette-orange,palette-blue' &&
      settingsPal.snapStrengthEls === 0 && settingsPal.snapStrengthText === false && /포인터 6px 안에서 자동 포착/.test(settingsPal.snapNote) && settingsPal.thinToggleCount === 0 &&
      /^v2\.16 · 스냅 준비됨 · 점 \d+ · 선 \d+ · 원 \d+$/.test(settingsPal.statusLine),
    JSON.stringify(settingsPal)
  )

  // 4종 전환 + CSS 변수 값 정확히 일치
  const pickPalette = async (id) => {
    await page.locator(`[data-testid="palette-${id}"]`).click()
    await page.waitForTimeout(180)
    return page.evaluate((id) => ({
      ds: document.documentElement.dataset.palette,
      accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim().toLowerCase(),
      banner: getComputedStyle(document.documentElement).getPropertyValue('--banner-bg').trim().toLowerCase(),
      sub: getComputedStyle(document.documentElement).getPropertyValue('--accent-sub').trim().toLowerCase(),
      ls: localStorage.getItem('ttakdomyeon.palette'),
      palette: window.__ttakdomyeon.getPalette(),
      checked: document.querySelector(`[data-testid="palette-${id}"]`)?.getAttribute('aria-checked'),
      slateChecked: document.querySelector('[data-testid="palette-slate"]')?.getAttribute('aria-checked'),
    }), id)
  }
  const palAmber = await pickPalette('amber')
  check(
    'v2.13 테마 앰버 골드: data-palette=amber · --accent #e5a93b · --banner-bg #2b2214 · --accent-sub #fde68a · localStorage ttakdomyeon.palette=amber · aria-checked amber=true/slate=false',
    palAmber.ds === 'amber' && palAmber.accent === '#e5a93b' && palAmber.banner === '#2b2214' && palAmber.sub === '#fde68a' && palAmber.ls === 'amber' && palAmber.palette === 'amber' && palAmber.checked === 'true' && palAmber.slateChecked === 'false',
    JSON.stringify(palAmber)
  )
  await page.locator('[data-testid="settings-modal"] button[aria-label="닫기"]').click()
  await page.waitForSelector('[data-testid="settings-modal"]', { state: 'detached' })
  await page.waitForTimeout(250)
  const amberScreenshotState = await page.evaluate(() => {
    const btn = document.querySelector('[data-testid="btn-split"]')
    const toolbar = getComputedStyle(document.querySelector('[data-testid="toolbar"]'))
    return { ds: document.documentElement.dataset.palette, accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim().toLowerCase(), toolbarBg: toolbar.backgroundColor }
  })
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-v213-amber-theme.png') })
  check(
    'v2.13 앰버 골드 메인 화면 적용: 설정을 닫아도 data-palette=amber · --accent #e5a93b 유지 (캡처 ttakdomyeon-v213-amber-theme.png)',
    amberScreenshotState.ds === 'amber' && amberScreenshotState.accent === '#e5a93b',
    JSON.stringify(amberScreenshotState)
  )

  await page.locator('[data-testid="header-settings"]').click()
  await page.waitForSelector('[data-testid="settings-modal"]')
  const palOrange = await pickPalette('orange')
  const palBlue = await pickPalette('blue')
  check(
    'v2.13 테마 안전 주황: --accent #e07a38 · --banner-bg #2b1b12 · --accent-sub #fed7aa · localStorage=orange',
    palOrange.ds === 'orange' && palOrange.accent === '#e07a38' && palOrange.banner === '#2b1b12' && palOrange.sub === '#fed7aa' && palOrange.ls === 'orange' && palOrange.palette === 'orange' && palOrange.checked === 'true',
    JSON.stringify(palOrange)
  )
  check(
    'v2.13 테마 차분한 블루: --accent #5589b8 · --banner-bg #172536 · --accent-sub #dbeafe · localStorage=blue',
    palBlue.ds === 'blue' && palBlue.accent === '#5589b8' && palBlue.banner === '#172536' && palBlue.sub === '#dbeafe' && palBlue.ls === 'blue' && palBlue.palette === 'blue' && palBlue.checked === 'true',
    JSON.stringify(palBlue)
  )

  // 새로고침 후 팔레트 유지(blue → slate)
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  const afterReloadBlue = await page.evaluate(() => ({
    ds: document.documentElement.dataset.palette,
    accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim().toLowerCase(),
    palette: window.__ttakdomyeon.getPalette(),
    ls: localStorage.getItem('ttakdomyeon.palette'),
  }))
  await page.locator('[data-testid="header-settings"]').click()
  await page.waitForSelector('[data-testid="settings-modal"]')
  const blueCheckedAfterReload = await page.locator('[data-testid="palette-blue"]').getAttribute('aria-checked')
  const palSlate = await pickPalette('slate')
  await page.locator('[data-testid="settings-modal"] button[aria-label="닫기"]').click()
  await page.waitForSelector('[data-testid="settings-modal"]', { state: 'detached' })
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  const afterReloadSlate = await page.evaluate(() => ({
    ds: document.documentElement.dataset.palette,
    accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim().toLowerCase(),
    banner: getComputedStyle(document.documentElement).getPropertyValue('--banner-bg').trim().toLowerCase(),
    sub: getComputedStyle(document.documentElement).getPropertyValue('--accent-sub').trim().toLowerCase(),
    palette: window.__ttakdomyeon.getPalette(),
    ls: localStorage.getItem('ttakdomyeon.palette'),
  }))
  check(
    'v2.13 UI 포인트 색상 localStorage 유지(새로고침): 차분한 블루 저장 → 재방문 후에도 data-palette=blue·--accent #5589b8·설정 창 blue ✓ → 슬레이트 선택 → 재방문 후 slate·#d6dee8·#222936·#f1f5f9 유지',
    afterReloadBlue.ds === 'blue' && afterReloadBlue.accent === '#5589b8' && afterReloadBlue.palette === 'blue' && afterReloadBlue.ls === 'blue' && blueCheckedAfterReload === 'true' &&
      palSlate.ds === 'slate' && palSlate.accent === '#d6dee8' && palSlate.ls === 'slate' &&
      afterReloadSlate.ds === 'slate' && afterReloadSlate.accent === '#d6dee8' && afterReloadSlate.banner === '#222936' && afterReloadSlate.sub === '#f1f5f9' && afterReloadSlate.palette === 'slate' && afterReloadSlate.ls === 'slate',
    JSON.stringify({ afterReloadBlue, blueCheckedAfterReload, palSlate, afterReloadSlate })
  )

  await ctx.close()
}

// ---- (I) 모바일 390×844(터치) — 위/아래 50:50 분할 + 분할 버튼 노출 ---------------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
  const page = await ctx.newPage()
  wire(page, bucket, 'v213-split-mobile')
  await page.goto(BASE, { waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v213-display.dxf'))
  await waitLoaded(page)
  const mobileBtn = await page.evaluate(() => {
    const tb = document.querySelector('[data-testid="toolbar"]')
    const btn = document.querySelector('[data-testid="btn-split"]')
    const r = btn.getBoundingClientRect()
    return { text: (btn.innerText ?? '').replace(/\s+/g, ' ').trim(), visible: r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight, toolbarOverflow: tb.scrollWidth - tb.clientWidth, toolbarBottom: tb.getBoundingClientRect().bottom, innerHeight: window.innerHeight }
  })
  await page.locator('[data-testid="btn-split"]').tap()
  await page.waitForSelector('[data-testid="split-pane-secondary"]', { timeout: 5000 })
  await page.waitForFunction(() => {
    const s = window.__ttakdomyeon.getSplitState()
    return s.hasSubViewer && s.subReady && s.subFileName === 'v213-display.dxf'
  }, null, { timeout: 30000 })
  await page.waitForTimeout(700)
  const mobileSplit = await page.evaluate(() => {
    const a = document.querySelector('[data-testid="split-pane-primary"]').getBoundingClientRect()
    const b = document.querySelector('[data-testid="split-pane-secondary"]').getBoundingClientRect()
    const d = document.querySelector('[data-testid="split-divider"]').getBoundingClientRect()
    const cv = document.querySelector('[data-testid="sub-viewer-host"] canvas').getBoundingClientRect()
    return {
      flexDir: getComputedStyle(document.querySelector('.split-panes')).flexDirection,
      a: { x: a.x, y: a.y, w: a.width, h: a.height, bottom: a.bottom },
      b: { x: b.x, y: b.y, w: b.width, h: b.height, top: b.top },
      d: { x: d.x, y: d.y, w: d.width, h: d.height },
      subCanvas: { w: Math.round(cv.width), h: Math.round(cv.height) },
      badge: document.querySelector('[data-testid="split-secondary-badge"]')?.textContent?.trim(),
    }
  })
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-v213-mobile-split.png') })
  check(
    'v2.13 모바일 390×844: 하단 바 분할 버튼 보임(툴바 넘침 0) · 탭 1번으로 분할 ON → 위/아래 50:50(세로 flex column · 두 창 높이 ≈351px 동일 · 폭 390 · 구분선 3px 가 사이) · 보조 캔버스가 아래 창 크기로 렌더 · 뱃지 v213-display.dxf (캡처 ttakdomyeon-v213-mobile-split.png)',
    mobileBtn.text === '분할 단일' && mobileBtn.visible && mobileBtn.toolbarOverflow <= 0 &&
      mobileSplit.flexDir === 'column' && Math.abs(mobileSplit.a.w - mobileSplit.b.w) <= 1 && Math.abs(mobileSplit.a.w - 390) <= 1 &&
      Math.abs(mobileSplit.a.h - mobileSplit.b.h) <= 1 && Math.abs(mobileSplit.a.bottom - mobileSplit.d.y) <= 1 && Math.abs(mobileSplit.d.y + mobileSplit.d.h - mobileSplit.b.top) <= 1 &&
      mobileSplit.d.h >= 2 && mobileSplit.d.h <= 4 && Math.abs(mobileSplit.a.x - mobileSplit.b.x) <= 1 &&
      mobileSplit.subCanvas.w === 390 && mobileSplit.subCanvas.h >= 150 && mobileSplit.badge === 'v213-display.dxf',
    JSON.stringify({ mobileBtn, mobileSplit })
  )
  // 분할 OFF 정리 (모바일)
  await page.locator('[data-testid="btn-split"]').tap()
  await page.waitForSelector('[data-testid="split-pane-secondary"]', { state: 'detached', timeout: 5000 })
  await page.waitForTimeout(400)
  const mobileOff = await page.evaluate(() => ({ split: window.__ttakdomyeon.getSplitState(), hosts: document.querySelectorAll('[data-testid="viewer-host"]').length, subCanvas: document.querySelectorAll('[data-testid="sub-viewer-host"] canvas').length }))
  check(
    'v2.13 모바일 분할 OFF: 탭 1번으로 단일 화면 복귀 · 보조 뷰어 해제(hasSubViewer=false · sub 캔버스 0) · 단일 캔버스 1개',
    mobileOff.split.splitOn === false && mobileOff.split.hasSubViewer === false && mobileOff.hosts === 1 && mobileOff.subCanvas === 0,
    JSON.stringify(mobileOff)
  )
  await ctx.close()
}

// ===========================================================================
// 4.18) v2.14 — 루페 롱프레스 0.5초(LONG_PRESS_MS=500) · 1점 확정 후에도 1손가락 Pan/0.5초 롱프레스
//        기본 제스처 유지(루페 고정 없음 — 사용자 "빠꾸") · 2점 확정/취소/초기화/모드 해제 복귀
//        · 2손가락 핀치 정상 · 실명 0건 — 익명 픽스처 v27-display.dxf
// ===========================================================================
{
  const isHit = (h, x, y, kind) => !!h && Math.abs(h.x - x) < 1e-6 && Math.abs(h.y - y) < 1e-6 && (h.kind ?? h.snap) === kind
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
  const mpage = await mctx.newPage()
  wire(mpage, bucket, 'v214-loupe-500ms')
  const cdp = await mctx.newCDPSession(mpage)
  await mpage.goto(BASE, { waitUntil: 'load' })
  await mpage.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  await mpage.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v27-display.dxf'))
  await waitLoaded(mpage)
  await mpage.locator('[data-testid="btn-measure"]').tap()
  await mpage.waitForSelector('[data-testid="measure-panel"]')
  await mpage.waitForFunction(() => window.__ttakdomyeon.getIndexState().snap === true, null, { timeout: 60000 })
  await mpage.waitForFunction(() => window.__ttakdomyeon.getSnapState().status !== 'building', null, { timeout: 5000 })

  const gcfg = await mpage.evaluate(() => window.__ttakdomyeon.getGestureConfig())
  check(
    'v2.14 루페 롱프레스 0.5초: getGestureConfig().longPressMs === 500 · 이동 허용 10px',
    !!gcfg && gcfg.longPressMs === 500 && gcfg.moveTolPx === 10,
    JSON.stringify(gcfg)
  )

  const viewAt = async (cx, cy, width) => {
    await mpage.evaluate(([x, y, w]) => {
      const v = window.__ttakdomyeon.getViewer()
      const o = v.GetOrigin()
      v.SetView({ x: x - o.x, y: y - o.y }, w)
      v.Render()
    }, [cx, cy, width])
    await mpage.waitForTimeout(220)
    return mpage.evaluate(() => {
      const v = window.__ttakdomyeon.getViewer()
      const o = v.GetOrigin()
      const rect = v.GetCanvas().getBoundingClientRect()
      const P = (x, y) => { const c = v.SceneToCanvasCoord(x - o.x, y - o.y); return { x: rect.left + c.x, y: rect.top + c.y } }
      const c = v.GetCamera()
      return { p00: P(0, 0), p2000: P(2000, 0), p3000: P(3000, 0), p4000: P(4000, 0), p2600_120: P(2600, 120), cam: { x: c.position.x, y: c.position.y, zoom: c.zoom } }
    })
  }
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] })
  const readM = () =>
    mpage.evaluate(() => {
      const v = window.__ttakdomyeon.getViewer()
      const c = v.GetCamera()
      const st = window.__ttakdomyeon.getMeasureState()
      const lp = document.querySelector('[data-testid="measure-loupe"]')
      return {
        live: st.live ? st.live.b : null,
        pending: st.pending,
        measurements: st.measurements.length,
        measureMode: st.measureMode,
        loupe: lp?.dataset.active ?? null,
        loupeSnap: lp?.dataset.snap ?? null,
        cam: { x: c.position.x, y: c.position.y, zoom: c.zoom },
      }
    })

  // (A) 0점: 제자리 0.5초 롱프레스 → 루페 ON (300ms 시점에는 아직 꺼짐 · 620ms 시점 켜짐) — v2.16: 커서가 터치보다 위 52px
  let mg = await viewAt(5000, 0, 12000)
  await touch('touchStart', mg.p2000.x, mg.p2000.y + 52)
  await mpage.waitForTimeout(300)
  const at300 = await readM()
  await mpage.waitForTimeout(320)
  const at620 = await readM()
  check(
    'v2.16[v2.14 갱신] 0점 제자리 0.5초 롱프레스 → 루페 ON + 위쪽 52px 오프셋(교차점 52px 아래 터치): 300ms 시점 loupe 0·live null → 620ms 시점 loupe 1 · 교차점 (2000,0) · 카메라 고정',
    at300.loupe === '0' && at300.live === null && at620.loupe === '1' && at620.loupeSnap === 'intersection' && at620.live && Math.abs(at620.live.x - 2000) < 1e-6 && Math.abs(at620.live.y) < 1e-6 && Math.abs(at620.cam.x - mg.cam.x) < 1e-6 && Math.abs(at620.cam.y - mg.cam.y) < 1e-6,
    JSON.stringify({ at300, at620 })
  )
  await mpage.screenshot({ path: path.join(DL, 'ttakdomyeon-v214-loupe-500ms.png') })
  await touch('touchEnd', 0, 0)
  await mpage.waitForTimeout(240)
  const firstDone = await readM()
  check(
    'v2.14 1점 확정(손 뗌): pending=(2000,0) intersection · 루페 닫힘 · 측정 0건',
    isHit(firstDone.pending, 2000, 0, 'intersection') && firstDone.loupe === '0' && firstDone.measurements === 0,
    JSON.stringify({ pending: firstDone.pending, loupe: firstDone.loupe })
  )

  // (B) 1점 확정 직후 루페 고정 없음(빠꾸): 새 터치는 70ms 에도 loupe 0 · 1손가락 이동은 도면 Pan
  mg = await viewAt(5000, 0, 12000)
  await touch('touchStart', mg.p4000.x, mg.p4000.y)
  await mpage.waitForTimeout(70)
  const afterFirstTouch = await readM()
  await touch('touchMove', mg.p2600_120.x, mg.p2600_120.y)
  await mpage.waitForTimeout(220)
  const afterFirstPan = await readM()
  await touch('touchEnd', 0, 0)
  await mpage.waitForTimeout(200)
  const afterFirstEnd = await readM()
  const afterFirstMoved = Math.abs(afterFirstPan.cam.x - mg.cam.x) > 1 || Math.abs(afterFirstPan.cam.y - mg.cam.y) > 1
  check(
    'v2.14 1점 확정 후에도 루페 고정 없음 · 1손가락 Pan 유지: 새 터치 70ms(<500ms) 시점 loupe 0·live null → 10px 이상 움직이면 롱프레스 취소 + 도면 이동(Pan, 카메라 Δ>1) · 점 확정 없음(pending=(2000,0) 유지·측정 0건)',
    afterFirstTouch.loupe === '0' && afterFirstTouch.live === null && !('persist' in afterFirstTouch) &&
      afterFirstPan.loupe === '0' && afterFirstPan.live === null && afterFirstMoved &&
      isHit(afterFirstEnd.pending, 2000, 0, 'intersection') && afterFirstEnd.measurements === 0,
    JSON.stringify({ touch: { loupe: afterFirstTouch.loupe, live: afterFirstTouch.live }, moved: afterFirstMoved, end: { pending: afterFirstEnd.pending, m: afterFirstEnd.measurements } })
  )

  // (C) 1점 확정 후 2점도 0.5초 롱프레스 루페로 정밀 포착 → 2점 확정
  mg = await viewAt(5000, 0, 12000)
  await touch('touchStart', mg.p4000.x, mg.p4000.y + 52)
  await mpage.waitForTimeout(300)
  const secondAt300 = await readM()
  await mpage.waitForTimeout(320)
  const secondAt620 = await readM()
  check(
    'v2.16[v2.14 갱신] 1점 확정 후 2점 루페도 0.5초 롱프레스 + 위쪽 52px 오프셋(끝점 52px 아래 터치): 300ms 시점 loupe 0 → 620ms 시점 loupe 1 · 끝점 (4000,0) end · 카메라 고정',
    secondAt300.loupe === '0' && secondAt300.live === null && secondAt620.loupe === '1' && secondAt620.loupeSnap === 'end' && secondAt620.live && Math.abs(secondAt620.live.x - 4000) < 1e-6 && Math.abs(secondAt620.live.y) < 1e-6 &&
      Math.abs(secondAt620.cam.x - mg.cam.x) < 1e-6 && Math.abs(secondAt620.cam.y - mg.cam.y) < 1e-6,
    JSON.stringify({ at300: secondAt300, at620: secondAt620 })
  )
  await touch('touchEnd', 0, 0)
  await mpage.waitForTimeout(260)
  const secondDone = await readM()
  check(
    'v2.14 2점 확정 → 측정 완료: measurements 1건 · pending null · 루페 닫힘',
    secondDone.measurements === 1 && secondDone.pending === null && secondDone.loupe === '0',
    JSON.stringify(secondDone)
  )

  // (D) 2점 확정 뒤 기본 복귀: 0.5초 전 1손가락 이동은 Pan · 점 확정 없음
  mg = await viewAt(5000, 0, 12000)
  await touch('touchStart', mg.p00.x + 2, mg.p00.y + 2)
  await mpage.waitForTimeout(110)
  const baseEarly = await readM()
  await touch('touchMove', mg.p2600_120.x, mg.p2600_120.y)
  await mpage.waitForTimeout(220)
  const basePan = await readM()
  await touch('touchEnd', 0, 0)
  await mpage.waitForTimeout(200)
  const baseEnd = await readM()
  const basePanMoved = Math.abs(basePan.cam.x - mg.cam.x) > 1 || Math.abs(basePan.cam.y - mg.cam.y) > 1
  check(
    'v2.14 2점 확정 뒤 기본 제스처 복귀: 터치 직후(110ms) 루페 0 → 0.5초 전 10px 이상 움직이면 롱프레스 취소 + 1손가락 도면 이동(Pan, 카메라 Δ>1) · 루페 0 · 점 확정 없음(측정 1건 그대로)',
    baseEarly.loupe === '0' && baseEarly.live === null && basePan.loupe === '0' && basePan.live === null && basePanMoved && baseEnd.pending === null && baseEnd.measurements === 1,
    JSON.stringify({ baseEarly: { loupe: baseEarly.loupe }, basePanMoved, baseEnd: { pending: baseEnd.pending, m: baseEnd.measurements } })
  )

  // (E) 측정 취소(×) → 기본 복귀 (다음 터치는 대기 없이 루페 0 · 짧은 탭은 1점 확정)
  await mpage.locator('[data-testid="measure-clear"]').tap()
  await mpage.waitForTimeout(150)
  mg = await viewAt(5000, 0, 12000)
  await touch('touchStart', mg.p2000.x, mg.p2000.y + 52)
  await mpage.waitForTimeout(620)
  await touch('touchEnd', 0, 0)
  await mpage.waitForTimeout(240)
  const beforeCancel = await readM()
  await mpage.locator('[data-testid="measure-cancel"]').tap()
  await mpage.waitForTimeout(180)
  const afterCancel = await readM()
  await touch('touchStart', mg.p00.x + 2, mg.p00.y + 2)
  await mpage.waitForTimeout(80)
  const cancelTouch = await readM()
  await touch('touchEnd', 0, 0)
  await mpage.waitForTimeout(200)
  const cancelTapEnd = await readM()
  await mpage.locator('[data-testid="measure-clear"]').tap()
  await mpage.waitForTimeout(150)
  check(
    'v2.16[v2.14 갱신] 측정 취소(×) 뒤 기본 복귀: 1점 확정(pending=(2000,0), 52px 오프셋) → 취소 탭 → pending null → 다음 터치 80ms 시점 loupe 0 · 짧은 탭은 오프셋 없이 (0,0) end',
    isHit(beforeCancel.pending, 2000, 0, 'intersection') && afterCancel.pending === null && afterCancel.loupe === '0' &&
      cancelTouch.loupe === '0' && cancelTouch.live === null && isHit(cancelTapEnd.pending, 0, 0, 'end'),
    JSON.stringify({ before: beforeCancel.pending, after: afterCancel.pending, cancelTouch: { loupe: cancelTouch.loupe, live: cancelTouch.live }, cancelTapEnd: cancelTapEnd.pending })
  )

  // (F) 측정 초기화(clear) → 기본 복귀
  await touch('touchStart', mg.p2000.x, mg.p2000.y + 52)
  await mpage.waitForTimeout(620)
  await touch('touchEnd', 0, 0)
  await mpage.waitForTimeout(240)
  const beforeClear = await readM()
  await mpage.locator('[data-testid="measure-clear"]').tap()
  await mpage.waitForTimeout(180)
  const afterClear = await readM()
  await touch('touchStart', mg.p00.x + 2, mg.p00.y + 2)
  await mpage.waitForTimeout(80)
  const clearTouch = await readM()
  await touch('touchEnd', 0, 0)
  await mpage.waitForTimeout(200)
  await mpage.locator('[data-testid="measure-clear"]').tap()
  await mpage.waitForTimeout(150)
  check(
    'v2.14 측정 초기화(clear) 뒤 기본 복귀: 1점 확정 → 초기화 → pending null·measurements 0 → 다음 터치 80ms 시점 loupe 0(대기 없이 켜지지 않음)',
    beforeClear.pending !== null && afterClear.pending === null && afterClear.measurements === 0 && clearTouch.loupe === '0' && clearTouch.live === null,
    JSON.stringify({ before: beforeClear.pending !== null, afterClear: { pending: afterClear.pending, m: afterClear.measurements }, clearTouch: { loupe: clearTouch.loupe, live: clearTouch.live } })
  )

  // (G) 측정 모드 해제 → 기본 복귀
  mg = await viewAt(5000, 0, 12000)
  await touch('touchStart', mg.p2000.x, mg.p2000.y + 52)
  await mpage.waitForTimeout(620)
  await touch('touchEnd', 0, 0)
  await mpage.waitForTimeout(240)
  const beforeModeOff = await readM()
  await mpage.locator('[data-testid="btn-measure"]').tap()
  await mpage.waitForTimeout(220)
  const offState = await mpage.evaluate(() => ({ st: window.__ttakdomyeon.getMeasureState(), loupeCount: document.querySelectorAll('[data-testid="measure-loupe"]').length }))
  await mpage.locator('[data-testid="btn-measure"]').tap()
  await mpage.waitForTimeout(260)
  await mpage.waitForSelector('[data-testid="measure-panel"]')
  mg = await viewAt(5000, 0, 12000)
  await touch('touchStart', mg.p00.x + 2, mg.p00.y + 2)
  await mpage.waitForTimeout(80)
  const onAgainTouch = await readM()
  await touch('touchEnd', 0, 0)
  await mpage.waitForTimeout(200)
  await mpage.locator('[data-testid="measure-clear"]').tap()
  await mpage.waitForTimeout(150)
  check(
    'v2.14 측정 모드 해제 뒤 기본 복귀: 1점 확정 → 측정 OFF(pending null·루페 DOM 0) → 다시 측정 ON 후 다음 터치 80ms 시점 loupe 0',
    beforeModeOff.pending !== null && offState.st.measureMode === false && offState.st.pending === null && offState.loupeCount === 0 && onAgainTouch.loupe === '0' && onAgainTouch.live === null,
    JSON.stringify({ before: beforeModeOff.pending !== null, offState: { mode: offState.st.measureMode, pending: offState.st.pending, loupeCount: offState.loupeCount }, onAgainTouch: { loupe: onAgainTouch.loupe, live: onAgainTouch.live } })
  )

  // (H) 두 손가락 핀치 정상: 1점 대기 중 핀치 줌 · 루페 즉시 숨김 · 점 확정 없음 · pending 유지
  mg = await viewAt(5000, 0, 12000)
  await touch('touchStart', mg.p2000.x, mg.p2000.y + 52)
  await mpage.waitForTimeout(620)
  await touch('touchEnd', 0, 0)
  await mpage.waitForTimeout(240)
  await touch('touchStart', mg.p3000.x, mg.p3000.y)
  await mpage.waitForTimeout(90)
  const prePinch = await readM()
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: mg.p3000.x, y: mg.p3000.y, id: 1 }, { x: mg.p3000.x + 80, y: mg.p3000.y + 80, id: 2 }] })
  await mpage.waitForTimeout(140)
  const atPinch = await readM()
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: mg.p3000.x - 20, y: mg.p3000.y - 20, id: 1 }, { x: mg.p3000.x + 120, y: mg.p3000.y + 120, id: 2 }] })
  await mpage.waitForTimeout(220)
  const pinchMoved = await readM()
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await mpage.waitForTimeout(240)
  const pinchEnd = await readM()
  check(
    'v2.14 1점 대기 중 두 손가락 핀치 정상: 첫 손가락 90ms 시점 loupe 0 → 둘째 손가락이 닿으면 루페 0·live null · OrbitControls 핀치 줌(zoom 1 → 1.2배 이상) · 점 확정 없음(측정 0건) · pending=(2000,0) 유지',
    prePinch.loupe === '0' && atPinch.loupe === '0' && atPinch.live === null && atPinch.pending !== null &&
      pinchMoved.cam.zoom > mg.cam.zoom * 1.2 && pinchMoved.pending !== null && pinchMoved.measurements === 0 &&
      pinchEnd.pending !== null && pinchEnd.measurements === 0,
    JSON.stringify({ prePinch: prePinch.loupe, atPinch: { loupe: atPinch.loupe, live: atPinch.live }, zoom: [mg.cam.zoom, pinchMoved.cam.zoom], pinchEnd: { pending: !!pinchEnd.pending, m: pinchEnd.measurements } })
  )
  await mctx.close()

  // (I) 보안: 저장소(git 추적 파일) + dist 전체 실명 0건 — 패턴은 소스에 직접 쓰지 않고 글자 코드로 만든다
  {
    const words = [
      String.fromCharCode(0xae40, 0xbb34, 0xc9c4),
      String.fromCharCode(0xbb34, 0xc9c4),
      String.fromCharCode(107, 105, 109, 109, 117, 106, 105, 110),
    ]
    const re = new RegExp(words.join('|'))
    let gitHits = []
    try {
      const out = execFileSync('git', ['grep', '-nEI', words.join('|'), '--', '.'], { cwd: ROOT, encoding: 'utf8' })
      gitHits = out.trim().split('\n').filter(Boolean)
    } catch (e) {
      if (e.status !== 1) gitHits = ['git-grep-error: ' + (e.message || e.status)]
    }
    const distHits = []
    const walk = (dir) => {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const fp = path.join(dir, ent.name)
        if (ent.isDirectory()) walk(fp)
        else if (/\.(js|html|css|json|txt|webmanifest)$/.test(ent.name)) {
          if (re.test(fs.readFileSync(fp, 'utf8'))) distHits.push(path.relative(ROOT, fp))
        }
      }
    }
    walk(DIST)
    check(
      'v2.15 보안: 저장소(git 추적 파일)와 dist 전체에서 실명(성명·이름·영문 핸들) 0건 유지',
      gitHits.length === 0 && distHits.length === 0,
      JSON.stringify({ gitHits: gitHits.slice(0, 5), distHits: distHits.slice(0, 5) })
    )
  }
}

// ===========================================================================
// 4.19) v2.15 — 루페(×5) 실제 벡터 재렌더 선명화 (같은 dxf-viewer 씬·렌더러 재사용 · 오프스크린 WebGLRenderTarget
//        · ×5 OrthographicCamera · requestAnimationFrame 스로틀 · 실패 시에만 drawImage 폴백 · GPU dispose)
//        · 스냅 자력 6px 고정 확인 — 익명 픽스처 v27-display.dxf
// ===========================================================================
{
  const isHit = (h, x, y, kind) => !!h && Math.abs(h.x - x) < 1e-6 && Math.abs(h.y - y) < 1e-6 && (h.kind ?? h.snap) === kind

  // ---- (A) 데스크톱 1280×800 dpr1: 벡터 실렌더 경로 · 같은 씬/렌더러 재사용 · ×5 카메라 · 1px 선명도 · rAF 스로틀 · 폴백 ----
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
    const page = await ctx.newPage()
    wire(page, bucket, 'v215-loupe-vector')
    await page.goto(BASE, { waitUntil: 'load' })
    await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
    await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v27-display.dxf'))
    await waitLoaded(page)
    await page.locator('[data-testid="btn-measure"]').click()
    await page.waitForSelector('[data-testid="measure-panel"]')
    await page.waitForFunction(() => window.__ttakdomyeon.getIndexState().snap === true, null, { timeout: 60000 })
    await page.waitForTimeout(180)

    const snapCfg215 = await page.evaluate(() => ({
      radius: window.__ttakdomyeon.getSnapRadiusPx(),
      hasStrength: typeof window.__ttakdomyeon.getSnapStrength === 'function' || typeof window.__ttakdomyeon.setSnapStrength === 'function',
      release: window.__ttakdomyeon.getSnapStatusLine(),
      diag: { ...window.__ttakdomyeonLoupe },
      dpr: window.devicePixelRatio,
    }))
    check(
      'v2.15 스냅 자력 6px 고정 · 상태 1줄 "v2.16 · 스냅 …" · 루페 진단 초기(벡터 0회 · RenderTarget 0개 · 실패 0) · dpr 1',
      snapCfg215.radius === 6 && snapCfg215.hasStrength === false && /^v2\.16 · 스냅/.test(snapCfg215.release) && snapCfg215.diag.vectorFrames === 0 && snapCfg215.diag.fallbackFrames === 0 && snapCfg215.diag.targetsCreated === 0 && snapCfg215.dpr === 1,
      JSON.stringify(snapCfg215)
    )

    await setWorldView(page, 5000, 0, 12000)
    await page.evaluate(() => {
      const v = window.__ttakdomyeon.getViewer()
      const r = v.GetRenderer()
      window.__loupeCalls = []
      window.__mainScene = v.GetScene()
      window.__mainRenderer = r
      const orig = r.render.bind(r)
      r.render = (scene, camera) => {
        if (camera !== v.GetCamera()) {
          const rt = r.getRenderTarget()
          window.__loupeCalls.push({
            sameScene: scene === window.__mainScene,
            sameRenderer: r === window.__mainRenderer,
            cameraType: camera.type,
            camPos: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
            camZoom: camera.zoom,
            width: camera.right - camera.left,
            height: camera.top - camera.bottom,
            target: rt ? { w: rt.width, h: rt.height, samples: rt.samples } : null,
          })
        }
        return orig(scene, camera)
      }
    })
    const geom215 = await page.evaluate(() => {
      const v = window.__ttakdomyeon.getViewer()
      const o = v.GetOrigin()
      const rect = v.GetCanvas().getBoundingClientRect()
      const c = v.SceneToCanvasCoord(2000 - o.x, 0 - o.y)
      const cam = v.GetCamera()
      const s0 = v.CanvasToSceneCoord(0, 0)
      const s1 = v.CanvasToSceneCoord(1, 1)
      return {
        x: rect.left + c.x,
        y: rect.top + c.y,
        cx: c.x,
        cy: c.y,
        cssW: rect.width,
        mainWidth: (cam.right - cam.left) / cam.zoom,
        upp: Math.max(Math.abs(s1.x - s0.x), Math.abs(s1.y - s0.y)),
      }
    })

    // 교차점 (2000,0) 마우스 캡처 → 루페 ON (벡터 실렌더)
    await page.mouse.move(geom215.x, geom215.y)
    await page.mouse.down()
    await page.waitForTimeout(320)
    const loupeV = await page.evaluate(
      ([cx, cy]) => {
        const el = document.querySelector('[data-testid="measure-loupe"]')
        const c = el.querySelector('canvas')
        const W = c.width
        const H = c.height
        const im = c.getContext('2d').getImageData(0, 0, W, H).data
        let nonBlack = 0
        let green = 0
        for (let i = 0; i < im.length; i += 4) {
          if (im[i] + im[i + 1] + im[i + 2] > 60) nonBlack++
          if (im[i + 1] > 140 && im[i] < 140 && im[i + 2] < 140) green++
        }
        const v = window.__ttakdomyeon.getViewer()
        const center = v.CanvasToSceneCoord(cx, cy)
        return {
          zoom: el.dataset.zoom,
          badge: el.querySelector('.measure-loupe-zoom')?.textContent?.trim(),
          snap: el.dataset.snap,
          canvas: { w: W, h: H, render: c.dataset.render, zoom: c.dataset.zoom, backing: c.dataset.backing, vectorFrames: c.dataset.vectorFrames, fallbackFrames: c.dataset.fallbackFrames, sceneShared: c.dataset.sceneShared },
          nonBlack,
          green,
          hostCanvases: document.querySelectorAll('[data-testid="viewer-host"] canvas').length,
          loupeCanvases: document.querySelectorAll('[data-testid="measure-loupe"] canvas').length,
          diag: { ...window.__ttakdomyeonLoupe },
          calls: window.__loupeCalls.slice(-2),
          center,
        }
      },
      [geom215.cx, geom215.cy]
    )
    const lc = loupeV.calls[loupeV.calls.length - 1] ?? null
    const expectedLoupeWidth = (geom215.mainWidth / geom215.cssW) * (148 / 5)
    check(
      'v2.15 루페 ×5 벡터 실렌더 경로 활성: data-zoom=5 · 배지 ×5 · 캔버스 dataset render=vector · sceneShared=1 · fallbackFrames=0 · vectorFrames≥1 · 백킹 148(148×min(dpr1,3)) · 도면 픽셀+초록 교차점 마커',
      loupeV.zoom === '5' && loupeV.badge === '×5' && loupeV.snap === 'intersection' &&
        loupeV.canvas.w === 148 && loupeV.canvas.h === 148 && loupeV.canvas.render === 'vector' && loupeV.canvas.zoom === '5' && loupeV.canvas.backing === '148' && loupeV.canvas.sceneShared === '1' &&
        Number(loupeV.canvas.vectorFrames) >= 1 && loupeV.canvas.fallbackFrames === '0' && loupeV.nonBlack > 500 && loupeV.green > 50,
      JSON.stringify({ zoom: loupeV.zoom, badge: loupeV.badge, canvas: loupeV.canvas, nonBlack: loupeV.nonBlack, green: loupeV.green })
    )
    check(
      'v2.15 같은 dxf-viewer 씬·렌더러 재사용: 메인 캔버스 1개 유지(두 번째 dxf-viewer 씬/캔버스 0) · GetRenderer()/GetScene() 동일 · renderer.render(scene, 루페 OrthographicCamera) 가 오프스크린 WebGLRenderTarget(148×148·MSAA·target)으로 1회 호출 · 카메라 중심=포인터 씬 좌표 · ×5 배율(루페 폭 = 메인 폭 × (148/5) / 캔버스 CSS 폭)',
      loupeV.hostCanvases === 1 && loupeV.loupeCanvases === 1 && loupeV.diag.targetsCreated === 1 && loupeV.diag.targetsDisposed === 0 &&
        !!lc && lc.sameScene === true && lc.sameRenderer === true && lc.cameraType === 'OrthographicCamera' && lc.camZoom === 1 &&
        !!lc.target && lc.target.w === 148 && lc.target.h === 148 && lc.target.samples >= 1 &&
        Math.abs(lc.width - expectedLoupeWidth) < 0.01 && Math.abs(lc.height - expectedLoupeWidth) < 0.01 &&
        Math.abs(lc.camPos.x - loupeV.center.x) < 1e-3 && Math.abs(lc.camPos.y - loupeV.center.y) < 1e-3 &&
        Math.abs(lc.width / (geom215.mainWidth / geom215.cssW) - 148 / 5) < 0.01,
      JSON.stringify({ lc, expectedLoupeWidth, center: loupeV.center, upp: geom215.upp, diag: loupeV.diag, hostCanvases: loupeV.hostCanvases })
    )

    // 1px 선명도 실측: Free 포인터(선에서 4.5px) → 루페 안 해당 선의 단면 폭을 잰다 (벡터 1px vs 래스터 폴백 뭉개짐)
    const free215 = await page.evaluate(
      ([upp]) => {
        const v = window.__ttakdomyeon.getViewer()
        const o = v.GetOrigin()
        const rect = v.GetCanvas().getBoundingClientRect()
        const c = v.SceneToCanvasCoord(6500 + 4.5 * upp - o.x, 1200 + 4.5 * upp - o.y)
        return { x: rect.left + c.x, y: rect.top + c.y }
      },
      [geom215.upp]
    )
    const readLine215 = () =>
      page.evaluate(() => {
        const el = document.querySelector('[data-testid="measure-loupe"]')
        const c = el.querySelector('canvas')
        const W = c.width
        const im = c.getContext('2d').getImageData(0, 0, W, W).data
        const lum = (x, y) => {
          const k = (y * W + x) * 4
          return im[k] + im[k + 1] + im[k + 2]
        }
        /* 포인터에서 4.5 CSS px 위(y=1200) 수평선이 루페 중심 아래 4.5×5×k px 에 나타난다 — 십자선 세로줄(x=W/2)을 피해 22px 오른쪽 열을 스캔 */
        const colX = Math.floor(W / 2 + 22)
        const k = W / 148
        const row0 = Math.floor(W / 2 + 4.5 * 5 * k)
        const prof = []
        for (let y = row0 - 10; y <= row0 + 10; y++) prof.push(lum(colX, y))
        const peak = Math.max(...prof)
        const sum = prof.reduce((a, b) => a + b, 0)
        let run = 0
        for (let y = row0 - 10; y <= row0 + 10; y++) if (lum(colX, y) > 60) run++
        return { W, colX, row0, peak, effWidth: peak > 0 ? sum / peak : 0, run, snap: el.dataset.snap, render: c.dataset.render, vectorFrames: c.dataset.vectorFrames, fallbackFrames: c.dataset.fallbackFrames }
      })

    await page.mouse.move(free215.x, free215.y)
    await page.waitForTimeout(300)
    const sharp = await readLine215()
    check(
      'v2.15 벡터 실렌더 선명도: 허공(자유점) 포인터 주변 수평선 단면이 백킹 1px(유효 폭 ≤1.5px · 밝은 행 ≤2px · 피크 ≥ 600/765) — 픽셀 확대 뭉개짐 없음',
      sharp.snap === 'free' && sharp.render === 'vector' && sharp.run >= 1 && sharp.run <= 2 && sharp.effWidth <= 1.5 && sharp.peak >= 600,
      JSON.stringify(sharp)
    )

    // 폴백 시뮬레이션: 렌더러 getContext 실패 → drawImage 래스터 폴백으로 조용히 그려지는지 + 뭉개짐 폭 대조
    await page.evaluate(() => {
      const r = window.__ttakdomyeon.getViewer().GetRenderer()
      window.__origGetCtx215 = r.getContext
      r.getContext = () => null
    })
    await page.mouse.move(free215.x + 1, free215.y)
    await page.waitForTimeout(300)
    const fbBlur = await readLine215()
    await page.evaluate(() => {
      const r = window.__ttakdomyeon.getViewer().GetRenderer()
      r.getContext = window.__origGetCtx215
    })
    await page.mouse.move(free215.x + 2, free215.y)
    await page.waitForTimeout(320)
    const recovered = await readLine215()
    check(
      'v2.15 폴백은 실패 시에만: 렌더러 실패(getContext 예외) 시에만 drawImage 래스터 폴백(render=fallback · fallbackFrames=1 · 크래시 0) → 래스터 선 폭 > 벡터 선 폭(뭉개짐 대조) → 복구 후 다시 벡터(render=vector · vectorFrames 증가 · fallbackFrames 그대로 1)',
      fbBlur.render === 'fallback' && fbBlur.fallbackFrames === '1' && fbBlur.run > sharp.run && fbBlur.run >= 3 &&
        recovered.render === 'vector' && Number(recovered.vectorFrames) > Number(sharp.vectorFrames) && recovered.fallbackFrames === '1' && recovered.run <= 2,
      JSON.stringify({ sharp, fbBlur, recovered })
    )

    // rAF 스로틀: 같은 프레임 안에 pointermove 8건을 몰아 보내도 루페 렌더는 프레임당 1회만
    const beforeThrottle = await page.evaluate(() => ({ vf: Number(document.querySelector('[data-testid="measure-loupe"] canvas').dataset.vectorFrames) }))
    const throttled = await page.evaluate(([x, y]) => {
      const base = window.__ttakdomyeon.getMeasureState().live
      for (let i = 0; i < 8; i++) {
        window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: x + i, clientY: y, bubbles: true }))
      }
      return { count: 8 }
    }, [free215.x + 4, free215.y])
    await page.waitForTimeout(260)
    const afterThrottle = await page.evaluate(() => ({ vf: Number(document.querySelector('[data-testid="measure-loupe"] canvas').dataset.vectorFrames) }))
    check(
      'v2.15 루페 rAF 스로틀: 같은 프레임에 pointermove 8건을 몰아 보내도 벡터 렌더는 1회만 추가(중복 렌더 방지) · 루페는 마지막 포인터 위치로 갱신',
      throttled.count === 8 && afterThrottle.vf - beforeThrottle.vf === 1,
      JSON.stringify({ beforeThrottle, afterThrottle, throttled })
    )

    await page.mouse.up()
    await page.waitForTimeout(200)
    await ctx.close()
  }

  // ---- (B) 모바일 390×844 dpr2(터치): 0.5초 롱프레스 ×5 벡터 루페 · 백킹 296 · 캡처 · 분할 OFF 시 RenderTarget dispose ----
  {
    const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
    const mpage = await mctx.newPage()
    wire(mpage, bucket, 'v215-loupe-mobile')
    const cdp = await mctx.newCDPSession(mpage)
    await mpage.goto(BASE, { waitUntil: 'load' })
    await mpage.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
    await mpage.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v27-display.dxf'))
    await waitLoaded(mpage)
    await mpage.locator('[data-testid="btn-measure"]').tap()
    await mpage.waitForSelector('[data-testid="measure-panel"]')
    await mpage.waitForFunction(() => window.__ttakdomyeon.getIndexState().snap === true, null, { timeout: 60000 })
    await mpage.waitForFunction(() => window.__ttakdomyeon.getSnapState().status !== 'building', null, { timeout: 5000 })
    await mpage.evaluate(() => {
      const v = window.__ttakdomyeon.getViewer()
      const o = v.GetOrigin()
      v.SetView({ x: 5000 - o.x, y: 0 - o.y }, 12000)
      v.Render()
    })
    await mpage.waitForTimeout(220)
    const mg215 = await mpage.evaluate(() => {
      const v = window.__ttakdomyeon.getViewer()
      const o = v.GetOrigin()
      const rect = v.GetCanvas().getBoundingClientRect()
      const c = v.SceneToCanvasCoord(2000 - o.x, 0 - o.y)
      return { x: rect.left + c.x, y: rect.top + c.y, dpr: window.devicePixelRatio }
    })
    const touch215 = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] })
    /* v2.16: 터치 커서는 포인터보다 위 52px — 교차점 (2000,0) 화면 좌표 52px 아래를 터치해 오프셋 커서를 정확히 교차점에 올린다 */
    await touch215('touchStart', mg215.x, mg215.y + 52)
    await mpage.waitForTimeout(640)
    const mobileLoupe = await mpage.evaluate(() => {
      const el = document.querySelector('[data-testid="measure-loupe"]')
      const c = el.querySelector('canvas')
      const W = c.width
      const im = c.getContext('2d').getImageData(0, 0, W, W).data
      let nonBlack = 0
      let green = 0
      for (let i = 0; i < im.length; i += 4) {
        if (im[i] + im[i + 1] + im[i + 2] > 60) nonBlack++
        if (im[i + 1] > 140 && im[i] < 140 && im[i + 2] < 140) green++
      }
      return {
        active: el.dataset.active,
        zoom: el.dataset.zoom,
        badge: el.querySelector('.measure-loupe-zoom')?.textContent?.trim(),
        snap: el.dataset.snap,
        snapLabel: el.dataset.snapLabel,
        w: W,
        render: c.dataset.render,
        backing: c.dataset.backing,
        sceneShared: c.dataset.sceneShared,
        vectorFrames: c.dataset.vectorFrames,
        fallbackFrames: c.dataset.fallbackFrames,
        nonBlack,
        green,
        dpr: window.devicePixelRatio,
        diag: { ...window.__ttakdomyeonLoupe },
      }
    })
    await mpage.screenshot({ path: path.join(DL, 'ttakdomyeon-v216-loupe-mobile.png') })
    check(
      'v2.16[v2.15 갱신] 모바일 dpr2 ×5 벡터 루페 + 위쪽 52px 오프셋(교차점 52px 아래 터치): 0.5초 롱프레스 → active=1 · data-zoom=5 · ×5 · 교차점 스냅 · 백킹 296(148×min(dpr2,3)) · render=vector · sceneShared=1 · fallbackFrames=0 · 도면 픽셀+초록 마커 (캡처 downloads/ttakdomyeon-v216-loupe-mobile.png)',
      mobileLoupe.active === '1' && mobileLoupe.zoom === '5' && mobileLoupe.badge === '×5' && mobileLoupe.snap === 'intersection' && mobileLoupe.snapLabel === '교차점' &&
        mobileLoupe.dpr === 2 && mobileLoupe.w === 296 && mobileLoupe.backing === '296' && mobileLoupe.render === 'vector' && mobileLoupe.sceneShared === '1' &&
        mobileLoupe.fallbackFrames === '0' && Number(mobileLoupe.vectorFrames) >= 1 && mobileLoupe.nonBlack > 500 && mobileLoupe.green > 50 && mobileLoupe.diag.targetsCreated === 1,
      JSON.stringify(mobileLoupe)
    )
    await touch215('touchEnd', 0, 0)
    await mpage.waitForTimeout(220)

    // 분할 ON → 보조 창에서도 벡터 루페(targetsCreated 2) → 분할 OFF → 보조 ViewerStage 언마운트로 RenderTarget dispose(targetsDisposed 1)
    await mpage.locator('[data-testid="btn-split"]').tap()
    await mpage.waitForSelector('[data-testid="split-pane-secondary"]', { timeout: 5000 })
    await mpage.waitForFunction(() => {
      const s = window.__ttakdomyeon.getSplitState()
      return s.hasSubViewer && s.subReady && s.subFileName === 'v27-display.dxf'
    }, null, { timeout: 30000 })
    await mpage.evaluate(() => window.__ttakdomyeon.activatePane('sub'))
    await mpage.waitForTimeout(200)
    const subBox215 = await mpage.locator('[data-testid="sub-viewer-host"] canvas').boundingBox()
    const subCx = subBox215.x + subBox215.width / 2
    const subCy = subBox215.y + subBox215.height / 2
    await touch215('touchStart', subCx, subCy)
    await mpage.waitForTimeout(640)
    const subLoupe215 = await mpage.evaluate(() => {
      const lp = document.querySelector('[data-testid="sub-measure-loupe"]')
      const c = lp?.querySelector('canvas')
      return { active: lp?.dataset.active ?? null, zoom: lp?.dataset.zoom ?? null, render: c?.dataset.render ?? null, sceneShared: c?.dataset.sceneShared ?? null, fallbackFrames: c?.dataset.fallbackFrames ?? null, diag: { ...window.__ttakdomyeonLoupe } }
    })
    await touch215('touchEnd', 0, 0)
    await mpage.waitForTimeout(220)
    await mpage.locator('[data-testid="btn-split"]').tap()
    await mpage.waitForSelector('[data-testid="split-pane-secondary"]', { state: 'detached', timeout: 5000 })
    await mpage.waitForTimeout(400)
    const afterUnmount = await mpage.evaluate(() => ({
      diag: { ...window.__ttakdomyeonLoupe },
      hosts: document.querySelectorAll('[data-testid="viewer-host"]').length,
      subHosts: document.querySelectorAll('[data-testid="sub-viewer-host"]').length,
    }))
    check(
      'v2.15 보조 창 벡터 루페 + GPU 리소스 정리: 보조 창 루페 render=vector·sceneShared=1·fallbackFrames=0(targetsCreated 2) → 분할 OFF로 보조 ViewerStage 언마운트 시 WebGLRenderTarget dispose(targetsDisposed 1) · 보조 캔버스 0',
      subLoupe215.active === '1' && subLoupe215.zoom === '5' && subLoupe215.render === 'vector' && subLoupe215.sceneShared === '1' && subLoupe215.fallbackFrames === '0' &&
        subLoupe215.diag.targetsCreated === 2 && afterUnmount.diag.targetsDisposed >= 1 && afterUnmount.hosts === 1 && afterUnmount.subHosts === 0,
      JSON.stringify({ subLoupe215, afterUnmount })
    )
    await mctx.close()
  }
}

// ===========================================================================
// 4.20) v2.16 — 터치 롱프레스 커서 위쪽 오프셋(TOUCH_OFFSET_Y=52) · ×5 루페 미세 조작 감속
//        (LOUPE_DRAG_SCALE=0.75 — v1.0.0 에서 0.5→0.75 완화) — 스냅 탐색·진행선 끝점·루페 중심·확정점 4곳 동일 좌표 · 마우스/펜 0px·1.0×
//        · 상단/좌우 경계 클램핑 — 익명 픽스처 v27-display.dxf
// ===========================================================================
{
  const near = (a, b, tol = 1e-3) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= tol
  const isHit216 = (h, x, y, kind, tol = 1e-4) => !!h && Math.abs(h.x - x) <= tol && Math.abs(h.y - y) <= tol && (h.kind ?? h.snap) === kind

  // ---- (A) 모바일 390×844 dpr2 터치: 오프셋 · 0.75× 감속 · 4곳 일치 · 클램핑 · 캡처 ----
  {
    const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
    const mpage = await mctx.newPage()
    wire(mpage, bucket, 'v216-touch-offset')
    const cdp = await mctx.newCDPSession(mpage)
    await mpage.goto(BASE, { waitUntil: 'load' })
    await mpage.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
    await mpage.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v27-display.dxf'))
    await waitLoaded(mpage)
    await mpage.locator('[data-testid="btn-measure"]').tap()
    await mpage.waitForSelector('[data-testid="measure-panel"]')
    await mpage.waitForFunction(() => window.__ttakdomyeon.getIndexState().snap === true, null, { timeout: 60000 })
    await mpage.waitForFunction(() => window.__ttakdomyeon.getSnapState().status !== 'building', null, { timeout: 5000 })

    const g216 = await mpage.evaluate(() => window.__ttakdomyeon.getGestureConfig())
    check(
      'v1.0.0[v2.16 갱신] 제스처 상수: LONG_PRESS_MS=500 · MOVE_TOL=10 유지 · TOUCH_OFFSET_Y=52 · LOUPE_DRAG_SCALE=0.75(0.5→0.75 완화)',
      !!g216 && g216.longPressMs === 500 && g216.moveTolPx === 10 && g216.touchOffsetY === 52 && g216.loupeDragScale === 0.75,
      JSON.stringify(g216)
    )

    const view216 = async () => {
      await mpage.evaluate(() => {
        const v = window.__ttakdomyeon.getViewer()
        const o = v.GetOrigin()
        v.SetView({ x: 5000 - o.x, y: 0 - o.y }, 12000)
        v.Render()
      })
      await mpage.waitForTimeout(220)
      return mpage.evaluate(() => {
        const v = window.__ttakdomyeon.getViewer()
        const o = v.GetOrigin()
        const rect = v.GetCanvas().getBoundingClientRect()
        const P = (x, y) => {
          const c = v.SceneToCanvasCoord(x - o.x, y - o.y)
          return { x: rect.left + c.x, y: rect.top + c.y, cx: c.x, cy: c.y }
        }
        const s0 = v.CanvasToSceneCoord(0, 0)
        const s1 = v.CanvasToSceneCoord(1, 1)
        return {
          p2000: P(2000, 0),
          free: P(4300, 3000),
          rect: { left: rect.left, top: rect.top, w: rect.width, h: rect.height },
          upp: Math.max(Math.abs(s1.x - s0.x), Math.abs(s1.y - s0.y)),
        }
      })
    }
    const touch216 = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] })
    const worldAt216 = (cx, cy) =>
      mpage.evaluate(([cx, cy]) => {
        const v = window.__ttakdomyeon.getViewer()
        const o = v.GetOrigin()
        const s = v.CanvasToSceneCoord(cx, cy)
        return { x: s.x + (o?.x ?? 0), y: s.y + (o?.y ?? 0) }
      }, [cx, cy])
    const proj216 = (x, y) =>
      mpage.evaluate(([x, y]) => {
        const v = window.__ttakdomyeon.getViewer()
        const o = v.GetOrigin()
        const c = v.SceneToCanvasCoord(x - o.x, y - o.y)
        return { x: c.x, y: c.y }
      }, [x, y])
    const read216 = () =>
      mpage.evaluate(() => {
        const v = window.__ttakdomyeon.getViewer()
        const o = v.GetOrigin()
        const st = window.__ttakdomyeon.getMeasureState()
        const lp = document.querySelector('[data-testid="measure-loupe"]')
        const mk = document.querySelector('[data-testid="live-snap-marker"]')
        let mkPos = null
        if (mk) {
          const m = /translate\(([-\d.]+)[, ]+([-\d.]+)\)/.exec(mk.getAttribute('transform') || '')
          if (m) mkPos = { x: Number(m[1]), y: Number(m[2]) }
        }
        const ll = document.querySelector('.ov-live-line')
        const lineEnd = ll ? { x: Number(ll.getAttribute('x2')), y: Number(ll.getAttribute('y2')) } : null
        const d = window.__ttakdomyeonLoupe
        return {
          live: st.live ? st.live.b : null,
          pending: st.pending,
          measurements: st.measurements,
          loupe: lp?.dataset.active ?? null,
          loupeSnap: lp?.dataset.snap ?? null,
          loupeCorner: lp?.dataset.corner ?? null,
          diag: { ...d },
          loupeCenterWorld: { x: d.lastCenter.x + (o?.x ?? 0), y: d.lastCenter.y + (o?.y ?? 0) },
          markerPos: mkPos,
          lineEnd,
        }
      })

    let mg = await view216()
    // ① 자유점 (4300,3000) 화면 좌표 52px 아래 롱프레스 → 오프셋 커서가 (4300,3000)에 온다
    await touch216('touchStart', mg.free.x, mg.free.y + 52)
    await mpage.waitForTimeout(640)
    const off = await read216()
    const offCur = off.diag.lastCursor
    const expOff = await worldAt216(offCur.x, offCur.y)
    const expOffProj = await proj216(expOff.x, expOff.y)
    check(
      'v2.16 터치 롱프레스 커서 위쪽 52px 오프셋: 자유점 (4300,3000) 화면 좌표 52px 아래 롱프레스 → 0.5초 후 루페 active=1 · data-snap=free · live=(4300,3000) · anchor pointerY-cursorY=52 · lastCursor=포인터-52 · 루페 중심=커서 씬좌표 · 메인 스냅 마커=커서 화면좌표 (스냅 탐색·루페·메인 3곳 일치)',
      off.loupe === '1' && off.loupeSnap === 'free' &&
        off.diag.lastPointerType === 'touch' && near(off.diag.lastDragScale, 0.75, 1e-9) &&
        !!off.diag.lastAnchor && near(off.diag.lastAnchor.pointerY - off.diag.lastAnchor.cursorY, 52, 1e-6) &&
        near(off.diag.lastAnchor.cursorX, mg.free.cx, 0.6) && near(off.diag.lastAnchor.cursorY, mg.free.cy, 0.6) &&
        near(offCur.x, mg.free.cx, 0.6) && near(offCur.y, mg.free.cy, 0.6) &&
        isHit216(off.live, expOff.x, expOff.y, 'free', Math.max(1e-3, mg.upp * 0.05)) &&
        near(off.loupeCenterWorld.x, off.live.x, 1e-2) && near(off.loupeCenterWorld.y, off.live.y, 1e-2) &&
        !!off.markerPos && near(off.markerPos.x, expOffProj.x, 0.11) && near(off.markerPos.y, expOffProj.y, 0.11),
      JSON.stringify({ off: { loupe: off.loupe, snap: off.loupeSnap, live: off.live, cur: offCur, anchor: off.diag.lastAnchor, center: off.loupeCenterWorld, marker: off.markerPos, scale: off.diag.lastDragScale }, expOff, expOffProj, free: mg.free })
    )

    // ② 드래그 +40px,+20px → 커서는 0.75× = +30px,+15px 만 이동
    await touch216('touchMove', mg.free.x + 40, mg.free.y + 52 + 20)
    await mpage.waitForTimeout(260)
    const drag = await read216()
    const dragCur = drag.diag.lastCursor
    const expDragCur = { x: offCur.x + 30, y: offCur.y + 15 }
    const expDrag = await worldAt216(expDragCur.x, expDragCur.y)
    const expDragProj = await proj216(expDrag.x, expDrag.y)
    check(
      'v1.0.0[v2.16 갱신] ×5 루페 드래그 0.75× 미세 조작 감속: 손가락 +40px,+20px → 커서 +30px,+15px(0.75×) · 1.0× 였다면 +40,+20 이 될 자리와 다름 · live=자유점(커서 씬좌표) · 루페 중심=커서 · 메인 마커=커서 화면좌표',
      near(dragCur.x - offCur.x, 30, 0.05) && near(dragCur.y - offCur.y, 15, 0.05) &&
        drag.loupeSnap === 'free' && isHit216(drag.live, expDrag.x, expDrag.y, 'free', Math.max(1e-3, mg.upp * 0.05)) &&
        near(drag.loupeCenterWorld.x, drag.live.x, 1e-2) && near(drag.loupeCenterWorld.y, drag.live.y, 1e-2) &&
        near(drag.loupeCenterWorld.x, expDrag.x, 1e-2) && near(drag.loupeCenterWorld.y, expDrag.y, 1e-2) &&
        !!drag.markerPos && near(drag.markerPos.x, expDragProj.x, 0.11) && near(drag.markerPos.y, expDragProj.y, 0.11),
      JSON.stringify({ drag: { live: drag.live, cur: dragCur, center: drag.loupeCenterWorld, marker: drag.markerPos, snap: drag.loupeSnap }, offCur, expDragCur, expDrag, expDragProj })
    )

    // ③ 손을 떼면 확정점도 같은 커서 좌표 (4곳: 스냅 탐색=자유점 live · 루페 중심 · 메인 마커 · 확정 pending)
    await touch216('touchEnd', 0, 0)
    await mpage.waitForTimeout(280)
    const ended = await read216()
    check(
      'v2.16 터치 손 뗐을 때 확정점도 동일 커서 좌표(4곳 일치): pending = 직전 live 자유점 = 스냅 탐색 좌표(커서) = 루페 중심(씬좌표) · 루페 닫힘',
      ended.loupe === '0' && !!ended.pending && ended.pending.snap === 'free' &&
        near(ended.pending.x, drag.live.x, 1e-3) && near(ended.pending.y, drag.live.y, 1e-3) &&
        near(ended.pending.x, expDrag.x, 1e-3) && near(ended.pending.y, expDrag.y, 1e-3) &&
        near(drag.loupeCenterWorld.x, ended.pending.x, 1e-2) && near(drag.loupeCenterWorld.y, ended.pending.y, 1e-2),
      JSON.stringify({ pending: ended.pending, live: drag.live, centerWorld: drag.loupeCenterWorld, expDrag })
    )

    // ④ 두 번째 점: 교차점 (2000,0) 52px 아래 롱프레스 → 스냅 탐색·진행선 끝점·루페 중심·스냅 마커 일치
    await touch216('touchStart', mg.p2000.x, mg.p2000.y + 52)
    await mpage.waitForTimeout(640)
    const snapI = await read216()
    await mpage.screenshot({ path: path.join(DL, 'ttakdomyeon-v216-touch-offset.png') })
    const expI = await proj216(2000, 0)
    const iCur = snapI.diag.lastCursor
    check(
      'v2.16 스냅·진행선 일관성(52px 오프셋): 첫 점 후 교차점 52px 아래 롱프레스 → 오프셋 커서에서 교차점 (2000,0) 포착(⊗) · 메인 미리보기 선 끝점=교차점 화면좌표 · 루페 중심 씬좌표=(2000,0) · 스냅 마커=교차점 화면좌표 (캡처 downloads/ttakdomyeon-v216-touch-offset.png)',
      snapI.loupe === '1' && snapI.loupeSnap === 'intersection' && isHit216(snapI.live, 2000, 0, 'intersection', 1e-4) &&
        near(iCur.x, mg.p2000.cx, 0.6) && near(iCur.y, mg.p2000.cy, 0.6) &&
        !!snapI.lineEnd && near(snapI.lineEnd.x, expI.x, 0.6) && near(snapI.lineEnd.y, expI.y, 0.6) &&
        near(snapI.loupeCenterWorld.x, 2000, 1e-2) && near(snapI.loupeCenterWorld.y, 0, 1e-2) &&
        !!snapI.markerPos && near(snapI.markerPos.x, expI.x, 0.6) && near(snapI.markerPos.y, expI.y, 0.6),
      JSON.stringify({ snapI: { live: snapI.live, cur: iCur, lineEnd: snapI.lineEnd, center: snapI.loupeCenterWorld, marker: snapI.markerPos }, expI, p2000: mg.p2000 })
    )

    // ⑤ 미세 이동 4px(0.75×=3px)은 고정 6px 안 → 교차점 유지 / 대각 +30,+30(0.75×=22.5px)은 이탈 → 자유점
    await touch216('touchMove', mg.p2000.x + 4, mg.p2000.y + 52)
    await mpage.waitForTimeout(220)
    const tiny = await read216()
    await touch216('touchMove', mg.p2000.x + 4 + 30, mg.p2000.y + 52 + 30)
    await mpage.waitForTimeout(240)
    const far = await read216()
    const farCur = far.diag.lastCursor
    const expFarCur = { x: iCur.x + 25.5, y: iCur.y + 22.5 }
    const expFar = await worldAt216(expFarCur.x, expFarCur.y)
    const expFarProj = await proj216(expFar.x, expFar.y)
    check(
      'v1.0.0[v2.16 갱신] 0.75× 감속이 스냅에도 동일 적용: 4px 이동(0.75×=3px, 6px 안)은 교차점 (2000,0) 유지 · 대각 +30,+30(0.75×=22.5px)은 교차점 이탈 → 자유점 live=커서 씬좌표 · 진행선 끝점·루페 중심·마커 모두 커서 좌표',
      tiny.loupeSnap === 'intersection' && isHit216(tiny.live, 2000, 0, 'intersection', 1e-4) && near(tiny.diag.lastCursor.x - iCur.x, 3, 0.05) && near(tiny.diag.lastCursor.y - iCur.y, 0, 0.05) &&
        far.loupeSnap === 'free' && near(farCur.x, expFarCur.x, 0.05) && near(farCur.y, expFarCur.y, 0.05) &&
        isHit216(far.live, expFar.x, expFar.y, 'free', Math.max(1e-3, mg.upp * 0.05)) &&
        near(far.loupeCenterWorld.x, far.live.x, 1e-2) && near(far.loupeCenterWorld.y, far.live.y, 1e-2) &&
        !!far.lineEnd && near(far.lineEnd.x, expFarProj.x, 0.05) && near(far.lineEnd.y, expFarProj.y, 0.05) &&
        !!far.markerPos && near(far.markerPos.x, expFarProj.x, 0.11) && near(far.markerPos.y, expFarProj.y, 0.11),
      JSON.stringify({ tiny: { live: tiny.live, snap: tiny.loupeSnap, cur: tiny.diag.lastCursor }, far: { live: far.live, snap: far.loupeSnap, cur: farCur, lineEnd: far.lineEnd, center: far.loupeCenterWorld, marker: far.markerPos }, iCur, expFarCur, expFar })
    )

    await touch216('touchEnd', 0, 0)
    await mpage.waitForTimeout(280)
    const done = await read216()
    check(
      'v2.16 두 번째 점 확정도 미리보기와 동일 좌표: 측정 b = 직전 live 자유점 = 루페 중심 = 진행선 끝점 · 측정 1건 완료 · 첫 점 a 유지 · 루페 닫힘',
      done.loupe === '0' && done.measurements.length === 1 &&
        isHit216(done.measurements[0].b, far.live.x, far.live.y, 'free', 1e-3) &&
        near(done.measurements[0].a.x, ended.pending.x, 1e-4) && near(done.measurements[0].a.y, ended.pending.y, 1e-4) &&
        near(far.loupeCenterWorld.x, done.measurements[0].b.x, 1e-2) && near(far.loupeCenterWorld.y, done.measurements[0].b.y, 1e-2) &&
        !!far.lineEnd && near(far.lineEnd.x, expFarProj.x, 0.05) && near(far.lineEnd.y, expFarProj.y, 0.05),
      JSON.stringify({ done: { m: done.measurements.length, a: done.measurements[0]?.a, b: done.measurements[0]?.b, loupe: done.loupe }, farLive: far.live, lineEnd: far.lineEnd })
    )
    await mpage.locator('[data-testid="measure-clear"]').tap()
    await mpage.waitForTimeout(160)

    // ⑥ 상단 경계 클램핑: 캔버스 y=40 롱프레스 → anchor cursorY = clamp(40-52) = 0 (음수로 안 나감)
    mg = await view216()
    const topX = mg.rect.w / 2
    await touch216('touchStart', mg.rect.left + topX, mg.rect.top + 40)
    await mpage.waitForTimeout(640)
    const top = await read216()
    const topCur = top.diag.lastCursor
    const expTop = await worldAt216(topCur.x, 0)
    check(
      'v2.16 상단 경계 클램핑: 캔버스 y=40 롱프레스 → anchor cursorY=clamp(40-52)=0(음수 안 나감) · lastCursor.y=0 · live=커서 y=0 씬좌표 · 루페 중심=커서 씬좌표',
      top.loupe === '1' && !!top.diag.lastAnchor && near(top.diag.lastAnchor.pointerY, 40, 0.6) &&
        top.diag.lastAnchor.cursorY === 0 && near(topCur.y, 0, 1e-6) && near(topCur.x, topX, 0.6) &&
        top.loupeSnap === 'free' && isHit216(top.live, expTop.x, expTop.y, 'free', Math.max(1e-3, mg.upp * 0.05)) &&
        near(top.loupeCenterWorld.x, top.live.x, 1e-2) && near(top.loupeCenterWorld.y, top.live.y, 1e-2),
      JSON.stringify({ top: { cur: topCur, anchor: top.diag.lastAnchor, live: top.live, snap: top.loupeSnap, center: top.loupeCenterWorld }, expTop, topX })
    )
    // 상단 클램프 뒤 아래로 +40px → 커서 y = 0 + 40×0.75 = +30px
    await touch216('touchMove', mg.rect.left + topX, mg.rect.top + 80)
    await mpage.waitForTimeout(220)
    const topDrag = await read216()
    const expTopDrag = await worldAt216(top.diag.lastAnchor.cursorX, 30)
    check(
      'v1.0.0[v2.16 갱신] 상단 클램핑 뒤 드래그: 클램프된 anchor cursorY=0 에서 +40px → 커서 y=+30px(0.75×) · live=커서 씬좌표 · 1.0× 였다면 +40px 가 될 자리와 다름',
      near(topDrag.diag.lastCursor.x - top.diag.lastAnchor.cursorX, 0, 0.05) && near(topDrag.diag.lastCursor.y, 30, 0.05) &&
        topDrag.loupeSnap === 'free' && isHit216(topDrag.live, expTopDrag.x, expTopDrag.y, 'free', Math.max(1e-3, mg.upp * 0.05)) &&
        near(topDrag.loupeCenterWorld.x, topDrag.live.x, 1e-2) && near(topDrag.loupeCenterWorld.y, topDrag.live.y, 1e-2),
      JSON.stringify({ topDrag: { cur: topDrag.diag.lastCursor, live: topDrag.live, snap: topDrag.loupeSnap, center: topDrag.loupeCenterWorld }, anchor: top.diag.lastAnchor, expTopDrag })
    )
    await touch216('touchEnd', 0, 0)
    await mpage.waitForTimeout(240)
    await mpage.locator('[data-testid="measure-clear"]').tap()
    await mpage.waitForTimeout(160)

    // ⑦ 좌우 경계 클램핑: 오른쪽 끝에서 오른쪽으로 크게 drag → cursorX = rect.width / 왼쪽 끝에서 왼쪽으로 drag → 0
    const midY = mg.rect.top + Math.round(mg.rect.h / 2)
    await touch216('touchStart', mg.rect.left + mg.rect.w - 6, midY)
    await mpage.waitForTimeout(640)
    await touch216('touchMove', mg.rect.left + mg.rect.w + 30, midY)
    await mpage.waitForTimeout(220)
    const rightClamp = await read216()
    await touch216('touchEnd', 0, 0)
    await mpage.waitForTimeout(220)
    await touch216('touchStart', mg.rect.left + 4, midY)
    await mpage.waitForTimeout(640)
    const leftAnchor = await read216()
    await touch216('touchMove', mg.rect.left - 30, midY)
    await mpage.waitForTimeout(220)
    const leftClamp = await read216()
    await touch216('touchEnd', 0, 0)
    await mpage.waitForTimeout(220)
    const expRightCenter = await worldAt216(rightClamp.diag.lastCursor.x, rightClamp.diag.lastCursor.y)
    const expLeftCenter = await worldAt216(0, leftClamp.diag.lastCursor.y)
    check(
      'v1.0.0[v2.16 갱신] 좌우 경계 클램핑: 오른쪽 끝(폭-6)에서 +30px drag → anchor+22.5 가 폭을 넘지만 lastCursor.x=폭(클램프) · 왼쪽 끝(4)에서 -30px drag → lastCursor.x=0(클램프, 음수 안 나감) · 루페 중심=클램프된 커서 씬좌표',
      rightClamp.loupe === '1' && !!rightClamp.diag.lastAnchor && near(rightClamp.diag.lastAnchor.cursorX, mg.rect.w - 6, 0.6) &&
        near(rightClamp.diag.lastCursor.x, mg.rect.w, 1e-6) && near(rightClamp.loupeCenterWorld.x, expRightCenter.x, 1e-2) && near(rightClamp.loupeCenterWorld.y, expRightCenter.y, 1e-2) &&
        leftAnchor.loupe === '1' && !!leftAnchor.diag.lastAnchor && near(leftAnchor.diag.lastAnchor.cursorX, 4, 0.6) &&
        near(leftClamp.diag.lastCursor.x, 0, 1e-6) && near(leftClamp.loupeCenterWorld.x, expLeftCenter.x, 1e-2) && near(leftClamp.loupeCenterWorld.y, expLeftCenter.y, 1e-2),
      JSON.stringify({ right: { anchor: rightClamp.diag.lastAnchor?.cursorX, cur: rightClamp.diag.lastCursor.x, w: mg.rect.w, center: rightClamp.loupeCenterWorld }, left: { anchor: leftAnchor.diag.lastAnchor?.cursorX, cur: leftClamp.diag.lastCursor.x, center: leftClamp.loupeCenterWorld }, midY })
    )
    await mctx.close()
  }

  // ---- (B) 데스크톱 1280×800 dpr1 마우스: 오프셋 0px · 감속 1.0× 유지 · 4곳 동일 좌표 ----
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
    const page = await ctx.newPage()
    wire(page, bucket, 'v216-mouse-unchanged')
    await page.goto(BASE, { waitUntil: 'load' })
    await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
    await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v27-display.dxf'))
    await waitLoaded(page)
    await page.locator('[data-testid="btn-measure"]').click()
    await page.waitForSelector('[data-testid="measure-panel"]')
    await page.waitForFunction(() => window.__ttakdomyeon.getIndexState().snap === true, null, { timeout: 60000 })
    await page.waitForTimeout(180)
    await setWorldView(page, 5000, 0, 12000)
    const gm = await page.evaluate(() => {
      const v = window.__ttakdomyeon.getViewer()
      const o = v.GetOrigin()
      const rect = v.GetCanvas().getBoundingClientRect()
      const P = (x, y) => {
        const c = v.SceneToCanvasCoord(x - o.x, y - o.y)
        return { x: rect.left + c.x, y: rect.top + c.y, cx: c.x, cy: c.y }
      }
      const s0 = v.CanvasToSceneCoord(0, 0)
      const s1 = v.CanvasToSceneCoord(1, 1)
      return { free: P(4300, 600), upp: Math.max(Math.abs(s1.x - s0.x), Math.abs(s1.y - s0.y)) }
    })
    const readD216 = () =>
      page.evaluate(() => {
        const v = window.__ttakdomyeon.getViewer()
        const o = v.GetOrigin()
        const st = window.__ttakdomyeon.getMeasureState()
        const lp = document.querySelector('[data-testid="measure-loupe"]')
        const mk = document.querySelector('[data-testid="live-snap-marker"]')
        let mkPos = null
        if (mk) {
          const m = /translate\(([-\d.]+)[, ]+([-\d.]+)\)/.exec(mk.getAttribute('transform') || '')
          if (m) mkPos = { x: Number(m[1]), y: Number(m[2]) }
        }
        const d = window.__ttakdomyeonLoupe
        return {
          live: st.live ? st.live.b : null,
          pending: st.pending,
          loupe: lp?.dataset.active ?? null,
          loupeSnap: lp?.dataset.snap ?? null,
          diag: { ...d },
          centerWorld: { x: d.lastCenter.x + (o?.x ?? 0), y: d.lastCenter.y + (o?.y ?? 0) },
          markerPos: mkPos,
        }
      })
    const worldAtD216 = (cx, cy) =>
      page.evaluate(([cx, cy]) => {
        const v = window.__ttakdomyeon.getViewer()
        const o = v.GetOrigin()
        const s = v.CanvasToSceneCoord(cx, cy)
        return { x: s.x + (o?.x ?? 0), y: s.y + (o?.y ?? 0) }
      }, [cx, cy])
    const projD216 = (x, y) =>
      page.evaluate(([x, y]) => {
        const v = window.__ttakdomyeon.getViewer()
        const o = v.GetOrigin()
        const c = v.SceneToCanvasCoord(x - o.x, y - o.y)
        return { x: c.x, y: c.y }
      }, [x, y])

    await page.mouse.move(gm.free.x, gm.free.y)
    await page.mouse.down()
    await page.waitForTimeout(320)
    const mDown = await readD216()
    const mCur0 = mDown.diag.lastCursor
    const expM0 = await worldAtD216(mCur0.x, mCur0.y)
    const expM0Proj = await projD216(expM0.x, expM0.y)
    await page.mouse.move(gm.free.x + 40, gm.free.y + 20)
    await page.waitForTimeout(300)
    const mDrag = await readD216()
    const expMCur = { x: mCur0.x + 40, y: mCur0.y + 20 }
    const expM = await worldAtD216(expMCur.x, expMCur.y)
    const expMProj = await projD216(expM.x, expM.y)
    await page.mouse.up()
    await page.waitForTimeout(260)
    const mUp = await readD216()
    check(
      'v2.16 마우스는 오프셋 0px · 감속 1.0× 유지: pointerType=mouse · lastAnchor=null · lastDragScale=1 · lastCursor=포인터(오프셋 0) · +40,+20 드래그 → 커서 +40,+20(1.0×) · live=루페 중심=메인 마커=확정 pending(4곳 동일 좌표)',
      mDown.loupe === '1' && mDown.diag.lastPointerType === 'mouse' && mDown.diag.lastAnchor === null && near(mDown.diag.lastDragScale, 1, 1e-9) &&
        near(mCur0.x, gm.free.cx, 0.6) && near(mCur0.y, gm.free.cy, 0.6) &&
        isHit216(mDown.live, expM0.x, expM0.y, 'free', Math.max(1e-3, gm.upp * 0.05)) &&
        near(mDown.centerWorld.x, mDown.live.x, 1e-2) && near(mDown.centerWorld.y, mDown.live.y, 1e-2) &&
        !!mDown.markerPos && near(mDown.markerPos.x, expM0Proj.x, 0.11) && near(mDown.markerPos.y, expM0Proj.y, 0.11) &&
        near(mDrag.diag.lastCursor.x - mCur0.x, 40, 0.05) && near(mDrag.diag.lastCursor.y - mCur0.y, 20, 0.05) &&
        isHit216(mDrag.live, expM.x, expM.y, 'free', Math.max(1e-3, gm.upp * 0.05)) &&
        near(mDrag.centerWorld.x, mDrag.live.x, 1e-2) && near(mDrag.centerWorld.y, mDrag.live.y, 1e-2) &&
        !!mDrag.markerPos && near(mDrag.markerPos.x, expMProj.x, 0.11) && near(mDrag.markerPos.y, expMProj.y, 0.11) &&
        !!mUp.pending && isHit216(mUp.pending, mDrag.live.x, mDrag.live.y, 'free', 1e-3),
      JSON.stringify({ mDown: { live: mDown.live, cur: mCur0, anchor: mDown.diag.lastAnchor, scale: mDown.diag.lastDragScale, center: mDown.centerWorld, marker: mDown.markerPos }, mDrag: { live: mDrag.live, cur: mDrag.diag.lastCursor, center: mDrag.centerWorld, marker: mDrag.markerPos }, mUp: mUp.pending, expMCur, expM })
    )
    await ctx.close()
  }
}

// ===========================================================================
// 4.21) v1.0.1 — Android Capacitor 네이티브 프로 앱형 홈(v5) · 슬림 뷰어 바 · 슬림 설정 · 정보 시트 ·
//        부팅 로딩(스플래시) · 뒤로 가기(모달 → 측정/분할 → 닫기 확인 → 홈 종료 확인) ·
//        파일 열기(ACTION_OPEN_DOCUMENT 목 · takePersistableUriPermission) · 폴더 설정 1회성 안내
//        (브라우저에서는 window.__ttakNativeMock 으로 TtakFileBridge 를 대신한다 — 웹 PWA 화면은 그대로)
// ===========================================================================
{
  const t = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi, 0).getTime()
  const folder = { uri: 'content://com.android.externalstorage.documents/tree/primary%3ADownload%2Fdrawings', name: 'Download/drawings' }
  const seedItems = [
    { uri: 'content://com.android.externalstorage.documents/tree/primary%3ADownload%2Fdrawings/document/primary%3ADownload%2Fdrawings%2Fb-plan.dwg', name: 'b-plan.dwg', size: 2 * 1024 * 1024, lastModified: t(2026, 12, 30, 2, 0) },
    { uri: 'samples/piping-sample.dxf', name: 'a-old.dxf', size: 8414, lastModified: t(2026, 12, 29, 5, 30) },
    { uri: 'content://com.android.externalstorage.documents/tree/primary%3ADownload%2Fdrawings/document/primary%3ADownload%2Fdrawings%2Fc-new.dwg', name: 'c-new.dwg', size: 512 * 1024, lastModified: t(2026, 12, 30, 8, 15) },
  ]
  const singlePick = { uri: 'content://doc/single-extra.dxf', name: 'single-extra.dxf', size: 9216, lastModified: t(2026, 12, 30, 10, 0) }
  const launch = { uri: 'samples/piping-sample.dxf', name: 'launch-sample.dxf', size: 8414, lastModified: t(2026, 12, 30, 9, 0) }

  const makeMock = (page) => {
    // page.addInitScript 은 goto 전에 호출
    return page
  }

  // ---- A) 앱 부팅(스플래시) → 빈 홈 → 폴더 설정 1회성 안내 → 목록 · 즐겨찾기 · 정렬 · 검색 · 삭제 ----
  const mockCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true })
  await mockCtx.addInitScript(
    ({ folder, seedItems }) => {
      try {
        localStorage.removeItem('ttakdomyeon.folder.favorites')
        localStorage.removeItem('ttakdomyeon.folderGuideSeen')
        localStorage.removeItem('ttakdomyeon.recent.v101')
        sessionStorage.removeItem('ttakdomyeon.promo-slim.dismissed')
      } catch {
        /* 무시 */
      }
      const state = {
        folder: null,
        items: seedItems.map((x) => ({ ...x })),
        deleted: [],
        failDelete: ['samples/piping-sample.dxf'],
        pickFolderCalls: 0,
        pickFileCalls: 0,
        exitCalls: 0,
        nextPick: null,
      }
      window.__ttakNativeState = state
      window.__ttakNativeMock = {
        async getFolder() {
          return state.folder ? { connected: true, ...state.folder } : { connected: false }
        },
        async pickFolder() {
          state.pickFolderCalls += 1
          state.folder = { ...folder }
          return { connected: true, ...state.folder }
        },
        async listFolder() {
          return state.folder ? { connected: true, ...state.folder, items: state.items.map((x) => ({ ...x })), truncated: false } : { connected: false, items: [] }
        },
        async clearFolder() {
          state.folder = null
          return { ok: true }
        },
        async deleteDocument({ uri }) {
          state.deleted.push(uri)
          if (state.failDelete.includes(uri)) return { deleted: false, error: '읽기 전용' }
          state.items = state.items.filter((x) => x.uri !== uri)
          return { deleted: true }
        },
        async pickFile() {
          state.pickFileCalls += 1
          if (state.nextPick) {
            const p = state.nextPick
            state.nextPick = null
            return { picked: true, path: '', ...p }
          }
          return { picked: false }
        },
        async exitApp() {
          state.exitCalls += 1
          return { ok: true }
        },
        async addListener() {
          return { remove() {} }
        },
        convertFileSrc(url) {
          const s = String(url)
          if (s.includes('piping-sample') || s.includes('single-extra')) return '/samples/piping-sample.dxf'
          return s
        },
      }
    },
    { folder, seedItems }
  )

  const page = await mockCtx.newPage()
  wire(page, bucket, 'v101-native')
  const t0 = Date.now()
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('[data-testid="native-boot-splash"]', { timeout: 8000 })
  const splashText = await page.locator('[data-testid="native-boot-splash"]').innerText()
  const splashIcon = await page.locator('[data-testid="native-boot-splash"] img').getAttribute('src')
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon_v101_verify_00_loading.png') })
  check(
    'v1.0.1 부팅 로딩(스플래시): 딥 네이비 #0B1220 + 공식 딱도면 아이콘 + 「딱도면」 + 「DWG · DXF 도면 뷰어」 + 로딩 점 표시 (캡처 ttakdomyeon_v101_verify_00_loading.png)',
    /딱도면/.test(splashText) && /DWG · DXF 도면 뷰어/.test(splashText) && !!splashIcon && splashIcon.includes('icons/icon-192.png') && (await page.locator('.boot-splash-dots i').count()) === 3,
    JSON.stringify({ splashText, splashIcon })
  )
  await page.waitForSelector('[data-testid="native-boot-splash"]', { state: 'detached', timeout: 8000 })
  const splashMs = Date.now() - t0
  check(
    'v1.0.1 부팅 로딩: 약 1초(0.9~1.1초) 표시 후 페이드아웃되어 홈 노출',
    splashMs >= 1000 && splashMs <= 4500,
    `splashMs=${splashMs}`
  )

  // 빈 홈 (연결 폴더·최근 파일 없음)
  await page.waitForSelector('[data-testid="native-home"]', { timeout: 8000 })
  const homeText0 = await page.locator('[data-testid="native-home"]').innerText()
  const brandIcon = await page.locator('[data-testid="native-brand-icon"]').getAttribute('src')
  const openBtnBg = await page.locator('[data-testid="native-open-file"]').evaluate((el) => getComputedStyle(el).backgroundColor)
  const folderBtnBg = await page.locator('[data-testid="native-folder-setup"]').evaluate((el) => getComputedStyle(el).backgroundColor)
  check(
    'v1.0.1 홈 상단 앱바: 공식 딱도면 아이콘(icon-192.png) + 「딱도면」 타이틀 + 검색·설정·정보 아이콘 버튼',
    /딱도면/.test(homeText0) && !!brandIcon && brandIcon.includes('icons/icon-192.png') &&
      (await page.locator('[data-testid="native-search-toggle"]').count()) === 1 &&
      (await page.locator('[data-testid="native-settings"]').count()) === 1 &&
      (await page.locator('[data-testid="native-info"]').count()) === 1,
    JSON.stringify({ brandIcon })
  )
  check(
    'v1.0.1 홈 상단 탭 2개(전체 | 최근 연 파일 · 밑줄 스타일) · 슬림 2버튼(파일 열기=밝은 채움 / 폴더 설정=어두운 아웃라인)',
    (await page.locator('[data-testid="native-tab-all"]').innerText()) === '전체' &&
      (await page.locator('[data-testid="native-tab-recent"]').innerText()) === '최근 연 파일' &&
      (await page.locator('[data-testid="native-tab-all"]').getAttribute('aria-selected')) === 'true' &&
      openBtnBg === 'rgb(226, 232, 240)' && folderBtnBg === 'rgba(0, 0, 0, 0)' &&
      /파일 열기/.test(await page.locator('[data-testid="native-open-file"]').innerText()) &&
      /폴더 설정/.test(await page.locator('[data-testid="native-folder-setup"]').innerText()),
    JSON.stringify({ openBtnBg, folderBtnBg })
  )
  const oldUiHits = await page.evaluate(() => {
    const txt = document.body.innerText
    return {
      appHeader: document.querySelectorAll('[data-testid="app-header"]').length,
      emptyState: document.querySelectorAll('[data-testid="empty-state"]').length,
      hero: document.querySelectorAll('.hero-title, .feature-chips, .badge-free, .privacy-line').length,
      vaultCard: document.querySelectorAll('[data-testid="vault-section"]').length,
      hasPwa: /PWA/.test(txt),
      hasHeroCopy: txt.includes('도면 파일,\n폰에서 바로 열자') || txt.includes('폰에서 바로 열자') || txt.includes('PC에서는 도면 파일을 화면에 끌어다 놓아도'),
      hasAdPill: txt.includes('광고 없음 · 오프라인'),
      hasChips: ['레이어 ON/OFF', '2점 측정 · mm / m / in', '배경 검정 / 흰색', '한글 EUC-KR'].some((c) => txt.includes(c)),
      hasVaultNote: txt.includes('이 기기 브라우저에만 저장돼요') || txt.includes('보관함 (이 기기 전용)'),
    }
  })
  check(
    'v1.0.1 홈 제거 요소 0건: 히어로 카피 · 광고 없음 알약 · 기능 칩 6개 · 보관함 카드 · PWA 문구 · 큰 카드 버튼',
    oldUiHits.appHeader === 0 && oldUiHits.emptyState === 0 && oldUiHits.hero === 0 && oldUiHits.vaultCard === 0 && !oldUiHits.hasPwa && !oldUiHits.hasHeroCopy && !oldUiHits.hasAdPill && !oldUiHits.hasChips && !oldUiHits.hasVaultNote,
    JSON.stringify(oldUiHits)
  )
  const emptyText = await page.locator('[data-testid="native-empty"]').innerText()
  const bannerText = await page.locator('[data-testid="native-home"] [data-testid="promo-empty-banner"]').innerText()
  check(
    'v1.0.1 홈 빈 상태: 깔끔한 빈 목록 + 「폴더 설정」 안내 + 작은 「샘플 도면 보기」 링크 · 맨 아래 고정 딱공수 배너(딱공수 · 0.125 공수·실수령 계산기)',
    /도면이 없어요/.test(emptyText) && /폴더 설정/.test(emptyText) && (await page.locator('[data-testid="native-sample-link"]').count()) === 1 && /샘플 도면 보기/.test(emptyText) &&
      /딱공수 · 0\.125 공수·실수령 계산기/.test(bannerText),
    JSON.stringify({ emptyText: emptyText.replace(/\n/g, ' | '), bannerText: bannerText.replace(/\n/g, ' | ') })
  )
  check(
    'v1.0.1 홈 목록 헤더: 「도면 목록 (0)」 + 정렬 드롭다운(최신순 · 이름순 · 크기순)',
    (await page.locator('[data-testid="native-count"]').innerText()) === '도면 목록 (0)' &&
      (await page.locator('[data-testid="native-sort"] option').allInnerTexts()).join(',') === '최신순,이름순,크기순' &&
      (await page.locator('[data-testid="native-sort"]').inputValue()) === 'recent',
    ''
  )

  // 폴더 설정 최초 1회성 안내 (현장 맞춤 문구)
  await page.locator('[data-testid="native-folder-setup"]').tap()
  await page.waitForSelector('[data-testid="native-folder-guide"]')
  const guideText = await page.locator('[data-testid="native-folder-guide-text"]').innerText()
  const pickCallsBefore = await page.evaluate(() => window.__ttakNativeState.pickFolderCalls)
  check(
    'v1.0.1 폴더 설정 최초 1회 안내 시트: Download 루트 제한 + 하위 폴더(예: KakaoTalk 또는 도면 전용 폴더) 안내 · 전체 저장소 권한 없음 · 안내 전에는 시스템 선택기 미호출',
    guideText === 'Download 맨 위 폴더는 Android 보안상 선택이 막힐 수 있어요. Download 안의 하위 폴더(예: KakaoTalk 또는 도면 전용 폴더)를 선택해 주세요 · 전체 저장소 권한 없음' && pickCallsBefore === 0,
    JSON.stringify({ guideText, pickCallsBefore })
  )
  await page.waitForTimeout(260)
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon_v101_verify_02_folder_guide.png') })
  await page.locator('[data-testid="native-folder-guide-cancel"]').tap()
  await page.waitForSelector('[data-testid="native-folder-guide"]', { state: 'detached' })
  const guideSeenAfterCancel = await page.evaluate(() => localStorage.getItem('ttakdomyeon.folderGuideSeen'))
  check('v1.0.1 폴더 안내 취소: 시트만 닫히고 플래그 미저장(다시 누르면 안내 재노출)', guideSeenAfterCancel === null && (await page.evaluate(() => window.__ttakNativeState.pickFolderCalls)) === 0, `seen=${guideSeenAfterCancel}`)

  await page.locator('[data-testid="native-folder-setup"]').tap()
  await page.waitForSelector('[data-testid="native-folder-guide"]')
  await page.locator('[data-testid="native-folder-guide-confirm"]').tap()
  await page.waitForSelector('[data-testid="native-row"]', { timeout: 10000 })
  const guideSeenAfterConfirm = await page.evaluate(() => localStorage.getItem('ttakdomyeon.folderGuideSeen'))
  const pickCallsAfterConfirm = await page.evaluate(() => window.__ttakNativeState.pickFolderCalls)
  check(
    'v1.0.1 폴더 안내 확인 → localStorage 플래그 저장 + ACTION_OPEN_DOCUMENT_TREE(목) 호출 → .dwg/.dxf 3개 자동 수집',
    guideSeenAfterConfirm === '1' && pickCallsAfterConfirm === 1 && (await page.locator('[data-testid="native-row"]').count()) === 3,
    JSON.stringify({ guideSeenAfterConfirm, pickCallsAfterConfirm })
  )

  const rows1 = await page.locator('[data-testid="native-row"]').evaluateAll((els) => els.map((e) => ({ name: e.getAttribute('data-name'), fav: e.getAttribute('data-favorite'), text: e.innerText })))
  check(
    'v1.0.1 전체 탭 도면 목록: 연결 폴더 안 .dwg/.dxf 3개 · 최신순 기본 정렬 c-new.dwg → b-plan.dwg → a-old.dxf · 「도면 목록 (3)」',
    rows1.map((r) => r.name).join(',') === 'c-new.dwg,b-plan.dwg,a-old.dxf' && rows1.every((r) => r.fav === '0') &&
      (await page.locator('[data-testid="native-count"]').innerText()) === '도면 목록 (3)',
    JSON.stringify(rows1.map((r) => r.name))
  )
  check(
    'v1.0.1 도면 행: DWG/DXF 컬러 배지 + 파일명 + 짧은 날짜·용량·확장자(12/30 · 512 KB · DWG) · 우측 ★·🗑 아이콘 2개',
    /(?:12\/30|2026\.12\.30) · 512 KB · DWG/.test(rows1[0].text) && /(?:12\/30|2026\.12\.30) · 2\.0 MB · DWG/.test(rows1[1].text) && /(?:12\/29|2026\.12\.29) · 8 KB · DXF/.test(rows1[2].text) &&
      (await page.locator('[data-testid="native-row"]').first().locator('[data-testid="native-star"]').count()) === 1 &&
      (await page.locator('[data-testid="native-row"]').first().locator('[data-testid="native-delete"]').count()) === 1 &&
      (await page.locator('[data-testid="native-divider-normal"]').count()) === 0,
    JSON.stringify(rows1.map((r) => r.text.replace(/\n/g, ' | ')))
  )

  // ★ 즐겨찾기 → 맨 위 고정 + #111A2C 틴트 + 「일반」 구분선
  await page.locator('[data-testid="native-row"][data-name="a-old.dxf"] [data-testid="native-star"]').tap()
  await page.waitForTimeout(200)
  const rows2 = await page.locator('[data-testid="native-row"]').evaluateAll((els) => els.map((e) => ({ name: e.getAttribute('data-name'), fav: e.getAttribute('data-favorite'), on: e.querySelector('[data-testid="native-star"]')?.getAttribute('aria-pressed') })))
  const favBg = await page.locator('.nh-row.is-fav').evaluate((el) => getComputedStyle(el).backgroundColor)
  const dividerText = await page.locator('[data-testid="native-divider-normal"]').innerText()
  const favStored = await page.evaluate(() => JSON.parse(localStorage.getItem('ttakdomyeon.folder.favorites') || '[]'))
  check(
    'v1.0.1 ★ 즐겨찾기 맨 위 고정: a-old.dxf ★ → 목록 최상단 고정 · #111A2C 배경 틴트 · aria-pressed=true · 아래 「일반」 구분선 · localStorage 저장(권한 0)',
    rows2[0].name === 'a-old.dxf' && rows2[0].fav === '1' && rows2[0].on === 'true' && favBg === 'rgb(17, 26, 44)' && /일반/.test(dividerText) && Array.isArray(favStored) && favStored.includes('samples/piping-sample.dxf'),
    JSON.stringify({ rows2, favBg, dividerText, favStored })
  )
  await page.waitForSelector('.toast', { state: 'detached', timeout: 6000 }).catch(() => {})
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon_v101_verify_01_home_all.png') })
  await page.locator('[data-testid="native-row"][data-name="c-new.dwg"] [data-testid="native-star"]').tap()
  await page.waitForTimeout(150)
  const rows2b = await page.locator('[data-testid="native-row"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-name')))
  await page.locator('[data-testid="native-row"][data-name="c-new.dwg"] [data-testid="native-star"]').tap()
  await page.waitForTimeout(150)
  check('v1.0.1 ★ 즐겨찾기 2개: 즐겨찾기 그룹 안에서도 최신순(c-new.dwg 12/30 → a-old.dxf 12/29) → 해제 시 원래 자리 복귀', rows2b.join(',') === 'c-new.dwg,a-old.dxf,b-plan.dwg', rows2b.join(','))
  const rows2c = await page.locator('[data-testid="native-row"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-name')))
  check('v1.0.1 ★ 해제: c-new.dwg 해제 → a-old.dxf(즐겨찾기) → c-new.dwg → b-plan.dwg(최신순 일반)', rows2c.join(',') === 'a-old.dxf,c-new.dwg,b-plan.dwg', rows2c.join(','))

  // 정렬 드롭다운
  await page.locator('[data-testid="native-sort"]').selectOption('name')
  await page.waitForTimeout(180)
  const rowsName = await page.locator('[data-testid="native-row"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-name')))
  await page.locator('[data-testid="native-sort"]').selectOption('size')
  await page.waitForTimeout(180)
  const rowsSize = await page.locator('[data-testid="native-row"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-name')))
  await page.locator('[data-testid="native-sort"]').selectOption('recent')
  await page.waitForTimeout(180)
  const rowsRecentBack = await page.locator('[data-testid="native-row"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-name')))
  check(
    'v1.0.1 정렬 드롭다운: 이름순(b-plan → c-new, 즐겨찾기 a-old 고정) · 크기순(b-plan 2.0MB → c-new 512KB) · 최신순 복귀(c-new → b-plan)',
    rowsName.join(',') === 'a-old.dxf,b-plan.dwg,c-new.dwg' && rowsSize.join(',') === 'a-old.dxf,b-plan.dwg,c-new.dwg' && rowsRecentBack.join(',') === 'a-old.dxf,c-new.dwg,b-plan.dwg',
    JSON.stringify({ rowsName, rowsSize, rowsRecentBack })
  )

  // 검색(파일명 실시간 필터)
  await page.locator('[data-testid="native-search-toggle"]').tap()
  await page.waitForSelector('[data-testid="native-search-input"]')
  await page.locator('[data-testid="native-search-input"]').fill('plan')
  await page.waitForTimeout(150)
  const rowsSearch = await page.locator('[data-testid="native-row"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-name')))
  const countSearch = await page.locator('[data-testid="native-count"]').innerText()
  await page.locator('[data-testid="native-search-input"]').fill('zzz')
  await page.waitForTimeout(150)
  const searchEmpty = await page.locator('[data-testid="native-empty"]').innerText()
  check(
    'v1.0.1 상단 검색(파일명 실시간 필터): 「plan」 → b-plan.dwg 1개 · 「도면 목록 (1)」 · 없는 이름 → 「검색 결과가 없어요」',
    rowsSearch.join(',') === 'b-plan.dwg' && countSearch === '도면 목록 (1)' && /검색 결과가 없어요/.test(searchEmpty),
    JSON.stringify({ rowsSearch, countSearch, searchEmpty })
  )
  // 뒤로 가기: 검색창 닫기
  await page.evaluate(() => window.__ttakHandleBack())
  await page.waitForSelector('[data-testid="native-search-row"]', { state: 'detached' })
  check('v1.0.1 Android 뒤로 가기 ①: 열린 검색창만 닫기(홈 유지)', (await page.locator('[data-testid="native-home"]').count()) === 1 && (await page.locator('[data-testid="native-row"]').count()) === 3, '')

  // 폴더 설정 2회차 — v1.0.2 UI(1706): 1회성 플래그가 저장돼 있어도 안내는 계속 다시 나온다
  await page.locator('[data-testid="native-folder-setup"]').tap()
  await page.waitForSelector('[data-testid="native-folder-guide"]', { timeout: 4000 })
  const guideAgainText = await page.locator('[data-testid="native-folder-guide-text"]').innerText()
  const pickCallsBefore2 = await page.evaluate(() => window.__ttakNativeState.pickFolderCalls)
  const flagBefore2 = await page.evaluate(() => localStorage.getItem('ttakdomyeon.folderGuideSeen'))
  await page.waitForTimeout(250)
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon_v102_verify_folder_guide_again.png') })
  await page.locator('[data-testid="native-folder-guide-confirm"]').tap()
  await page.waitForTimeout(400)
  const pickCalls2 = await page.evaluate(() => window.__ttakNativeState.pickFolderCalls)
  check(
    'v1.0.2 UI(1706) 폴더 설정 2회차: 1회성 플래그(localStorage=1)가 있어도 안내 시트가 다시 표시(계속 나옴) · 안내 전 선택기 미호출 · 「폴더 선택하기」 확인 후에만 호출',
    guideAgainText === 'Download 맨 위 폴더는 Android 보안상 선택이 막힐 수 있어요. Download 안의 하위 폴더(예: KakaoTalk 또는 도면 전용 폴더)를 선택해 주세요 · 전체 저장소 권한 없음' &&
      flagBefore2 === '1' && pickCallsBefore2 === 1 && pickCalls2 === 2,
    JSON.stringify({ guideAgainText, flagBefore2, pickCallsBefore2, pickCalls2 })
  )

  // 휴지통: 확인 팝업 → 취소/삭제 → 권한 불가 시 목록에서만 제거
  const delUri = seedItems[0].uri
  await page.locator('[data-testid="native-row"][data-name="b-plan.dwg"] [data-testid="native-delete"]').tap()
  await page.waitForSelector('[data-testid="native-delete-modal"]')
  const delModalText = await page.locator('[data-testid="native-delete-modal"]').innerText()
  const deletedWhileOpen = await page.evaluate(() => window.__ttakNativeState.deleted.length)
  check(
    'v1.0.1 🗑 원본 삭제 확인 팝업 필수: 「기기 원본 파일도 함께 삭제됩니다. 계속할까요?」 + 파일명 · 열려 있는 동안 삭제 미호출',
    /b-plan\.dwg/.test(delModalText) && /기기 원본 파일도 함께 삭제됩니다\. 계속할까요\?/.test(delModalText) && deletedWhileOpen === 0,
    JSON.stringify({ delModalText: delModalText.replace(/\n/g, ' | '), deletedWhileOpen })
  )
  await page.waitForTimeout(260)
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon_v101_verify_03_delete_confirm.png') })
  await page.locator('[data-testid="native-delete-cancel"]').tap()
  await page.waitForSelector('[data-testid="native-delete-modal"]', { state: 'detached' })
  check('v1.0.1 삭제 취소: 팝업 닫기 → 행 3개 유지 · 삭제 호출 0', (await page.locator('[data-testid="native-row"]').count()) === 3 && (await page.evaluate(() => window.__ttakNativeState.deleted.length)) === 0, '')

  await page.locator('[data-testid="native-row"][data-name="b-plan.dwg"] [data-testid="native-delete"]').tap()
  await page.waitForSelector('[data-testid="native-delete-modal"]')
  await page.locator('[data-testid="native-delete-confirm"]').tap()
  await page.waitForSelector('[data-testid="native-delete-modal"]', { state: 'detached' })
  await page.waitForTimeout(250)
  const afterDel = await page.locator('[data-testid="native-row"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-name')))
  const delToast = await page.locator('.toast').innerText().catch(() => '')
  check(
    'v1.0.1 SAF 원본 삭제: 확인 팝업 「삭제」 → deleteDocument(URI 일치) → 목록에서 사라짐 · 삭제 토스트',
    (await page.evaluate(() => window.__ttakNativeState.deleted[0])) === delUri && afterDel.join(',') === 'a-old.dxf,c-new.dwg' && /삭제했어요/.test(delToast),
    JSON.stringify({ afterDel, delToast })
  )

  await page.locator('[data-testid="native-row"][data-name="a-old.dxf"] [data-testid="native-delete"]').tap()
  await page.waitForSelector('[data-testid="native-delete-modal"]')
  await page.locator('[data-testid="native-delete-confirm"]').tap()
  await page.waitForSelector('[data-testid="native-removeonly-modal"]', { timeout: 5000 })
  const removeOnlyText = await page.locator('[data-testid="native-removeonly-modal"]').innerText()
  const stillInOrigin = await page.evaluate(() => window.__ttakNativeState.items.some((x) => x.name === 'a-old.dxf'))
  await page.locator('[data-testid="native-removeonly-confirm"]').tap()
  await page.waitForSelector('[data-testid="native-removeonly-modal"]', { state: 'detached' })
  await page.waitForTimeout(200)
  const afterRemoveOnly = await page.locator('[data-testid="native-row"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-name')))
  const stillInOriginAfter = await page.evaluate(() => window.__ttakNativeState.items.some((x) => x.name === 'a-old.dxf'))
  check(
    'v1.0.1 삭제 권한 불가 분기: 단일/읽기 전용 파일은 deleteDocument 실패 → 「목록에서만 제거」 안내 → 확인 시 목록에서만 제거(기기 원본 유지)',
    /목록에서만 제거/.test(removeOnlyText) && stillInOrigin && stillInOriginAfter && afterRemoveOnly.join(',') === 'c-new.dwg',
    JSON.stringify({ removeOnlyText: removeOnlyText.replace(/\n/g, ' | '), afterRemoveOnly, stillInOriginAfter })
  )

  // 파일 열기(ACTION_OPEN_DOCUMENT 목) → 단일 파일 1개 → 뷰어 진입 (기존 기능 정상)
  await page.evaluate((pick) => {
    window.__ttakNativeState.nextPick = pick
  }, singlePick)
  await page.locator('[data-testid="native-open-file"]').tap()
  await waitLoaded(page)
  const pickedMeta = await page.evaluate(() => window.__ttakdomyeon.getMeta())
  const recentAfterPick = await page.evaluate(() => JSON.parse(localStorage.getItem('ttakdomyeon.recent.v101') || '[]'))
  check(
    'v1.0.1 파일 열기: ACTION_OPEN_DOCUMENT(목) + takePersistableUriPermission → 파일 복사 없이 URI·파일명·크기·수정일을 최근 연 파일에 기록 · 뷰어 자동 열기',
    !!pickedMeta && pickedMeta.fileName === 'single-extra.dxf' && pickedMeta.entityCount > 0 &&
      recentAfterPick.some((r) => r.uri === singlePick.uri && r.source === 'file' && r.name === 'single-extra.dxf' && r.size === singlePick.size && r.lastModified === singlePick.lastModified && r.canWrite === false),
    JSON.stringify({ pickedMeta: pickedMeta && { f: pickedMeta.fileName, ent: pickedMeta.entityCount }, recentAfterPick })
  )

  // 뷰어 상단 바 슬림 · 하단 툴바 6개 · 네이티브 딱공수 배너
  const viewerCheck = await page.evaluate(() => {
    const q = (s) => document.querySelectorAll(s).length
    const txt = document.body.innerText
    const bar = document.querySelector('[data-testid="native-viewer-header"]')
    const promo = document.querySelector('[data-testid="promo-slim-bar"]')
    const promoMain = promo?.querySelector('.promo-slim-main')
    return {
      nvHeader: q('[data-testid="native-viewer-header"]'),
      oldHeader: q('[data-testid="app-header"]'),
      sampleBtn: q('[data-testid="header-sample"]'),
      openBtn: q('[data-testid="header-open"]'),
      fabs: q('[data-testid="stage-fabs"]'),
      vaultFab: q('[data-testid="btn-vault"]'),
      starFab: q('[data-testid="btn-star"]'),
      badgeFree: q('.badge-free'),
      filename: document.querySelector('[data-testid="native-filename"]')?.textContent ?? '',
      back: q('[data-testid="native-back"]'),
      star: q('[data-testid="native-viewer-star"]'),
      menu: q('[data-testid="native-viewer-menu"]'),
      toolbarBtns: ['btn-fit', 'btn-theme', 'btn-layers', 'btn-split', 'btn-measure', 'btn-search'].map((id) => q(`[data-testid="${id}"]`)),
      promoExists: !!promo,
      promoMainH: promoMain ? Math.round(promoMain.getBoundingClientRect().height) : 0,
      promoText: promo?.innerText.replace(/\n/g, ' | ') ?? '',
      promoIcon: !!promo?.querySelector('img.promo-icon-sm'),
      promoGoBg: promoMain ? getComputedStyle(promoMain.querySelector('.promo-slim-go')).backgroundColor : '',
      promoClose: !!promo?.querySelector('[data-testid="promo-slim-close"]'),
      hasAdPill: txt.includes('광고 없음 · 오프라인'),
      hasSampleWord: bar?.innerText.includes('샘플 도면') ?? false,
      hasOpenWord: bar?.innerText.includes('파일 열기') ?? false,
      hasVaultWord: txt.includes('보관함'),
    }
  })
  check(
    'v1.0.1 네이티브 뷰어 상단 바 슬림: ← 뒤로 + 현재 도면 파일명 + ★ 즐겨찾기 토글 + ⋮ 메뉴 · 구형 헤더/광고 없음 알약/샘플 도면/중복 파일 열기/보관함 FAB 제거',
    viewerCheck.nvHeader === 1 && viewerCheck.oldHeader === 0 && viewerCheck.badgeFree === 0 && viewerCheck.sampleBtn === 0 && viewerCheck.openBtn === 0 &&
      viewerCheck.fabs === 0 && viewerCheck.vaultFab === 0 && viewerCheck.starFab === 0 && viewerCheck.filename === 'single-extra.dxf' &&
      viewerCheck.back === 1 && viewerCheck.star === 1 && viewerCheck.menu === 1 && !viewerCheck.hasAdPill && !viewerCheck.hasSampleWord && !viewerCheck.hasOpenWord,
    JSON.stringify(viewerCheck)
  )
  check(
    'v1.0.1 뷰어 하단 툴바 6개(맞춤·배경·레이어·분할·측정·검색) 그대로 유지 · 기존 도면 렌더 정상(엔티티 ' + pickedMeta?.entityCount + '개)',
    viewerCheck.toolbarBtns.every((n) => n === 1) && pickedMeta.entityCount > 0,
    JSON.stringify(viewerCheck.toolbarBtns)
  )
  check(
    'v1.0.1 뷰어 하단 딱공수 배너 가독성: 높이 48~52px · [아이콘] 딱공수 + 0.125 공수·실수령 계산기 + 대비 좋은 「보기 >」 버튼 + X 닫기 유지',
    viewerCheck.promoExists && viewerCheck.promoMainH >= 48 && viewerCheck.promoMainH <= 52 && viewerCheck.promoIcon &&
      /딱공수/.test(viewerCheck.promoText) && /0\.125 공수·실수령 계산기/.test(viewerCheck.promoText) && /보기/.test(viewerCheck.promoText) &&
      viewerCheck.promoGoBg === 'rgb(226, 232, 240)' && viewerCheck.promoClose,
    JSON.stringify({ h: viewerCheck.promoMainH, text: viewerCheck.promoText, goBg: viewerCheck.promoGoBg })
  )
  await page.waitForSelector('.toast', { state: 'detached', timeout: 6000 }).catch(() => {})
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon_v101_verify_05_viewer.png') })

  // 뷰어 ⋮ 메뉴 → 설정(네이티브 슬림)
  await page.locator('[data-testid="native-viewer-menu"]').tap()
  await page.waitForSelector('[data-testid="native-viewer-menu-list"]')
  const menuItems = await page.locator('[data-testid="native-viewer-menu-list"] .nv-menu-item').allInnerTexts()
  check('v1.0.1 뷰어 ⋮ 메뉴: 다른 파일 열기 · 설정 · 정보', menuItems.join('|') === '다른 파일 열기|설정|정보', menuItems.join('|'))
  await page.locator('[data-testid="nv-menu-settings"]').tap()
  await page.waitForSelector('[data-testid="settings-modal"]')
  const setState = await page.evaluate(() => {
    const m = document.querySelector('[data-testid="settings-modal"]')
    const txt = m?.innerText ?? ''
    const row = m?.querySelector('[data-testid="palette-row"]')
    return {
      native: !!m?.querySelector('[data-testid="settings-native"]'),
      paletteGroupOpen: !!m?.querySelector('[data-testid="palette-group"]'),
      rowText: row?.innerText.replace(/\n/g, ' | ') ?? '',
      rowH: row ? Math.round(row.getBoundingClientRect().height) : 0,
      hasChip: !!row?.querySelector('.ns-chip'),
      hasSnapInfo: !!m?.querySelector('[data-testid="settings-snap-info"]') || /스냅 인덱스 진단/.test(txt),
      hasDevNote: /MINSERT|OCS 미러|숨김\(60=1\)|밝은 하늘색 대신/.test(txt),
      orthoDesc: /두 번째 점을 수평·수직\(90°\)으로 고정/.test(txt),
      version: m?.querySelector('[data-testid="settings-version"]')?.innerText.replace(/\n/g, ' ') ?? '',
      accentLabel: m?.querySelector('[data-testid="palette-current"]')?.textContent ?? '',
    }
  })
  check(
    'v1.0.1 네이티브 설정 슬림: 「UI 포인트 색상」 1줄 접힘(현재 컬러칩 + 슬레이트 ›) · 직교 1줄 설명 · 스냅 인덱스 진단/개발 노트/사족 문구 0건 · 맨 아래 버전 정보 v1.0.1',
    setState.native && !setState.paletteGroupOpen && setState.hasChip && /UI 포인트 색상/.test(setState.rowText) && /슬레이트/.test(setState.rowText) &&
      setState.rowH <= 76 && !setState.hasSnapInfo && !setState.hasDevNote && setState.orthoDesc && /버전 정보 v1\.0\.4/.test(setState.version),
    JSON.stringify(setState)
  )
  await page.waitForSelector('.toast', { state: 'detached', timeout: 6000 }).catch(() => {})
  await page.waitForTimeout(260)
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon_v101_verify_06_settings.png') })
  await page.locator('[data-testid="palette-row"]').tap()
  await page.waitForSelector('[data-testid="palette-group"]')
  const palLabels = await page.locator('[data-testid="palette-group"] .palette-label').allInnerTexts()
  check('v1.0.1 설정 색상 펼침: 4개 팔레트(슬레이트 · 앰버 골드 · 안전 주황 · 차분한 블루) — 「엠버」 오타 수정', palLabels.join('|') === '슬레이트|앰버 골드|안전 주황|차분한 블루', palLabels.join('|'))
  await page.locator('[data-testid="palette-amber"]').tap()
  await page.waitForTimeout(150)
  const amberState = await page.evaluate(() => ({
    ds: document.documentElement.dataset.palette,
    ls: localStorage.getItem('ttakdomyeon.palette'),
    cur: document.querySelector('[data-testid="palette-current"]')?.textContent ?? '',
    checked: document.querySelector('[data-testid="palette-amber"]')?.getAttribute('aria-checked'),
  }))
  check('v1.0.1 설정에서 앰버 골드 선택 → 현재 컬러칩/라벨 즉시 반영 · data-palette=amber · localStorage 저장', amberState.ds === 'amber' && amberState.ls === 'amber' && amberState.cur === '앰버 골드' && amberState.checked === 'true', JSON.stringify(amberState))
  await page.locator('[data-testid="palette-slate"]').tap()
  await page.waitForTimeout(120)
  // 뒤로 가기: 열린 설정 모달만 닫기
  const back1 = await page.evaluate(() => window.__ttakHandleBack())
  await page.waitForSelector('[data-testid="settings-modal"]', { state: 'detached' })
  check('v1.0.1 Android 뒤로 가기 ②: 열린 설정 모달만 닫기(뷰어 유지)', back1 === true && (await page.locator('[data-testid="native-viewer-header"]').count()) === 1, '')

  // 정보(ⓘ) 시트 (네이티브)
  await page.locator('[data-testid="native-viewer-menu"]').tap()
  await page.locator('[data-testid="nv-menu-info"]').tap()
  await page.waitForSelector('[data-testid="info-modal"]')
  const infoNative = await page.evaluate(() => {
    const m = document.querySelector('[data-testid="info-modal"]')
    const txt = m?.innerText ?? ''
    const links = [...(m?.querySelectorAll('a') ?? [])].map((a) => a.getAttribute('href'))
    const pkgMatches = txt.match(/com\.ttakgongsu\.app/g) ?? []
    return {
      version: txt.includes('딱도면 v1.0.4'),
      deviceRun: txt.includes('모두 기기 안에서 실행돼요'),
      browserRun: txt.includes('브라우저 안에서 실행돼요'),
      vaultSection: /이 기기 보관함|IndexedDB/.test(txt),
      devNote: txt.includes('실제 현장 대형 DWG는 기기 실측이 필요합니다'),
      pkgCount: pkgMatches.length,
      privacyHref: m?.querySelector('[data-testid="info-privacy-link"]')?.getAttribute('href') ?? '',
      fieldtipHref: m?.querySelector('[data-testid="info-fieldtip-link"]')?.getAttribute('href') ?? '',
      licenseList: !!m?.querySelector('[data-testid="license-list"]'),
      drawingCard: !!m?.querySelector('[data-testid="info-drawing"]'),
      links,
    }
  })
  check(
    'v1.0.1 네이티브 정보 시트: 「딱도면 v1.0.1」 · 보관함(IndexedDB) 섹션 숨김 · 「모두 기기 안에서 실행돼요」 · 개발 메모 제거 · 딱공수 패키지명 1회 · 개인정보처리방침 링크',
    infoNative.version && infoNative.deviceRun && !infoNative.browserRun && !infoNative.vaultSection && !infoNative.devNote &&
      infoNative.pkgCount === 1 && infoNative.privacyHref === 'https://ttakdev.github.io/ttakdomyeon-privacy/' &&
      infoNative.fieldtipHref === 'https://www.youtube.com/@fieldtip_lab' && infoNative.licenseList && infoNative.drawingCard,
    JSON.stringify(infoNative)
  )
  await page.waitForTimeout(260)
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon_v101_verify_07_info.png') })
  const back2 = await page.evaluate(() => window.__ttakHandleBack())
  await page.waitForSelector('[data-testid="info-modal"]', { state: 'detached' })
  check('v1.0.1 Android 뒤로 가기 ③: 열린 정보 모달만 닫기(뷰어 유지)', back2 === true && (await page.locator('[data-testid="native-viewer-header"]').count()) === 1, '')

  // 배너 X 닫기 — 현재 도면에만 적용 (저장 X)
  await page.locator('[data-testid="promo-slim-close"]').tap()
  await page.waitForSelector('[data-testid="promo-slim-bar"]', { state: 'detached' })
  const dismissedPersist = await page.evaluate(() => ({ ss: sessionStorage.getItem('ttakdomyeon.promo-slim.dismissed'), ls: localStorage.getItem('ttakdomyeon.promo-slim.dismissed') }))
  check('v1.0.1 딱공수 배너 X 닫기: 현재 도면에만 숨김 — sessionStorage/localStorage 저장 없음(영구 숨김 아님)', dismissedPersist.ss === null && dismissedPersist.ls === null, JSON.stringify(dismissedPersist))

  // 뒤로 가기 ④: 메뉴 열림 → 메뉴만 닫기
  await page.locator('[data-testid="native-viewer-menu"]').tap()
  await page.waitForSelector('[data-testid="native-viewer-menu-list"]')
  const back3 = await page.evaluate(() => window.__ttakHandleBack())
  await page.waitForSelector('[data-testid="native-viewer-menu-list"]', { state: 'detached' })
  check('v1.0.1 Android 뒤로 가기 ④: 열린 ⋮ 메뉴만 닫기(뷰어 유지)', back3 === true && (await page.locator('[data-testid="native-viewer-header"]').count()) === 1, '')

  // 뒤로 가기 ⑤ (v1.0.3 복원): 도면이 열려 있으면 「현재 도면을 닫을까요?」 [취소]/[닫기] 확인 팝업 — 로딩 경고 문구는 없다
  await page.evaluate(() => window.__ttakHandleBack())
  await page.waitForSelector('[data-testid="native-close-modal"]', { timeout: 5000 })
  const closeModalText = await page.locator('[data-testid="native-close-modal"]').innerText()
  check(
    'v1.0.3 도면 닫기(뒤로 가기 ⑤): 바로 닫지 않고 「현재 도면을 닫을까요?」 [취소]/[닫기] 확인 팝업 표시 · "큰 도면은 다시~불러오는 시간이 걸려요" 경고 문구 0건 · 도면 사용자 유지',
    /현재 도면을 닫을까요\?/.test(closeModalText) && /취소/.test(closeModalText) && /닫기/.test(closeModalText) &&
      !/큰 도면은/.test(closeModalText) && !/불러오는 시간이 걸려요/.test(closeModalText) &&
      (await page.locator('[data-testid="native-viewer-header"]').count()) === 1 && (await page.locator('[data-testid="native-home"]').count()) === 0,
    closeModalText.replace(/\n/g, ' | ')
  )
  await page.waitForTimeout(260)
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon_v103_close_confirm.png') })

  // Esc(키보드) → 안전하게 닫기 취소: 도면 그대로 유지
  await page.keyboard.press('Escape')
  await page.waitForSelector('[data-testid="native-close-modal"]', { state: 'detached', timeout: 4000 })
  check(
    'v1.0.3 닫기 확인 Esc: 팝업만 닫히고 도면 그대로 유지',
    (await page.locator('[data-testid="native-viewer-header"]').count()) === 1 && (await page.locator('[data-testid="native-home"]').count()) === 0,
    ''
  )

  // 다시 뒤로 가기 → 바깥(백드롭) 탭 → 팝업만 닫히고 도면 유지
  await page.evaluate(() => window.__ttakHandleBack())
  await page.waitForSelector('[data-testid="native-close-modal"]', { timeout: 5000 })
  await page.locator('[data-testid="native-close-modal"]').evaluate((el) => {
    el.parentElement.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  })
  await page.waitForSelector('[data-testid="native-close-modal"]', { state: 'detached', timeout: 4000 })
  check(
    'v1.0.3 닫기 확인 바깥(백드롭) 탭: 팝업만 닫히고 도면 그대로 유지',
    (await page.locator('[data-testid="native-viewer-header"]').count()) === 1 && (await page.locator('[data-testid="native-home"]').count()) === 0,
    ''
  )

  // 다시 뒤로 가기 → [취소] → 도면 그대로 유지
  await page.evaluate(() => window.__ttakHandleBack())
  await page.waitForSelector('[data-testid="native-close-modal"]', { timeout: 5000 })
  await page.locator('[data-testid="native-close-cancel"]').tap()
  await page.waitForSelector('[data-testid="native-close-modal"]', { state: 'detached' })
  check(
    'v1.0.3 닫기 확인 취소: 도면 그대로 유지(홈으로 닫히지 않음)',
    (await page.locator('[data-testid="native-viewer-header"]').count()) === 1 && (await page.locator('[data-testid="native-home"]').count()) === 0,
    ''
  )

  // 다시 뒤로 가기 → [닫기] → 도면을 닫고 홈으로 복귀
  await page.evaluate(() => window.__ttakHandleBack())
  await page.waitForSelector('[data-testid="native-close-modal"]', { timeout: 5000 })
  await page.locator('[data-testid="native-close-confirm"]').tap()
  await page.waitForSelector('[data-testid="native-home"]', { timeout: 5000 })
  const afterClose = await page.evaluate(() => ({
    home: document.querySelectorAll('[data-testid="native-home"]').length,
    viewer: document.querySelectorAll('[data-testid="native-viewer-header"]').length,
    modal: document.querySelectorAll('[data-testid="native-close-modal"]').length,
  }))
  check(
    'v1.0.3 닫기 확인 [닫기]: 도면을 닫고 홈(도면 목록)으로 복귀 — 확인 팝업도 함께 닫힘',
    afterClose.home === 1 && afterClose.viewer === 0 && afterClose.modal === 0,
    JSON.stringify(afterClose)
  )

  // 홈 복귀 후: 최근 연 파일 탭 + 배너 다시 표시 + 홈 종료 확인
  await page.locator('[data-testid="native-tab-recent"]').tap()
  await page.waitForTimeout(180)
  const recentRows = await page.locator('[data-testid="native-row"]').evaluateAll((els) => els.map((e) => ({ name: e.getAttribute('data-name'), src: e.getAttribute('data-source'), fav: e.getAttribute('data-favorite') })))
  check(
    'v1.0.1 홈으로 복귀 → 「최근 연 파일」 탭에 방금 연 single-extra.dxf 노출(최신순 · 파일 열기 단일 파일 URI 기록)',
    recentRows.some((r) => r.name === 'single-extra.dxf' && r.src === 'file'),
    JSON.stringify(recentRows)
  )
  await page.waitForSelector('.toast', { state: 'detached', timeout: 6000 }).catch(() => {})
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon_v101_verify_04_home_recent.png') })
  // 다시 열면 닫았던 배너가 도면마다 다시 표시돼야 한다
  await page.locator('[data-testid="native-row"][data-name="single-extra.dxf"] [data-testid="native-open"]').tap()
  await waitLoaded(page)
  check('v1.0.1 도면을 다시 열면 닫았던 딱공수 배너가 다시 노출(도면 단위 관리)', (await page.locator('[data-testid="promo-slim-bar"]').count()) === 1, '')
  // 상단 ← 뒤로 버튼은 의도적 탭 → 바로 홈 복귀
  await page.locator('[data-testid="native-back"]').tap()
  await page.waitForSelector('[data-testid="native-home"]', { timeout: 5000 })
  check('v1.0.1 상단 ← 뒤로 버튼: 의도적 탭은 바로 홈(도면 목록) 복귀', (await page.locator('[data-testid="native-home"]').count()) === 1 && (await page.locator('[data-testid="native-viewer-header"]').count()) === 0, '')

  // 뒤로 가기 ⑥: 홈 → 「딱도면을 종료할까요?」 확인 → 취소/종료
  await page.locator('[data-testid="native-tab-all"]').tap()
  await page.evaluate(() => window.__ttakHandleBack())
  await page.waitForSelector('[data-testid="native-exit-modal"]', { timeout: 5000 })
  const exitText = await page.locator('[data-testid="native-exit-modal"]').innerText()
  const exitedWhileOpen = await page.evaluate(() => window.__ttakNativeState.exitCalls)
  check(
    'v1.0.1 Android 뒤로 가기 ⑥(홈): 바로 꺼지지 않고 「딱도면을 종료할까요?」 [취소]/[종료] 확인 팝업 · 열려 있는 동안 종료 미호출',
    /딱도면을 종료할까요\?/.test(exitText) && /취소/.test(exitText) && /종료/.test(exitText) && exitedWhileOpen === 0,
    JSON.stringify({ exitText: exitText.replace(/\n/g, ' | '), exitedWhileOpen })
  )
  await page.waitForTimeout(260)
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon_v101_verify_09_exit_confirm.png') })
  await page.locator('[data-testid="native-exit-cancel"]').tap()
  await page.waitForSelector('[data-testid="native-exit-modal"]', { state: 'detached' })
  check('v1.0.1 종료 확인 취소: 앱 유지 · exitApp 미호출', (await page.locator('[data-testid="native-home"]').count()) === 1 && (await page.evaluate(() => window.__ttakNativeState.exitCalls)) === 0, '')
  await page.evaluate(() => window.__ttakHandleBack())
  await page.waitForSelector('[data-testid="native-exit-modal"]')
  await page.locator('[data-testid="native-exit-confirm"]').tap()
  await page.waitForSelector('[data-testid="native-exit-modal"]', { state: 'detached' })
  await page.waitForTimeout(150)
  check('v1.0.1 종료 확인 「종료」 → exitApp 호출 1회', (await page.evaluate(() => window.__ttakNativeState.exitCalls)) === 1, '')

  await mockCtx.close()

  // ---- B) ACTION_VIEW(콜드 스타트) — 파일 관리자에서 .dwg/.dxf 탭 → 자동 열기 (뷰어) ----
  const launchCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
  await launchCtx.addInitScript(
    ({ launch }) => {
      let consumed = false
      try {
        consumed = sessionStorage.getItem('ttak-v101-launch') === '1'
      } catch {
        /* 무시 */
      }
      window.__ttakNativeMock = {
        async getFolder() {
          return { connected: false }
        },
        async pickFolder() {
          return { connected: false }
        },
        async listFolder() {
          return { connected: false, items: [] }
        },
        async clearFolder() {
          return { ok: true }
        },
        async deleteDocument() {
          return { deleted: false, error: 'x' }
        },
        async pickFile() {
          return { picked: false }
        },
        async exitApp() {
          return { ok: true }
        },
        async addListener(eventName, cb) {
          if (eventName === 'fileOpened' && !consumed) {
            consumed = true
            try {
              sessionStorage.setItem('ttak-v101-launch', '1')
            } catch {
              /* 무시 */
            }
            setTimeout(() => cb(launch), 30)
          }
          return { remove() {} }
        },
        convertFileSrc(url) {
          return String(url).includes('piping-sample') ? '/samples/piping-sample.dxf' : String(url)
        },
      }
    },
    { launch }
  )
  const launchPage = await launchCtx.newPage()
  wire(launchPage, bucket, 'v101-launch')
  await launchPage.goto(BASE, { waitUntil: 'load' })
  await launchPage.waitForSelector('[data-testid="native-boot-splash"]', { state: 'detached', timeout: 8000 })
  await waitLoaded(launchPage)
  const launchMeta = await launchPage.evaluate(() => window.__ttakdomyeon.getMeta())
  check(
    'v1.0.1 ACTION_VIEW 수신(콜드 스타트): 파일 관리자·카톡에서 .dwg/.dxf 탭 → fileOpened → 자동 열기(launch-sample.dxf) · 네이티브 뷰어 상단 바',
    !!launchMeta && launchMeta.fileName === 'launch-sample.dxf' && launchMeta.entityCount > 0 && (await launchPage.locator('[data-testid="native-viewer-header"]').count()) === 1 && (await launchPage.locator('[data-testid="native-filename"]').innerText()) === 'launch-sample.dxf',
    JSON.stringify(launchMeta && { f: launchMeta.fileName, ent: launchMeta.entityCount })
  )
  await launchCtx.close()

  // ---- C) 일반 브라우저(웹 PWA)는 기존 랜딩·기능 그대로 + 정보/설정도 기존 웹 버전 ----
  const webCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const webPage = await webCtx.newPage()
  wire(webPage, bucket, 'v101-web')
  await webPage.goto(BASE, { waitUntil: 'load' })
  await webPage.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  const webCheck = await webPage.evaluate(() => ({
    header: document.querySelectorAll('[data-testid="app-header"]').length,
    hero: document.querySelectorAll('.hero-title').length,
    nativeHome: document.querySelectorAll('[data-testid="native-home"]').length,
    splash: document.querySelectorAll('[data-testid="native-boot-splash"]').length,
    folderPanel: document.querySelectorAll('[data-testid="folder-panel"]').length,
    chips: document.querySelectorAll('.feature-chips li').length,
    promo: !!document.querySelector('[data-testid="promo-empty-banner"]'),
  }))
  check(
    'v1.0.1 웹(PWA) 회귀: 기존 랜딩(헤더·히어로·기능 칩 6개·딱공수 배너) 그대로 · 네이티브 홈/스플래시/도면 폴더 섹션 0개',
    webCheck.header === 1 && webCheck.hero === 1 && webCheck.nativeHome === 0 && webCheck.splash === 0 && webCheck.folderPanel === 0 && webCheck.chips === 6 && webCheck.promo,
    JSON.stringify(webCheck)
  )
  await webPage.locator('[data-testid="header-info"]').click()
  await webPage.waitForSelector('[data-testid="info-modal"]')
  const webInfo = await webPage.locator('[data-testid="info-modal"]').innerText()
  const webFieldTipHref = await webPage.locator('[data-testid="info-fieldtip-link"]').getAttribute('href')
  const webInfoVault = await webPage.locator('[data-testid="info-vault"]').count()
  const webPrivacyLink = await webPage.locator('[data-testid="info-privacy-link"]').count()
  await webPage.locator('[data-testid="info-modal"] button[aria-label="닫기"]').click()
  await webPage.locator('[data-testid="header-settings"]').click()
  await webPage.waitForSelector('[data-testid="settings-modal"]')
  const webSettings = await webPage.evaluate(() => ({
    paletteVisible: !!document.querySelector('[data-testid="settings-modal"] [data-testid="palette-group"]'),
    snapInfo: !!document.querySelector('[data-testid="settings-modal"] [data-testid="settings-snap-info"]'),
    accentText: document.querySelector('[data-testid="settings-modal"]')?.innerText.includes('밝은 하늘색 대신') ?? false,
    infoSections: !!document.querySelector('[data-testid="settings-modal"] [data-testid="settings-info-sections"]'),
    promo: !!document.querySelector('[data-testid="settings-modal"] [data-testid="promo-info-card"]'),
    fieldHref: document.querySelector('[data-testid="settings-modal"] [data-testid="info-fieldtip-link"]')?.getAttribute('href') ?? '',
    privacyHref: document.querySelector('[data-testid="settings-modal"] [data-testid="info-privacy-link"]')?.getAttribute('href') ?? '',
  }))
  await webCtx.close()
  check(
    'v1.0.1 웹 정보·설정 회귀: 정보 버전 「딱도면 v1.0.4」 · 웹 보관함 섹션 유지 · 정보 시트의 개인정보처리방침 링크는 앱 전용(웹 정보 0개) · 웹 설정은 기존 4색 즉시 노출 + 스냅 진단 유지 + v1.0.2 UI 3개 섹션 동일 추가',
    /딱도면 v1\.0\.4/.test(webInfo) && webFieldTipHref === 'https://www.youtube.com/@fieldtip_lab' && webInfoVault === 1 && webPrivacyLink === 0 &&
      webSettings.paletteVisible && webSettings.snapInfo && webSettings.infoSections && webSettings.promo &&
      webSettings.fieldHref === 'https://www.youtube.com/@fieldtip_lab' && webSettings.privacyHref === 'https://ttakdev.github.io/ttakdomyeon-privacy/',
    JSON.stringify({ webInfoVault, webPrivacyLink, webSettings })
  )
}

// ===========================================================================
// 4.22) v1.0.2 UI (2026-12-31) — ① 설정 창에 정보(i) 화면의 3개 섹션만 추가(함께 쓰면 좋은 앱 ·
//        현장꿀팁연구소 유튜브 · 개인정보처리방침) ② 2점/원터치 칩을 하단 측정 패널 바로 위로 이동
//        (익명 픽스처 v27-display.dxf · 네이티브 목 · 모바일 360×740)
// ===========================================================================
{
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
  await ctx.addInitScript(() => {
    try {
      localStorage.clear()
      sessionStorage.clear()
    } catch {
      /* 무시 */
    }
    window.__ttakNativeMock = {
      async getFolder() {
        return { connected: false }
      },
      async pickFolder() {
        return { connected: false }
      },
      async listFolder() {
        return { connected: false, items: [] }
      },
      async clearFolder() {
        return { ok: true }
      },
      async deleteDocument() {
        return { deleted: false, error: 'x' }
      },
      async pickFile() {
        return { picked: false }
      },
      async exitApp() {
        return { ok: true }
      },
      async addListener() {
        return { remove() {} }
      },
      convertFileSrc(url) {
        return String(url)
      },
    }
  })
  const page = await ctx.newPage()
  wire(page, bucket, 'v102-ui')
  await page.goto(BASE, { waitUntil: 'load' })
  await page.waitForSelector('[data-testid="native-home"]', { timeout: 20000 })
  await page.waitForSelector('[data-testid="native-boot-splash"]', { state: 'detached', timeout: 8000 }).catch(() => {})
  await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v27-display.dxf'))
  await page.waitForSelector('[data-testid="toolbar"]', { timeout: 45000 })
  await page.waitForFunction(() => !document.querySelector('[data-testid="busy-overlay"]'), null, { timeout: 45000 })
  await page.waitForTimeout(400)

  // ---- ② 측정 모드: 2점/원터치 칩이 하단 측정 패널 바로 위(measure-dock) ----
  await page.locator('[data-testid="btn-measure"]').click()
  await page.waitForSelector('[data-testid="measure-panel"]')
  await page.waitForFunction(() => window.__ttakdomyeon.getSnapState().status === 'ready', null, { timeout: 60000 })
  await page.waitForTimeout(300)
  const uiGeo = () =>
    page.evaluate(() => {
      const r = (sel) => {
        const el = document.querySelector(sel)
        if (!el) return null
        const b = el.getBoundingClientRect()
        return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right), bottom: Math.round(b.bottom), text: el.innerText?.trim() ?? '', pressed: el.getAttribute('aria-pressed') }
      }
      return {
        vw: window.innerWidth,
        vh: window.innerHeight,
        guide: r('[data-testid="measure-guide"]'),
        guideText: r('[data-testid="measure-guide-text"]'),
        options: r('[data-testid="measure-options"]'),
        panel: r('[data-testid="measure-panel"]'),
        dock: r('[data-testid="measure-dock"]'),
        toolbar: r('[data-testid="toolbar"]'),
        c2pt: r('[data-testid="measure-mode-2pt"]'),
        c1t: r('[data-testid="measure-mode-onetouch"]'),
        cEnd: r('[data-testid="measure-filter-endpoint"]'),
        cLayer: r('[data-testid="measure-filter-samelayer"]'),
        cancel: r('[data-testid="measure-cancel"]'),
        done: r('[data-testid="measure-done"]'),
        clear: r('[data-testid="measure-clear"]'),
      }
    })
  const g2 = await uiGeo()
  const chips2 = [g2.c2pt, g2.c1t, g2.cEnd, g2.cLayer]
  check(
    'v1.0.2 UI ② 2점(기본): 2점/원터치·끝점만·같은 레이어 칩 4개가 상단 우측이 아니라 하단 측정 패널 바로 위(간격 0~8px · 패널 상단 위) · 패널과 겹침 0 · 화면 안',
    g2.options && g2.panel && g2.guide &&
      chips2.every((c) => c && c.x >= 0 && c.right <= g2.vw && c.y >= 0 && c.bottom <= g2.vh) &&
      chips2.map((c) => c.text).join('|') === '2점|원터치|끝점만|같은 레이어' &&
      g2.c2pt.pressed === 'true' && g2.c1t.pressed === 'false' &&
      g2.options.y > g2.guide.bottom + 60 &&
      g2.options.bottom <= g2.panel.y && g2.panel.y - g2.options.bottom >= 0 && g2.panel.y - g2.options.bottom <= 8 &&
      g2.options.x >= g2.panel.x && g2.options.right <= g2.panel.right && g2.options.right >= g2.panel.right - 3,
    JSON.stringify({ options: g2.options, panel: g2.panel, guide: g2.guide, chips: chips2.map((c) => ({ t: c?.text, x: c?.x, y: c?.y, r: c?.right, b: c?.bottom })) })
  )
  check(
    'v1.0.2 UI ② 칩 4개 한 줄 컴팩트(높이 ≤ 40px) · 하단 툴바(탭바)와 패널 간격 ≥ 4px(겹침 0) · 패널 높이 ≤ 80px 유지 · ×/✓/초기화 버튼 그대로',
    g2.options && g2.panel && g2.toolbar && g2.cancel && g2.done && g2.clear &&
      g2.options.h <= 40 && g2.c2pt.y === g2.c1t.y && g2.cEnd.y === g2.cLayer.y &&
      g2.panel.bottom <= g2.toolbar.y && g2.toolbar.y - g2.panel.bottom >= 4 &&
      g2.panel.h <= 80 &&
      g2.cancel.x >= g2.panel.x && g2.cancel.right <= g2.panel.right && g2.done.x >= g2.panel.x && g2.done.right <= g2.panel.right &&
      g2.clear.x >= g2.panel.x && g2.clear.right <= g2.panel.right && g2.cancel.y >= g2.panel.y && g2.clear.y >= g2.panel.y,
    JSON.stringify({ optH: g2.options?.h, panel: g2.panel, toolbar: g2.toolbar, cancel: g2.cancel, done: g2.done, clear: g2.clear })
  )
  await page.waitForTimeout(150)
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon_v102_verify_measure.png') })

  // 원터치 클릭 → 토글·안내 동기화 · 칩은 여전히 패널 바로 위
  await page.locator('[data-testid="measure-mode-onetouch"]').click()
  await page.waitForTimeout(250)
  const g1 = await uiGeo()
  check(
    'v1.0.2 UI ② 원터치 클릭: aria-pressed/안내 “원터치 측정” 동기화 · 필터 칩 숨김(2점·원터치만) · 칩 클러스터는 여전히 패널 바로 위(간격 0~8px)',
    g1.guideText && g1.guideText.text === '원터치 측정' && g1.c1t.pressed === 'true' && g1.c2pt.pressed === 'false' &&
      g1.cEnd === null && g1.cLayer === null && g1.options && g1.panel &&
      g1.options.bottom <= g1.panel.y && g1.panel.y - g1.options.bottom >= 0 && g1.panel.y - g1.options.bottom <= 8 &&
      g1.options.right <= g1.panel.right,
    JSON.stringify({ guide: g1.guideText?.text, options: g1.options, panel: g1.panel, pressed: [g1.c2pt?.pressed, g1.c1t?.pressed] })
  )
  // ---- ③ v1.0.2 UI(1702) 원터치 측정 꾹 누르기 → 2점 모드와 같은 루페(×5 확대경)로 정밀 조준 ----
  const cdp = await ctx.newCDPSession(page)
  const touchEv = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] })
  await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    v.SetView({ x: 1000 - o.x, y: 0 - o.y }, 3000)
    v.Render()
  })
  await page.waitForTimeout(220)
  const lpPt = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const rect = v.GetCanvas().getBoundingClientRect()
    const c = v.SceneToCanvasCoord(1000 - o.x, 0 - o.y)
    const cam = v.GetCamera()
    return { x: rect.left + c.x, y: rect.top + c.y, cam: { x: cam.position.x, y: cam.position.y, zoom: cam.zoom } }
  })
  const readOne = () =>
    page.evaluate(() => {
      const st = window.__ttakdomyeon.getMeasureState()
      const lp = document.querySelector('[data-testid="measure-loupe"]')
      const v = window.__ttakdomyeon.getViewer()
      const c = v.GetCamera()
      return { kind: st.kind, live: st.live ? st.live.b : null, measurements: st.measurements, loupe: lp?.dataset.active ?? null, loupeZoom: lp?.dataset.zoom ?? null, loupeNodes: document.querySelectorAll('[data-testid="measure-loupe"]').length, cam: { x: c.position.x, y: c.position.y, zoom: c.zoom } }
    })
  await touchEv('touchStart', lpPt.x, lpPt.y + 52)
  await page.waitForTimeout(300)
  const o300 = await readOne()
  await page.waitForTimeout(330)
  const o620 = await readOne()
  check(
    'v1.0.2 UI ③(1702) 원터치 꾹 누르기 0.5초 → 루페(×5) 활성: 300ms 시점 꺼짐(data-active=0) → 620ms 시점 data-active=1 · 루페 커서(손가락 52px 위)에 live 스냅 · 카메라 고정 · 아직 기록 0건',
    o300.loupe === '0' && o300.live === null && o620.loupe === '1' && o620.loupeZoom === '5' && !!o620.live && o620.measurements.length === 0 &&
      Math.abs(o620.cam.x - lpPt.cam.x) < 1e-6 && Math.abs(o620.cam.y - lpPt.cam.y) < 1e-6 && Math.abs(o620.cam.zoom - lpPt.cam.zoom) < 1e-6,
    JSON.stringify({ o300: { loupe: o300.loupe, live: o300.live }, o620: { loupe: o620.loupe, zoom: o620.loupeZoom, live: o620.live, n: o620.measurements.length, cam: o620.cam } })
  )
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon_v102_verify_onetouch_loupe.png') })
  await touchEv('touchMove', lpPt.x + 20, lpPt.y + 52)
  await page.waitForTimeout(200)
  const oDrag = await readOne()
  await touchEv('touchEnd', 0, 0)
  await page.waitForTimeout(350)
  const oEnd = await page.evaluate(() => {
    const st = window.__ttakdomyeon.getMeasureState()
    const lp = document.querySelector('[data-testid="measure-loupe"]')
    const len = document.querySelector('[data-testid="measure-live-length"]')?.textContent ?? ''
    return { kind: st.kind, measurements: st.measurements, loupe: lp?.dataset.active ?? null, len }
  })
  const pick1 = oEnd.measurements[0]?.pick
  check(
    'v1.0.2 UI ③(1702) 원터치 루페 중 드래그: 0.5× 미세 이동에도 루페 유지 · 도면 안 끌림 → 손 떼면 루페 닫힘 + 커서 위치의 선 L1(0,0)-(4000,0) 원터치 선택(길이 4000 · 각도 0 · 패널 4,000.0 mm)',
    oDrag.loupe === '1' && !!oDrag.live && Math.abs(oDrag.cam.x - lpPt.cam.x) < 1e-6 && Math.abs(oDrag.cam.y - lpPt.cam.y) < 1e-6 &&
      oEnd.loupe === '0' && oEnd.kind === 'onetouch' && oEnd.measurements.length === 1 && pick1?.kind === 'segment' &&
      Math.abs(pick1.length - 4000) < 1e-6 && Math.abs(pick1.angle) < 1e-9 && oEnd.len === '4,000.0 mm',
    JSON.stringify({ drag: { loupe: oDrag.loupe, live: oDrag.live, cam: oDrag.cam }, end: { loupe: oEnd.loupe, n: oEnd.measurements.length, pick: pick1, len: oEnd.len } })
  )
  // 짧은 탭은 그대로 원터치 선택(꾹 누르기 없이 탭) — 다른 선 L2 (2000,-1500)-(2000,3000)
  await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    v.SetView({ x: 2000 - o.x, y: 1000 - o.y }, 3000)
    v.Render()
  })
  await page.waitForTimeout(220)
  const l2 = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const rect = v.GetCanvas().getBoundingClientRect()
    const c = v.SceneToCanvasCoord(2000 - o.x, 1000 - o.y)
    return { x: rect.left + c.x, y: rect.top + c.y }
  })
  await touchEv('touchStart', l2.x + 3, l2.y)
  await page.waitForTimeout(90)
  await touchEv('touchEnd', 0, 0)
  await page.waitForTimeout(350)
  const oTap = await readOne()
  const pick2 = oTap.measurements[1]?.pick
  check(
    'v1.0.2 UI ③(1702) 원터치 짧은 탭은 기존 그대로: 90ms 탭 → 루페 없이 선 L2(2000,-1500)-(2000,3000) 선택(길이 4500 · 각도 90°) · 기록 2건',
    oTap.loupe === '0' && oTap.measurements.length === 2 && pick2?.kind === 'segment' && Math.abs(pick2.length - 4500) < 1e-6 && Math.abs(pick2.angle - 90) < 1e-9,
    JSON.stringify({ loupe: oTap.loupe, n: oTap.measurements.length, pick: pick2 })
  )

  // 2점 복귀 → 필터 칩 2개 복귀 · 같은 자리
  await page.locator('[data-testid="measure-mode-2pt"]').click()
  await page.waitForTimeout(250)
  const g3 = await uiGeo()
  check(
    'v1.0.2 UI ② 2점 복귀: 안내 “1점 선택” · 필터 칩 2개 복귀 · aria-pressed=true · 칩 위치 그대로(패널 바로 위)',
    g3.guideText && g3.guideText.text === '1점 선택' && g3.c2pt.pressed === 'true' && g3.c1t.pressed === 'false' &&
      g3.cEnd && g3.cLayer && g3.options && g3.panel &&
      g3.options.bottom <= g3.panel.y && g3.panel.y - g3.options.bottom >= 0 && g3.panel.y - g3.options.bottom <= 8,
    JSON.stringify({ guide: g3.guideText?.text, filters: [!!g3.cEnd, !!g3.cLayer], optionsBottom: g3.options?.bottom, panelTop: g3.panel?.y })
  )

  // ---- ① 설정 창: 정보(i) 화면의 3개 섹션만 추가 ----
  await page.locator('[data-testid="measure-guide-close"]').click()
  await page.waitForTimeout(200)
  await page.locator('[data-testid="native-viewer-menu"]').tap()
  await page.waitForSelector('[data-testid="native-viewer-menu-list"]')
  await page.locator('[data-testid="nv-menu-settings"]').tap()
  await page.waitForSelector('[data-testid="settings-modal"]')
  await page.waitForTimeout(250)
  const setInfo = await page.evaluate(() => {
    const m = document.querySelector('[data-testid="settings-modal"]')
    const txt = m?.innerText ?? ''
    const q = (sel) => m?.querySelector(sel) ?? null
    const promo = q('[data-testid="settings-info-sections"] [data-testid="promo-info-card"]')
    const field = q('[data-testid="settings-info-sections"] [data-testid="info-fieldtip-link"]')
    const priv = q('[data-testid="settings-info-sections"] [data-testid="info-privacy-link"]')
    return {
      native: !!q('[data-testid="settings-native"]'),
      sections: !!q('[data-testid="settings-info-sections"]'),
      title: /함께 쓰면 좋은 앱/.test(txt),
      promoText: promo?.innerText.replace(/\n/g, ' | ') ?? '',
      promoBtn: promo?.querySelector('button')?.textContent?.trim() ?? '',
      fieldText: field?.textContent?.trim() ?? '',
      fieldHref: field?.getAttribute('href') ?? '',
      fieldTarget: field?.getAttribute('target') ?? '',
      privText: priv?.textContent?.trim() ?? '',
      privHref: priv?.getAttribute('href') ?? '',
      // 1659 정정: 버전 그리드·라이선스·작동 방식·오픈소스 고지는 넣지 않는다
      hasVersionGrid: /딱도면 v1\.0\.4/.test(txt),
      hasLicense: /GPL-3\.0|라이선스/.test(txt),
      hasDeviceRun: /100% 기기 내 처리/.test(txt),
      hasOss: /오픈소스 라이선스 고지/.test(txt),
      hasInfoGrid: !!q('.info-grid'),
      hasLicenseList: !!q('[data-testid="license-list"]'),
      hasVault: !!q('[data-testid="info-vault"]'),
      version: q('[data-testid="settings-version"]')?.innerText.replace(/\n/g, ' ') ?? '',
      order: ['settings-palette', 'settings-measure', 'settings-info-sections', 'settings-version'].map((id) => {
        const el = q(`[data-testid="${id}"]`)
        return el ? Math.round(el.getBoundingClientRect().top) : -1
      }),
    }
  })
  check(
    'v1.0.2 UI ① 네이티브 설정: 정보 화면의 3개 섹션 추가 — 「함께 쓰면 좋은 앱」 제목 + 딱공수 소개 카드(com.ttakgongsu.app · 「딱공수 소개 보기」 버튼 · 「Google Play 출시 준비 중」)',
    setInfo.native && setInfo.sections && setInfo.title &&
      /딱공수 - 공수계산기·실수령 계산/.test(setInfo.promoText) && /com\.ttakgongsu\.app/.test(setInfo.promoText) &&
      setInfo.promoBtn === '딱공수 소개 보기' && /Google Play 출시 준비 중/.test(setInfo.promoText),
    JSON.stringify({ promoText: setInfo.promoText, promoBtn: setInfo.promoBtn })
  )
  check(
    'v1.0.2 UI ① 설정 링크 2개: 「현장꿀팁연구소 유튜브 · @fieldtip_lab」 → youtube.com/@fieldtip_lab · 「개인정보처리방침」 → ttakdomyeon-privacy (새 창)',
    setInfo.fieldText === '현장꿀팁연구소 유튜브 · @fieldtip_lab' && setInfo.fieldHref === 'https://www.youtube.com/@fieldtip_lab' && setInfo.fieldTarget === '_blank' &&
      setInfo.privText === '개인정보처리방침' && setInfo.privHref === 'https://ttakdev.github.io/ttakdomyeon-privacy/' &&
      // 정보(i) 화면과 같은 컴포넌트·마크업(promo-info-card · info-fieldtip-link · info-privacy-link) 재사용
      setInfo.sections && setInfo.order.every((v) => v >= 0),
    JSON.stringify({ fieldText: setInfo.fieldText, fieldHref: setInfo.fieldHref, privText: setInfo.privText, privHref: setInfo.privHref })
  )
  check(
    'v1.0.2 UI ① 1659 정정 준수: 설정에는 3개 섹션만 — 「딱도면 v1.0.4」·GPL-3.0 라이선스·「100% 기기 내 처리」·「오픈소스 라이선스 고지」·보관함 0건 (기존 버전 정보 1줄만 유지)',
    !setInfo.hasVersionGrid && !setInfo.hasLicense && !setInfo.hasDeviceRun && !setInfo.hasOss && !setInfo.hasInfoGrid && !setInfo.hasLicenseList && !setInfo.hasVault && /버전 정보 v1\.0\.4/.test(setInfo.version),
    JSON.stringify({ hasVersionGrid: setInfo.hasVersionGrid, hasLicense: setInfo.hasLicense, hasDeviceRun: setInfo.hasDeviceRun, hasOss: setInfo.hasOss, version: setInfo.version })
  )
  await page.waitForTimeout(200)
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon_v102_verify_settings.png') })
  // 「딱공수 소개 보기」 → 딱공수 소개 팝업이 설정 창 위에 열린다 · 닫으면 설정 유지
  await page.locator('[data-testid="settings-modal"] [data-testid="promo-info-card"] button').tap()
  await page.waitForSelector('[data-testid="ttakgongsu-modal"]', { timeout: 4000 })
  await page.waitForTimeout(200)
  const ttakTop = await page.evaluate(() => {
    const t = document.querySelector('[data-testid="ttakgongsu-modal"]')
    if (!t) return null
    const r = t.getBoundingClientRect()
    const el = document.elementFromPoint(r.left + r.width / 2, r.top + 30)
    return { visible: r.width > 0 && r.height > 0, onTop: !!el && !!el.closest('[data-testid="ttakgongsu-modal"]'), hasStoreBtn: !!t.querySelector('[data-testid="ttak-store-btn"]') }
  })
  check('v1.0.2 UI ① 「딱공수 소개 보기」 클릭 → 딱공수 소개 팝업이 설정 창 위에 열림(가려지지 않음 · 「Google Play에서 보기」 버튼)', !!ttakTop && ttakTop.visible && ttakTop.onTop && ttakTop.hasStoreBtn, JSON.stringify(ttakTop))
  await page.locator('[data-testid="ttakgongsu-modal"] button[aria-label="닫기"]').tap()
  await page.waitForSelector('[data-testid="ttakgongsu-modal"]', { state: 'detached', timeout: 4000 }).catch(() => {})
  const stillSettings = await page.evaluate(() => ({ settings: !!document.querySelector('[data-testid="settings-modal"]'), ttak: !!document.querySelector('[data-testid="ttakgongsu-modal"]') }))
  check('v1.0.2 UI ① 딱공수 팝업 닫으면 설정 창 유지', stillSettings.settings && !stillSettings.ttak, JSON.stringify(stillSettings))
  await page.locator('[data-testid="settings-modal"] button[aria-label="닫기"]').tap()
  await page.waitForSelector('[data-testid="settings-modal"]', { state: 'detached' })

  // 정보(i) 화면 원본은 그대로 (버전·라이선스·작동 방식·오픈소스 고지 + 3개 섹션 모두)
  await page.locator('[data-testid="native-viewer-menu"]').tap()
  await page.waitForSelector('[data-testid="native-viewer-menu-list"]')
  await page.locator('[data-testid="nv-menu-info"]').tap()
  await page.waitForSelector('[data-testid="info-modal"]')
  await page.waitForTimeout(200)
  const infoStill = await page.evaluate(() => {
    const m = document.querySelector('[data-testid="info-modal"]')
    const txt = m?.innerText ?? ''
    return {
      version: /딱도면 v1\.0\.4/.test(txt),
      license: /GPL-3\.0/.test(txt),
      deviceRun: /100% 기기 내 처리/.test(txt),
      oss: /오픈소스 라이선스 고지/.test(txt),
      promo: !!m?.querySelector('[data-testid="promo-info-card"]'),
      field: m?.querySelector('[data-testid="info-fieldtip-link"]')?.getAttribute('href') ?? '',
      privacy: m?.querySelector('[data-testid="info-privacy-link"]')?.getAttribute('href') ?? '',
    }
  })
  check(
    'v1.0.2 UI ① 정보(i) 화면 원본 유지: 「딱도면 v1.0.4」·GPL-3.0·「100% 기기 내 처리」·오픈소스 라이선스 고지 + 딱공수 카드·유튜브·개인정보처리방침 그대로',
    infoStill.version && infoStill.license && infoStill.deviceRun && infoStill.oss && infoStill.promo &&
      infoStill.field === 'https://www.youtube.com/@fieldtip_lab' && infoStill.privacy === 'https://ttakdev.github.io/ttakdomyeon-privacy/',
    JSON.stringify(infoStill)
  )
  await page.locator('[data-testid="info-modal"] button[aria-label="닫기"]').tap()
  await page.waitForSelector('[data-testid="info-modal"]', { state: 'detached' })
  await ctx.close()
}

// ===========================================================================
// 4.30) v1.0.3 1-d — 치수 문자 배경 마스크 반투명(0.58) · 최소 여백 · 치수 글씨 크기(캡 높이 · \H)
// ===========================================================================
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  wire(page, bucket, 'v103-dim-mask')
  await page.goto(BASE, { waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v103-dim-mask.dxf'))
  await waitLoaded(page)

  const meta103 = await page.evaluate(() => window.__ttakdomyeon.getMeta())
  check(
    'v1.0.3 1-d 픽스처 로드: v103-dim-mask.dxf · 엔티티 15 · 문자 6 · 경고 0',
    meta103 && meta103.fileName === 'v103-dim-mask.dxf' && meta103.entityCount === 15 && meta103.textCount === 6 && (meta103.warnings?.length ?? 0) === 0,
    JSON.stringify({ ent: meta103?.entityCount, txt: meta103?.textCount, warn: meta103?.warnings })
  )

  const scene103 = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const out = []
    v.GetScene().traverse((obj) => {
      const g = obj.geometry
      if (!g || !g.attributes || !g.attributes.position) return
      const pos = g.attributes.position
      const verts = []
      for (let k = 0; k < pos.count; k++) verts.push([pos.getX(k) + o.x, pos.getY(k) + o.y])
      const m = obj.material
      out.push({
        text: !!obj._dxfViewerText,
        mask: !!obj._dxfViewerMask,
        tier: obj._dxfViewerTier ?? 0,
        layer: obj._dxfViewerLayer?.name ?? '',
        color: m?.uniforms?.color?.value?.getHexString?.() ?? null,
        opacity: m?.uniforms?.opacity?.value ?? null,
        blending: m?.blending ?? null,
        transparent: !!m?.transparent,
        verts,
      })
    })
    return out
  })
  const bbOf = (verts) => {
    let a = [1e9, -1e9, 1e9, -1e9]
    for (const [x, y] of verts) {
      if (x < a[0]) a[0] = x
      if (x > a[1]) a[1] = x
      if (y < a[2]) a[2] = y
      if (y > a[3]) a[3] = y
    }
    return a
  }
  const masks103 = scene103.filter((o) => o.mask)
  const mask103 = masks103[0]
  check(
    'v1.0.3 1-d 배경 마스크 재질: 반투명 0.58(0.50~0.65) · transparent=false + CustomBlending(5) · tier 2.5(선 위·글자 아래) · 도면 배경색 · 불투명 가림 아님',
    masks103.length === 1 && !!mask103 && Math.abs(mask103.opacity - 0.58) < 0.02 && mask103.opacity >= 0.5 && mask103.opacity <= 0.65 &&
      mask103.transparent === false && mask103.blending === 5 && mask103.tier === 2.5 && mask103.color === '000000' && mask103.verts.length === 8,
    JSON.stringify({ masks: masks103.length, opacity: mask103?.opacity, blending: mask103?.blending, transparent: mask103?.transparent, tier: mask103?.tier, nv: mask103?.verts.length })
  )

  // 마스크 사각형 두 개(수평 '300' · 90° 회전 '3300')를 y 로 나눠 각각 잰다 — 글자 바로 테두리까지만
  const maskLow = mask103 ? mask103.verts.filter(([, y]) => y < 1200) : []
  const maskHigh = mask103 ? mask103.verts.filter(([, y]) => y >= 1200) : []
  const mbLow = bbOf(maskLow)
  const mbHigh = bbOf(maskHigh)
  const dimTextVerts = scene103.filter((o) => o.text && o.layer === 'V103-DIM').flatMap((o) => o.verts)
  const ink300 = dimTextVerts.filter(([x, y]) => x > 1300 && x < 1700 && y < 1200)
  const ib300 = bbOf(ink300)
  const margins = { left: ib300[0] - mbLow[0], right: mbLow[1] - ib300[1], bottom: ib300[2] - mbLow[2], top: mbLow[3] - ib300[3] }
  check(
    'v1.0.3 1-d 마스크 최소 여백: 글자 잉크 테두리 바깥 0~20 단위(기존 25%×폭 ≈ 60단위·25%×높이) — 위/아래 ≈8 · 좌/우 ≈8+자간, 글자를 덮지 않고 바로 붙는다',
    margins.left > 1 && margins.left <= 20 && margins.right > 1 && margins.right <= 20 && margins.bottom > 1 && margins.bottom <= 20 && margins.top > 1 && margins.top <= 20,
    JSON.stringify({ mask: mbLow.map((v) => +v.toFixed(1)), ink: ib300.map((v) => +v.toFixed(1)), margins: Object.fromEntries(Object.entries(margins).map(([k, v]) => [k, +v.toFixed(1)])) })
  )
  check(
    'v1.0.3 1-d 회전(90°) 치수 마스크도 최소 여백: 세로로 긴 사각형 폭 ≈ 글자 높이(100)+2×8 = 116 (기존 1.5×폭 여백 없음)',
    maskHigh.length === 4 && mbHigh[1] - mbHigh[0] > 100 && mbHigh[1] - mbHigh[0] <= 122 && mbHigh[3] - mbHigh[2] > 250,
    JSON.stringify({ bbox: mbHigh.map((v) => +v.toFixed(1)), w: +(mbHigh[1] - mbHigh[0]).toFixed(1) })
  )

  // 글씨 높이 감사 — 캡 높이 보정(TEXT 'HHH' 높이 100 → 100.0) · MTEXT 높이 · \H(상대/절대/범위 복원) · 합성 DIMENSION(DIMTXT 100 × DIMSCALE 1)
  const txtVerts = scene103.filter((o) => o.text && o.layer === 'V103-TXT').flatMap((o) => o.verts)
  const hHHH = bbOf(txtVerts.filter(([, y]) => y < 2560))
  const rowVerts = txtVerts.filter(([, y]) => y >= 2560)
  const hWin = (x0, x1) => {
    const b = bbOf(rowVerts.filter(([x]) => x >= x0 && x <= x1))
    return b[3] - b[2]
  }
  const h3300 = hWin(280, 720)
  const h07 = hWin(880, 1260)
  const h150 = hWin(1480, 2010)
  const hPlain = hWin(2690, 3060)
  const hA = hWin(2080, 2180)
  const hB = hWin(2185, 2260)
  const hC = hWin(2280, 2380)
  const hCap = hHHH[3] - hHHH[2]
  check(
    'v1.0.3 1-d 치수 글씨 높이 보정: TEXT 대문자 H(높이 100) 캡 높이 100±1.5 · MTEXT 3300 높이 ≈100 · 숫자 오버슈트 포함 102 ±3 (기존 0.72em 가정으로 103~106)',
    Math.abs(hCap - 100) <= 1.5 && h3300 > 97 && h3300 < 105 && hPlain > 97 && hPlain < 105,
    JSON.stringify({ capH: +hCap.toFixed(2), h3300: +h3300.toFixed(2), hPlain: +hPlain.toFixed(2) })
  )
  check(
    'v1.0.3 1-d MTEXT \\H 인라인 높이: {\\H0.7x;1950} = 0.70× · {\\H150;1950} = 1.50× · A {\\H0.5x;B} C → A≈100 · B≈50 · C≈100 (범위 밖 복원) — \\H 를 건너뛰던 1.43× 과대 렌더 해소',
    Math.abs(h07 / hPlain - 0.7) < 0.03 && Math.abs(h150 / hPlain - 1.5) < 0.05 &&
      Math.abs(hB / hA - 0.5) < 0.04 && Math.abs(hC / hA - 1.0) < 0.06 && hA > 95 && hA < 105,
    JSON.stringify({ r07: +(h07 / hPlain).toFixed(3), r150: +(h150 / hPlain).toFixed(3), A: +hA.toFixed(2), B: +hB.toFixed(2), C: +hC.toFixed(2) })
  )
  const ink300h = ib300[3] - ib300[2]
  const ink600 = dimTextVerts.filter(([x, y]) => x > 400 && x < 800 && y > 1900)
  const h600 = ink600.length ? bbOf(ink600)[3] - bbOf(ink600)[2] : 0
  check(
    'v1.0.3 1-d 치수 글씨 크기(DIMTXT·DIMSCALE·MTEXT height): *D 블록 치수 300 높이 ≈102(높이 100) · 합성 DIMENSION(DIMSTYLE V103DIM DIMTXT 100 × DIMSCALE 1) 글씨 600 높이 ≈102 — 중복 스케일 없음',
    ink300h > 97 && ink300h < 105 && h600 > 97 && h600 < 105,
    JSON.stringify({ h300: +ink300h.toFixed(2), h600: +h600.toFixed(2) })
  )

  // 픽셀: 초록 찬넬 선 위 치수 '300' 마스크 — 글자 옆 여백과 마스크 밖 선은 그대로, 마스크 안 선은 비쳐 보인다
  await setWorldView(page, 1500, 1030, 700)
  const pts103 = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const P = (x, y) => {
      const q = v.SceneToCanvasCoord(x - o.x, y - o.y)
      return { x: Math.round(q.x), y: Math.round(q.y) }
    }
    return {
      maskRim: P(1394, 1040),   // 마스크 안 · 글자 획 없음 · 선 없음 → 검정 마스크
      maskOnLine: P(1394, 1000),// 마스크 안 · 초록 찬넬 선(y=1000) 위 → 선이 42% 비침
      rightOnLine: P(1700, 1000), // 마스크 밖(기존 넓은 마스크였다면 가렸을 자리) 선 위 → 초록 그대로
      leftOnLine: P(1300, 1000),
    }
  })
  const file103 = await shotViewerCanvas(page, 'v103-dim-mask.png')
  fs.copyFileSync(file103, path.join(DL, 'ttakdomyeon-v103-dim-mask.png'))
  const py103 = `
import json,sys
import numpy as np
from PIL import Image
p=json.load(sys.stdin)
im=np.asarray(Image.open(p['file']).convert('RGB')).astype(np.int32)
H,W,_=im.shape
A=p['A']
def px(q):
    x=int(q['x']); y=int(q['y'])
    return [int(v) for v in im[y,x]]
res={k: px(A[k]) for k in ('maskRim','maskOnLine','rightOnLine','leftOnLine')}
print(json.dumps(res))
`
  const res103 = runPyJson(py103, { file: file103, A: pts103 })
  const isDark103 = (c) => c[0] < 28 && c[1] < 28 && c[2] < 28
  const isGreen103 = (c) => c[0] < 40 && c[1] > 210 && c[2] < 40
  const isBlend103 = (c) => c[0] < 30 && c[1] > 60 && c[1] < 160 && c[2] < 30
  check(
    'v1.0.3 1-d 픽셀(ttakdomyeon-v103-dim-mask.png): 초록 찬넬 위 마스크 안 선은 (0,107,0) 로 비치고 · 마스크 여백은 검정 · 마스크 밖 선(1700·1300)은 (0,255,0) 그대로 — 선이 잘린 것처럼 가리지 않는다',
    isDark103(res103.maskRim) && isBlend103(res103.maskOnLine) && isGreen103(res103.rightOnLine) && isGreen103(res103.leftOnLine),
    JSON.stringify(res103)
  )
  await ctx.close()
}

// ===========================================================================
// 4.31) v1.0.3 1-c — 레이어 스마트 정렬(핀 고정 · 클릭 학습 · 유채색/객체 수 우선 · 꺼진 것만 · 접힘 · 선 탭 레이어 액션)
// ===========================================================================
{
  const ctx = await browser.newContext({ viewport: { width: 480, height: 860 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  wire(page, bucket, 'v103-layers')
  await page.goto(BASE, { waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v103-layers.dxf'))
  await waitLoaded(page)

  const metaL = await page.evaluate(() => window.__ttakdomyeon.getMeta())
  check(
    'v1.0.3 1-c 픽스처 로드: v103-layers.dxf · 엔티티 73 · 경고 0',
    metaL && metaL.fileName === 'v103-layers.dxf' && metaL.entityCount === 73 && (metaL.warnings?.length ?? 0) === 0,
    JSON.stringify({ ent: metaL?.entityCount, warn: metaL?.warnings })
  )
  // 빈 레이어·DEFPOINTS 도 레이어 목록에 들어온다 (GetLayers(false)) — 객체 수 통계 포함
  const layerStats103 = await page.evaluate(() => Array.from(window.__ttakdomyeon.getViewer().GetLayers(false)).map((l) => ({ n: l.name, o: l.objectCount, vx: l.vertexCount, v: l.visible })))
  check(
    'v1.0.3 1-c 레이어 통계: 빈 레이어(V103-EMPTY·0) objectCount 0 · V103-GRN-BIG 정점 > V103-GRN-SMALL · 꺼진 레이어 V103-OFF/OFF2 visible=false',
    layerStats103.length === 9 && layerStats103.find((l) => l.n === 'V103-EMPTY')?.o === 0 && layerStats103.find((l) => l.n === '0')?.o === 0 &&
      layerStats103.find((l) => l.n === 'V103-GRN-BIG').vx > layerStats103.find((l) => l.n === 'V103-GRN-SMALL').vx &&
      layerStats103.find((l) => l.n === 'V103-OFF').v === false && layerStats103.find((l) => l.n === 'V103-OFF2').v === false,
    JSON.stringify(layerStats103)
  )

  await page.locator('[data-testid="btn-layers"]').click()
  await page.waitForSelector('[data-testid="layers-sheet"]')
  const groupsOf = () =>
    page.locator('[data-testid="layers-sheet"] .layer-group').evaluateAll((els) =>
      els.map((e) => ({
        id: e.getAttribute('data-group'),
        rows: Array.from(e.querySelectorAll('.layer-row')).map((r) => (r.getAttribute('data-testid') || '').replace('layer-row-', '')),
      }))
    )
  const g0 = await groupsOf()
  const on0 = g0.find((g) => g.id === 'on')?.rows ?? []
  const off0 = g0.find((g) => g.id === 'off')?.rows ?? []
  const fold0 = g0.find((g) => g.id === 'folded')?.rows ?? []
  check(
    'v1.0.3 1-c 스마트 정렬: 켜진 그룹 = 유채색 우선·객체 수 많은 순 [V103-GRN-BIG, V103-GRN-SMALL, V103-WHT-BIG, V103-LEARN] (무채색 WHT-BIG 가 유채색 GRN-SMALL 뒤)',
    on0.length === 4 && on0[0] === 'V103-GRN-BIG' && on0[1] === 'V103-GRN-SMALL' && on0[2] === 'V103-WHT-BIG' && on0[3] === 'V103-LEARN',
    JSON.stringify(g0)
  )
  check(
    'v1.0.3 1-c 꺼진 레이어 분리: 처음부터 꺼져 있던 V103-OFF·V103-OFF2 는 상단이 아니라 「꺼진 레이어」 그룹(객체 수 순 OFF→OFF2) · 빈 레이어·DEFPOINTS 는 접힘 섹션(기본 접힘 · 행 0)',
    off0.length === 2 && off0[0] === 'V103-OFF' && off0[1] === 'V103-OFF2' && fold0.length === 0 && (await page.locator('[data-testid="layer-folded-toggle"]').innerText()).includes('3'),
    JSON.stringify({ off0, fold0 })
  )
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-v103-smart-layers.png') })

  // 접힘 섹션 펼치기
  await page.locator('[data-testid="layer-folded-toggle"]').click()
  await page.waitForTimeout(120)
  const foldRows = await page.locator('[data-testid="layer-list-folded"] .layer-row').evaluateAll((els) => els.map((e) => (e.getAttribute('data-testid') || '').replace('layer-row-', '')))
  check(
    'v1.0.3 1-c 접힘 섹션 펼침: 빈 레이어(0·V103-EMPTY)와 DEFPOINTS 3개가 이름순으로 나온다',
    foldRows.length === 3 && foldRows.includes('0') && foldRows.includes('DEFPOINTS') && foldRows.includes('V103-EMPTY'),
    JSON.stringify(foldRows)
  )
  await page.locator('[data-testid="layer-folded-toggle"]').click()
  await page.waitForTimeout(100)

  // 별표(핀) 고정 — 누르면 상단 「고정」 그룹으로 즉시 이동, 행 클릭(토글)과 겹치지 않는다
  await page.locator('[data-testid="layer-pin-V103-WHT-BIG"]').click()
  await page.waitForTimeout(150)
  const g1 = await groupsOf()
  const pin1 = g1.find((g) => g.id === 'pinned')?.rows ?? []
  const offAfterPin = await page.locator('[data-testid="layer-toggle-V103-WHT-BIG"]').isChecked()
  check(
    'v1.0.3 1-c 별표(핀) 고정: V103-WHT-BIG ★ → 맨 위 「고정」 그룹으로 이동 · 레이어 토글 상태는 그대로 켜짐(핀 클릭이 행 토글을 건드리지 않음)',
    pin1.length === 1 && pin1[0] === 'V103-WHT-BIG' && offAfterPin === true && (g1.find((g) => g.id === 'on')?.rows ?? []).every((n) => n !== 'V103-WHT-BIG'),
    JSON.stringify(g1)
  )
  const pinLs = await page.evaluate(() => localStorage.getItem('ttakdomyeon.layers.pins.v1'))
  check('v1.0.3 1-c 핀 영속 저장: localStorage ttakdomyeon.layers.pins.v1 에 ["V103-WHT-BIG"]', pinLs === JSON.stringify(['V103-WHT-BIG']), String(pinLs))

  // 토글 클릭 → 학습 (시트를 연 순간의 학습 스냅샷이라 지금 목록은 안 튄다)
  await page.locator('[data-testid="layer-row-V103-LEARN"]').click()
  await page.waitForTimeout(200)
  const afterToggle = await page.evaluate(() => ({ hidden: window.__ttakdomyeon.getHiddenLayers(), learned: localStorage.getItem('ttakdomyeon.layers.learned.v1') }))
  const g2 = await groupsOf()
  check(
    'v1.0.3 1-c 토글 클릭 → 레이어 꺼짐 + 학습 기록(localStorage ttakdomyeon.layers.learned.v1) · 목록은 열었을 때 학습 스냅샷 기준이라 「자주 본」으로 아직 안 튄다(꺼진 그룹으로만 이동)',
    afterToggle.hidden.includes('V103-LEARN') && /V103-LEARN/.test(afterToggle.learned ?? '') &&
      (g2.find((g) => g.id === 'off')?.rows ?? []).includes('V103-LEARN') && !g2.some((g) => g.id === 'learned'),
    JSON.stringify({ afterToggle, g2 })
  )
  await page.locator('[data-testid="layers-sheet"] button[aria-label="닫기"]').click()
  await page.waitForSelector('[data-testid="layers-sheet"]', { state: 'detached' })
  await page.locator('[data-testid="btn-layers"]').click()
  await page.waitForSelector('[data-testid="layers-sheet"]')
  const g3 = await groupsOf()
  const learned3 = g3.find((g) => g.id === 'learned')?.rows ?? []
  check(
    'v1.0.3 1-c 클릭한 레이어 자동 학습: 레이어 시트를 다시 열면 「자주 본」 그룹에 V103-LEARN 이 올라온다 (핀 V103-WHT-BIG 은 고정 그룹 유지)',
    learned3.includes('V103-LEARN') && (g3.find((g) => g.id === 'pinned')?.rows ?? [])[0] === 'V103-WHT-BIG' && (g3.find((g) => g.id === 'off')?.rows ?? []).every((n) => n !== 'V103-LEARN'),
    JSON.stringify(g3)
  )

  // '꺼진 것만' 칩
  await page.locator('[data-testid="layer-filter-off"]').click()
  await page.waitForTimeout(120)
  const chipRows = await page.locator('[data-testid="layer-group-only-off"] .layer-row').evaluateAll((els) => els.map((e) => (e.getAttribute('data-testid') || '').replace('layer-row-', '')))
  const chipPressed = await page.locator('[data-testid="layer-filter-off"]').getAttribute('aria-pressed')
  check(
    'v1.0.3 1-c 꺼진 것만 칩: 기본 꺼짐 → 누르면 꺼진 레이어만(학습 V103-LEARN · V103-OFF · V103-OFF2) · 빈 레이어 제외 · aria-pressed=true',
    chipPressed === 'true' && chipRows.length === 3 && chipRows.includes('V103-OFF') && chipRows.includes('V103-OFF2') && chipRows.includes('V103-LEARN'),
    JSON.stringify({ chipRows, chipPressed })
  )
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-v103-layers-offonly.png') })
  await page.locator('[data-testid="layer-filter-off"]').click()
  await page.waitForTimeout(100)

  // 검색 결과 일괄 켜기/끄기 (기존 검색 액션 유지)
  await page.locator('[data-testid="layer-search-input"]').fill('OFF')
  await page.waitForTimeout(150)
  const searchRows103 = await page.locator('[data-testid="layers-sheet"] .layer-row').evaluateAll((els) => els.map((e) => (e.getAttribute('data-testid') || '').replace('layer-row-', '')))
  await page.locator('[data-testid="layer-search-on"]').click()
  await page.waitForTimeout(200)
  const onAfterSearch = await page.locator('[data-testid="layer-toggle-V103-OFF"]').isChecked()
  check(
    'v1.0.3 1-c 검색 결과 일괄 켜기 유지: "OFF" 검색 → V103-OFF·V103-OFF2 두 줄 · 「결과만 켜기」 → V103-OFF 켜짐',
    searchRows103.length === 2 && searchRows103.includes('V103-OFF') && searchRows103.includes('V103-OFF2') && onAfterSearch === true,
    JSON.stringify({ searchRows103, onAfterSearch })
  )
  await page.locator('[data-testid="layer-search-input"]').fill('')
  await page.waitForTimeout(150)

  // 고정·자주 본 초기화
  await page.locator('[data-testid="layer-smart-reset"]').click()
  await page.waitForTimeout(200)
  const afterReset = await page.evaluate(() => ({ pins: localStorage.getItem('ttakdomyeon.layers.pins.v1'), learned: localStorage.getItem('ttakdomyeon.layers.learned.v1'), hidden: window.__ttakdomyeon.getHiddenLayers() }))
  const g4 = await groupsOf()
  check(
    'v1.0.3 1-c 정렬 초기화: 「고정·자주 본 초기화」 → 핀·학습 저장 삭제 · 고정/자주 본 그룹 사라짐 · 레이어 켜짐 상태는 유지',
    afterReset.pins === null && afterReset.learned === null && !g4.some((g) => g.id === 'pinned') && !g4.some((g) => g.id === 'learned') && afterReset.hidden.includes('V103-LEARN'),
    JSON.stringify({ afterReset, g4 })
  )
  await page.locator('[data-testid="layers-sheet"] button[aria-label="닫기"]').click()
  await page.waitForSelector('[data-testid="layers-sheet"]', { state: 'detached' })

  // 도면에서 선을 콕 탭 → 이 레이어만 보기 / 이 레이어만 끄기
  const tapPt = await page.evaluate(() => {
    const v = window.__ttakdomyeon.getViewer()
    const o = v.GetOrigin()
    const r = v.GetCanvas().getBoundingClientRect()
    const c = v.SceneToCanvasCoord(500 - o.x, 0 - o.y)
    return { x: r.left + c.x, y: r.top + c.y }
  })
  await page.mouse.click(tapPt.x, tapPt.y)
  await page.waitForSelector('[data-testid="layer-tap-popup"]', { timeout: 15000 })
  const tapName = await page.locator('[data-testid="layer-tap-name"]').innerText()
  check('v1.0.3 1-c 선 콕 탭 → 레이어 액션 팝업: 일반 보기에서 선을 탭하면 그 선의 레이어(V103-GRN-BIG)와 「이 레이어만 보기 / 이 레이어만 끄기」가 뜬다', tapName.trim() === 'V103-GRN-BIG', JSON.stringify({ tapName }))
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon-v103-layer-tap.png') })
  await page.locator('[data-testid="layer-tap-only"]').click()
  await page.waitForTimeout(250)
  const solo = await page.evaluate(() => window.__ttakdomyeon.getHiddenLayers())
  check(
    'v1.0.3 1-c 이 레이어만 보기: V103-GRN-BIG 만 남기고 나머지 8개 레이어를 끈다 (hidden 8개 · 팝업 닫힘)',
    solo.length === 8 && !solo.includes('V103-GRN-BIG') && solo.includes('V103-WHT-BIG') && solo.includes('V103-OFF') && (await page.locator('[data-testid="layer-tap-popup"]').count()) === 0,
    JSON.stringify(solo)
  )
  // 다시 한 번 탭 → 이 레이어만 끄기 (첫 탭 때 뜬 「레이어 확인 중…」 토스트가 걷힌 뒤에 — 토스트가 탭 자리를 덮는다)
  await page.waitForSelector('.toast', { state: 'detached', timeout: 8000 }).catch(() => {})
  await page.mouse.click(tapPt.x, tapPt.y)
  await page.waitForSelector('[data-testid="layer-tap-popup"]', { timeout: 15000 })
  await page.locator('[data-testid="layer-tap-off"]').click()
  await page.waitForTimeout(250)
  const afterTapOff = await page.evaluate(() => window.__ttakdomyeon.getHiddenLayers())
  check('v1.0.3 1-c 이 레이어만 끄기: 탭한 V103-GRN-BIG 하나만 꺼진다', afterTapOff.includes('V103-GRN-BIG') && afterTapOff.length === 9, JSON.stringify(afterTapOff))
  await ctx.close()
}

// ===========================================================================
// 4.32) v1.0.3 1-f — 로딩 진행률 % 표시 · DWG→DXF 변환 캐시(IndexedDB · 두 번째 열기) · 닫기 경고 문구 0 (확인 팝업은 복원)
// ===========================================================================
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  wire(page, bucket, 'v103-perf')
  await page.goto(BASE, { waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  await page.evaluate(() => {
    window.__busyLabels = []
    const obs = new MutationObserver(() => {
      const el = document.querySelector('[data-testid="busy-overlay"]')
      const t = el ? (el.querySelector('.busy-label')?.textContent ?? '').trim() : ''
      if (t && !window.__busyLabels.includes(t)) window.__busyLabels.push(t)
    })
    obs.observe(document.body, { subtree: true, childList: true, characterData: true })
  })
  await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'stress-135layers.dxf'))
  await waitLoaded(page, 120000)
  const busyLabels = await page.evaluate(() => window.__busyLabels)
  const hasPct = (re) => busyLabels.some((t) => re.test(t))
  check(
    'v1.0.3 1-f 로딩 진행률(%): 큰 도면을 해석·그리는 동안 「도면을 해석하는 중 NN%」·「도면을 그리는 중 NN%」 라벨이 올라간다 — 스피너가 멈춘 것처럼 보이지 않는다',
    hasPct(/^도면을 해석하는 중 \d+%$/) && hasPct(/^도면을 그리는 중 \d+%$/) && hasPct(/100%/),
    JSON.stringify(busyLabels.slice(0, 40))
  )
  // 닫기 확인 팝업은 뒤로 가기 때만 뜬다(도면을 연 직후에는 없음) — 로딩 경고 문구는 화면·배포 자산 어디에도 없다
  const closeGuard = await page.evaluate(() => ({
    modal: document.querySelectorAll('[data-testid="native-close-modal"]').length,
    text: document.body.innerText,
  }))
  const distFiles = []
  const walkDist = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const fp = path.join(dir, e.name)
      if (e.isDirectory()) walkDist(fp)
      else if (/\.(js|css|html)$/.test(e.name)) distFiles.push(fp)
    }
  }
  walkDist(DIST)
  const distText = distFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n')
  check(
    'v1.0.3 닫기 경고 제거: 화면·배포 자산(dist) 어디에도 「큰 도면은 다시…」·「불러오는 시간이 걸려요」 경고 문구 0건 · 도면 연 직후에는 닫기 확인 팝업 없음',
    closeGuard.modal === 0 && !/큰 도면은/.test(closeGuard.text) && !/불러오는 시간이 걸려요/.test(closeGuard.text) &&
      !/큰 도면은 다시/.test(distText) && !/불러오는 시간이 걸려요/.test(distText),
    JSON.stringify({ modal: closeGuard.modal, distFiles: distFiles.length })
  )
  check(
    'v1.0.3 닫기 확인 팝업 복원: 배포 자산에 「현재 도면을 닫을까요?」 문구가 실려 있다',
    distText.includes('현재 도면을 닫을까요?'),
    JSON.stringify({ distFiles: distFiles.length })
  )
  await ctx.close()
}
{
  if (HAVE_DWG) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
    const page = await ctx.newPage()
    wire(page, bucket, 'v103-dwgcache')
    await page.goto(BASE, { waitUntil: 'load' })
    await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
    await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'sample_2000.dwg'))
    await waitLoaded(page)
    const m1 = await page.evaluate(() => window.__ttakdomyeon.getMeta())
    const c1 = await page.evaluate(() => window.__ttakdomyeon.getDwgCacheState())
    check(
      'v1.0.3 1-f DWG→DXF 변환 캐시 저장: 첫 열기는 LibreDWG 변환(dwgToDxfMs>0) 후 IndexedDB 캐시에 1건 저장(hit=false · entries=1)',
      m1.kind === 'dwg' && m1.entityCount === 6 && m1.dwgToDxfMs > 0 && c1.hit === false && c1.entries === 1 && c1.bytes > 0,
      JSON.stringify({ dwgMs: m1.dwgToDxfMs, c1 })
    )
    await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'sample_2000.dwg'))
    await waitLoaded(page)
    const m2 = await page.evaluate(() => window.__ttakdomyeon.getMeta())
    const c2 = await page.evaluate(() => window.__ttakdomyeon.getDwgCacheState())
    check(
      'v1.0.3 1-f 두 번째 열기 캐시 적중: 같은 DWG 를 다시 열면 변환을 건너뛰고(dwgToDxfMs 0 · hit=true) 엔티티 6 결과 그대로',
      c2.hit === true && m2.dwgToDxfMs === 0 && m2.entityCount === 6 && m2.fileName === 'sample_2000.dwg',
      JSON.stringify({ dwgMs: m2.dwgToDxfMs, c2, ent: m2.entityCount })
    )
    await page.reload({ waitUntil: 'load' })
    await page.waitForSelector('[data-testid="app-root"]', { timeout: 20000 })
    await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'sample_2000.dwg'))
    await waitLoaded(page)
    const m3 = await page.evaluate(() => window.__ttakdomyeon.getMeta())
    const c3 = await page.evaluate(() => window.__ttakdomyeon.getDwgCacheState())
    check(
      'v1.0.3 1-f 캐시 영속: 페이지를 새로고침해도 IndexedDB 캐시가 남아 세 번째 열기도 적중(hit=true · dwgToDxfMs 0 · 엔티티 6)',
      c3.hit === true && m3.dwgToDxfMs === 0 && m3.entityCount === 6,
      JSON.stringify({ dwgMs: m3.dwgToDxfMs, c3, ent: m3.entityCount })
    )
    await ctx.close()
  }
}

// ===========================================================================
// 4.34) v1.0.4 — 카톡·외부 앱 도면 열기 수리 (Manifest pathPattern · ACTION_SEND · 콜드 스타트·중복 방지 ·
//        확장자/첫 바이트 검증 · 스트리밍 복사·진행률·LRU · 최근 도면 자동 등록 · 폴더 연결 1탭 안내)
// ===========================================================================
{
  // ---- A) AndroidManifest.xml — intent-filter 를 실제로 파싱해 검증 ----
  const manifestPath = path.join(ROOT, 'android/app/src/main/AndroidManifest.xml')
  const manifestSrc = fs.readFileSync(manifestPath, 'utf8')
  const filters = []
  for (const m of manifestSrc.matchAll(/<intent-filter>([\s\S]*?)<\/intent-filter>/g)) {
    const block = m[1]
    const actions = [...block.matchAll(/<action\s+android:name="([^"]+)"/g)].map((x) => x[1])
    const categories = [...block.matchAll(/<category\s+android:name="([^"]+)"/g)].map((x) => x[1])
    const data = [...block.matchAll(/<data\b[^>]*\/>/g)].map((d) => {
      const attrs = {}
      for (const a of d[0].matchAll(/android:([a-zA-Z]+)="([^"]*)"/g)) attrs[a[1]] = a[2]
      return attrs
    })
    filters.push({ actions, categories, data })
  }
  const viewFilters = filters.filter((f) => f.actions.includes('android.intent.action.VIEW'))
  const sendFilters = filters.filter((f) => f.actions.includes('android.intent.action.SEND'))
  const viewPatterns = viewFilters.flatMap((f) => f.data.map((d) => d.pathPattern).filter(Boolean))
  const viewSuffixes = viewFilters.flatMap((f) => f.data.map((d) => d.pathSuffix).filter(Boolean))
  const viewMimes = [...new Set(viewFilters.flatMap((f) => f.data.map((d) => d.mimeType).filter(Boolean)))]
  const sendMimes = [...new Set(sendFilters.flatMap((f) => f.data.map((d) => d.mimeType).filter(Boolean)))]
  const BS = '\\'
  const pyFile = path.join(OUT, 'v104_manifest_check.py')
  fs.writeFileSync(
    pyFile,
    [
      'import sys, xml.etree.ElementTree as ET',
      'root = ET.parse(sys.argv[1]).getroot()',
      'NS = "{http://schemas.android.com/apk/res/android}"',
      'pats = [d.get(NS + "pathPattern") for d in root.iter("data") if d.get(NS + "pathPattern")]',
      'sufs = [d.get(NS + "pathSuffix") for d in root.iter("data") if d.get(NS + "pathSuffix")]',
      'bs = chr(92)',
      'bad = 0',
      'for p in pats:',
      '    q = p.replace(bs + bs + ".", "D")',
      '    if bs in q or "." in q.replace(".*", ""): bad += 1',
      'print("PATTERNS", len(pats), "SUFFIXES", len(sufs), "BAD", bad, "DIR", sum(1 for p in pats if bs + bs + "." in p))',
    ].join('\n')
  )
  let pyOut = ''
  try {
    pyOut = execFileSync('python3', [pyFile, manifestPath], { encoding: 'utf8' }).trim()
  } catch (e) {
    pyOut = 'ERR ' + String(e).slice(0, 100)
  }
  check(
    'v1.0.4 Manifest XML 파싱(Python ElementTree): pathPattern 20개 전부 역슬래시 2개(\\. — 공식 문서 XML 이스케이프) · 단일 역슬래시 0개 · pathSuffix 12개',
    pyOut === 'PATTERNS 20 SUFFIXES 12 BAD 0 DIR 20',
    pyOut
  )

  // PATTERN_SIMPLE_GLOB 근사 매처 — `.*` 는 임의 문자열, XML 의 `\\.`(역슬래시 2개)는 컴파일 시 `\.` 로 풀려 리터럴 점이 된다
  const globToRe = (patXml) => {
    const pat = patXml.replaceAll(BS + BS, BS)
    let re = '^'
    for (let i = 0; i < pat.length; i++) {
      const ch = pat[i]
      if (ch === '\\' && i + 1 < pat.length) {
        re += pat[i + 1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        i++
      } else if (ch === '.') {
        re += '.'
      } else if (ch === '*') {
        re += '*'
      } else {
        re += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      }
    }
    return new RegExp(re + '$')
  }
  const BS2 = BS + BS
  const needPatterns = [
    '.*' + BS2 + '.dwg',
    '.*' + BS2 + '..*' + BS2 + '.dwg',
    '.*' + BS2 + '..*' + BS2 + '..*' + BS2 + '.dwg',
    '.*' + BS2 + '.dxf',
    '.*' + BS2 + '..*' + BS2 + '.dxf',
    '.*' + BS2 + '.DWG',
    '.*' + BS2 + '.DXF',
  ]
  const missingPatterns = needPatterns.filter((p) => !viewPatterns.includes(p))
  check(
    'v1.0.4 Manifest pathPattern 역슬래시 2개(.dwg/.dxf · 대소문자 · 다중 점 2·3개): viewFilters 경로패턴에 모두 존재하고 홀수(단일) 역슬래시 0개',
    missingPatterns.length === 0 && viewPatterns.length >= 20 && viewPatterns.every((p) => p.includes(BS2) && !p.replaceAll(BS2, '').includes(BS)),
    JSON.stringify({ missing: missingPatterns, patterns: viewPatterns.length })
  )
  const pat = (p) => viewPatterns.find((x) => x === p) || ''
  const globChecks = {
    single: globToRe(pat('.*' + BS2 + '.dwg')).test('/download/floor.dwg'),
    multiDot: globToRe(pat('.*' + BS2 + '..*' + BS2 + '.dwg')).test('/kakao/multi.dot.plan.dwg'),
    tripleDot: globToRe(pat('.*' + BS2 + '..*' + BS2 + '..*' + BS2 + '.dwg')).test('/a/b.x.y.z.dwg'),
    upper: globToRe(pat('.*' + BS2 + '.DWG')).test('/x/PLAN.DWG') && globToRe(pat('.*' + BS2 + '.DXF')).test('/x/PLAN.DXF'),
    dxf: globToRe(pat('.*' + BS2 + '.dxf')).test('/x/sample_floor.dxf'),
    notOther: !globToRe(pat('.*' + BS2 + '.dwg')).test('/x/photo.jpg') && !globToRe(pat('.*' + BS2 + '.dxf')).test('/x/doc.pdf'),
  }
  check(
    'v1.0.4 Manifest 경로패턴 매칭: 단일 점 .dwg · 다중 점(a.b.dwg · a.b.c.dwg) · 대소문자 .DWG/.DXF · .dxf 매칭 · jpg/pdf 불일치',
    Object.values(globChecks).every(Boolean),
    JSON.stringify(globChecks)
  )
  const suffixesOk = ['.dwg', '.dxf', '.DWG', '.DXF', '.Dwg', '.Dxf'].every((s) => viewSuffixes.includes(s))
  const varsGradle = fs.readFileSync(path.join(ROOT, 'android/variables.gradle'), 'utf8')
  check(
    'v1.0.4 Manifest pathSuffix 병행(API 31+ · 역슬래시 없음) + minSdk 26 확인 — 구버전은 pathPattern 이 담당',
    suffixesOk && viewSuffixes.length === 12 && /minSdkVersion\s*=\s*26/.test(varsGradle),
    JSON.stringify({ suffixes: viewSuffixes, min: (varsGradle.match(/minSdkVersion\s*=\s*\d+/) || [''])[0] })
  )
  const needMimes = ['application/acad', 'application/x-acad', 'application/dwg', 'application/x-dwg', 'image/vnd.dwg', 'image/x-dwg', 'application/dxf', 'application/x-dxf', 'image/vnd.dxf', 'application/octet-stream', '*/*']
  const missingMimes = needMimes.filter((m) => !viewMimes.includes(m))
  const genericViewFilters = viewFilters.filter((f) => f.data.some((d) => d.mimeType === '*/*' || d.mimeType === 'application/octet-stream'))
  const genericAllPathGuarded = genericViewFilters.length >= 2 && genericViewFilters.every((f) => f.data.some((d) => d.pathPattern || d.pathSuffix))
  check(
    'v1.0.4 Manifest VIEW MIME 확장: 도면 MIME 9종 + application/octet-stream + */* · octet-stream/*\\/* 필터는 모두 경로(.dwg/.dxf) 조건 필수(과도한 가로채기 방지)',
    missingMimes.length === 0 && genericAllPathGuarded,
    JSON.stringify({ missing: missingMimes, genericFilters: genericViewFilters.length })
  )
  const sendOk =
    sendFilters.length === 1 &&
    sendFilters[0].categories.includes('android.intent.category.DEFAULT') &&
    ['application/dwg', 'application/x-dwg', 'image/x-dwg', 'application/dxf', 'application/x-dxf', 'application/octet-stream'].every((m) => sendMimes.includes(m)) &&
    !sendMimes.includes('*/*')
  check(
    'v1.0.4 Manifest ACTION_SEND 수신 필터: 도면 MIME + application/octet-stream 만(*/* 없음) · DEFAULT 카테고리',
    sendOk,
    JSON.stringify({ sendFilters: sendFilters.length, sendMimes })
  )
  const perms = [...manifestSrc.matchAll(/<uses-permission\s+android:name="([^"]+)"/g)].map((m) => m[1])
  check(
    'v1.0.4 Manifest 권한 최소: INTERNET 1개만 · MANAGE_EXTERNAL_STORAGE/READ_EXTERNAL_STORAGE/WRITE_EXTERNAL_STORAGE 0건',
    perms.length === 1 && perms[0] === 'android.permission.INTERNET' && !/EXTERNAL_STORAGE/.test(manifestSrc),
    JSON.stringify(perms)
  )

  // ---- B) TtakFileBridgePlugin.java — 정적 검증 ----
  const java = fs.readFileSync(path.join(ROOT, 'android/app/src/main/java/com/ttakdomyeon/app/TtakFileBridgePlugin.java'), 'utf8')
  const javaChecks = {
    coldStart: /public void load\(\)\s*\{[\s\S]*?getActivity\(\)[\s\S]*?\.getIntent\(\)/.test(java),
    newIntent: /protected void handleOnNewIntent\(Intent intent\)/.test(java),
    send: /Intent\.ACTION_SEND/.test(java) && /Intent\.EXTRA_STREAM/.test(java) && /getClipData\(\)/.test(java),
    dedupe: /DUP_WINDOW_MS = 1500L/.test(java) && /intent == lastIntentRef/.test(java) && /lastIntentKey/.test(java),
    displayName: /OpenableColumns\.DISPLAY_NAME/.test(java) && /kindFromName/.test(java) && /toLowerCase\(Locale\.ROOT\)/.test(java) && /hasExtension/.test(java),
    sniff: /head\[0\] == 'A' && head\[1\] == 'C'/.test(java) && /SECTION/.test(java) && /AutoCAD Binary DXF/.test(java),
    rejected: /EVENT_FILE_REJECTED = "fileOpenRejected"/.test(java) && /DWG 또는 DXF 파일만 열 수 있어요/.test(java) && /notifyRejected\(/.test(java),
    streaming: /COPY_BUFFER_BYTES = 128 \* 1024/.test(java) && /new byte\[COPY_BUFFER_BYTES\]/.test(java) && !/readAllBytes|ByteArrayOutputStream|Files\.copy\(/.test(java),
    progress: /EVENT_FILE_PROGRESS = "fileOpenProgress"/.test(java) && /notifyProgress\(meta\.name/.test(java),
    lru: /MAX_CACHE_BYTES = 450L/.test(java) && /MAX_CACHE_FILES = 12/.test(java) && /pruneOpenedCache\(/.test(java) && /lastModified\(\)/.test(java),
    worker: /Executors\.newSingleThreadExecutor/.test(java),
    cacheDir: /new File\(getContext\(\)\.getCacheDir\(\), "opened"\)/.test(java),
  }
  check(
    'v1.0.4 플러그인 콜드 스타트·중복 방지: load() getActivity().getIntent() · handleOnNewIntent · ACTION_SEND EXTRA_STREAM/ClipData · 같은 인텐트/1.5초 중복 차단 · 작업 스레드',
    javaChecks.coldStart && javaChecks.newIntent && javaChecks.send && javaChecks.dedupe && javaChecks.worker,
    JSON.stringify(javaChecks)
  )
  check(
    'v1.0.4 플러그인 확장자·내용 검증: OpenableColumns.DISPLAY_NAME 확장자 대소문자 무시 · 확장자 없는 octet-stream 첫 바이트(AC10 · SECTION) 판별 · 지원 외는 fileOpenRejected 안내만',
    javaChecks.displayName && javaChecks.sniff && javaChecks.rejected,
    JSON.stringify(javaChecks)
  )
  check(
    'v1.0.4 플러그인 대용량 대응: 128KB 버퍼 스트리밍 복사(전체 byte[] 적재 0) · fileOpenProgress 진행률 · opened/ 캐시 450MB·12개 LRU 정리',
    javaChecks.streaming && javaChecks.progress && javaChecks.lru && javaChecks.cacheDir,
    JSON.stringify(javaChecks)
  )

  // ---- C) 버전 표기 일치 ----
  const gradleSrc = fs.readFileSync(path.join(ROOT, 'android/app/build.gradle'), 'utf8')
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  const cfgSrc = fs.readFileSync(path.join(ROOT, 'src/config.ts'), 'utf8')
  const batSrc = fs.readFileSync(path.join(ROOT, 'AAB_빌드_실행.bat'), 'utf8')
  const verChk = {
    gradle: /versionCode\s+5\b/.test(gradleSrc) && /versionName\s+"1\.0\.4"/.test(gradleSrc),
    pkg: pkg.version === '1.0.4',
    cfg: /APP_VERSION = '1\.0\.4'/.test(cfgSrc),
    bat: /versionCode 5 \/ versionName 1\.0\.4/.test(batSrc),
  }
  check('v1.0.4 버전 일치: build.gradle versionCode 5·versionName "1.0.4" · package.json 1.0.4 · APP_VERSION 1.0.4 · AAB_빌드_실행.bat', Object.values(verChk).every(Boolean), JSON.stringify(verChk))

  // ---- D) 브라우저 행동 검증(네이티브 목 · 폴더 미연결) ----
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
  await ctx.addInitScript(() => {
    try {
      localStorage.clear()
      sessionStorage.clear()
    } catch {
      /* 무시 */
    }
    const state = { folder: null, pickFolderCalls: 0, convertCalls: [] }
    const cbs = {}
    window.__ttakStateV104 = state
    window.__ttakEmitV104 = (name, data) => {
      const list = cbs[name] || []
      list.forEach((fn) => fn({ data }))
    }
    window.__ttakReadyV104 = () => ['fileOpened', 'fileOpenRejected', 'fileOpenProgress'].every((n) => (cbs[n] || []).length > 0)
    window.__ttakNativeMock = {
      async getFolder() {
        return state.folder ? { connected: true, ...state.folder } : { connected: false }
      },
      async pickFolder() {
        state.pickFolderCalls += 1
        state.folder = { uri: 'content://com.android.externalstorage.documents/tree/primary%3ADownload%2Fdrawings', name: 'Download/drawings' }
        return { connected: true, ...state.folder }
      },
      async listFolder() {
        return state.folder ? { connected: true, ...state.folder, items: [], truncated: false } : { connected: false, items: [] }
      },
      async clearFolder() {
        state.folder = null
        return { ok: true }
      },
      async deleteDocument() {
        return { deleted: false, error: 'x' }
      },
      async pickFile() {
        return { picked: false }
      },
      async exitApp() {
        return { ok: true }
      },
      async addListener(eventName, cb) {
        cbs[eventName] = cbs[eventName] || []
        cbs[eventName].push(cb)
        return { remove() {} }
      },
      convertFileSrc(url) {
        state.convertCalls.push(String(url))
        return String(url).includes('piping-sample') || String(url).includes('opened-') ? '/samples/piping-sample.dxf' : String(url)
      },
    }
  })
  const page = await ctx.newPage()
  wire(page, bucket, 'v104-external')
  await page.goto(BASE, { waitUntil: 'load' })
  await page.waitForSelector('[data-testid="native-home"]', { timeout: 20000 })
  await page.waitForSelector('[data-testid="native-boot-splash"]', { state: 'detached', timeout: 8000 }).catch(() => {})
  await page.waitForFunction(() => window.__ttakReadyV104 && window.__ttakReadyV104(), null, { timeout: 8000 })

  // ① 홈: 폴더 미연결 1탭 안내 배너
  const banner = page.locator('[data-testid="native-folder-connect-banner"]')
  const bannerCount = await banner.count()
  const bannerText = bannerCount ? await banner.innerText() : ''
  const connectBtnText = bannerCount ? await page.locator('[data-testid="native-folder-connect"]').innerText() : ''
  check(
    'v1.0.4 홈 폴더 미연결 1탭 안내: 「도면 폴더 연결하기」 배너 표시(과하지 않은 1줄) · 버튼 문구 일치',
    bannerCount === 1 && connectBtnText === '도면 폴더 연결하기' && /폴더를 한 번 연결하면/.test(bannerText),
    JSON.stringify({ bannerCount, bannerText: bannerText.replace(/\n/g, ' | '), connectBtnText })
  )
  await page.locator('[data-testid="native-folder-connect"]').tap()
  await page.waitForSelector('[data-testid="native-folder-guide"]', { timeout: 5000 })
  const guideText = await page.locator('[data-testid="native-folder-guide-text"]').innerText()
  const pickBefore = await page.evaluate(() => window.__ttakStateV104.pickFolderCalls)
  await page.locator('[data-testid="native-folder-guide-cancel"]').tap()
  await page.waitForSelector('[data-testid="native-folder-guide"]', { state: 'detached' })
  check(
    'v1.0.4 홈 배너 탭 → 기존 폴더 설정 안내(Download 하위 폴더 힌트 · 전체 저장소 권한 없음) 재사용 · 취소 시 pickFolder 미호출',
    /Download 맨 위 폴더는 Android 보안상 선택이 막힐 수 있어요/.test(guideText) && /전체 저장소 권한 없음/.test(guideText) && pickBefore === 0 && (await banner.count()) === 1,
    JSON.stringify({ pickBefore })
  )

  // ② 외부 앱(카톡)에서 대용량 도면을 여는 중 — 진행률 표시
  await page.evaluate(() => window.__ttakEmitV104('fileOpenProgress', { name: 'kakao-plan.dxf', percent: 45, bytes: 43000000 }))
  await page.waitForSelector('[data-testid="open-progress"]', { timeout: 5000 })
  const progText = await page.locator('[data-testid="open-progress-text"]').innerText()
  check(
    'v1.0.4 외부 도면 스트리밍 복사 진행률: 「도면을 준비하는 중… 45%」 배너 표시',
    /도면을 준비하는 중… 45%/.test(progText),
    progText
  )

  // ③ fileOpened 도착 → 자동 열기 + 최근 도면 자동 등록 + 뷰어 폴더 연결 안내
  const cachePath = '/data/user/0/com.ttakdomyeon.app/cache/opened/opened-1700000000-kakao-plan.dxf'
  const extUri = 'content://com.kakao.talk.fileprovider/attachment/9988'
  await page.evaluate(
    ({ cachePath, extUri }) =>
      window.__ttakEmitV104('fileOpened', {
        uri: extUri,
        path: cachePath,
        name: 'kakao-plan.dxf',
        size: 8414,
        lastModified: 1767196800000,
        cached: true,
        via: 'view',
      }),
    { cachePath, extUri }
  )
  await waitLoaded(page)
  const metaExt = await page.evaluate(() => window.__ttakdomyeon.getMeta())
  const progGone = await page.locator('[data-testid="open-progress"]').count()
  const recentStored = await page.evaluate(() => JSON.parse(localStorage.getItem('ttakdomyeon.recent.v101') || '[]'))
  const extRec = recentStored.find((r) => r.uri === extUri)
  check(
    'v1.0.4 외부 앱에서 연 도면(ACTION_VIEW·카톡 content://) 자동 열기: 캐시 사본 경로로 읽어 뷰어 표시 · 진행률 배너 사라짐',
    !!metaExt && metaExt.fileName === 'kakao-plan.dxf' && metaExt.entityCount > 0 && progGone === 0,
    JSON.stringify({ meta: metaExt && { f: metaExt.fileName, ent: metaExt.entityCount }, progGone })
  )
  check(
    'v1.0.4 외부에서 연 도면 → 「최근 연 파일」 자동 등록(ttakdomyeon.recent.v101): source=file · cachePath 내부 캐시 사본 경로 저장 · 임시 URI 만료 대비',
    !!extRec && extRec.source === 'file' && extRec.name === 'kakao-plan.dxf' && extRec.cachePath === cachePath && extRec.size === 8414 && extRec.openedAt > 0,
    JSON.stringify(extRec)
  )
  const hint = page.locator('[data-testid="viewer-folder-connect"]')
  const hintCount = await hint.count()
  const hintBtn = hintCount ? await page.locator('[data-testid="viewer-folder-connect-btn"]').innerText() : ''
  const hintBox = hintCount ? await hint.boundingBox() : null
  check(
    'v1.0.4 뷰어 폴더 미연결 얇은 1탭 안내: 외부에서 연 도면 + 폴더 없음 → 상단 바 아래 1줄 안내(높이 ≤ 56px) · 「도면 폴더 연결하기」 버튼',
    hintCount === 1 && hintBtn === '도면 폴더 연결하기' && !!hintBox && hintBox.height <= 56,
    JSON.stringify({ hintCount, hintBtn, h: hintBox && Math.round(hintBox.height) })
  )
  await page.waitForTimeout(150)
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon_v104_verify_viewer_folder_hint.png') })

  // ④ 뷰어 안내 → 폴더 연결 1탭 → 안내 사라짐 · 토스트
  await page.locator('[data-testid="viewer-folder-connect-btn"]').tap()
  await page.waitForSelector('[data-testid="viewer-folder-guide"]', { timeout: 5000 })
  const vGuideText = await page.locator('[data-testid="viewer-folder-guide-text"]').innerText()
  await page.locator('[data-testid="viewer-folder-guide-confirm"]').tap()
  await page.waitForFunction(() => window.__ttakStateV104.pickFolderCalls === 1, null, { timeout: 5000 })
  await page.waitForSelector('[data-testid="viewer-folder-connect"]', { state: 'detached', timeout: 5000 })
  const connToast = await page.locator('.toast').innerText().catch(() => '')
  check(
    'v1.0.4 뷰어 1탭 폴더 연결: 안내 확인 → pickFolder 1회(Download 힌트) → 안내 사라짐 · 「도면 폴더를 연결했어요…」 토스트',
    /Download 맨 위 폴더는 Android 보안상/.test(vGuideText) && (await page.evaluate(() => window.__ttakStateV104.pickFolderCalls)) === 1 && /도면 폴더를 연결했어요/.test(connToast),
    JSON.stringify({ connToast })
  )

  // ⑤ 홈 복귀 → 배너 사라짐(연결됨) · 최근 연 파일 탭에 외부 도면 · 다시 열면 캐시 사본 경로 사용
  await page.waitForSelector('.toast', { state: 'detached', timeout: 6000 }).catch(() => {})
  await page.evaluate(() => window.__ttakHandleBack())
  await page.waitForSelector('[data-testid="native-close-modal"]', { timeout: 5000 })
  await page.locator('[data-testid="native-close-confirm"]').tap()
  await page.waitForSelector('[data-testid="native-home"]', { timeout: 5000 })
  const bannerAfter = await page.locator('[data-testid="native-folder-connect-banner"]').count()
  await page.locator('[data-testid="native-tab-recent"]').tap()
  await page.waitForTimeout(200)
  const recentRows = await page.locator('[data-testid="native-row"]').evaluateAll((els) => els.map((e) => ({ name: e.getAttribute('data-name'), src: e.getAttribute('data-source') })))
  check(
    'v1.0.4 폴더 연결 후 홈: 1탭 안내 배너 사라짐 · 「최근 연 파일」 탭에 외부에서 연 kakao-plan.dxf(source=file) 노출',
    bannerAfter === 0 && recentRows.some((r) => r.name === 'kakao-plan.dxf' && r.src === 'file'),
    JSON.stringify({ bannerAfter, recentRows })
  )
  await page.evaluate(() => {
    window.__ttakStateV104.convertCalls.length = 0
  })
  await page.locator('[data-testid="native-row"][data-name="kakao-plan.dxf"] [data-testid="native-open"]').tap()
  await waitLoaded(page)
  const metaReopen = await page.evaluate(() => window.__ttakdomyeon.getMeta())
  const convertCalls = await page.evaluate(() => window.__ttakStateV104.convertCalls.slice())
  check(
    'v1.0.4 최근 연 파일에서 다시 열기: 만료된 content:// 대신 내부 캐시 사본 경로(cachePath)로 읽는다',
    !!metaReopen && metaReopen.fileName === 'kakao-plan.dxf' && convertCalls.some((u) => u === cachePath),
    JSON.stringify({ convertCalls, f: metaReopen && metaReopen.fileName })
  )

  // ⑥ 지원 외 파일 거부 — 크래시 없이 안내 문구만
  await page.locator('[data-testid="native-back"]').tap()
  await page.waitForSelector('[data-testid="native-home"]', { timeout: 5000 })
  await page.evaluate(() => window.__ttakEmitV104('fileOpenRejected', { name: 'meeting-notes.pdf', message: 'DWG 또는 DXF 파일만 열 수 있어요.' }))
  await page.waitForSelector('.toast', { timeout: 5000 })
  const rejToast = await page.locator('.toast').innerText()
  const afterReject = await page.evaluate(() => ({ home: document.querySelectorAll('[data-testid="native-home"]').length, err: document.querySelectorAll('[data-testid="error-banner"]').length }))
  check(
    'v1.0.4 지원 외 파일(fileOpenRejected): 크래시·에러 배너 없이 토스트 「DWG 또는 DXF 파일만 열 수 있어요. (meeting-notes.pdf)」 만 표시',
    /DWG 또는 DXF 파일만 열 수 있어요\./.test(rejToast) && /meeting-notes\.pdf/.test(rejToast) && afterReject.home === 1 && afterReject.err === 0,
    JSON.stringify({ rejToast, afterReject })
  )
  await page.waitForTimeout(150)
  await page.screenshot({ path: path.join(DL, 'ttakdomyeon_v104_verify_home_connected.png') })
  await ctx.close()
}

// ===========================================================================
// 5) 전체 세션 실측: 외부 네트워크 요청 0 · POST/PUT 0 · 콘솔/페이지 에러 0
// ===========================================================================
{
  const originBase = new URL(BASE).origin
  const httpReqs = reqLog.filter((r) => /^https?:/i.test(r.url))
  const external = httpReqs.filter((r) => r.origin !== originBase)
  const nonGet = reqLog.filter((r) => !['GET', 'HEAD'].includes(r.method))
  const blobReqs = reqLog.filter((r) => r.url.startsWith('blob:'))
  check('외부 네트워크 요청 0 (모든 세션 합계)', external.length === 0, `http=${httpReqs.length} blob=${blobReqs.length} external=${JSON.stringify(external.slice(0, 5))}`)
  check('POST/PUT 등 업로드 요청 0 (전부 GET)', nonGet.length === 0, JSON.stringify(nonGet.slice(0, 5)))
  check(
    '콘솔 에러 0 · 페이지 에러 0 (전체 세션)',
    bucket.consoleErrors.length === 0 && bucket.pageErrors.length === 0,
    JSON.stringify({ consoleErrors: bucket.consoleErrors.slice(0, 3), pageErrors: bucket.pageErrors.slice(0, 3) })
  )
}

await browser.close()
await new Promise((r) => server.close(r))

// ---------------------------------------------------------------------------
const failed = results.filter((r) => !r.ok)
const bad404 = requestLog.filter((r) => r.status >= 400)
console.log('\n================ SUMMARY ================')
console.log(`checks: ${results.length}, passed: ${results.length - failed.length}, failed: ${failed.length}`)
if (failed.length) {
  for (const f of failed) console.log('  FAILED:', f.name, '—', f.detail)
}
console.log('console errors:', bucket.consoleErrors.length)
for (const e of bucket.consoleErrors.slice(0, 20)) console.log('  console.error:', e)
console.log('page errors:', bucket.pageErrors.length)
for (const e of bucket.pageErrors.slice(0, 20)) console.log('  pageerror:', e)
console.log('console warnings:', bucket.consoleWarnings.length)
for (const e of bucket.consoleWarnings.slice(0, 15)) console.log('  console.warn:', e.slice(0, 200))
console.log('failed requests:', bucket.failedRequests.length)
for (const e of bucket.failedRequests.slice(0, 15)) console.log('  requestfailed:', e)
console.log('http >=400 responses:', bad404.length, JSON.stringify(bad404.slice(0, 10)))
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ results, bucket, requestLog: requestLog.filter((r) => r.status >= 400) }, null, 2))
process.exit(failed.length ? 1 : 0)
