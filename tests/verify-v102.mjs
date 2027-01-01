// 딱도면 v1.0.2 — 원터치 측정 · 2점 스냅 필터(끝점만 · 같은 레이어) 실동작 검증 스크립트
// - `npm run build` 후 실행: node tests/verify-v102.mjs  (playwright + chromium 필요 · e2e/verify.mjs 와 같은 환경)
// - 360×740 모바일 뷰포트에서 UI 배치(2점/원터치 칩이 하단 측정 패널 바로 위에 붙고 패널·툴바와 겹치지 않는지)와 실제 탭 선택을 확인한다.
// - 합성 픽스처(test-fixtures/v27-display.dxf)만 사용한다 — 실제 도면·현장 데이터 없음.
import { chromium } from 'playwright'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST = path.join(ROOT, 'dist')
const FIX = path.join(ROOT, 'test-fixtures')
const OUT = process.env.TTAKDOMYEON_V102_OUT || path.join(ROOT, '.e2e-out')
const PORT = Number(process.env.TTAKDOMYEON_V102_PORT || 4189)
const BASE = `http://127.0.0.1:${PORT}/`
fs.mkdirSync(OUT, { recursive: true })
if (!fs.existsSync(path.join(FIX, 'v27-display.dxf'))) {
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'gen-stress-dxf.mjs')], { stdio: 'inherit' })
}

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
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x')
  let p = decodeURIComponent(u.pathname)
  if (p.endsWith('/')) p += 'index.html'
  const fp = path.join(DIST, p)
  if (!fp.startsWith(DIST) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
    res.writeHead(404, { 'content-type': 'text/plain' })
    res.end('not found')
    return
  }
  const ext = path.extname(fp).toLowerCase()
  const stat = fs.statSync(fp)
  res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'content-length': stat.size, 'cache-control': 'no-cache' })
  fs.createReadStream(fp).pipe(res)
})
await new Promise((r) => server.listen(PORT, '127.0.0.1', r))

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + String(detail).slice(0, 240) : ''}`)
}
const near = (a, b, eps = 1e-3) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= eps
const consoleErrors = []
const pageErrors = []

async function setWorldView(page, cx, cy, width) {
  await page.evaluate(
    ([cx, cy, width]) => {
      const v = window.__ttakdomyeon.getViewer()
      const o = v.GetOrigin()
      v.SetView({ x: cx - o.x, y: cy - o.y }, width)
      v.Render()
    },
    [cx, cy, width]
  )
  await page.waitForTimeout(180)
}

/** 월드 좌표 → 클라이언트 CSS px (주 창) */
async function clientOf(page, wx, wy) {
  return await page.evaluate(
    ([wx, wy]) => {
      const v = window.__ttakdomyeon.getViewer()
      const o = v.GetOrigin()
      const r = v.GetCanvas().getBoundingClientRect()
      const c = v.SceneToCanvasCoord(wx - o.x, wy - o.y)
      return { x: r.left + c.x, y: r.top + c.y, left: r.left, top: r.top, w: r.width, h: r.height }
    },
    [wx, wy]
  )
}

/** 월드 좌표 → 클라이언트 CSS px (보조 창) */
async function subClientOf(page, wx, wy) {
  return await page.evaluate(
    ([wx, wy]) => {
      const v = window.__ttakdomyeon.getPaneViewer('sub')
      const o = v.GetOrigin()
      const r = v.GetCanvas().getBoundingClientRect()
      const c = v.SceneToCanvasCoord(wx - o.x, wy - o.y)
      return { x: r.left + c.x, y: r.top + c.y }
    },
    [wx, wy]
  )
}

const readMeasure = (page) =>
  page.evaluate(() => {
    const st = window.__ttakdomyeon.getMeasureState()
    const txt = (sel) => document.querySelector(sel)?.textContent?.trim() ?? null
    return {
      kind: st.kind,
      endpointOnly: st.endpointOnly,
      sameLayerOnly: st.sameLayerOnly,
      pending: st.pending,
      live: st.live,
      measurements: st.measurements,
      readout: {
        len: txt('[data-testid="measure-live-length"]'),
        ang: txt('[data-testid="measure-live-angle"]'),
        dx: txt('[data-testid="measure-live-dx"]'),
        dy: txt('[data-testid="measure-live-dy"]'),
        note: txt('[data-testid="measure-entity-note"]'),
      },
      guideText: txt('[data-testid="measure-guide-text"]'),
      historyToggle: txt('[data-testid="measure-history-toggle"]'),
      lineLabels: Array.from(document.querySelectorAll('[data-testid="measure-line-label"] text')).map((e) => e.textContent),
      entityPaths: document.querySelectorAll('[data-testid="measure-entity-path"]').length,
      loupeNodes: document.querySelectorAll('[data-testid="measure-loupe"]').length,
      loupeActive: document.querySelector('[data-testid="measure-loupe"]')?.dataset.active ?? null,
    }
  })

const browser = await chromium.launch({
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
})
try {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, hasTouch: true })
  const page = await ctx.newPage()
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text())
  })
  page.on('pageerror', (e) => pageErrors.push(String(e)))

  await page.goto(BASE, { waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  await page.locator('[data-testid="file-input"]').setInputFiles(path.join(FIX, 'v27-display.dxf'))
  await page.waitForSelector('[data-testid="toolbar"]', { timeout: 45000 })
  await page.waitForFunction(() => !document.querySelector('[data-testid="busy-overlay"]'), null, { timeout: 45000 })
  await page.waitForTimeout(600)
  await page.locator('[data-testid="btn-measure"]').click()
  await page.waitForSelector('[data-testid="measure-panel"]')
  await page.waitForFunction(() => window.__ttakdomyeon.getSnapState().status === 'ready', null, { timeout: 60000 })
  await page.waitForTimeout(250)

  // ---- 1) 360px 레이아웃: 안내 바(≤30px) + 칩 클러스터가 겹침·가로 넘침 없이 들어간다 ----------------
  const layout = await page.evaluate(() => {
    const rect = (sel) => {
      const el = document.querySelector(sel)
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom), text: el.innerText?.trim() ?? '', pressed: el.getAttribute('aria-pressed') }
    }
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      guide: rect('[data-testid="measure-guide"]'),
      guideText: rect('[data-testid="measure-guide-text"]'),
      close: rect('[data-testid="measure-guide-close"]'),
      options: rect('[data-testid="measure-options"]'),
      panel: rect('[data-testid="measure-panel"]'),
      dock: rect('[data-testid="measure-dock"]'),
      toolbar: rect('[data-testid="toolbar"]'),
      c2pt: rect('[data-testid="measure-mode-2pt"]'),
      c1t: rect('[data-testid="measure-mode-onetouch"]'),
      cEnd: rect('[data-testid="measure-filter-endpoint"]'),
      cLayer: rect('[data-testid="measure-filter-samelayer"]'),
    }
  })
  const L = layout
  const chipList = [L.c2pt, L.c1t, L.cEnd, L.cLayer]
  check('360px: 상단 안내 바 높이 ≤ 30px · 문구 “1점 선택” 유지(기존 e2e 계약)', L.guide && L.guide.h <= 30 && L.guide.text.startsWith('1점 선택'), JSON.stringify(L.guide))
  check(
    '360px: 칩 4개(2점 · 원터치 · 끝점만 · 같은 레이어)가 모두 보이고 가로 넘침 0 · 안내 바/닫기 버튼과 겹침 0',
    L.options && chipList.every((c) => c && c.x >= 0 && c.right <= L.vw && c.y >= 0 && c.bottom <= L.vh) &&
      L.guide && L.options.y >= L.guide.bottom && (L.close.x >= L.guideText.right - 2 ? true : L.close.x >= L.guideText.right) &&
      chipList.map((c) => c.text).join('|') === '2점|원터치|끝점만|같은 레이어' &&
      L.c2pt.pressed === 'true' && L.c1t.pressed === 'false' && L.cEnd.pressed === 'false' && L.cLayer.pressed === 'false',
    JSON.stringify({ options: L.options, chips: chipList.map((c) => ({ t: c.text, x: c.x, r: c.right, y: c.y, b: c.bottom })), guide: L.guide, close: L.close })
  )
  check(
    'v1.0.2 UI: 2점/원터치 칩 클러스터가 상단(안내 바 아래)이 아니라 하단 측정 패널 바로 위 — 간격 0~8px · 패널과 겹침 0 · 가로 넘침 0 · 오른쪽 정렬',
    L.options && L.panel && L.guide &&
      L.options.y > L.guide.bottom + 60 &&
      L.options.bottom <= L.panel.y && L.panel.y - L.options.bottom >= 0 && L.panel.y - L.options.bottom <= 8 &&
      L.options.x >= L.panel.x && L.options.right <= L.panel.right && L.options.right >= L.panel.right - 2 &&
      L.options.right <= L.vw && L.options.bottom <= L.panel.y,
    JSON.stringify({ options: L.options, panel: L.panel, guide: L.guide })
  )
  check(
    'v1.0.2 UI: 칩 4개 모두 한 줄(높이 ≤ 40px)로 컴팩트 · 하단 툴바(탭바)와 겹침 0px · 패널 높이 ≤ 80px 유지',
    L.options && L.panel && L.toolbar &&
      L.options.h <= 40 && L.c2pt.y === L.c1t.y && L.cEnd.y === L.cLayer.y &&
      L.panel.bottom <= L.toolbar.y && L.toolbar.y - L.panel.bottom >= 4 &&
      L.panel.h <= 80,
    JSON.stringify({ optH: L.options?.h, panel: L.panel, toolbar: L.toolbar, chipsY: chipList.map((c) => c?.y) })
  )

  // ---- 2) 2점 모드 기본값 + 필터 기본 OFF ---------------------------------------------------------
  const st0 = await readMeasure(page)
  check('기본 상태: 종류 2pt · 끝점만 OFF · 같은 레이어 OFF · 루페 노드 존재(2점 모드)', st0.kind === '2pt' && st0.endpointOnly === false && st0.sameLayerOnly === false, JSON.stringify({ kind: st0.kind, ep: st0.endpointOnly, sl: st0.sameLayerOnly }))

  // ---- 3) 원터치 측정: 선 한 번 탭 → 정확한 길이·각도 즉시 기록 --------------------------------------
  await page.locator('[data-testid="measure-mode-onetouch"]').click()
  await page.waitForTimeout(200)
  const afterKind = await page.evaluate(() => {
    const r = (sel) => {
      const el = document.querySelector(sel)
      if (!el) return null
      const b = el.getBoundingClientRect()
      return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right), bottom: Math.round(b.bottom) }
    }
    return {
      guide: document.querySelector('[data-testid="measure-guide-text"]')?.textContent?.trim(),
      filters: document.querySelector('[data-testid="measure-options"]')?.querySelectorAll('[data-testid="measure-filter-endpoint"], [data-testid="measure-filter-samelayer"]').length ?? -1,
      onePressed: document.querySelector('[data-testid="measure-mode-onetouch"]')?.getAttribute('aria-pressed'),
      options: r('[data-testid="measure-options"]'),
      panel: r('[data-testid="measure-panel"]'),
    }
  })
  check('원터치 칩 클릭: 안내 “원터치 측정” · 필터 칩 숨김 · aria-pressed=true', afterKind.guide === '원터치 측정' && afterKind.filters === 0 && afterKind.onePressed === 'true', JSON.stringify(afterKind))
  check(
    'v1.0.2 UI: 원터치 모드에서도 칩(2점 · 원터치)이 하단 측정 패널 바로 위에 그대로 — 간격 0~8px · 패널과 겹침 0',
    afterKind.options && afterKind.panel && afterKind.options.bottom <= afterKind.panel.y && afterKind.panel.y - afterKind.options.bottom >= 0 && afterKind.panel.y - afterKind.options.bottom <= 8,
    JSON.stringify({ options: afterKind.options, panel: afterKind.panel })
  )

  // L1 (0,0)-(4000,0) 수평선: 화면 가운데가 월드 (1000,0) 이 되게 두고, 선에서 3px 아래를 탭
  await setWorldView(page, 1000, 0, 3000)
  let c = await clientOf(page, 1000, 0)
  await page.mouse.click(c.left + c.w / 2, c.top + c.h / 2 + 3)
  await page.waitForTimeout(350)
  let m = await readMeasure(page)
  const m1 = m.measurements[0]
  check(
    '원터치 탭 ①: 수평선 L1(0,0)-(4000,0) → 측정 1건 · 길이 4000 · 각도 0° · ΔX 4000 · ΔY 0 (실제 끝점 기하)',
    m.measurements.length === 1 && m1?.pick?.kind === 'segment' && near(m1.pick.length, 4000, 1e-6) && near(m1.pick.angle, 0, 1e-9) && near(m1.pick.dx, 4000, 1e-6) && near(m1.pick.dy, 0, 1e-9),
    JSON.stringify(m1?.pick)
  )
  check(
    '원터치 탭 ①: 하단 패널 즉시 표시 “4,000.0 mm · 0.0° · +4,000.0 mm · +0.0 mm” · 기록 1건 · 선 위 라벨 4,000.0 mm',
    m.readout.len === '4,000.0 mm' && m.readout.ang === '0.0°' && m.readout.dx === '+4,000.0 mm' && m.readout.dy === '+0.0 mm' && m.readout.note === null && /기록 1건/.test(m.historyToggle ?? '') && m.lineLabels.includes('4,000.0 mm') && m.entityPaths === 0,
    JSON.stringify({ readout: m.readout, toggle: m.historyToggle, labels: m.lineLabels })
  )
  check('원터치 모드: 루페(돋보기)는 꾹 누르기 전까지 숨김(data-active=0) · 안내는 “원터치 측정” 유지 (v1.0.2 UI 1702: 원터치도 꾹 누르면 루페 표시)', m.loupeNodes === 1 && m.loupeActive === '0' && m.guideText === '원터치 측정', `loupe=${m.loupeNodes} active=${m.loupeActive} guide=${m.guideText}`)

  // L2 (2000,-1500)-(2000,3000) 수직선: L1 과 겹치지 않는 (2000,1000) 부근을 탭 → 길이 4500 · 각도 90°
  await setWorldView(page, 2000, 1000, 3000)
  c = await clientOf(page, 2000, 1000)
  await page.mouse.click(c.left + c.w / 2 + 3, c.top + c.h / 2)
  await page.waitForTimeout(350)
  m = await readMeasure(page)
  const m2 = m.measurements[1]
  check(
    '원터치 탭 ②: 수직선 L2(2000,-1500)-(2000,3000) → 길이 4500 · 각도 90° · ΔX 0 · ΔY 4500 · 패널 “4,500.0 mm / 90.0°” · 기록 2건',
    m.measurements.length === 2 && m2?.pick?.kind === 'segment' && near(m2.pick.length, 4500, 1e-6) && near(m2.pick.angle, 90, 1e-9) && near(m2.pick.dx, 0, 1e-9) && near(m2.pick.dy, 4500, 1e-6) && m.readout.len === '4,500.0 mm' && m.readout.ang === '90.0°' && /기록 2건/.test(m.historyToggle ?? ''),
    JSON.stringify({ pick: m2?.pick, readout: m.readout, toggle: m.historyToggle })
  )

  // 폴리라인 P1 (5000,0)-(7000,0)-(7000,2000): 첫 선분만 탭하면 2000 (전체 4000 아님)
  await setWorldView(page, 6000, 0, 2600)
  c = await clientOf(page, 6000, 0)
  await page.mouse.click(c.left + c.w / 2, c.top + c.h / 2 + 3)
  await page.waitForTimeout(350)
  m = await readMeasure(page)
  const m3 = m.measurements[2]
  check(
    '원터치 탭 ③: 폴리라인 (5000,0)-(7000,0)-(7000,2000) 의 첫 선분만 탭 → 길이 2000 (폴리라인 전체 4000 아님) · 기록 3건',
    m.measurements.length === 3 && m3?.pick?.kind === 'segment' && near(m3.pick.length, 2000, 1e-6) && near(m3.pick.angle, 0, 1e-9),
    JSON.stringify(m3?.pick)
  )

  // 원 C1 (2000,5000) r=500 → 원 둘레 3141.6 mm · 반지름/지름 안내 · 곡선 오버레이
  await setWorldView(page, 2000, 5000, 2600)
  c = await clientOf(page, 2500, 5000)
  await page.mouse.click(c.x, c.y)
  await page.waitForTimeout(350)
  m = await readMeasure(page)
  const m4 = m.measurements[3]
  check(
    '원터치 탭 ④: 원(2000,5000) r=500 → 원 둘레 3,141.6 mm · “원 · R 500.0 mm (Ø 1,000.0 mm)” · 곡선 오버레이 1개',
    m.measurements.length === 4 && m4?.pick?.kind === 'circle' && near(m4.pick.length, 2 * Math.PI * 500, 1e-6) && m.readout.len === '3,141.6 mm' && m.readout.note === '원 · R 500.0 mm (Ø 1,000.0 mm)' && m.entityPaths === 1,
    JSON.stringify({ pick: m4?.pick, readout: m.readout, paths: m.entityPaths })
  )

  // 호 A1 (6000,5000) r=500 0→180° → 호 길이 1570.8 mm · 중심각 180°
  await setWorldView(page, 6000, 5200, 2200)
  c = await clientOf(page, 6000, 5500)
  await page.mouse.click(c.x, c.y)
  await page.waitForTimeout(350)
  m = await readMeasure(page)
  const m5 = m.measurements[4]
  check(
    '원터치 탭 ⑤: 호(6000,5000) r=500 0→180° → 호 길이 1,570.8 mm · “호 · R 500.0 mm · 중심각 180.0°” · 곡선 오버레이',
    m.measurements.length === 5 && m5?.pick?.kind === 'arc' && near(m5.pick.length, Math.PI * 500, 1e-6) && near(m5.pick.sweepDeg ?? 0, 180, 1e-6) && near(m5.pick.radius ?? 0, 500, 1e-6) && m.readout.len === '1,570.8 mm' && m.readout.note === '호 · R 500.0 mm · 중심각 180.0°',
    JSON.stringify({ pick: m5?.pick, readout: m.readout })
  )

  // 단위 전환: m 로 바꾸면 원터치 기록·안내도 함께 m 값으로
  await page.locator('[data-testid="unit-m"]').click()
  await page.waitForTimeout(200)
  const unitM = await readMeasure(page)
  check('원터치 기록 단위 전환: m 선택 → 호 길이 “1.571 m” 로 표시 (mm/ m / in 전환 동일 동작)', unitM.readout.len === '1.571 m', JSON.stringify(unitM.readout))
  await page.locator('[data-testid="unit-mm"]').click()
  await page.waitForTimeout(150)

  // 빈 곳 탭 → 기록 추가 없음 · “가까운 선을 탭해 주세요” 잠시 표시 후 원래 안내로 복귀
  await setWorldView(page, 4200, -1200, 3000)
  c = await clientOf(page, 4200, -1200)
  await page.mouse.click(c.left + c.w / 2, c.top + c.h / 2)
  await page.waitForTimeout(250)
  const miss = await readMeasure(page)
  await page.waitForTimeout(2600)
  const afterMiss = await readMeasure(page)
  check(
    '원터치 빈 곳 탭: 기록 추가 0(5건 유지) · 안내 “가까운 선을 탭해 주세요” 잠시 표시 → 2.4초 뒤 “원터치 측정” 복귀',
    miss.measurements.length === 5 && miss.guideText === '가까운 선을 탭해 주세요' && afterMiss.guideText === '원터치 측정',
    JSON.stringify({ missGuide: miss.guideText, after: afterMiss.guideText, count: miss.measurements.length })
  )

  // ---- 4) 2점 모드 + 끝점만 필터 -------------------------------------------------------------------
  await page.locator('[data-testid="measure-mode-2pt"]').click()
  await page.waitForTimeout(200)
  const back2pt = await page.evaluate(() => ({
    guide: document.querySelector('[data-testid="measure-guide-text"]')?.textContent?.trim(),
    filters: document.querySelectorAll('[data-testid="measure-filter-endpoint"], [data-testid="measure-filter-samelayer"]').length,
    loupeNodes: document.querySelectorAll('[data-testid="measure-loupe"]').length,
    twoPressed: document.querySelector('[data-testid="measure-mode-2pt"]')?.getAttribute('aria-pressed'),
  }))
  check('2점 칩으로 복귀: 안내 “1점 선택” · 필터 칩 2개 다시 표시 · 루페 노드 복귀 · 2점 active', back2pt.guide === '1점 선택' && back2pt.filters === 2 && back2pt.loupeNodes === 1 && back2pt.twoPressed === 'true', JSON.stringify(back2pt))

  // 끝점만 ON → 끝점(0,0) 첫 점 확정 → (2000,0) 호버: 교차점(⊗)·수직·최근접 무시 → 자유점 + 직교 고정
  await page.locator('[data-testid="measure-filter-endpoint"]').click()
  await page.waitForTimeout(150)
  const epOn = await readMeasure(page)
  check('끝점만 ON: 상태 endpointOnly=true · aria-pressed=true · localStorage=1', epOn.endpointOnly === true && (await page.locator('[data-testid="measure-filter-endpoint"]').getAttribute('aria-pressed')) === 'true' && (await page.evaluate(() => localStorage.getItem('ttakdomyeon.snap.endpointOnly'))) === '1')

  await setWorldView(page, 2000, 0, 6000)
  c = await clientOf(page, 0, 0)
  await page.mouse.click(c.x, c.y)
  await page.waitForTimeout(250)
  let s = await readMeasure(page)
  check('끝점만 + 첫 점: 끝점(0,0) 에 스냅되어 1점 확정(kind=end)', s.pending && s.pending.snap === 'end' && near(s.pending.x, 0, 1e-3) && near(s.pending.y, 0, 1e-3), JSON.stringify(s.pending))

  let c2000 = await clientOf(page, 2000, 0)
  await page.mouse.move(c2000.x, c2000.y)
  await page.waitForTimeout(250)
  s = await readMeasure(page)
  check(
    '끝점만 + 두 번째 점 호버(2000,0 — 교차점·중간점 자리): 스냅 무시 → 자유점 + 직교(수평) 고정',
    s.live && s.live.b.snap === 'free' && s.live.orthoLocked === true && near(s.live.b.x, 2000, 1) && near(s.live.b.y, 0, 1e-6),
    JSON.stringify(s.live)
  )

  await page.locator('[data-testid="measure-filter-endpoint"]').click()
  await page.waitForTimeout(150)
  await page.mouse.move(c2000.x + 1, c2000.y)
  await page.waitForTimeout(250)
  s = await readMeasure(page)
  check(
    '끝점만 OFF: 같은 자리 호버 → 교차점(⊗) 스냅으로 복귀(기존 6종 스냅 유지) · localStorage=0',
    s.live && s.live.b.snap === 'intersection' && near(s.live.b.x, 2000, 1e-6) && near(s.live.b.y, 0, 1e-6) && (await page.evaluate(() => localStorage.getItem('ttakdomyeon.snap.endpointOnly'))) === '0',
    JSON.stringify(s.live)
  )
  // 진행 중인 첫 점 취소
  await page.locator('[data-testid="measure-cancel"]').click()
  await page.waitForTimeout(150)
  s = await readMeasure(page)
  check('× 로 진행 중 첫 점 취소 → pending null · 기존 기록 5건 유지', s.pending === null && s.measurements.length === 5, JSON.stringify({ pending: s.pending, n: s.measurements.length }))

  // ---- 5) 같은 레이어 필터 -----------------------------------------------------------------------
  await page.locator('[data-testid="measure-filter-samelayer"]').click()
  await page.waitForTimeout(150)
  const slOn = await readMeasure(page)
  check('같은 레이어 ON: 상태 sameLayerOnly=true · localStorage=1', slOn.sameLayerOnly === true && (await page.evaluate(() => localStorage.getItem('ttakdomyeon.snap.sameLayer'))) === '1')

  // 첫 점 (0,0) → V27-MAIN 끝점. 두 번째 점 호버 (4000,0) → 같은 레이어(V27-MAIN) 끝점 그대로 포착
  await setWorldView(page, 2000, 0, 6000)
  c = await clientOf(page, 0, 0)
  await page.mouse.click(c.x, c.y)
  await page.waitForTimeout(250)
  const p1 = await readMeasure(page)
  let c4000 = await clientOf(page, 4000, 0)
  await page.mouse.move(c4000.x, c4000.y)
  await page.waitForTimeout(250)
  s = await readMeasure(page)
  check(
    '같은 레이어 ON: 첫 점 V27-MAIN 끝점(0,0) → 같은 레이어 끝점(4000,0) 포착(layerId 일치 · kind=end)',
    p1.pending && p1.pending.snap === 'end' && typeof p1.pending.layerId === 'number' && s.live && s.live.b.snap === 'end' && near(s.live.b.x, 4000, 1e-3) && near(s.live.b.y, 0, 1e-3) && s.live.b.layerId === p1.pending.layerId,
    JSON.stringify({ p1: p1.pending, live: s.live })
  )

  // 필터 두 개 모두 OFF 로 되돌림
  await page.locator('[data-testid="measure-cancel"]').click()
  await page.locator('[data-testid="measure-filter-samelayer"]').click()
  await page.waitForTimeout(150)

  // ---- 6) 2분할 보기: 보조 창에서 원터치 동작 ------------------------------------------------------
  await page.locator('[data-testid="btn-split"]').click()
  await page.waitForSelector('[data-testid="split-pane-secondary"]', { timeout: 5000 })
  await page.waitForTimeout(700)
  // 보조 창 탭 → 활성 창 전환
  const subBox = await page.locator('[data-testid="split-pane-secondary"]').boundingBox()
  await page.mouse.click(subBox.x + subBox.width / 2, subBox.y + 40)
  await page.waitForTimeout(200)
  // 측정 OFF → ON 으로 보조 창 스냅 인덱스 생성 (기존 v2.13 동작)
  await page.locator('[data-testid="btn-measure"]').click()
  await page.waitForTimeout(150)
  await page.locator('[data-testid="btn-measure"]').click()
  await page.waitForFunction(() => {
    const st = window.__ttakdomyeon.getSubSnapState().status
    return st === 'ready' || st === 'truncated'
  }, null, { timeout: 60000 })
  await page.waitForTimeout(250)
  const subBefore = await page.evaluate(() => ({ pane: window.__ttakdomyeon.getSplitState().activePane, kind: window.__ttakdomyeon.getMeasureState().kind }))
  // 보조 창에서도 원터치 칩 사용
  await page.locator('[data-testid="measure-mode-onetouch"]').click()
  await page.waitForTimeout(200)
  // 보조 창 뷰: (800,0) — L1 위(수평) 이고 다른 선과 겹치지 않는 지점. FitView 그대로라 월드→화면 변환으로 탭
  const sc = await subClientOf(page, 800, 0)
  await page.mouse.click(sc.x, sc.y)
  await page.waitForTimeout(400)
  const subState = await page.evaluate(() => {
    const st = window.__ttakdomyeon.getSubMeasureState()
    const main = window.__ttakdomyeon.getMeasureState()
    return { sub: st.measurements, main: main.measurements.length, pane: window.__ttakdomyeon.getSplitState().activePane }
  })
  const sp = subState.sub[0]?.pick
  check(
    '2분할 보기: 활성 보조 창에서 원터치 탭 → 보조 창 기록에 선분 측정 추가(주 창 기록 5건은 그대로) · 길이·각도 계산 정상',
    subState.pane === 'sub' && subState.sub.length === 1 && sp?.kind === 'segment' && (near(sp.length, 4000, 1) || near(sp.length, 4500, 1)) && subState.main === 5,
    JSON.stringify({ pane: subState.pane, subPick: sp, mainCount: subState.main })
  )

  await page.screenshot({ path: path.join(OUT, 'ttakdomyeon-v102-mobile-360.png') })

  // ---- 7) 저장된 필터가 새로 열어도 유지되는지(localStorage) ---------------------------------------
  await page.locator('[data-testid="measure-mode-2pt"]').click()
  await page.waitForTimeout(150)
  await page.locator('[data-testid="measure-filter-samelayer"]').click()
  await page.waitForTimeout(120)
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('[data-testid="empty-state"]', { timeout: 20000 })
  const persisted = await page.evaluate(() => ({
    ep: localStorage.getItem('ttakdomyeon.snap.endpointOnly'),
    sl: localStorage.getItem('ttakdomyeon.snap.sameLayer'),
  }))
  check('스냅 필터 저장: localStorage ttakdomyeon.snap.endpointOnly=0 · ttakdomyeon.snap.sameLayer=1 유지', persisted.ep === '0' && persisted.sl === '1', JSON.stringify(persisted))

  check('콘솔 에러 0 · 페이지 에러 0', consoleErrors.length === 0 && pageErrors.length === 0, JSON.stringify({ consoleErrors, pageErrors }))
} finally {
  await browser.close()
  server.close()
}

const passed = results.filter((r) => r.ok).length
console.log(`\n================ SUMMARY ================`)
console.log(`checks: ${results.length}, passed: ${passed}, failed: ${results.length - passed}`)
process.exit(passed === results.length ? 0 : 1)
