// 딱도면 내장 샘플 도면 생성기
// 배관 평면(배관·플랜지·치수·문자·중심선 5개 레이어, 한글 라벨) DXF(ASCII, UTF-8, R2007)를 만든다.
// 실행: node scripts/gen-sample-dxf.mjs  → public/samples/piping-sample.dxf
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const outPath = path.resolve(__dirname, '../public/samples/piping-sample.dxf')

const LAYER = {
  PIPE: '배관',
  FLANGE: '플랜지',
  DIM: '치수',
  TEXT: '문자',
  CENTER: '중심선',
}

const lines = []
function g(code, value) {
  lines.push(String(code).padStart(3, ' '), String(value))
}
function num(n) {
  // 안정적인 소수 표현
  return Number(n.toFixed(4)).toString()
}

// ---- 엔티티 헬퍼 ----
function line(layer, x1, y1, x2, y2) {
  g(0, 'LINE')
  g(8, layer)
  g(10, num(x1))
  g(20, num(y1))
  g(30, '0.0')
  g(11, num(x2))
  g(21, num(y2))
  g(31, '0.0')
}

function lwpolyline(layer, pts, closed = false) {
  g(0, 'LWPOLYLINE')
  g(8, layer)
  g(90, pts.length)
  g(70, closed ? 1 : 0)
  for (const [x, y] of pts) {
    g(10, num(x))
    g(20, num(y))
  }
}

function circle(layer, cx, cy, r) {
  g(0, 'CIRCLE')
  g(8, layer)
  g(10, num(cx))
  g(20, num(cy))
  g(30, '0.0')
  g(40, num(r))
}

function text(layer, x, y, h, str, rotation = 0) {
  g(0, 'TEXT')
  g(8, layer)
  g(10, num(x))
  g(20, num(y))
  g(30, '0.0')
  g(40, num(h))
  g(1, str)
  if (rotation) g(50, num(rotation))
  g(7, 'Standard')
}

// 가운데 정렬 TEXT — DXF 72=1(중앙), 11/21 정렬점을 써서 글꼴 폭과 무관하게 정확히 가운데 맞춘다
function centeredText(layer, cx, cy, h, str, rotation = 0) {
  g(0, 'TEXT')
  g(8, layer)
  g(10, num(cx))
  g(20, num(cy))
  g(30, '0.0')
  g(40, num(h))
  g(1, str)
  if (rotation) g(50, num(rotation))
  g(7, 'Standard')
  g(72, 1)
  g(73, 0)
  g(11, num(cx))
  g(21, num(cy))
  g(31, '0.0')
}

// ---- 도면 좌표 ----
const MAIN_Y = 2600
const MAIN_HALF = 70 // DN150
const MAIN_X0 = 450
const MAIN_X1 = 5450
const BRANCH_X = 3000
const BRANCH_HALF = 45 // DN100
const BRANCH_Y0 = MAIN_Y + MAIN_HALF // 2670
const BRANCH_Y1 = 4250
const PUMP = { x: 5750, y: 2600, r: 300 }
const TANK = { x: 3000, y: 4550, r: 300 }

// ---------------- HEADER ----------------
g(0, 'SECTION')
g(2, 'HEADER')
g(9, '$ACADVER')
g(1, 'AC1021')
g(9, '$DWGCODEPAGE')
g(3, 'ANSI_949')
g(9, '$INSUNITS')
g(70, 4) // mm
g(9, '$MEASUREMENT')
g(70, 1) // metric
g(9, '$EXTMIN')
g(10, '-80.0')
g(20, '80.0')
g(30, '0.0')
g(9, '$EXTMAX')
g(10, '6480.0')
g(20, '5920.0')
g(30, '0.0')
g(0, 'ENDSEC')

// ---------------- TABLES ----------------
g(0, 'SECTION')
g(2, 'TABLES')

// LTYPE
g(0, 'TABLE')
g(2, 'LTYPE')
g(70, 1)
g(0, 'LTYPE')
g(2, 'CONTINUOUS')
g(70, 0)
g(3, 'Solid line')
g(72, 65)
g(73, 0)
g(40, '0.0')
g(0, 'ENDTAB')

// LAYER
const layerDefs = [
  ['0', 7],
  [LAYER.PIPE, 4], // 청록
  [LAYER.FLANGE, 30], // 주황
  [LAYER.DIM, 3], // 초록
  [LAYER.TEXT, 7], // 흰/검
  [LAYER.CENTER, 1], // 빨강
]
g(0, 'TABLE')
g(2, 'LAYER')
g(70, layerDefs.length)
for (const [name, color] of layerDefs) {
  g(0, 'LAYER')
  g(2, name)
  g(70, 0)
  g(62, color)
  g(6, 'CONTINUOUS')
}
g(0, 'ENDTAB')

// STYLE
g(0, 'TABLE')
g(2, 'STYLE')
g(70, 1)
g(0, 'STYLE')
g(2, 'Standard')
g(70, 0)
g(40, '0.0')
g(41, '1.0')
g(50, '0.0')
g(71, 0)
g(42, '2.5')
g(3, 'txt')
g(4, '')
g(0, 'ENDTAB')

g(0, 'ENDSEC')

// ---------------- ENTITIES ----------------
g(0, 'SECTION')
g(2, 'ENTITIES')

// 1) 테두리 (문자 레이어)
lwpolyline(LAYER.TEXT, [[-80, 80], [6480, 80], [6480, 5920], [-80, 5920]], true)

// 2) 메인 배관 DN150 (배관) — 분기 지점 위쪽 벽은 갈라서 티(T) 모양으로
line(LAYER.PIPE, MAIN_X0, MAIN_Y - MAIN_HALF, MAIN_X1, MAIN_Y - MAIN_HALF) // 아래 벽
line(LAYER.PIPE, MAIN_X0, MAIN_Y + MAIN_HALF, BRANCH_X - BRANCH_HALF, MAIN_Y + MAIN_HALF) // 위 벽(좌)
line(LAYER.PIPE, BRANCH_X + BRANCH_HALF, MAIN_Y + MAIN_HALF, MAIN_X1, MAIN_Y + MAIN_HALF) // 위 벽(우)
line(LAYER.PIPE, MAIN_X0, MAIN_Y - MAIN_HALF, MAIN_X0, MAIN_Y + MAIN_HALF) // 좌측 캡
line(LAYER.PIPE, MAIN_X1, MAIN_Y - MAIN_HALF, MAIN_X1, MAIN_Y + MAIN_HALF) // 우측 캡

// 3) 분기 배관 DN100 (배관)
line(LAYER.PIPE, BRANCH_X - BRANCH_HALF, BRANCH_Y0, BRANCH_X - BRANCH_HALF, BRANCH_Y1)
line(LAYER.PIPE, BRANCH_X + BRANCH_HALF, BRANCH_Y0, BRANCH_X + BRANCH_HALF, BRANCH_Y1)

// 4) 게이트 밸브 (배관) — 나비 모양 두 삼각형
const VALVE_Y = 3750
lwpolyline(
  LAYER.PIPE,
  [
    [BRANCH_X - BRANCH_HALF, VALVE_Y - 90],
    [BRANCH_X - BRANCH_HALF, VALVE_Y + 90],
    [BRANCH_X, VALVE_Y],
  ],
  true
)
lwpolyline(
  LAYER.PIPE,
  [
    [BRANCH_X + BRANCH_HALF, VALVE_Y - 90],
    [BRANCH_X + BRANCH_HALF, VALVE_Y + 90],
    [BRANCH_X, VALVE_Y],
  ],
  true
)
line(LAYER.PIPE, BRANCH_X, VALVE_Y, BRANCH_X + 60, VALVE_Y + 110) // 밸브 핸들선

// 5) 펌프 P-101 (배관)
circle(LAYER.PIPE, PUMP.x, PUMP.y, PUMP.r)
circle(LAYER.PIPE, PUMP.x, PUMP.y, 120)

// 6) 탱크 T-201 (배관)
circle(LAYER.PIPE, TANK.x, TANK.y, TANK.r)

// 7) 플랜지 (플랜지)
function flangeH(xc) {
  // 가로 배관용: 세로로 긴 사각형
  lwpolyline(
    LAYER.FLANGE,
    [
      [xc - 22, MAIN_Y - 110],
      [xc + 22, MAIN_Y - 110],
      [xc + 22, MAIN_Y + 110],
      [xc - 22, MAIN_Y + 110],
    ],
    true
  )
}
function flangeV(yc) {
  // 세로 배관용: 가로로 긴 사각형
  lwpolyline(
    LAYER.FLANGE,
    [
      [BRANCH_X - 100, yc - 22],
      [BRANCH_X + 100, yc - 22],
      [BRANCH_X + 100, yc + 22],
      [BRANCH_X - 100, yc + 22],
    ],
    true
  )
}
flangeH(1500)
flangeH(3900)
flangeV(3350)
flangeV(4150)

// 8) 중심선 (점선처럼 보이도록 짧은 선분으로 직접 그림)
function dashedLine(x1, y1, x2, y2, dash = 220, gap = 130) {
  const dx = x2 - x1
  const dy = y2 - y1
  const len = Math.hypot(dx, dy)
  if (len <= 0) return
  const ux = dx / len
  const uy = dy / len
  let pos = 0
  while (pos < len) {
    const end = Math.min(pos + dash, len)
    line(LAYER.CENTER, x1 + ux * pos, y1 + uy * pos, x1 + ux * end, y1 + uy * end)
    pos = end + gap
  }
}
dashedLine(280, MAIN_Y, 5420, MAIN_Y) // 메인 축
dashedLine(BRANCH_X, 2720, BRANCH_X, 4240) // 분기 축

// 펌프 센터 마크 (십자)
line(LAYER.CENTER, PUMP.x - PUMP.r - 90, PUMP.y, PUMP.x + PUMP.r + 90, PUMP.y)
line(LAYER.CENTER, PUMP.x, PUMP.y - PUMP.r - 90, PUMP.x, PUMP.y + PUMP.r + 90)
// 탱크 센터 마크 (십자)
line(LAYER.CENTER, TANK.x - TANK.r - 90, TANK.y, TANK.x + TANK.r + 90, TANK.y)
line(LAYER.CENTER, TANK.x, TANK.y - TANK.r - 90, TANK.x, TANK.y + TANK.r + 90)

// 9) 치수 (치수 레이어) — 하단 체인 + 전체 + 분기 높이
const DIM_Y = 1600
const DIM_Y2 = 1100
const stations = [MAIN_X0, 1500, 3900, MAIN_X1]
// 보조선
for (const x of stations) {
  line(LAYER.DIM, x, MAIN_Y - MAIN_HALF - 40, x, DIM_Y - 110)
}
// 체인 치수선
line(LAYER.DIM, MAIN_X0, DIM_Y, MAIN_X1, DIM_Y)
for (const x of stations) {
  line(LAYER.DIM, x - 38, DIM_Y - 38, x + 38, DIM_Y + 38) // 사선 틱
}
// 전체 치수선
for (const x of [MAIN_X0, MAIN_X1]) {
  line(LAYER.DIM, x, DIM_Y - 60, x, DIM_Y2 - 80)
  line(LAYER.DIM, x - 38, DIM_Y2 - 38, x + 38, DIM_Y2 + 38)
}
line(LAYER.DIM, MAIN_X0, DIM_Y2, MAIN_X1, DIM_Y2)

// 치수 숫자
const dimTextH = 170
centeredText(LAYER.DIM, (450 + 1500) / 2, DIM_Y + 75, dimTextH, '1,050')
centeredText(LAYER.DIM, (1500 + 3900) / 2, DIM_Y + 75, dimTextH, '2,400')
centeredText(LAYER.DIM, (3900 + 5450) / 2, DIM_Y + 75, dimTextH, '1,550')
centeredText(LAYER.DIM, (MAIN_X0 + MAIN_X1) / 2, DIM_Y2 + 75, dimTextH, '5,000')

// 분기 높이 치수 (세로) — 라벨("DN100 분기 배관")과 겹치지 않게 오른쪽에 둔다
const DIM_X = 5150
line(LAYER.DIM, BRANCH_X + BRANCH_HALF + 40, BRANCH_Y1, DIM_X + 90, BRANCH_Y1) // 위 보조선
line(LAYER.DIM, BRANCH_X + BRANCH_HALF + 40, BRANCH_Y0, DIM_X + 90, BRANCH_Y0) // 아래 보조선
line(LAYER.DIM, DIM_X, BRANCH_Y0, DIM_X, BRANCH_Y1) // 치수선
line(LAYER.DIM, DIM_X - 38, BRANCH_Y0 - 38, DIM_X + 38, BRANCH_Y0 + 38)
line(LAYER.DIM, DIM_X - 38, BRANCH_Y1 - 38, DIM_X + 38, BRANCH_Y1 + 38)
// 세로 치수 숫자(90° 회전)는 기준선에서 왼쪽(위쪽)으로 글자 높이만큼 자란다.
// 치수선(DIM_X) 위에 겹치지 않도록 선 오른쪽으로 넉넉히 띄운다 — 글자 띠는 [DIM_X+250-170, DIM_X+250] = [DIM_X+80, DIM_X+250].
centeredText(LAYER.DIM, DIM_X + 250, (BRANCH_Y0 + BRANCH_Y1) / 2, dimTextH, '1,580', 90)

// 10) 문자 (문자 레이어)
text(LAYER.TEXT, 120, 5440, 300, '배관 평면 샘플')
text(LAYER.TEXT, 120, 5160, 140, '단위: mm · 딱도면 내장 샘플 도면')
text(LAYER.TEXT, 120, 250, 130, '레이어: 배관 · 플랜지 · 치수 · 문자 · 중심선')

text(LAYER.TEXT, 700, 2790, 190, 'DN150 메인 배관')
text(LAYER.TEXT, 3120, 3120, 170, 'DN100 분기 배관')
text(LAYER.TEXT, 3160, 3690, 170, '게이트 밸브')
text(LAYER.TEXT, 1560, 2320, 140, '플랜지')
centeredText(LAYER.TEXT, 5680, 1960, 190, 'P-101 펌프')
text(LAYER.TEXT, 3420, 4610, 190, 'T-201 탱크')

g(0, 'ENDSEC')
g(0, 'EOF')

fs.mkdirSync(path.dirname(outPath), { recursive: true })
fs.writeFileSync(outPath, lines.join('\r\n') + '\r\n', 'utf8')
console.log(`[gen-sample-dxf] wrote ${outPath} (${lines.length / 2} groups, ${fs.statSync(outPath).size} bytes)`)
