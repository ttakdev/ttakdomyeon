// 현장 대형 도면(도각 여러 장 + 거대 그리드 블록 XCLIP + 레이어 135개 패턴)을 모사한 재현용 DXF 생성기.
//
// - test-fixtures/xclip-basic.dxf   : XCLIP(SPATIAL_FILTER)·MINSERT·basePoint·scale·rotation·
//                                      nested INSERT·ATTRIB·hidden(60=1)·frozen/off 레이어를
//                                      결정적인 수치로 검증하기 위한 작은 픽스처
// - test-fixtures/stress-135layers.dxf : 레이어 135개 · 수만 엔티티 · 거대 그리드 블록(XCLIP으로
//                                      일부만 보이게 자른 것) · 수천 TEXT/CIRCLE — 성능·렌더 비교용
//
// 두 파일 모두 git에 커밋하지 않는다(test-fixtures/*.dxf 는 .gitignore). e2e/verify.mjs 가
// 실행 전에 이 스크립트를 호출해 만든다.
//
// DXF 구조는 실제 AutoCAD/libredwg 출력과 같은 모양으로 쓴다:
//   INSERT: 102 {ACAD_XDICTIONARY 360 <xdic> 102 }
//   xdic DICTIONARY ─ 'ACAD_FILTER' ─> DICTIONARY ─ 'SPATIAL' ─> SPATIAL_FILTER
//   SPATIAL_FILTER: 70 N, (10,20)N (WCS 경계), 210/220/230, 11/21/31, 71 1,
//                   40×12 (inverse insert matrix), 40×12 (clip transform matrix)
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const FIX = path.join(root, 'test-fixtures')
fs.mkdirSync(FIX, { recursive: true })

class DxfWriter {
  constructor() {
    this.parts = []
    this.handle = 0x100
  }
  nextHandle() {
    const h = this.handle.toString(16).toUpperCase()
    this.handle += 1
    return h
  }
  g(code, value) {
    this.parts.push(String(code).padStart(3, ' '))
    this.parts.push(String(value))
  }
  section(name) {
    this.g(0, 'SECTION')
    this.g(2, name)
  }
  endsec() {
    this.g(0, 'ENDSEC')
  }
  text() {
    return this.parts.join('\n') + '\n'
  }
}

function fmt(n) {
  // -0 을 피하고 정밀도를 유지한다
  if (!Number.isFinite(n)) return '0.0'
  const r = Math.abs(n) < 1e-12 ? 0 : n
  return Number.isInteger(r) ? r.toFixed(1) : String(Number(r.toFixed(6)))
}

// ---------------------------------------------------------------------------
// 엔티티 작성기
// ---------------------------------------------------------------------------
function writeCommon(w, { handle, layer, color, hidden }) {
  w.g(5, handle)
  w.g(100, 'AcDbEntity')
  w.g(8, layer)
  if (color !== undefined) w.g(62, color)
  if (hidden) w.g(60, 1)
}
function line(w, layer, x1, y1, x2, y2, opts = {}) {
  w.g(0, 'LINE')
  writeCommon(w, { handle: opts.handle ?? w.nextHandle(), layer, color: opts.color, hidden: opts.hidden })
  w.g(100, 'AcDbLine')
  w.g(10, fmt(x1)); w.g(20, fmt(y1)); w.g(30, '0.0')
  w.g(11, fmt(x2)); w.g(21, fmt(y2)); w.g(31, '0.0')
}
function circle(w, layer, cx, cy, r, opts = {}) {
  w.g(0, 'CIRCLE')
  writeCommon(w, { handle: opts.handle ?? w.nextHandle(), layer, color: opts.color, hidden: opts.hidden })
  w.g(100, 'AcDbCircle')
  w.g(10, fmt(cx)); w.g(20, fmt(cy)); w.g(30, '0.0')
  w.g(40, fmt(r))
}
function textEnt(w, layer, str, x, y, h, opts = {}) {
  w.g(0, 'TEXT')
  writeCommon(w, { handle: opts.handle ?? w.nextHandle(), layer, color: opts.color, hidden: opts.hidden })
  w.g(100, 'AcDbText')
  w.g(10, fmt(x)); w.g(20, fmt(y)); w.g(30, '0.0')
  w.g(40, fmt(h))
  w.g(1, str)
  if (opts.rot) w.g(50, fmt(opts.rot))
  if (opts.width !== undefined) w.g(41, fmt(opts.width))
  w.g(7, 'STANDARD')
  if (opts.hAlign !== undefined) {
    w.g(72, opts.hAlign)
    if (opts.vAlign !== undefined) w.g(73, opts.vAlign)
    // 정렬 문자는 두 번째 정렬점(11/21)이 기준점이다
    w.g(11, fmt(opts.ax ?? x)); w.g(21, fmt(opts.ay ?? y)); w.g(31, '0.0')
  }
  w.g(100, 'AcDbText')
}
function lwpoly(w, layer, pts, closed, opts = {}) {
  w.g(0, 'LWPOLYLINE')
  writeCommon(w, { handle: opts.handle ?? w.nextHandle(), layer, color: opts.color, hidden: opts.hidden })
  w.g(100, 'AcDbPolyline')
  w.g(90, pts.length)
  w.g(70, closed ? 1 : 0)
  w.g(43, '0.0')
  for (const [x, y] of pts) {
    w.g(10, fmt(x)); w.g(20, fmt(y))
  }
}
function insert(w, layer, name, x, y, opts = {}) {
  const handle = opts.handle ?? w.nextHandle()
  w.g(0, 'INSERT')
  w.g(5, handle)
  if (opts.xdic) {
    w.g(102, '{ACAD_XDICTIONARY')
    w.g(360, opts.xdic)
    w.g(102, '}')
  }
  w.g(100, 'AcDbEntity')
  w.g(8, layer)
  w.g(100, 'AcDbBlockReference')
  if (opts.hasAttrib) w.g(66, 1)
  w.g(2, name)
  w.g(10, fmt(x)); w.g(20, fmt(y)); w.g(30, '0.0')
  if (opts.sx !== undefined || opts.sy !== undefined) {
    w.g(41, fmt(opts.sx ?? 1))
    w.g(42, fmt(opts.sy ?? (opts.sx ?? 1)))
    w.g(43, '1.0')
  }
  if (opts.rot) w.g(50, fmt(opts.rot))
  if (opts.columns || opts.rows) {
    w.g(70, opts.columns ?? 1)
    w.g(71, opts.rows ?? 1)
    w.g(44, fmt(opts.colSpacing ?? 0))
    w.g(45, fmt(opts.rowSpacing ?? 0))
  }
  return handle
}
function attrib(w, ownerHandle, tag, str, x, y, h, opts = {}) {
  w.g(0, 'ATTRIB')
  writeCommon(w, { handle: opts.handle ?? w.nextHandle(), layer: opts.layer ?? '0' })
  w.g(100, 'AcDbText')
  w.g(10, fmt(x)); w.g(20, fmt(y)); w.g(30, '0.0')
  w.g(40, fmt(h))
  w.g(1, str)
  w.g(7, 'STANDARD')
  w.g(100, 'AcDbAttribute')
  w.g(2, tag)
  w.g(70, opts.invisible ? 1 : 0)
}
function seqend(w, ownerHandle) {
  w.g(0, 'SEQEND')
  w.g(5, w.nextHandle())
  w.g(330, ownerHandle)
  w.g(100, 'AcDbEntity')
  w.g(8, '0')
}
function attdef(w, layer, tag, prompt, x, y, h, opts = {}) {
  w.g(0, 'ATTDEF')
  writeCommon(w, { handle: opts.handle ?? w.nextHandle(), layer })
  w.g(100, 'AcDbText')
  w.g(10, fmt(x)); w.g(20, fmt(y)); w.g(30, '0.0')
  w.g(40, fmt(h))
  w.g(1, opts.default ?? '')
  w.g(50, '0.0')
  w.g(41, '1.0')
  w.g(7, 'STANDARD')
  w.g(100, 'AcDbAttributeDefinition')
  w.g(3, prompt)
  w.g(2, tag)
  w.g(70, 0)
}

// 3x4 아핀(파일 순서): x' = m0*x + m1*y + m3, y' = m4*x + m5*y + m7
const IDENTITY_12 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]

function dict(w, handle, owner, entries, hard = false) {
  w.g(0, 'DICTIONARY')
  w.g(5, handle)
  w.g(330, owner)
  w.g(100, 'AcDbDictionary')
  w.g(281, 1)
  for (const [name, h] of entries) {
    w.g(3, name)
    w.g(hard ? 360 : 350, h)
  }
}
function spatialFilter(w, handle, owner, ptsWcs, inverse12) {
  w.g(0, 'SPATIAL_FILTER')
  w.g(5, handle)
  w.g(102, '{ACAD_REACTORS')
  w.g(330, owner)
  w.g(102, '}')
  w.g(330, owner)
  w.g(100, 'AcDbFilter')
  w.g(100, 'AcDbSpatialFilter')
  w.g(70, ptsWcs.length)
  for (const [x, y] of ptsWcs) {
    w.g(10, fmt(x)); w.g(20, fmt(y))
  }
  w.g(210, '0.0'); w.g(220, '0.0'); w.g(230, '1.0')
  w.g(11, '0.0'); w.g(21, '0.0'); w.g(31, '0.0')
  w.g(71, 1) // clipping enabled
  w.g(72, 0)
  w.g(73, 0)
  for (const v of inverse12) w.g(40, fmt(v))
  for (const v of IDENTITY_12) w.g(40, fmt(v))
  return handle
}

// INSERT 의 블록→WCS 변환(평행이동 + 회전 + 스케일, 기준점 포함)의 역행렬(파일 순서 12값).
// WCS 점 p 에 대해: block = M^-1 (p).  world = pos + R(rot) * S(sx, sy) * (block - base)
function inverseInsertMatrix({ pos, sx, sy, rotDeg, base }) {
  const th = ((rotDeg ?? 0) * Math.PI) / 180
  const c = Math.cos(th)
  const s = Math.sin(th)
  // world = pos + R * S * raw - R * S * base
  // [wx]   [c -s][sx 0] [rx]   [posx]   [ .. ]
  // [wy] = [s  c][0 sy] [ry] + [posy] - A*base
  const a00 = c * sx, a01 = -s * sy
  const a10 = s * sx, a11 = c * sy
  const det = a00 * a11 - a01 * a10
  const i00 = a11 / det, i01 = -a01 / det
  const i10 = -a10 / det, i11 = a00 / det
  // raw = A^-1 * (world - pos) + base
  const tx = i00 * (-pos[0]) + i01 * (-pos[1]) + base[0]
  const ty = i10 * (-pos[0]) + i11 * (-pos[1]) + base[1]
  return [i00, i01, 0, tx, i10, i11, 0, ty, 0, 0, 1, 0]
}

function writeHeader(w, { acadver = 'AC1021', insunits = 4 } = {}) {
  w.section('HEADER')
  w.g(9, '$ACADVER'); w.g(1, acadver)
  w.g(9, '$DWGCODEPAGE'); w.g(3, 'ANSI_949')
  w.g(9, '$INSUNITS'); w.g(70, insunits)
  w.g(9, '$MEASUREMENT'); w.g(70, 1)
  // 현장 파일처럼 EXTMIN/EXTMAX 가 실제 기하와 어긋나 있어도 화면 맞춤이 기하 기준이어야 한다
  w.g(9, '$EXTMIN'); w.g(10, '-9999999.0'); w.g(20, '-9999999.0'); w.g(30, '0.0')
  w.g(9, '$EXTMAX'); w.g(10, '9999999.0'); w.g(20, '9999999.0'); w.g(30, '0.0')
  w.g(9, '$XCLIPFRAME'); w.g(280, 2)
  w.endsec()
}

function writeLayerTable(w, layers) {
  w.section('TABLES')
  w.g(0, 'TABLE'); w.g(2, 'LAYER'); w.g(5, w.nextHandle()); w.g(330, '0'); w.g(100, 'AcDbSymbolTable'); w.g(70, layers.length)
  for (const l of layers) {
    w.g(0, 'LAYER')
    w.g(5, w.nextHandle())
    w.g(330, '2')
    w.g(100, 'AcDbSymbolTableRecord')
    w.g(100, 'AcDbLayerTableRecord')
    w.g(2, l.name)
    w.g(70, l.frozen ? 1 : 0)
    w.g(62, l.color)
    w.g(6, 'Continuous')
  }
  w.g(0, 'ENDTAB')
  w.endsec()
}

function beginBlock(w, name, base) {
  w.g(0, 'BLOCK')
  w.g(5, w.nextHandle())
  w.g(330, '1')
  w.g(100, 'AcDbEntity')
  w.g(8, '0')
  w.g(100, 'AcDbBlockBegin')
  w.g(2, name)
  w.g(70, 0)
  w.g(10, fmt(base[0])); w.g(20, fmt(base[1])); w.g(30, '0.0')
  w.g(3, name)
  w.g(1, '')
}
function endBlock(w) {
  w.g(0, 'ENDBLK')
  w.g(5, w.nextHandle())
  w.g(330, '1')
  w.g(100, 'AcDbEntity')
  w.g(8, '0')
  w.g(100, 'AcDbBlockEnd')
}

// ===========================================================================
// 1) xclip-basic.dxf — 수치가 정확히 떨어지는 결정적 픽스처
// ===========================================================================
export function buildXclipBasic() {
  const w = new DxfWriter()
  writeHeader(w)
  writeLayerTable(w, [
    { name: '0', color: 7 },
    { name: 'GRID', color: 3 },
    { name: 'FRAME', color: 5 },
    { name: 'X-FROZEN', color: 6, frozen: true },
    { name: 'X-OFF', color: -2 }, // 62 음수 → 꺼짐
    { name: 'TEXT', color: 7 },
  ])

  w.section('BLOCKS')
  beginBlock(w, '*Model_Space', [0, 0])
  endBlock(w)

  // 길쭉한 블록: 기준점 (1000,2000), 내용은 raw 1000..11000 x 2000..7000
  beginBlock(w, 'LONGBLOCK', [1000, 2000])
  line(w, '0', 1000, 2000, 11000, 2000)
  line(w, '0', 1000, 2000, 1000, 7000)
  circle(w, '0', 6000, 4500, 1000)
  textEnt(w, '0', 'X', 5000, 4000, 500)
  lwpoly(w, '0', [[1000, 2000], [6000, 2000], [6000, 4000], [1000, 4000]], true)
  endBlock(w)

  // 회전·스케일 클립 검증용
  beginBlock(w, 'ROTBLOCK', [0, 0])
  line(w, '0', 0, 0, 1000, 0)
  line(w, '0', 0, 0, 0, 1000)
  circle(w, '0', 500, 500, 400)
  endBlock(w)

  // MINSERT 검증용
  beginBlock(w, 'BUBBLES', [0, 0])
  circle(w, '0', 0, 0, 100)
  textEnt(w, '0', 'A', 0, 0, 100, { hAlign: 1, vAlign: 2, ax: 0, ay: 0 })
  endBlock(w)

  // 기준점 비영점 + 스케일 0.1 / 10 / -1 / 회전 검증용
  beginBlock(w, 'BPBLOCK', [1000, 2000])
  line(w, '0', 1000, 2000, 2000, 2000)
  textEnt(w, '0', 'BP', 1000, 2000, 100)
  endBlock(w)

  // 중첩 INSERT
  beginBlock(w, 'INNER', [0, 0])
  line(w, '0', 0, 0, 100, 0)
  endBlock(w)
  beginBlock(w, 'OUTER', [0, 0])
  insert(w, '0', 'INNER', 50, 0, { sx: 2, sy: 2 })
  endBlock(w)

  // ATTDEF 가 있는 블록 (값은 ATTRIB 로 표시돼야 한다)
  beginBlock(w, 'TAGBLOCK', [0, 0])
  circle(w, '0', 0, 0, 200)
  attdef(w, '0', 'NO', 'Number?', 0, 0, 120)
  endBlock(w)

  w.endsec() // BLOCKS

  w.section('ENTITIES')
  // (1) 클립된 LONGBLOCK INSERT — WCS 경계 (100,50)-(2100,1050)
  //     world = pos + (raw - base) => raw = world - pos + base = (wx+900, wy+1950)
  const clip1Inverse = inverseInsertMatrix({ pos: [100, 50], sx: 1, sy: 1, rotDeg: 0, base: [1000, 2000] })
  insert(w, 'GRID', 'LONGBLOCK', 100, 50, { handle: 'A01', xdic: 'A10' })

  // (2) 같은 블록의 클립 없는 두 번째 INSERT — 전체가 그대로 보여야 한다 (x 19100..29100)
  insert(w, 'GRID', 'LONGBLOCK', 20000, 0, { handle: 'A02' })

  // (3) 회전 90°·스케일 2 클립 INSERT (ROTBLOCK) — WCS 경계 (49900,4900)-(51000,6100)
  insert(w, 'GRID', 'ROTBLOCK', 50000, 5000, { handle: 'A03', sx: 2, sy: 2, rot: 90, xdic: 'A11' })

  // (4) MINSERT: BUBBLES 4열 × 2행, 간격 300/250, 위치 (130000, 0) → x 130000..130900(+r100)
  insert(w, 'GRID', 'BUBBLES', 130000, 0, { handle: 'A04', columns: 4, rows: 2, colSpacing: 300, rowSpacing: 250 })

  // (5) 기준점 비영점 + 스케일
  insert(w, 'GRID', 'BPBLOCK', 80000, 0, { handle: 'A05', sx: 0.1, sy: 0.1 })
  insert(w, 'GRID', 'BPBLOCK', 85000, 0, { handle: 'A06', sx: 10, sy: 10 })
  insert(w, 'GRID', 'BPBLOCK', 100000, 0, { handle: 'A07', sx: -1, sy: 1 })
  insert(w, 'GRID', 'BPBLOCK', 105000, 0, { handle: 'A08', sx: 1, sy: 1, rot: 90 })

  // (6) 중첩 INSERT — OUTER 기준점 0, INNER 가 (50,0) 스케일 2 → 줄 (50,0)-(250,0)
  insert(w, 'GRID', 'OUTER', 110000, 0, { handle: 'A09' })

  // (7) ATTRIB 가 붙은 INSERT — 점 (118000,0), ATTRIB 'ATT' at (118000, 500)
  insert(w, 'GRID', 'TAGBLOCK', 118000, 0, { handle: 'A0A', hasAttrib: true })
  attrib(w, 'A0A', 'NO', 'ATT', 118000, 500, 100, { handle: 'A0B' })
  seqend(w, 'A0A')

  // (8) 보이지 않는 엔티티(60=1) — 화면·경계에 영향 없어야 한다
  line(w, 'GRID', 0, -1000, 5000, -1000, { hidden: true, handle: 'A0C' })
  // 동결 레이어 — 통째로 빠져야 한다 (레이어 목록에도 나오지 않음)
  line(w, 'X-FROZEN', 0, -3000, 5000, -3000, { handle: 'A0D' })
  // 꺼진 레이어(62<0) — 기본 숨김(레이어 목록에 visible=false)
  line(w, 'X-OFF', 100, 50, 500, 300, { handle: 'A0E' })
  // FRAME 레이어(클립 경계와 같은 사각 테두리 — 경계 밖으로 나가지 않음) · TEXT 레이어 표기
  lwpoly(w, 'FRAME', [[100, 50], [2100, 50], [2100, 1050], [100, 1050]], true, { handle: 'A0F' })
  textEnt(w, 'TEXT', 'FRAME', 500, 500, 100, { handle: 'A0G' })
  w.endsec() // ENTITIES

  w.section('OBJECTS')
  // 클립 1: 경계 WCS (100,50)-(2100,1050) → 블록 좌표 raw (1000,2000)-(3000,3000)
  dict(w, 'A10', 'A01', [['ACAD_FILTER', 'A12']])
  dict(w, 'A12', 'A10', [['SPATIAL', 'A14']], true)
  spatialFilter(w, 'A14', 'A12', [[100, 50], [2100, 50], [2100, 1050], [100, 1050]], clip1Inverse)
  // 클립 3: 회전 90·스케일 2 → WCS 경계 (49900,4900)-(51000,6100)
  dict(w, 'A11', 'A03', [['ACAD_FILTER', 'A13']])
  dict(w, 'A13', 'A11', [['SPATIAL', 'A15']], true)
  spatialFilter(w, 'A15', 'A13', [[49900, 4900], [51000, 4900], [51000, 6100], [49900, 6100]],
    inverseInsertMatrix({ pos: [50000, 5000], sx: 2, sy: 2, rotDeg: 90, base: [0, 0] }))
  w.endsec()

  w.g(0, 'EOF')
  return w.text()
}

// ===========================================================================
// 2) stress-135layers.dxf — 레이어 135개 · 수만 엔티티 · XCLIP 거대 블록
// ===========================================================================
export function buildStress135(scale = 1) {
  const w = new DxfWriter()
  writeHeader(w)

  // 135개: S-STR-001..131(131개) + 0 + DEFPOINTS + X-FROZEN + X-OFF
  const LAYERS = []
  for (let i = 1; i <= 131; i++) {
    const n = String(i).padStart(3, '0')
    const palette = [1, 2, 3, 4, 5, 6, 7, 8, 9, 30, 40, 150, 190, 210]
    LAYERS.push({ name: `S-STR-${n}`, color: palette[i % palette.length] })
  }
  LAYERS.push({ name: '0', color: 7 })
  LAYERS.push({ name: 'DEFPOINTS', color: 7 })
  LAYERS.push({ name: 'X-FROZEN', color: 6, frozen: true })
  LAYERS.push({ name: 'X-OFF', color: -2 }) // 62 = -2 → 꺼짐(기본 숨김)
  writeLayerTable(w, LAYERS)

  const GRID_BASE = [1000, 2000]
  const GRID_INSERT_POS = [0, 0]
  const GRID_INSERT_SCALE = 1

  w.section('BLOCKS')
  beginBlock(w, '*Model_Space', [0, 0])
  endBlock(w)

  // --- 거대 그리드 블록: 축선 45개(10~54) × A~C, 버블 원+문자, 라벨 다수 -----------
  beginBlock(w, 'GRID_MASTER', GRID_BASE)
  const gx0 = 1000
  const gy0 = 2000
  const dx = 4000
  const dy = 3000
  const nCols = 45
  const nRows = 3
  for (let i = 0; i < nCols; i++) {
    const x = gx0 + i * dx
    line(w, '0', x, gy0, x, gy0 + dy * nRows)
    // 상단 번호 버블 (10..54)
    const cyTop = gy0 + dy * nRows + 1500
    circle(w, '0', x, cyTop, 900)
    textEnt(w, '0', String(10 + i), x, cyTop, 800, { hAlign: 1, vAlign: 2, ax: x, ay: cyTop })
  }
  for (let j = 0; j < nRows; j++) {
    const y = gy0 + j * dy
    line(w, '0', gx0, y, gx0 + (nCols - 1) * dx, y)
    // 좌측 문자 버블 (A·B·C)
    const cxLeft = gx0 - 1500
    circle(w, '0', cxLeft, y, 900)
    textEnt(w, '0', 'ABC'[j], cxLeft, y, 800, { hAlign: 1, vAlign: 2, ax: cxLeft, ay: y })
  }
  // 셀 내부 작은 표기/원 (밀도)
  for (let k = 0; k < 240; k++) {
    const i = k % nCols
    const j = Math.floor(k / nCols) % nRows
    const x = gx0 + i * dx + 800 + (k % 5) * 420
    const y = gy0 + j * dy + 600 + (k % 3) * 500
    circle(w, '0', x, y, 120)
    textEnt(w, '0', `G${10 + i}-${'ABC'[j]}`, x, y, 260)
  }
  endBlock(w)

  // --- 시트 프레임블록(작은 도각) ------------------------------------------------
  beginBlock(w, 'SHEET', [0, 0])
  lwpoly(w, '0', [[0, 0], [8410, 0], [8410, 5940], [0, 5940]], true)
  line(w, '0', 0, 0, 8410, 5940, { color: 8 })
  line(w, '0', 0, 5940, 8410, 0, { color: 8 })
  endBlock(w)

  // --- MINSERT 버블 블록 ---------------------------------------------------------
  beginBlock(w, 'BUBBLE_A', [0, 0])
  circle(w, '0', 0, 0, 350)
  textEnt(w, '0', 'A1', 0, 0, 320, { hAlign: 1, vAlign: 2, ax: 0, ay: 0 })
  endBlock(w)

  // --- 기준점 비영점 + 스케일/회전 검증 블록 -------------------------------------
  beginBlock(w, 'BP_MODULE', [2500, 3000])
  lwpoly(w, '0', [[2500, 3000], [4500, 3000], [4500, 4000], [2500, 4000]], true)
  textEnt(w, '0', 'MOD', 2500, 3500, 300)
  endBlock(w)

  // --- 중첩 INSERT ---------------------------------------------------------------
  beginBlock(w, 'NEST_IN', [0, 0])
  line(w, '0', 0, 0, 2000, 0)
  circle(w, '0', 2000, 0, 200)
  endBlock(w)
  beginBlock(w, 'NEST_OUT', [500, 500])
  insert(w, '0', 'NEST_IN', 1500, 500, { sx: 2, sy: 2, rot: 30 })
  endBlock(w)

  // --- ATTDEF 블록 ---------------------------------------------------------------
  beginBlock(w, 'TAG_TITLE', [0, 0])
  lwpoly(w, '0', [[0, 0], [3000, 0], [3000, 800], [0, 800]], true)
  attdef(w, '0', 'TITLE', 'Title?', 200, 200, 350)
  endBlock(w)

  w.endsec() // BLOCKS

  w.section('ENTITIES')

  // (A) 시트 프레임들 -------------------------------------------------------------
  // 가운데 큰 도각(KEY PLAN) — 84100 × 59400
  lwpoly(w, 'DEFPOINTS', [[0, 0], [84100, 0], [84100, 59400], [0, 59400]], true, { handle: 'B001' })
  // 위 작은 시트 2장
  insert(w, 'DEFPOINTS', 'SHEET', 1000, 80000, { handle: 'B002' })
  insert(w, 'DEFPOINTS', 'SHEET', 11000, 80000, { handle: 'B003' })
  // 아래 작은 시트 13장 (가로 줄)
  for (let i = 0; i < 13; i++) {
    insert(w, 'DEFPOINTS', 'SHEET', 1000 + i * 9800, -30000, { handle: `B1${String(i).padStart(2, '0')}` })
  }

  // (B) 거대 그리드 블록 INSERT + XCLIP ------------------------------------------
  // 클립 경계 WCS: (1000,1000)-(31000,8000) — 도각 안 왼쪽 위 창.
  // 클립이 없으면 그리드가 x 0..177000, y 0..12400 으로 도면 전체를 덮는다.
  const gridInsHandle = 'C001'
  insert(w, '0', 'GRID_MASTER', GRID_INSERT_POS[0], GRID_INSERT_POS[1], {
    handle: gridInsHandle,
    sx: GRID_INSERT_SCALE,
    sy: GRID_INSERT_SCALE,
    xdic: 'C010',
  })
  const gridInv = inverseInsertMatrix({
    pos: GRID_INSERT_POS,
    sx: GRID_INSERT_SCALE,
    sy: GRID_INSERT_SCALE,
    rotDeg: 0,
    base: GRID_BASE,
  })

  // (D) MINSERT — 버블 6열 × 4행
  insert(w, '0', 'BUBBLE_A', 50000, 40000, { handle: 'C002', columns: 6, rows: 4, colSpacing: 4000, rowSpacing: 4000 })

  // (E) 기준점 비영점 + 스케일 0.1 / 10 / -1 + 회전
  insert(w, '0', 'BP_MODULE', 10000, 30000, { handle: 'C003', sx: 0.1, sy: 0.1 })
  insert(w, '0', 'BP_MODULE', 20000, 30000, { handle: 'C004', sx: 10, sy: 10 })
  insert(w, '0', 'BP_MODULE', 40000, 30000, { handle: 'C005', sx: -1, sy: 1 })
  insert(w, '0', 'BP_MODULE', 50000, 30000, { handle: 'C006', sx: 1, sy: 1, rot: 30 })

  // (F) 중첩 INSERT
  insert(w, '0', 'NEST_OUT', 60000, 30000, { handle: 'C007' })

  // (G) ATTRIB / 보이지 않는 엔티티 / 동결 / 꺼진 레이어
  insert(w, '0', 'TAG_TITLE', 2000, 40000, { handle: 'C008', hasAttrib: true })
  attrib(w, 'C008', 'TITLE', 'A동 4F SUPPORT PLAN-01-1', 2200, 40200, 350, { handle: 'C009' })
  seqend(w, 'C008')
  line(w, '0', -50000, -50000, 250000, 120000, { hidden: true, handle: 'C00A' })
  line(w, 'X-FROZEN', -40000, -40000, 240000, 110000, { handle: 'C00B' })
  line(w, 'X-OFF', 1000, 1000, 50000, 50000, { handle: 'C00C' })

  // (H) 수만 개의 일반 엔티티 (135 레이어에 분산) — KEY PLAN 도각 안에 조밀하게
  let seed = 123456789
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    return seed / 0x7fffffff
  }
  const layerNames = LAYERS.filter((l) => !l.frozen && l.color >= 0).map((l) => l.name)
  const pickLayer = () => (rnd() < 0.06 ? 'DEFPOINTS' : layerNames[Math.floor(rnd() * layerNames.length)])
  const N_LINE = 15000 * scale
  const N_CIRCLE = 6000 * scale
  // 문자는 글리프 삼각형이 많아 대형 변형에서도 2배까지만 늘린다 (엔티티 수보다 렌더 부하가 커짐)
  const N_TEXT = 5000 * Math.min(scale, 2)
  const N_POLY = 1200 * scale
  // 시트 프레임 밖으로 새지 않도록 도각 내부에만 배치한다 (x 5000..80000, y 2000..57000)
  const rx = () => 5000 + rnd() * 75000
  const ry = () => 2000 + rnd() * 55000
  for (let i = 0; i < N_LINE; i++) {
    const x = rx(), y = ry()
    line(w, pickLayer(), x, y, x + (rnd() - 0.5) * 1800, y + (rnd() - 0.5) * 1800)
  }
  for (let i = 0; i < N_CIRCLE; i++) {
    circle(w, pickLayer(), rx(), ry(), 40 + rnd() * 260)
  }
  for (let i = 0; i < N_TEXT; i++) {
    const x = rx(), y = ry()
    textEnt(w, pickLayer(), `N${i % 500}`, x, y, 120 + rnd() * 200, { rot: rnd() < 0.2 ? 90 : 0 })
  }
  for (let i = 0; i < N_POLY; i++) {
    const x = rx(), y = ry()
    lwpoly(w, pickLayer(), [[x, y], [x + 500, y], [x + 500, y + 300], [x, y + 300]], rnd() < 0.5)
  }
  w.endsec() // ENTITIES

  w.section('OBJECTS')
  // GRID_MASTER 클립 사전: C001 → C010(ACAD_FILTER) → C011(SPATIAL) → C012(SPATIAL_FILTER)
  dict(w, 'C010', gridInsHandle, [['ACAD_FILTER', 'C011']], true)
  dict(w, 'C011', 'C010', [['SPATIAL', 'C012']], true)
  spatialFilter(w, 'C012', 'C011', [[1000, 1000], [31000, 1000], [31000, 8000], [1000, 8000]], gridInv)
  w.endsec()

  w.g(0, 'EOF')
  return w.text()
}

// CLI
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = buildXclipBasic()
  fs.writeFileSync(path.join(FIX, 'xclip-basic.dxf'), a)
  const b = buildStress135()
  fs.writeFileSync(path.join(FIX, 'stress-135layers.dxf'), b)
  console.log(`[gen-stress-dxf] xclip-basic.dxf ${(a.length / 1024).toFixed(1)} KB`)
  console.log(`[gen-stress-dxf] stress-135layers.dxf ${(b.length / 1024 / 1024).toFixed(2)} MB`)
  // --big: 성능 실측용 대형 변형(약 27만 엔티티, 21MB급 현장 DWG 의 DXF 규모에 가깝게)
  if (process.argv.includes('--big')) {
    const c = buildStress135(10)
    fs.writeFileSync(path.join(FIX, 'stress-270k.dxf'), c)
    console.log(`[gen-stress-dxf] stress-270k.dxf ${(c.length / 1024 / 1024).toFixed(2)} MB`)
  }
}
