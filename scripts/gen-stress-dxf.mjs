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
function writeCommon(w, { handle, layer, color, trueColor, hidden, linetype, lineweight }) {
  w.g(5, handle)
  w.g(100, 'AcDbEntity')
  w.g(8, layer)
  if (linetype) w.g(6, linetype)
  if (color !== undefined) w.g(62, color)
  if (trueColor !== undefined) w.g(420, trueColor)
  /* 370 선 굵기(lineweight, 1/100 mm) — v2.12 픽스처용 (뷰어는 370 을 그리지 않고 헤어라인 유지) */
  if (lineweight !== undefined) w.g(370, lineweight)
  if (hidden) w.g(60, 1)
}
function line(w, layer, x1, y1, x2, y2, opts = {}) {
  w.g(0, 'LINE')
  writeCommon(w, { handle: opts.handle ?? w.nextHandle(), layer, color: opts.color, trueColor: opts.trueColor, hidden: opts.hidden, linetype: opts.linetype, lineweight: opts.lineweight })
  w.g(100, 'AcDbLine')
  w.g(10, fmt(x1)); w.g(20, fmt(y1)); w.g(30, '0.0')
  w.g(11, fmt(x2)); w.g(21, fmt(y2)); w.g(31, '0.0')
}
function circle(w, layer, cx, cy, r, opts = {}) {
  w.g(0, 'CIRCLE')
  writeCommon(w, { handle: opts.handle ?? w.nextHandle(), layer, color: opts.color, trueColor: opts.trueColor, hidden: opts.hidden, linetype: opts.linetype })
  w.g(100, 'AcDbCircle')
  w.g(10, fmt(cx)); w.g(20, fmt(cy)); w.g(30, fmt(opts.z ?? 0))
  w.g(40, fmt(r))
  if (opts.ocs) {
    w.g(210, fmt(opts.ocs[0])); w.g(220, fmt(opts.ocs[1])); w.g(230, fmt(opts.ocs[2]))
  }
}
// TEXT — opts: rot, width(widthFactor 41), flags(71), color, trueColor, linetype, hAlign(72), vAlign(73),
// ax/ay(11/21 정렬점), ocs(210 법선: [x,y,z])
function textEnt(w, layer, str, x, y, h, opts = {}) {
  w.g(0, 'TEXT')
  writeCommon(w, { handle: opts.handle ?? w.nextHandle(), layer, color: opts.color, trueColor: opts.trueColor, hidden: opts.hidden, linetype: opts.linetype })
  w.g(100, 'AcDbText')
  w.g(10, fmt(x)); w.g(20, fmt(y)); w.g(30, '0.0')
  w.g(40, fmt(h))
  w.g(1, str)
  if (opts.rot) w.g(50, fmt(opts.rot))
  if (opts.width !== undefined) w.g(41, fmt(opts.width))
  w.g(7, 'STANDARD')
  if (opts.flags !== undefined) w.g(71, opts.flags)
  if (opts.hAlign !== undefined) {
    w.g(72, opts.hAlign)
    if (opts.vAlign !== undefined) w.g(73, opts.vAlign)
    // 정렬 문자는 두 번째 정렬점(11/21)이 기준점이다
    w.g(11, fmt(opts.ax ?? x)); w.g(21, fmt(opts.ay ?? y)); w.g(31, '0.0')
  }
  if (opts.ocs) {
    w.g(210, fmt(opts.ocs[0])); w.g(220, fmt(opts.ocs[1])); w.g(230, fmt(opts.ocs[2]))
  }
  w.g(100, 'AcDbText')
}
// LWPOLYLINE — pts: [x, y] 또는 [x, y, startWidth(40), endWidth(41)], opts.width = 43 상수폭
function lwpoly(w, layer, pts, closed, opts = {}) {
  w.g(0, 'LWPOLYLINE')
  writeCommon(w, { handle: opts.handle ?? w.nextHandle(), layer, color: opts.color, trueColor: opts.trueColor, hidden: opts.hidden, linetype: opts.linetype })
  w.g(100, 'AcDbPolyline')
  w.g(90, pts.length)
  w.g(70, closed ? 1 : 0)
  w.g(43, fmt(opts.width ?? 0))
  if (opts.elevation !== undefined) w.g(38, fmt(opts.elevation))
  for (const p of pts) {
    w.g(10, fmt(p[0])); w.g(20, fmt(p[1]))
    if (p[2] !== undefined) w.g(40, fmt(p[2]))
    if (p[3] !== undefined) w.g(41, fmt(p[3]))
    if (p[4] !== undefined) w.g(42, fmt(p[4]))
  }
  if (opts.ocs) {
    w.g(210, fmt(opts.ocs[0])); w.g(220, fmt(opts.ocs[1])); w.g(230, fmt(opts.ocs[2]))
  }
}
// 2D POLYLINE + VERTEX + SEQEND — 헤더 그룹 10/20 은 항상 (0,0) 자리표시값 (DXF 규약)
function polyline2d(w, layer, pts, closed, opts = {}) {
  w.g(0, 'POLYLINE')
  writeCommon(w, { handle: opts.handle ?? w.nextHandle(), layer, color: opts.color, hidden: opts.hidden, linetype: opts.linetype })
  w.g(100, 'AcDb2dPolyline')
  w.g(66, 1)
  w.g(10, '0.0'); w.g(20, '0.0'); w.g(30, fmt(opts.elevation ?? 0))
  w.g(70, closed ? 1 : 0)
  if (opts.ocs) {
    w.g(210, fmt(opts.ocs[0])); w.g(220, fmt(opts.ocs[1])); w.g(230, fmt(opts.ocs[2]))
  }
  for (const p of pts) {
    w.g(0, 'VERTEX')
    w.g(5, w.nextHandle())
    w.g(100, 'AcDbEntity')
    w.g(8, layer)
    w.g(100, 'AcDbVertex')
    w.g(100, 'AcDb2dVertex')
    w.g(10, fmt(p[0])); w.g(20, fmt(p[1])); w.g(30, '0.0')
  }
  w.g(0, 'SEQEND')
  w.g(5, w.nextHandle())
  w.g(100, 'AcDbEntity')
  w.g(8, layer)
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
  if (opts.color !== undefined) w.g(62, opts.color)
  if (opts.trueColor !== undefined) w.g(420, opts.trueColor)
  if (opts.hidden) w.g(60, 1)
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
  if (opts.ocs) {
    w.g(210, fmt(opts.ocs[0])); w.g(220, fmt(opts.ocs[1])); w.g(230, fmt(opts.ocs[2]))
  }
  return handle
}
function attrib(w, ownerHandle, tag, str, x, y, h, opts = {}) {
  w.g(0, 'ATTRIB')
  writeCommon(w, { handle: opts.handle ?? w.nextHandle(), layer: opts.layer ?? '0', color: opts.color, trueColor: opts.trueColor, hidden: opts.hidden })
  w.g(330, ownerHandle)
  w.g(100, 'AcDbText')
  w.g(10, fmt(x)); w.g(20, fmt(y)); w.g(30, '0.0')
  w.g(40, fmt(h))
  w.g(1, str)
  if (opts.rot) w.g(50, fmt(opts.rot))
  if (opts.width !== undefined) w.g(41, fmt(opts.width))
  w.g(7, 'STANDARD')
  if (opts.flags !== undefined) w.g(71, opts.flags)
  if (opts.hAlign !== undefined) w.g(72, opts.hAlign)
  if (opts.vAlign !== undefined) w.g(74, opts.vAlign)
  if (opts.hAlign !== undefined || opts.vAlign !== undefined) {
    w.g(11, fmt(opts.ax ?? x)); w.g(21, fmt(opts.ay ?? y)); w.g(31, '0.0')
  }
  if (opts.ocs) {
    w.g(210, fmt(opts.ocs[0])); w.g(220, fmt(opts.ocs[1])); w.g(230, fmt(opts.ocs[2]))
  }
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
  writeCommon(w, { handle: opts.handle ?? w.nextHandle(), layer, color: opts.color, hidden: opts.hidden })
  w.g(100, 'AcDbText')
  w.g(10, fmt(x)); w.g(20, fmt(y)); w.g(30, '0.0')
  w.g(40, fmt(h))
  w.g(1, opts.default ?? '')
  w.g(50, fmt(opts.rot ?? 0))
  w.g(41, fmt(opts.width ?? 1.0))
  w.g(7, 'STANDARD')
  w.g(100, 'AcDbAttributeDefinition')
  w.g(3, prompt)
  w.g(2, tag)
  /* 70: 1 invisible, 2 constant, 4 verify, 8 preset */
  w.g(70, (opts.invisible ? 1 : 0) | (opts.constant ? 2 : 0))
}

// MTEXT — opts: width(41), attachment(71), ocs(210 법선), rot(50 회전), dir([x,y] 11/21 방향 벡터),
// bg(90 배경 채움 설정: bit1 채움색, bit2 도면 배경색), bgScale(45 여백 배율), bgAci(63 ACI),
// bgTrue(421 TrueColor), bgTransp(441 투명도)
function mtext(w, layer, str, x, y, h, opts = {}) {
  w.g(0, 'MTEXT')
  writeCommon(w, { handle: opts.handle ?? w.nextHandle(), layer, color: opts.color, trueColor: opts.trueColor, hidden: opts.hidden })
  w.g(100, 'AcDbMText')
  w.g(10, fmt(x)); w.g(20, fmt(y)); w.g(30, '0.0')
  w.g(40, fmt(h))
  w.g(41, fmt(opts.width ?? 0))
  w.g(71, opts.attachment ?? 1)
  w.g(72, 1)
  w.g(1, str)
  w.g(7, 'STANDARD')
  if (opts.dir) {
    w.g(11, fmt(opts.dir[0])); w.g(21, fmt(opts.dir[1])); w.g(31, '0.0')
  }
  w.g(50, fmt(opts.rot ?? 0))
  if (opts.bg !== undefined) {
    w.g(90, opts.bg)
    if (opts.bgScale !== undefined) w.g(45, fmt(opts.bgScale))
    if (opts.bgAci !== undefined) w.g(63, opts.bgAci)
    if (opts.bgTrue !== undefined) w.g(421, opts.bgTrue)
    if (opts.bgTransp !== undefined) w.g(441, opts.bgTransp)
  }
  if (opts.ocs) {
    w.g(210, fmt(opts.ocs[0])); w.g(220, fmt(opts.ocs[1])); w.g(230, fmt(opts.ocs[2]))
  }
}

// HATCH — 닫힌 폴리라인 테두리 루프 1개 + 내장 패턴 정의선 1개(기본 45°). opts: solid(70=1),
// pattern(간격), patternAngle(도), color, trueColor, hidden
function hatch(w, layer, pts, opts = {}) {
  const handle = opts.handle ?? w.nextHandle()
  const spacing = opts.pattern ?? 30
  const ang = opts.patternAngle ?? 45
  w.g(0, 'HATCH')
  writeCommon(w, { handle, layer, color: opts.color, trueColor: opts.trueColor, hidden: opts.hidden })
  w.g(100, 'AcDbHatch')
  w.g(10, '0.0'); w.g(20, '0.0'); w.g(30, '0.0')
  w.g(210, '0.0'); w.g(220, '0.0'); w.g(230, '1.0')
  w.g(2, opts.patternName ?? 'ANSI31')
  w.g(70, opts.solid ? 1 : 0)
  w.g(71, 0)
  w.g(91, 1)
  w.g(92, 1 | 2) // external + polyline
  w.g(72, 0); w.g(73, 1); w.g(93, pts.length)
  for (const p of pts) { w.g(10, fmt(p[0])); w.g(20, fmt(p[1])) }
  w.g(97, 0)
  w.g(75, 0); w.g(76, 1)
  if (!opts.solid) {
    const rad = ang * Math.PI / 180
    w.g(52, '0.0'); w.g(41, '1.0'); w.g(77, 0)
    w.g(78, 1)
    w.g(53, fmt(ang)); w.g(43, '0.0'); w.g(44, '0.0')
    w.g(45, fmt(-spacing * Math.sin(rad))); w.g(46, fmt(spacing * Math.cos(rad))); w.g(79, 0)
  }
  w.g(98, 1)
  let cx = 0, cy = 0
  for (const p of pts) { cx += p[0]; cy += p[1] }
  w.g(10, fmt(cx / pts.length)); w.g(20, fmt(cy / pts.length))
}

// WIPEOUT — IMAGE 와 같은 구조(삽입점 10, 1픽셀 U(11)/V(12) 벡터, 이미지 크기 13/23, 경계 71/91/14/24)
function wipeout(w, layer, opts) {
  w.g(0, 'WIPEOUT')
  writeCommon(w, { handle: opts.handle ?? w.nextHandle(), layer, color: opts.color, hidden: opts.hidden })
  w.g(100, 'AcDbWipeout')
  w.g(90, 0)
  w.g(10, fmt(opts.x)); w.g(20, fmt(opts.y)); w.g(30, '0.0')
  w.g(11, fmt(opts.ux)); w.g(21, fmt(opts.uy)); w.g(31, '0.0')
  w.g(12, fmt(opts.vx)); w.g(22, fmt(opts.vy)); w.g(32, '0.0')
  w.g(13, fmt(opts.sizeX ?? 1)); w.g(23, fmt(opts.sizeY ?? 1))
  w.g(70, 7); w.g(280, 1); w.g(281, 50); w.g(282, 50); w.g(283, 0)
  w.g(71, opts.btype ?? 2)
  w.g(91, opts.pts.length)
  for (const p of opts.pts) { w.g(14, fmt(p[0])); w.g(24, fmt(p[1])) }
}

// ARC — opts: rot? no; hidden/common 옵션 지원
function arc(w, layer, cx, cy, r, startDeg, endDeg, opts = {}) {
  w.g(0, 'ARC')
  writeCommon(w, { handle: opts.handle ?? w.nextHandle(), layer, color: opts.color, trueColor: opts.trueColor, hidden: opts.hidden })
  w.g(100, 'AcDbCircle')
  w.g(10, fmt(cx)); w.g(20, fmt(cy)); w.g(30, fmt(opts.z ?? 0))
  w.g(40, fmt(r))
  w.g(100, 'AcDbArc')
  w.g(50, fmt(startDeg)); w.g(51, fmt(endDeg))
  if (opts.ocs) {
    w.g(210, fmt(opts.ocs[0])); w.g(220, fmt(opts.ocs[1])); w.g(230, fmt(opts.ocs[2]))
  }
}
// SOLID — 4개(또는 3개) 꼭짓점. DXF SOLID 순서는 Z 자 순서(1-2-4-3)다
function solid(w, layer, pts, opts = {}) {
  w.g(0, 'SOLID')
  writeCommon(w, { handle: opts.handle ?? w.nextHandle(), layer, color: opts.color, trueColor: opts.trueColor, hidden: opts.hidden })
  w.g(100, 'AcDbTrace')
  const codes = [10, 11, 12, 13]
  for (let i = 0; i < 4; i++) {
    const p = pts[Math.min(i, pts.length - 1)]
    w.g(codes[i], fmt(p[0])); w.g(codes[i] + 10, fmt(p[1])); w.g(codes[i] + 20, '0.0')
  }
}
// DIMENSION — 블록(*D…) 참조 치수. opts: color, dimType, angle
function dimension(w, layer, blockName, x, y, tx, ty, opts = {}) {
  w.g(0, 'DIMENSION')
  writeCommon(w, { handle: opts.handle ?? w.nextHandle(), layer, color: opts.color, hidden: opts.hidden })
  w.g(100, 'AcDbDimension')
  w.g(2, blockName)
  w.g(10, fmt(x)); w.g(20, fmt(y)); w.g(30, '0.0')
  w.g(11, fmt(tx)); w.g(21, fmt(ty)); w.g(31, '0.0')
  w.g(70, opts.dimType ?? 0)
  w.g(71, 5)
  w.g(42, fmt(opts.measurement ?? 1500))
  w.g(1, '')
  w.g(3, opts.style ?? 'STANDARD')
  if (opts.angle !== undefined) w.g(50, fmt(opts.angle))
  w.g(100, 'AcDbAlignedDimension')
  w.g(13, fmt(x)); w.g(23, fmt(y)); w.g(33, '0.0')
  w.g(14, fmt(x + (opts.measurement ?? 1500))); w.g(24, fmt(y)); w.g(34, '0.0')
}

// ACAD_TABLE — AutoCAD 표. opts: block(*T… 이름), cols, rows, colWidths[], rowHeights[], cells[](행 우선),
// cellMode: 'libredwg'(1 + 300) | 'r2007'(302 만) | 'code1'(1 만) | 'mixed'
function acadTable(w, layer, x, y, opts = {}) {
  w.g(0, 'ACAD_TABLE')
  w.g(5, opts.handle ?? w.nextHandle())
  w.g(100, 'AcDbEntity')
  w.g(8, layer)
  w.g(100, 'AcDbBlockReference')
  w.g(10, fmt(x)); w.g(20, fmt(y)); w.g(30, '0.0')
  w.g(210, '0.0'); w.g(220, '0.0'); w.g(230, '1.0')
  w.g(66, 0)
  if (opts.block !== undefined) w.g(2, opts.block)
  w.g(100, 'AcDbTable')
  w.g(90, 22)
  w.g(11, fmt(opts.dir?.[0] ?? 1)); w.g(21, fmt(opts.dir?.[1] ?? 0)); w.g(31, '0.0')
  w.g(92, opts.cols)
  w.g(91, opts.rows)
  for (const cw of opts.colWidths) w.g(142, fmt(cw))
  for (const rh of opts.rowHeights) w.g(141, fmt(rh))
  const cells = opts.cells ?? []
  for (let i = 0; i < opts.cols * opts.rows; i++) {
    const text = cells[i] ?? ''
    const mode = opts.cellMode === 'mixed' ? ['libredwg', 'r2007', 'code1'][i % 3] : (opts.cellMode ?? 'libredwg')
    w.g(171, 1) // 셀 종류: 1 = 문자
    w.g(172, 0); w.g(173, 0); w.g(174, 0); w.g(175, 1); w.g(176, 1)
    w.g(91, 0); w.g(178, 0); w.g(145, '0.0'); w.g(92, 0)
    w.g(301, 'CELL_VALUE')
    w.g(93, 6); w.g(90, 4)
    if (mode === 'libredwg') {
      if (text) w.g(1, text)
      w.g(94, 0); w.g(300, text); w.g(302, '')
    } else if (mode === 'r2007') {
      w.g(94, 0); w.g(300, ''); w.g(302, text)
    } else {
      if (text) w.g(1, text)
      w.g(94, 0); w.g(300, ''); w.g(302, '')
    }
    w.g(304, 'ACVALUE_END')
  }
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

function writeHeader(w, { acadver = 'AC1021', insunits = 4, ltscale = 1 } = {}) {
  w.section('HEADER')
  w.g(9, '$ACADVER'); w.g(1, acadver)
  w.g(9, '$DWGCODEPAGE'); w.g(3, 'ANSI_949')
  w.g(9, '$INSUNITS'); w.g(70, insunits)
  w.g(9, '$MEASUREMENT'); w.g(70, 1)
  w.g(9, '$LTSCALE'); w.g(40, fmt(ltscale))
  // 현장 파일처럼 EXTMIN/EXTMAX 가 실제 기하와 어긋나 있어도 화면 맞춤이 기하 기준이어야 한다
  w.g(9, '$EXTMIN'); w.g(10, '-9999999.0'); w.g(20, '-9999999.0'); w.g(30, '0.0')
  w.g(9, '$EXTMAX'); w.g(10, '9999999.0'); w.g(20, '9999999.0'); w.g(30, '0.0')
  w.g(9, '$XCLIPFRAME'); w.g(280, 2)
  w.endsec()
}

// LTYPE 테이블 — lineTypes: [{name, pattern:[dash, -gap, ...]}] (pattern은 도면 단위)
function writeLtypeTable(w, lineTypes) {
  const all = [{ name: 'Continuous', pattern: [] }, ...lineTypes]
  w.g(0, 'TABLE'); w.g(2, 'LTYPE'); w.g(5, w.nextHandle()); w.g(330, '0'); w.g(100, 'AcDbSymbolTable'); w.g(70, all.length)
  for (const lt of all) {
    w.g(0, 'LTYPE')
    w.g(5, w.nextHandle())
    w.g(330, '2')
    w.g(100, 'AcDbSymbolTableRecord')
    w.g(100, 'AcDbLinetypeTableRecord')
    w.g(2, lt.name)
    w.g(70, 0)
    w.g(3, lt.pattern.length ? 'Dashed __ __ __ __' : 'Solid line')
    w.g(72, 65)
    w.g(73, lt.pattern.length)
    w.g(40, fmt(lt.pattern.reduce((s, v) => s + Math.abs(v), 0)))
    for (const v of lt.pattern) {
      w.g(49, fmt(v))
      w.g(74, 0)
    }
  }
  w.g(0, 'ENDTAB')
}

function writeLayerTable(w, layers, lineTypes = [], dimStyles = []) {
  w.section('TABLES')
  if (lineTypes.length) writeLtypeTable(w, lineTypes)
  w.g(0, 'TABLE'); w.g(2, 'LAYER'); w.g(5, w.nextHandle()); w.g(330, '0'); w.g(100, 'AcDbSymbolTable'); w.g(70, layers.length)
  for (const l of layers) {
    w.g(0, 'LAYER')
    w.g(5, w.nextHandle())
    w.g(330, '2')
    w.g(100, 'AcDbSymbolTableRecord')
    w.g(100, 'AcDbLayerTableRecord')
    w.g(2, l.name)
    w.g(70, l.frozen ? 1 : 0)
    if (l.color !== undefined) w.g(62, l.color)
    w.g(6, l.linetype ?? 'Continuous')
  }
  w.g(0, 'ENDTAB')
  /* v1.0.3: DIMSTYLE 표 — 합성 DIMENSION(미리 그려진 *D 블록이 없는 치수)의 DIMTXT/DIMSCALE 검증용.
   * dimStyles: [{ name, values: [[groupCode, value], ...] }] (dimStyleCodes 그룹 코드)
   */
  if (dimStyles.length) {
    w.g(0, 'TABLE'); w.g(2, 'DIMSTYLE'); w.g(5, w.nextHandle()); w.g(330, '0'); w.g(100, 'AcDbSymbolTable'); w.g(70, dimStyles.length)
    for (const s of dimStyles) {
      w.g(0, 'DIMSTYLE')
      w.g(105, w.nextHandle())
      w.g(330, w.nextHandle())
      w.g(100, 'AcDbSymbolTableRecord')
      w.g(100, 'AcDbDimStyleTableRecord')
      w.g(2, s.name)
      w.g(70, 0)
      for (const [code, value] of s.values) w.g(code, value)
    }
    w.g(0, 'ENDTAB')
  }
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

// ===========================================================================
// 3) v22-display.dxf — 딱도면 v2.2 5대 표시 버그 재현용 익명 픽스처
//
//    (1) 노란 텍스트 미러   : OCS (0,0,-1)+회전 180+71=4 (AutoCAD 미러 블록 속성이 쓰는 형태)와 플래그만 있는 경우
//    (2) 텍스트가 선 뒤에   : 흰 텍스트를 회색 넓은 폴리라인 위에 교차시켜 캔버스 픽셀 샘플링
//    (3) 굵은 파란 테두리   : LWPOLYLINE 상수폭 43 + LTYPE 대시(DASH) + 가변폭 40/41
//    (4) 배관 색상 회색 눌림: TrueColor(420)+ByLayer(62=256), 블록 레이어0 → INSERT 레이어 색 상속
//    (5) 글자 폭 계수 41   : ATTRIB/TEXT widthFactor 0.65 vs 1.0
//
//    모든 이름·문자열은 익명(A동 / PS-00-001 / S-STR-000)만 쓴다.
// ===========================================================================
export function buildV22Display() {
  const w = new DxfWriter()
  writeHeader(w, { ltscale: 1 })
  writeLayerTable(w, [
    { name: '0', color: 7 },
    { name: 'V22-YEL', color: 2 },
    { name: 'V22-REF', color: 2 },
    { name: 'V22-LINE', color: 8 },
    { name: 'V22-TEXTW', color: 7 },
    { name: 'V22-BORDER', color: 5 },
    { name: 'V22-TAPER', color: 4 },
    { name: 'V22-CLR-GREY', color: 8 },
    { name: 'V22-CLR-RED', color: 1 },
    { name: 'V22-TEXT', color: 7 },
  ], [
    { name: 'SHEET_DASH', pattern: [1500, -400] },
    { name: 'DASH_THIN', pattern: [600, -300] },
  ])

  w.section('BLOCKS')
  beginBlock(w, '*Model_Space', [0, 0])
  endBlock(w)

  // ATTRIB 미러 검증용 블록 (속성은 INSERT 뒤 ATTRIB 엔티티로 붙는다)
  beginBlock(w, 'V22-ATTRBLK', [0, 0])
  circle(w, '0', 0, 0, 150)
  attdef(w, '0', 'NO', 'Number?', 0, 0, 120)
  endBlock(w)

  // 폭 계수 검증용 블록
  beginBlock(w, 'V22-TAG', [0, 0])
  circle(w, '0', 0, 0, 100)
  attdef(w, '0', 'NO', 'Number?', 0, 0, 120)
  endBlock(w)

  // 레이어 0(ByLayer) 선 하나 — INSERT 레이어 색을 물려받아야 한다
  beginBlock(w, 'V22-BLKPIPE', [0, 0])
  line(w, '0', 0, 0, 2000, 0)
  endBlock(w)

  w.endsec() // BLOCKS

  w.section('ENTITIES')

  // ---- (1) 미러 텍스트 --------------------------------------------------
  // (1b) 기준: 일반 TEXT
  textEnt(w, 'V22-REF', 'L:500 (Q00/00/2.0)', 2000, 2000, 250, { handle: 'D101' })
  // (1a) OCS (0,0,-1) + 회전 180 + 71=4 (뒤집힘 미러) → 바로 세워져야 한다
  textEnt(w, 'V22-YEL', 'L:500 (Q00/00/2.0)', -2000, 4000, 250, {
    handle: 'D102', rot: 180, flags: 4, ocs: [0, 0, -1],
  })
  // (1e) 기준: 일반 TEXT (ATTRIB 와 같은 문자열)
  textEnt(w, 'V22-REF', 'PS-0A-001 / TOS. FL. 3', 6000, 2000, 250, { handle: 'D103' })
  // (1d) ATTRIB: OCS (0,0,-1) + 회전 180 + 71=4
  insert(w, 'V22-YEL', 'V22-ATTRBLK', 6000, 4000, { handle: 'D104', hasAttrib: true })
  attrib(w, 'D104', 'NO', 'PS-0A-001 / TOS. FL. 3', -6000, 4000, 250, {
    handle: 'D105', layer: 'V22-YEL', rot: 180, flags: 4, ocs: [0, 0, -1],
  })
  seqend(w, 'D104')

  // ---- (2) 텍스트가 선 뒤에 파뭍힘 ----------------------------------------
  // 회색(ACI 8) 굵은 폴리라인(폭 120) 두 개가 흰 텍스트를 관통한다
  lwpoly(w, 'V22-LINE', [[21000, 1250], [23500, 1250]], false, { handle: 'D201', width: 120 })
  lwpoly(w, 'V22-LINE', [[22250, 700], [22250, 1800]], false, { handle: 'D202', width: 120 })
  textEnt(w, 'V22-TEXTW', 'PS-00-001', 21500, 1000, 500, { handle: 'D203' })

  // ---- (3) 굵은 파란 테두리 (상수폭 43 + 대시 LTYPE) ----------------------
  lwpoly(w, 'V22-BORDER', [[30000, 500], [36000, 500], [36000, 4000], [30000, 4000]], true, {
    handle: 'D301', width: 80, linetype: 'SHEET_DASH',
  })
  // 가변폭(40/41): 시작 300 → 끝 30
  lwpoly(w, 'V22-TAPER', [[30500, -1000, 300, 30], [32500, -1000]], false, { handle: 'D302' })

  // ---- (4) 컬러 눌림 ----------------------------------------------------
  // TrueColor(420) 가 ByLayer(62=256) 보다 우선해야 한다
  line(w, 'V22-CLR-GREY', 41000, 1000, 43000, 1000, { handle: 'D401', color: 256, trueColor: 0xff0000 })
  line(w, 'V22-CLR-GREY', 41000, 1400, 43000, 1400, { handle: 'D402', color: 256, trueColor: 0x00ff00 })
  // 대조군: TrueColor 없이 ByLayer → 회색 그대로
  line(w, 'V22-CLR-GREY', 41000, 1700, 43000, 1700, { handle: 'D403', color: 256 })
  // 블록 레이어 0 → INSERT 레이어(V22-CLR-RED) 색을 물려받아야 한다
  insert(w, 'V22-CLR-RED', 'V22-BLKPIPE', 41000, 2000, { handle: 'D404' })

  // ---- (5) 글자 폭 계수(41) ------------------------------------------
  // ATTRIB 0.65 / 1.0
  insert(w, 'V22-TEXT', 'V22-TAG', 50000, 1000, { handle: 'D501', hasAttrib: true })
  attrib(w, 'D501', 'NO', 'PS-00-001', 50000, 1000, 400, { handle: 'D502', layer: 'V22-TEXT', width: 0.65 })
  seqend(w, 'D501')
  insert(w, 'V22-TEXT', 'V22-TAG', 50000, 2000, { handle: 'D503', hasAttrib: true })
  attrib(w, 'D503', 'NO', 'PS-00-001', 50000, 2000, 400, { handle: 'D504', layer: 'V22-TEXT', width: 1.0 })
  seqend(w, 'D503')
  // TEXT 0.65 / 1.0 (회기: 기존에도 적용되던 경로)
  textEnt(w, 'V22-TEXT', 'PS-00-001', 50000, 3000, 400, { handle: 'D505', width: 0.65 })
  textEnt(w, 'V22-TEXT', 'PS-00-001', 50000, 4000, 400, { handle: 'D506', width: 1.0 })

  w.endsec() // ENTITIES
  w.g(0, 'EOF')
  return w.text()
}

/** v2.3 그림순서·텍스트 높이 감사·미러 블록 TEXT 픽스처. 전부 익명 이름만 쓴다. */
export function buildV23Display() {
  const w = new DxfWriter()
  writeHeader(w, { ltscale: 1 })
  writeLayerTable(w, [
    { name: '0', color: 7 },
    { name: 'A0-WHITE', color: 7 },
    { name: 'A1-YEL', color: 2 },
    { name: 'A2-MAG', color: 6 },
    { name: 'A3-FILL', color: 8 },
    { name: 'ZZ-GRAY', color: 8 },
    { name: 'B-TEXT', color: 7 },
    { name: 'B-TXT', color: 7 },
    { name: 'C-LBL', color: 2 },
  ])

  w.section('BLOCKS')
  beginBlock(w, '*Model_Space', [0, 0])
  endBlock(w)

  // (B) 높이·스케일 감사용 블록 — TEXT/MTEXT 높이 100, 블록은 INSERT 스케일을 한 번만 받아야 한다
  beginBlock(w, 'B-SCL', [0, 0])
  textEnt(w, '0', 'H', 0, 0, 100, { handle: 'E2B1' })
  endBlock(w)
  beginBlock(w, 'B-ATTR', [0, 0])
  circle(w, '0', 0, 0, 20)
  attdef(w, '0', 'NO', 'Number?', 0, 0, 100)
  endBlock(w)
  beginBlock(w, 'B-NEST', [0, 0])
  insert(w, '0', 'B-SCL', 0, 0, { handle: 'E2B2', sx: 10, sy: 10 })
  endBlock(w)
  beginBlock(w, 'B-MT', [0, 0])
  mtext(w, '0', 'H', 0, 100, 100, { handle: 'E2B3', width: 0, attachment: 1 })
  endBlock(w)

  // (C) 미러 블록 — 내부 TEXT 가 최상위 INSERT 의 음수 스케일(또는 반전 OCS)로 들어간다
  beginBlock(w, 'C-MIR', [0, 0])
  line(w, '0', 0, 0, 400, 0)
  circle(w, '0', 200, 150, 80)
  textEnt(w, '0', 'L:500 (Q00/00/2.0)', 0, 300, 120, { handle: 'F1B1' })
  endBlock(w)
  beginBlock(w, 'C-WRAP', [0, 0])
  insert(w, '0', 'C-MIR', 0, 0, { handle: 'F1B2' })
  endBlock(w)

  w.endsec() // BLOCKS

  w.section('ENTITIES')

  // ---- (A1) 그리기 순서 — 늦게 정렬되는 레이어(ZZ-GRAY)의 큰 회색 글자가 흰/노란 글자와 마젠타 선을 덮지 않는다
  textEnt(w, 'ZZ-GRAY', 'ZONE 00', 300, 300, 900, { handle: 'E101' })
  textEnt(w, 'A0-WHITE', 'PS-00-001', 700, 430, 380, { handle: 'E102' })
  textEnt(w, 'A1-YEL', 'TAG 7', 2900, 380, 380, { handle: 'E103' })
  lwpoly(w, 'A2-MAG', [[100, 820], [4000, 820]], false, { handle: 'E104', width: 70 })

  // ---- (A2) 회귀: 흰 글자 위 / 회색 두꺼운 리본 아래 (v2.2 #2)
  lwpoly(w, 'A3-FILL', [[100, -1200], [4000, -1200]], false, { handle: 'E105', width: 120 })
  textEnt(w, 'A0-WHITE', 'PS-00-001', 500, -1300, 500, { handle: 'E106' })

  // ---- (B) 텍스트 높이·스케일 감사 ----
  textEnt(w, 'B-TEXT', 'H', 0, 4200, 100, { handle: 'E201' })
  insert(w, 'B-TXT', 'B-SCL', 1000, 4200, { handle: 'E202', sx: 25, sy: 25 })
  insert(w, 'B-TXT', 'B-ATTR', 4500, 4200, { handle: 'E203', sx: 50, sy: 50, hasAttrib: true })
  attrib(w, 'E203', 'NO', 'H', 4500, 4200, 100, { handle: 'E204', layer: 'B-TXT' })
  seqend(w, 'E203')
  insert(w, 'B-TXT', 'B-NEST', 12000, 4200, { handle: 'E205', sx: 2, sy: 2 })
  mtext(w, 'B-TEXT', 'H', 6000, 4600, 100, { handle: 'E206', width: 0, attachment: 1 })
  insert(w, 'B-TXT', 'B-MT', 9000, 4200, { handle: 'E207', sx: 25, sy: 25 })

  // ---- (C) 미러 블록 내부 TEXT: 기준(F101) · X 미러(F102) · Y 미러(F103) · 중첩 미러(F104) · 반전 OCS(F105)
  insert(w, 'C-LBL', 'C-MIR', 1000, 14000, { handle: 'F101' })
  insert(w, 'C-LBL', 'C-MIR', 4000, 14000, { handle: 'F102', sx: -1, sy: 1 })
  insert(w, 'C-LBL', 'C-MIR', 7000, 14000, { handle: 'F103', sx: 1, sy: -1 })
  insert(w, 'C-LBL', 'C-WRAP', 10000, 14000, { handle: 'F104', sx: -1, sy: 1 })
  insert(w, 'C-LBL', 'C-MIR', -1000, 18000, { handle: 'F105', ocs: [0, 0, -1] })

  w.endsec() // ENTITIES
  w.g(0, 'EOF')
  return w.text()
}

/** v2.4 ACAD_TABLE · 한자 글꼴 · 90°/270° 세로 글자 픽스처. 전부 익명 이름만 쓴다. */
export function buildV24Display() {
  const w = new DxfWriter()
  writeHeader(w, { ltscale: 1 })
  writeLayerTable(w, [
    { name: '0', color: 7 },
    { name: 'T-TBL', color: 7 },
    { name: 'H-HANJA', color: 7 },
    { name: 'H-REF', color: 7 },
    { name: 'V-TXT', color: 7 },
    { name: 'V-DIM', color: 6 },
    { name: 'V-EXT', color: 1 },
  ])

  w.section('BLOCKS')
  beginBlock(w, '*Model_Space', [0, 0])
  endBlock(w)

  // ---- (A1) 표가 미리 그려진 익명 블록 (*T1): 3열 × 2행 = 500+500+500 × 200+180 ----
  beginBlock(w, '*T1', [0, 0])
  for (const y of [0, -200, -380]) line(w, '0', 0, y, 1500, y)
  for (const x of [0, 500, 1000, 1500]) line(w, '0', x, 0, x, -380)
  mtext(w, '0', 'NO.', 250, -100, 70, { attachment: 5, dir: [1, 0], width: 0 })
  mtext(w, '0', 'L', 750, -100, 70, { attachment: 5, dir: [1, 0], width: 0 })
  mtext(w, '0', 'QTY', 1250, -100, 70, { attachment: 5, dir: [1, 0], width: 0 })
  mtext(w, '0', 'T-01', 250, -290, 70, { attachment: 5, dir: [1, 0], width: 0 })
  mtext(w, '0', '3150', 750, -290, 70, { attachment: 5, dir: [1, 0], width: 0 })
  mtext(w, '0', '1', 1250, -290, 70, { attachment: 5, dir: [1, 0], width: 0 })
  endBlock(w)

  w.endsec() // BLOCKS

  w.section('ENTITIES')

  // ---- (A) 표 ------------------------------------------------------------------------------
  // (A1) 블록(*T1) 참조형 ACAD_TABLE — 블록 안의 선 7개 + MTEXT 6개가 그려져야 한다
  acadTable(w, 'T-TBL', 0, 22000, {
    handle: 'T101', block: '*T1', cols: 3, rows: 2,
    colWidths: [500, 500, 500], rowHeights: [200, 180],
    cells: ['NO.', 'L', 'QTY', 'T-01', '3150', '1'], cellMode: 'libredwg',
  })
  // (A2) 블록이 없는 직접 셀 정의형 ACAD_TABLE — 테두리 4+5=9선 + 셀 문자 11개를 합성한다
  //      셀 문자열 위치를 섞는다: LibreDWG(1+300) · AutoCAD 2007+(302) · 1만
  acadTable(w, 'T-TBL', 2200, 22000, {
    handle: 'T102', block: '*T2', cols: 4, rows: 3,
    colWidths: [300, 500, 400, 300], rowHeights: [180, 150, 150],
    cells: ['BOM', 'NAME', 'SIZE', 'QTY', '1', 'P-01', 'DN50', '4', '2', 'P-02', 'DN25', ''],
    cellMode: 'mixed',
  })

  // ---- (B) 한자(對外秘 · 機密 · 圖面) + 한글 혼합, 대조군 '???' -----------------------------
  // LibreDWG 처럼 \U+XXXX 로 이스케이프해 쓴 한자
  textEnt(w, 'H-HANJA', '\\U+5C0D\\U+5916\\U+79D8', 0, 19200, 200, { handle: 'H101' })
  // 원문 UTF-8 한자
  textEnt(w, 'H-HANJA', '機密 圖面', 1400, 19200, 200, { handle: 'H102' })
  // 한자 이스케이프 + 한글 + 원문 한자 혼합
  textEnt(w, 'H-HANJA', '\\U+5C0D\\U+5916\\U+79D8 / 배관 圖面', 3200, 19200, 160, { handle: 'H103' })
  textEnt(w, 'H-HANJA', '(주)가나다 給排水 圖面', 1400, 18800, 160, { handle: 'H104' })
  // 대조군: 같은 크기의 '???' (대체 문자가 그려질 때의 모양)
  textEnt(w, 'H-REF', '???', 0, 18800, 200, { handle: 'H105' })

  // ---- (C) 90°/270° 세로 글자 + 치수선 ------------------------------------------------------
  // 치수선: y = 15000 의 가로 마젠타 선. 세로 글자는 모두 이 선 아래에서 끝나야 한다.
  line(w, 'V-DIM', 5000, 15000, 10400, 15000, { handle: 'V001' })
  const S_LONG = 'PS-24-001 / TOS. FL. 1000 L:250' // 한글 글꼴 기준 길이 1892 (높이 90)
  const S_SHORT = 'TOS. FL. 4623 L:1950' // 길이 1242 (높이 90)
  const H = 90
  const AY = 14960 // 치수선(15000) 아래 40
  // 우정렬(hAlign 2) 90°: 정렬점이 문자열의 꼭대기. widthFactor 1.0 / 0.8 / 0.7
  textEnt(w, 'V-TXT', S_LONG, 5400, AY, H, { handle: 'V101', rot: 90, hAlign: 2, vAlign: 0, ax: 5400, ay: AY, width: 1.0 })
  textEnt(w, 'V-TXT', S_LONG, 5650, AY, H, { handle: 'V102', rot: 90, hAlign: 2, vAlign: 0, ax: 5650, ay: AY, width: 0.8 })
  textEnt(w, 'V-TXT', S_LONG, 5900, AY, H, { handle: 'V103', rot: 90, hAlign: 2, vAlign: 0, ax: 5900, ay: AY, width: 0.7 })
  // 중앙(hAlign 1) 90°: 정렬점이 문자열의 한가운데
  textEnt(w, 'V-TXT', S_SHORT, 6150, 14320, H, { handle: 'V104', rot: 90, hAlign: 1, vAlign: 0, ax: 6150, ay: 14320, width: 1.0 })
  // 좌정렬(hAlign 0) 90°: 삽입점(10/20)에서 위로 자란다
  textEnt(w, 'V-TXT', S_SHORT, 6400, 13000, H, { handle: 'V105', rot: 90, hAlign: 0, vAlign: 0, width: 1.0 })
  // vAlign=2(MIDDLE) 90°: 글자 띠가 정렬점을 중심으로 양쪽에 놓인다
  textEnt(w, 'V-TXT', S_SHORT, 6650, 14320, H, { handle: 'V106', rot: 90, hAlign: 1, vAlign: 2, ax: 6650, ay: 14320, width: 0.8 })
  // vAlign=3(TOP) 90°: 글자 띠가 정렬점의 오른쪽(+X)에 놓인다
  textEnt(w, 'V-TXT', S_SHORT, 6900, AY, H, { handle: 'V107', rot: 90, hAlign: 2, vAlign: 3, ax: 6900, ay: AY, width: 0.8 })
  // vAlign=1(BOTTOM) 90°: 글자 띠의 아래끝(기준선 쪽)이 정렬선에 놓인다
  textEnt(w, 'V-TXT', S_SHORT, 7150, AY, H, { handle: 'V108', rot: 90, hAlign: 2, vAlign: 1, ax: 7150, ay: AY, width: 0.8 })
  // 270°(위에서 아래로 읽음): 중앙 · 좌정렬 · 우정렬
  textEnt(w, 'V-TXT', S_SHORT, 7450, 14300, H, { handle: 'V109', rot: 270, hAlign: 1, vAlign: 0, ax: 7450, ay: 14300, width: 0.8 })
  textEnt(w, 'V-TXT', S_SHORT, 7700, AY, H, { handle: 'V110', rot: 270, hAlign: 0, vAlign: 0, width: 0.8 })
  textEnt(w, 'V-TXT', S_SHORT, 7950, 14300, H, { handle: 'V111', rot: 270, hAlign: 1, vAlign: 0, ax: 7950, ay: 14300, width: 1.0 })
  textEnt(w, 'V-TXT', S_SHORT, 8200, 13700, H, { handle: 'V112', rot: 270, hAlign: 2, vAlign: 2, ax: 8200, ay: 13700, width: 0.8 })
  // MTEXT — LibreDWG 가 치수 블록(*D…)에 쓰는 모양: 방향 벡터 11/21 + 부착점 71
  const MH = 80
  mtext(w, 'V-TXT', 'PS-24-101 / TOS. FL. 3000 L:400', 8500, 14100, MH, { handle: 'M101', attachment: 5, dir: [0, 1], width: 0 })
  mtext(w, 'V-TXT', 'PS-24-101 / TOS. FL. 3000 L:400', 8900, 14100, MH, { handle: 'M102', attachment: 5, dir: [0, -1], width: 0 })
  mtext(w, 'V-TXT', 'TOS. FL. 3000 L:400', 9300, 13600, MH, { handle: 'M103', attachment: 7, rot: 90, width: 0 })
  mtext(w, 'V-TXT', 'TOS. FL. 3000 L:400', 9700, AY, MH, { handle: 'M104', attachment: 1, rot: 270, width: 0 })
  mtext(w, 'V-TXT', 'LINE A\\PLINE B', 10100, 14100, MH, { handle: 'M105', attachment: 5, dir: [0, 1], width: 0 })
  // 각 세로 글자 줄 옆의 빨간 보조선 (기준선에서 40 오른쪽)
  for (const x of [5440, 5690, 5940, 6190, 6440, 6690, 6940, 7190, 7490, 7740, 7990, 8240, 8540, 8940, 9340, 9740, 10140]) {
    line(w, 'V-EXT', x, 15000, x, 12900)
  }

  w.endsec() // ENTITIES
  w.g(0, 'EOF')
  return w.text()
}


// ===========================================================================
// 6) v25-display.dxf — 딱도면 v2.5 숨김 객체 · 겹침 글자 · 치수 마커(◆) 재현용 익명 픽스처
//
//  (A) 겹침 라벨: 파이프랙 블록(RACK-BLK) 안에 중첩 블록(LBL-BLK, 60=1 숨김 글자·테두리)과
//      '꺼진 레이어(H-OFF-BLK)' 위의 글자 — 현장에서 원래 CAD 는 숨기는데 딱도면만 노출하던 구조.
//  (B) 최상위 60=1 숨김 엔티티(LINE·CIRCLE·LWPOLYLINE·TEXT·MTEXT·ARC·SOLID) 회귀.
//  (C) ATTRIB 가시성: 비가시 플래그(70&1), 60=1 + 70=0 순서, 자기 레이어 OFF, 숨긴 INSERT 소속.
//  (D) ATTDEF: 비상수 ATTDEF 는 블록 삽입 시 비노출(ATTRIB 값만), 상수(70&2)는 한 번만,
//      같은 태그 ATTRIB 가 같이 있으면 중복으로 그리지 않는다.
//  (E) 치수 마커: *D1 블록이 AutoCAD 표준 _DOT(닫힌 2정점 bulge=1 상수폭 폴리라인) INSERT 를
//      갖는다 → 참조 앱처럼 마름모(◆)로 그린다(원 ● 아님).
//  (F) 같은 점 폴리라인 단독 + 보통 굵은 폴리라인 대조군(마름모로 바뀌면 안 된다).
// ===========================================================================
export function buildV25Display() {
  const w = new DxfWriter()
  writeHeader(w, { ltscale: 1 })
  writeLayerTable(w, [
    { name: '0', color: 7 },
    { name: 'H-TXT', color: 7 },
    { name: 'H-YEL', color: 2 },
    { name: 'H-OFF', color: -2 }, // 꺼짐
    { name: 'H-OFF-BLK', color: -2 }, // 블록 내부 엔티티의 자기 레이어 — 꺼짐
    { name: 'H-FROZ', color: 6, frozen: true },
    { name: 'H-DIM', color: 6 },
    { name: 'H-CTRL', color: 5 },
  ])

  w.section('BLOCKS')
  beginBlock(w, '*Model_Space', [0, 0])
  endBlock(w)

  // LBL-BLK: 라벨 블록 — 내용 전부 60=1 (원래 CAD 숨김). RACK-BLK 안에 중첩 INSERT 된다.
  beginBlock(w, 'LBL-BLK', [0, 0])
  lwpoly(w, '0', [[0, 0], [1100, 0], [1100, 420], [0, 420]], true, { handle: 'F101', color: 2, hidden: true })
  textEnt(w, '0', 'L:500 (Q00/00/2.0)', 40, 270, 90, { handle: 'F102', color: 2, hidden: true })
  circle(w, '0', 150, 120, 60, { handle: 'F103', hidden: true })
  mtext(w, '0', 'L:500 (Q00/00/2.0)', 40, 60, 90, { handle: 'F104', hidden: true })
  lwpoly(w, '0', [[0, 0], [1100, 0]], false, { handle: 'F105', hidden: true })
  endBlock(w)

  // RACK-BLK: 파이프랙(보이는 초록 선) + 중첩 라벨 + 꺼진 레이어 위 글자
  beginBlock(w, 'RACK-BLK', [0, 0])
  line(w, '0', 0, 0, 3000, 0, { handle: 'F111', color: 3 })
  line(w, '0', 0, 120, 3000, 120, { handle: 'F112', color: 3 })
  circle(w, '0', 100, 60, 40, { handle: 'F113', color: 3 })
  insert(w, '0', 'LBL-BLK', 400, 300, { handle: 'F114' })
  // 꺼진 레이어(H-OFF-BLK) 위의 글자 — 블록 안에서도 자기 레이어를 유지해야 숨는다
  textEnt(w, 'H-OFF-BLK', 'L:250 (Q00/00/2.0)', 500, 800, 90, { handle: 'F115', color: 2 })
  textEnt(w, '0', 'RACK-A', 200, 940, 80, { handle: 'F116' })
  endBlock(w)

  // TAG-BLK: 비상수 ATTDEF 만 있는 블록 (블록 자체는 DEFTEXT 를 그리지 않는다)
  beginBlock(w, 'TAG-BLK', [0, 0])
  circle(w, '0', 0, -120, 70, { handle: 'F121' })
  attdef(w, '0', 'NO', 'Number?', 0, -120, 100, { handle: 'F122', default: 'DEFTEXT' })
  endBlock(w)

  // CONST-BLK: 상수 ATTDEF(C1) + 비상수 ATTDEF(V1)
  beginBlock(w, 'CONST-BLK', [0, 0])
  circle(w, '0', 0, -120, 60, { handle: 'F131' })
  attdef(w, '0', 'C1', 'Const?', 0, 0, 100, { handle: 'F132', default: 'CONST-TEXT', constant: true })
  attdef(w, '0', 'V1', 'Var?', 0, 300, 100, { handle: 'F133', default: 'VAR-TEXT' })
  endBlock(w)

  // _DOT: AutoCAD 표준 점 화살촉 블록 — 닫힌 2정점 bulge=1 상수폭 폴리라인 + 꼬리 LINE
  beginBlock(w, '_DOT', [0, 0])
  lwpoly(w, '0', [[-0.0625, 0, undefined, undefined, 1.0], [0.0625, 0, undefined, undefined, 1.0]], true, {
    handle: 'F141', width: 0.125,
  })
  line(w, '0', -0.125, 0, -1, 0, { handle: 'F142' })
  endBlock(w)

  // *D1: 치수 익명 블록 — 치수선 + 양 끝의 _DOT INSERT(스케일 200 = DIMASZ)
  beginBlock(w, '*D1', [0, 0])
  line(w, '0', 15000, 1000, 16500, 1000, { handle: 'F151' })
  insert(w, '0', '_DOT', 15000, 1000, { handle: 'F152', sx: 200, sy: 200 })
  insert(w, '0', '_DOT', 16500, 1000, { handle: 'F153', sx: 200, sy: 200, rot: 180 })
  mtext(w, '0', '1500', 15750, 1070, 160, { handle: 'F154', attachment: 5, dir: [1, 0], width: 0 })
  endBlock(w)

  w.endsec() // BLOCKS

  w.section('ENTITIES')

  // ---- (A) 파이프랙 블록 + 숨김 라벨 -------------------------------------------------
  insert(w, '0', 'RACK-BLK', 0, 0, { handle: 'E001' })

  // ---- (B) 최상위 60=1 숨김 엔티티 (전부 그려지면 안 된다) ------------------------------
  line(w, 'H-TXT', 4000, 2100, 5200, 2100, { handle: 'E011', hidden: true })
  circle(w, 'H-TXT', 4300, 2500, 120, { handle: 'E012', hidden: true })
  lwpoly(w, 'H-TXT', [[4000, 2800], [5200, 2800], [5200, 3000], [4000, 3000]], true, { handle: 'E013', hidden: true })
  textEnt(w, 'H-TXT', 'HID-TEXT', 4000, 3200, 100, { handle: 'E014', hidden: true })
  mtext(w, 'H-TXT', 'HID-MTXT', 4000, 3450, 100, { handle: 'E015', hidden: true })
  arc(w, 'H-TXT', 4300, 3700, 150, 0, 180, { handle: 'E016', hidden: true })
  solid(w, 'H-TXT', [[4000, 3900], [4300, 3900], [4150, 4020]], { handle: 'E017', hidden: true })
  // 보이는 대조군
  textEnt(w, 'H-TXT', 'VIS-CTRL', 5600, 2400, 100, { handle: 'E018' })
  // 꺼진 레이어 · 동결 레이어 (최상위)
  line(w, 'H-OFF', 5600, 2100, 6800, 2100, { handle: 'E019' })
  line(w, 'H-FROZ', 5600, 2900, 6800, 2900, { handle: 'E01A' })

  // ---- (C) ATTRIB 가시성 -------------------------------------------------------------
  insert(w, 'H-TXT', 'TAG-BLK', 4000, 0, { handle: 'B101', hasAttrib: true })
  attrib(w, 'B101', 'NO', 'ATTR-VIS', 4000, 300, 100, { handle: 'B111', layer: 'H-TXT' })
  attrib(w, 'B101', 'NO', 'ATTR-INV70', 4000, 600, 100, { handle: 'B112', layer: 'H-TXT', invisible: true })
  // 60=1(그룹 60) 이 먼저, 그 뒤 70=0(비가시 아님) — 70 이 60 을 덮어쓰면 안 된다
  attrib(w, 'B101', 'NO', 'ATTR-60', 4000, 900, 100, { handle: 'B113', layer: 'H-TXT', hidden: true })
  // 자기 레이어(H-OFF-BLK)가 꺼져 있는 ATTRIB
  attrib(w, 'B101', 'NO', 'ATTR-OWNLAYEROFF', 4000, 1200, 100, { handle: 'B114', layer: 'H-OFF-BLK' })
  seqend(w, 'B101')

  // 숨긴 INSERT(60=1) 에 붙은 ATTRIB — INSERT 를 따라 숨어야 한다
  insert(w, 'H-TXT', 'TAG-BLK', 6500, 0, { handle: 'B102', hasAttrib: true, hidden: true })
  attrib(w, 'B102', 'NO', 'OWNER-HIDDEN', 6500, 300, 100, { handle: 'B115', layer: 'H-TXT' })
  seqend(w, 'B102')

  // ---- (D) ATTDEF — 비상수 비노출(값은 ATTRIB), 상수 한 번만, 중복 방지 ----------------
  insert(w, 'H-TXT', 'CONST-BLK', 10000, 0, { handle: 'B201', hasAttrib: true })
  attrib(w, 'B201', 'C1', 'CONST-TEXT', 10000, 300, 100, { handle: 'B211', layer: 'H-TXT' })
  attrib(w, 'B201', 'V1', 'VAR-TEXT-1', 10000, 600, 100, { handle: 'B212', layer: 'H-TXT' })
  seqend(w, 'B201')
  // 상수 ATTDEF 만 있고 ATTRIB 없음 → 상수 기본값이 한 번 그려져야 한다
  insert(w, 'H-TXT', 'CONST-BLK', 11500, 0, { handle: 'B202' })
  // 비상수 ATTDEF 블록 + 다른 값 ATTRIB → DEFTEXT(ATTDEF 기본값) 는 그려지면 안 된다
  insert(w, 'H-TXT', 'TAG-BLK', 13000, 0, { handle: 'B203', hasAttrib: true })
  attrib(w, 'B203', 'NO', 'VAR-ONLY', 13000, 300, 100, { handle: 'B213', layer: 'H-TXT' })
  seqend(w, 'B203')

  // ---- (E) 치수 마커 — *D1 블록의 _DOT 이 마름모(◆)로 ------------------------------------
  dimension(w, 'H-DIM', '*D1', 15000, 1000, 15750, 1070, { handle: 'E101', color: 6, measurement: 1500 })

  // ---- (F) 점 폴리라인 단독(마름모) + 보통 굵은 폴리라인 대조군(리본 유지) ---------------
  lwpoly(w, 'H-DIM', [[15150, -400, undefined, undefined, 1.0], [15250, -400, undefined, undefined, 1.0]], true, {
    handle: 'E201', color: 6, width: 100,
  })
  lwpoly(w, 'H-CTRL', [[16000, -600], [16500, -600], [16500, -300], [16000, -300]], true, {
    handle: 'E202', color: 5, width: 30,
  })

  w.endsec() // ENTITIES
  w.g(0, 'EOF')
  return w.text()
}


// ===========================================================================
// 7) v26-display.dxf — 딱도면 v2.6 초록 막대 색 상속 · MTEXT 배경 마스크 · WIPEOUT · 그리기 계층 재현용
//    익명 합성 픽스처 (실제 현장 도면·이름·회사명 없음).
//
// (A) 블록 안 초록 막대(HATCH 패턴 + LWPOLYLINE 테두리)의 색 상속:
//     - BAR-OK      : 레이어 0(층별) → INSERT 레이어 V26-GRN(초록)
//     - BAR-LC      : 레이어 'v26-lc' (LAYER 표에는 'V26-LC' 대문자) → 레이어 이름 대소문자 무시 매칭
//     - BAR-NOCLR   : 레이어 V26-NOCLR (62 색 없음) → INSERT 레이어 색으로 폴백
//     - BAR-UNK     : 레이어 V26-MISSING (LAYER 표에 없음) → INSERT 레이어 색으로 폴백
//     - BAR-BYBLOCK : 색 0(BYBLOCK) → INSERT 색
//     - BAR-ACI     : 색 3(ACI 초록) → 명시 색
//     - BAR-TC      : TrueColor(420) 0x00C853 → TrueColor 우선
//     - WRAP → 중첩 INSERT INNER-BAR(색 3) : 중첩 블록 BYBLOCK 은 그 중첩 INSERT 의 색을 따른다
//     - BAR-SOLID   : 초록 SOLID HATCH — 회색 배경선이 위를 가로질러도 초록이 위에 그려져야 한다
//     - BAR-MANY    : 60번 INSERT → 인스턴싱 경로(useCount×정점 > 1024)에서도 초록
// (B) MTEXT 배경 마스크: 90=2(도면 배경색, 어두운 테마 → 검정) · 90=1+63=4(ACI 시안) ·
//     90=1+421(TrueColor 0x804000) · 90 없음(대조군) · 회전 90° 마스크.
//     뒤에 지나가는 회색 선(y=760/560/360, x=1300 세로선)이 마스크에 가려져야 한다.
// (C) WIPEOUT: 직사각형 경계(71=1, 두 모서리) · 다각형 경계(71=2) — 도면 배경색 마스크로
//     뒤의 회색 선을 가리고, 그 위의 글자(TEXT)는 보존.
// ===========================================================================
export function buildV26Display() {
  const w = new DxfWriter()
  writeHeader(w, { ltscale: 1 })
  writeLayerTable(w, [
    { name: '0', color: 7 },
    { name: 'V26-GRN', color: 3 },
    { name: 'V26-LC', color: 3 },
    { name: 'V26-NOCLR' }, // 62 색 없음
    { name: 'V26-GRAY', color: 8 },
    { name: 'V26-TXT', color: 7 },
    { name: 'V26-MASK', color: 7 },
  ])

  const R = [[0, 0], [60, 0], [60, 300], [0, 300]]
  w.section('BLOCKS')
  beginBlock(w, '*Model_Space', [0, 0])
  endBlock(w)

  beginBlock(w, 'BAR-OK', [0, 0])
  hatch(w, '0', R, { handle: 'F201' })
  lwpoly(w, '0', R, true, { handle: 'F202' })
  endBlock(w)

  beginBlock(w, 'BAR-LC', [0, 0])
  hatch(w, 'v26-lc', R, { handle: 'F211' })
  lwpoly(w, 'v26-lc', R, true, { handle: 'F212' })
  endBlock(w)

  beginBlock(w, 'BAR-NOCLR', [0, 0])
  hatch(w, 'V26-NOCLR', R, { handle: 'F221' })
  lwpoly(w, 'V26-NOCLR', R, true, { handle: 'F222' })
  endBlock(w)

  beginBlock(w, 'BAR-UNK', [0, 0])
  hatch(w, 'V26-MISSING', R, { handle: 'F231' })
  lwpoly(w, 'V26-MISSING', R, true, { handle: 'F232' })
  endBlock(w)

  beginBlock(w, 'BAR-BYBLOCK', [0, 0])
  hatch(w, '0', R, { handle: 'F241', color: 0 })
  lwpoly(w, '0', R, true, { handle: 'F242', color: 0 })
  endBlock(w)

  beginBlock(w, 'BAR-ACI', [0, 0])
  hatch(w, '0', R, { handle: 'F251', color: 3 })
  lwpoly(w, '0', R, true, { handle: 'F252', color: 3 })
  endBlock(w)

  beginBlock(w, 'BAR-TC', [0, 0])
  hatch(w, '0', R, { handle: 'F261', trueColor: 0x00c853 })
  lwpoly(w, '0', R, true, { handle: 'F262', trueColor: 0x00c853 })
  endBlock(w)

  // 중첩 블록: INNER-BAR 내용은 전부 BYBLOCK → 그것을 감싼 중첩 INSERT 의 색(3)을 따라야 한다.
  beginBlock(w, 'INNER-BAR', [0, 0])
  hatch(w, '0', R, { handle: 'F271', color: 0 })
  lwpoly(w, '0', R, true, { handle: 'F272', color: 0 })
  endBlock(w)
  beginBlock(w, 'WRAP', [0, 0])
  insert(w, '0', 'INNER-BAR', 0, 0, { handle: 'F281', color: 3 })
  endBlock(w)

  beginBlock(w, 'BAR-SOLID', [0, 0])
  hatch(w, '0', R, { handle: 'F291', solid: true })
  endBlock(w)

  beginBlock(w, 'BAR-MANY', [0, 0])
  hatch(w, '0', R, { handle: 'F2A1', pattern: 20 })
  lwpoly(w, '0', R, true, { handle: 'F2A2' })
  endBlock(w)

  w.endsec() // BLOCKS

  w.section('ENTITIES')
  // ---- (A) 초록 막대 색 상속 -------------------------------------------------------------
  insert(w, 'V26-GRN', 'BAR-OK', 0, 0, { handle: 'E201' })
  insert(w, 'V26-GRN', 'BAR-LC', 200, 0, { handle: 'E202' })
  insert(w, 'V26-GRN', 'BAR-NOCLR', 400, 0, { handle: 'E203' })
  insert(w, 'V26-GRN', 'BAR-UNK', 600, 0, { handle: 'E204' })
  insert(w, 'V26-GRN', 'BAR-BYBLOCK', 800, 0, { handle: 'E205' })
  insert(w, 'V26-GRN', 'BAR-ACI', 1000, 0, { handle: 'E206' })
  insert(w, 'V26-GRN', 'BAR-TC', 1200, 0, { handle: 'E207' })
  insert(w, '0', 'WRAP', 1400, 0, { handle: 'E208' }) // 흰색 레이어 0 의 INSERT 안 중첩 INSERT 색 3
  insert(w, 'V26-GRN', 'BAR-SOLID', 1700, 0, { handle: 'E209' })
  for (let i = 0; i < 60; i++) {
    insert(w, 'V26-GRN', 'BAR-MANY', 1800 + i * 70, 0, { handle: 'E2' + (0x100 + i).toString(16).toUpperCase() })
  }
  // 회색 배경선 — 초록 SOLID 막대(y 0..300)와 교차한다. 유채색 채움이 위에 그려져야 한다.
  line(w, 'V26-GRAY', -20, 150, 2600, 150, { handle: 'E2F1' })

  // ---- (B) MTEXT 배경 마스크 ------------------------------------------------------------
  line(w, 'V26-GRAY', 0, 760, 2600, 760, { handle: 'E2F2' })
  line(w, 'V26-GRAY', 0, 560, 2600, 560, { handle: 'E2F3' })
  line(w, 'V26-GRAY', 0, 360, 2600, 360, { handle: 'E2F4' })
  line(w, 'V26-GRAY', 1300, 650, 1300, 1500, { handle: 'E2F5' })
  mtext(w, 'V26-MASK', 'V26-BG-MASK', 100, 860, 100, { handle: 'E211', attachment: 1, bg: 2, bgScale: 1.5 })
  mtext(w, 'V26-MASK', 'V26-ACI-MASK', 100, 660, 100, { handle: 'E212', attachment: 1, bg: 1, bgScale: 1.5, bgAci: 4 })
  mtext(w, 'V26-MASK', 'V26-TC-MASK', 100, 460, 100, { handle: 'E213', attachment: 1, bg: 1, bgScale: 1.5, bgAci: 7, bgTrue: 0x804000 })
  mtext(w, 'V26-MASK', 'V26-NO-MASK', 100, 960, 60, { handle: 'E214', attachment: 1 })
  mtext(w, 'V26-MASK', 'V26-ROT-MASK', 1300, 700, 100, { handle: 'E215', attachment: 1, rot: 90, bg: 2, bgScale: 1.5 })

  // ---- (C) WIPEOUT ---------------------------------------------------------------------
  line(w, 'V26-GRAY', 0, 1100, 800, 1100, { handle: 'E2F6' })
  wipeout(w, '0', { handle: 'E221', x: 100, y: 1000, ux: 300, uy: 0, vx: 0, vy: 200, btype: 1, pts: [[0, 0], [1, 1]] })
  line(w, 'V26-GRAY', 450, 1015, 700, 1015, { handle: 'E2F7' })
  wipeout(w, '0', { handle: 'E222', x: 500, y: 1000, ux: 120, uy: 0, vx: 0, vy: 80, btype: 2, pts: [[0, 0], [1, 0], [1, 0.6], [0.5, 1], [0, 0.6]] })
  textEnt(w, 'V26-TXT', 'W2', 505, 1002, 30, { handle: 'E223' })

  w.endsec() // ENTITIES
  w.g(0, 'EOF')
  return w.text()
}

// ===========================================================================
// 8) v27-display.dxf — 딱도면 v2.7 정밀 측정 OSNAP(끝점□·교차점⊗·중심/중간점○) · 직교(ORTHO) · 숨김/OFF 제외
//    모든 좌표·이름은 익명이며, 3-4-5 직각 삼각형으로 교차 좌표가 정확히 떨어지게 골랐다.
//      - L1 (0,0)-(4000,0)          : 끝점(0,0)·(4000,0), 중점(2000,0)
//      - L2 (2000,-1500)-(2000,3000): L1 과 (2000,0) 에서 교차 ⊗
//      - L6 (3000,-500)-(3000,1500) : L1 과 (3000,0) 에서 교차 ⊗ (직교 축 우선 포착 검증)
//      - P1 LWPOLYLINE (5000,0)-(7000,0)-(7000,2000): 끝점·중점(6000,0)·(7000,1000)
//      - L3 (5000,1200)-(8000,1200) : P1 수직 변과 (7000,1200) 에서 교차 ⊗
//      - C1 원 (2000,5000) r=500    : 중심 ○, 사분점 끝점 □
//      - L4 y=5300 (x 1000..3000)   : C1 과 (1600,5300)·(2400,5300) 에서 교차 ⊗
//      - L5 x=2300 (y 4400..5700)   : C1 과 (2300,4600)·(2300,5400) 에서 교차 ⊗
//      - A1 호 (6000,5000) r=500 0→180°: 중심 ○, 끝점 (6500,5000)·(5500,5000), 중간점 (6000,5500)
//      - L7 x=6300 (y 4800..6000)   : A1 과 (6300,5400) 에서 교차 ⊗
//      - H1 60=1 숨김 선 (9000,0)-(11000,0)            : 스냅 제외
//      - O1 OFF 레이어(V27-OFF) 선 (9000,2000)-(11000,2000): 스냅 제외
//      - V1 보이는 수직선 (10000,1200)-(10000,2600) : O1 과 (10000,2000) 에서 만나지만 O1 이 OFF 라 교차점 아님
//      - F1 동결 레이어(V27-FROZ) 선 (9000,4000)-(11000,4000): 스냅 제외
// ===========================================================================
export function buildV27Display() {
  const w = new DxfWriter()
  writeHeader(w, { ltscale: 1 })
  writeLayerTable(w, [
    { name: '0', color: 7 },
    { name: 'V27-MAIN', color: 7 },
    { name: 'V27-OFF', color: -2 }, // 62 음수 → OFF 레이어
    { name: 'V27-FROZ', color: 6, frozen: true },
    { name: 'V27-TXT', color: 2 },
  ])

  w.section('BLOCKS')
  beginBlock(w, '*Model_Space', [0, 0])
  endBlock(w)
  w.endsec()

  w.section('ENTITIES')
  line(w, 'V27-MAIN', 0, 0, 4000, 0, { handle: 'A101' })
  line(w, 'V27-MAIN', 2000, -1500, 2000, 3000, { handle: 'A102' })
  line(w, 'V27-MAIN', 3000, -500, 3000, 1500, { handle: 'A103' })
  lwpoly(w, 'V27-MAIN', [[5000, 0], [7000, 0], [7000, 2000]], false, { handle: 'A104' })
  line(w, 'V27-MAIN', 5000, 1200, 8000, 1200, { handle: 'A105' })
  circle(w, 'V27-MAIN', 2000, 5000, 500, { handle: 'A106' })
  line(w, 'V27-MAIN', 1000, 5300, 3000, 5300, { handle: 'A107' })
  line(w, 'V27-MAIN', 2300, 4400, 2300, 5700, { handle: 'A108' })
  arc(w, 'V27-MAIN', 6000, 5000, 500, 0, 180, { handle: 'A109' })
  line(w, 'V27-MAIN', 6300, 4800, 6300, 6000, { handle: 'A10A' })
  // 숨김(60=1) · OFF 레이어 · 동결 레이어 — 스냅 대상에서 제외돼야 한다
  line(w, 'V27-MAIN', 9000, 0, 11000, 0, { handle: 'A10B', hidden: true })
  line(w, 'V27-OFF', 9000, 2000, 11000, 2000, { handle: 'A10C' })
  line(w, 'V27-MAIN', 10000, 1200, 10000, 2600, { handle: 'A10D' })
  line(w, 'V27-FROZ', 9000, 4000, 11000, 4000, { handle: 'A10E' })
  textEnt(w, 'V27-TXT', 'V27-SNAP', 100, -600, 200, { handle: 'A10F' })
  w.endsec()
  w.g(0, 'EOF')
  return w.text()
}

// 9) v28-display.dxf — 딱도면 v2.8 INSERT/중첩 블록 내부 기하 OSNAP · Layer 0 상속 · 숨김/OFF 제외 · PERP/NEAR 보조 스냅
//    모든 좌표·이름은 익명(V28-…)이며, 회전/스케일/음수 스케일/중첩/MINSERT 좌표가 정확히 떨어지게 골랐다.
//      - B1 (기준 0,0): LINE (0,0)-(1000,0) · LINE (500,-400)-(500,400) 교차 (500,0) · CIRCLE (1500,0) r300 ·
//              LWPOLYLINE (2000,0)-(3000,0)-(3000,1000) · V28-INNER LINE (0,2000)-(1000,2000)
//        INSERT #1 @(1000,1000) rot0 scale1    → 끝점 (1000,1000) · 교차 (1500,1000) · 중심 (2500,1000) · 폴리 끝점 (4000,2000)
//        INSERT #2 @(10000,1000) rot90 scale0.5→ 끝점 (10000,1500) · 교차 (10000,1250) · 중심 (10000,1750) r150
//        INSERT #3 @(20000,1000) sx=-1(미러)   → 끝점 (19000,1000) · 교차 (19500,1000) · 중심 (18500,1000)
//      - B_NEST_OUT (기준 100,100): LINE (100,100)-(1100,100) + B_NEST_IN 을 (600,100) scale2 rot0 과 (600,700) scale1.5 rot90 에 중첩
//        B_NEST_IN (기준 0,0): LINE (0,0)-(600,0) · CIRCLE (600,300) r200
//        INSERT @(30000,1000) → 바깥선 (30000,1000)-(31000,1000) · 중첩1 끝점 (31700,1000) 중심 (31700,1600) r400 ·
//                               중첩2 끝점 (30500,2500) 중심 (30050,2500) r300
//      - B_HIDE: 보이는 LINE (0,0)-(500,0) · 숨김 LINE (0,500)-(500,500, 60=1) · V28-OFF LINE (0,-500)-(500,-500)
//        INSERT @(50000,1000) → 보임 (50000,1000) 만 스냅
//      - 숨긴 INSERT(@40000,1000) · V28-OFF INSERT(@60000,1000) · V28-FROZ INSERT(@70000,1000) → 전부 제외
//      - B_DOT CIRCLE r100 MINSERT 2x2 간격 2000/1000 @(80000,1000) → 중심 (82000,2000)
//      - B_CYCLE: LINE (0,0)-(500,0) + 자기 자신 INSERT(순환 참조) @(90000,1000) → 끝점 (90000,1000)
//      - 보조 스냅: H1 LINE (0,-5000)-(4000,-5000) · C2 CIRCLE (2000,-8000) r1000
// ===========================================================================
export function buildV28Display() {
  const w = new DxfWriter()
  writeHeader(w, { ltscale: 1 })
  writeLayerTable(w, [
    { name: '0', color: 7 },
    { name: 'V28-MAIN', color: 7 },
    { name: 'V28-BLK', color: 3 },
    { name: 'V28-INNER', color: 4 },
    { name: 'V28-OFF', color: -2 },
    { name: 'V28-FROZ', color: 6, frozen: true },
    { name: 'V28-TXT', color: 2 },
  ])

  w.section('BLOCKS')
  beginBlock(w, '*Model_Space', [0, 0])
  endBlock(w)

  beginBlock(w, 'B1', [0, 0])
  line(w, '0', 0, 0, 1000, 0)
  line(w, '0', 500, -400, 500, 400)
  circle(w, '0', 1500, 0, 300)
  lwpoly(w, '0', [[2000, 0], [3000, 0], [3000, 1000]], false)
  line(w, 'V28-INNER', 0, 2000, 1000, 2000)
  endBlock(w)

  beginBlock(w, 'B_HIDE', [0, 0])
  line(w, '0', 0, 0, 500, 0)
  line(w, '0', 0, 500, 500, 500, { hidden: true })
  line(w, 'V28-OFF', 0, -500, 500, -500)
  endBlock(w)

  beginBlock(w, 'B_DOT', [0, 0])
  circle(w, '0', 0, 0, 100)
  endBlock(w)

  beginBlock(w, 'B_NEST_IN', [0, 0])
  line(w, '0', 0, 0, 600, 0)
  circle(w, '0', 600, 300, 200)
  endBlock(w)

  beginBlock(w, 'B_NEST_OUT', [100, 100])
  line(w, '0', 100, 100, 1100, 100)
  insert(w, '0', 'B_NEST_IN', 600, 100, { sx: 2, sy: 2 })
  insert(w, '0', 'B_NEST_IN', 600, 700, { sx: 1.5, sy: 1.5, rot: 90 })
  endBlock(w)

  beginBlock(w, 'B_CYCLE', [0, 0])
  line(w, '0', 0, 0, 500, 0)
  insert(w, '0', 'B_CYCLE', 0, 0)
  endBlock(w)
  w.endsec()

  w.section('ENTITIES')
  // (A) B1 3종: 기본 · 회전+스케일 · 음수 스케일(미러)
  insert(w, 'V28-BLK', 'B1', 1000, 1000, { handle: 'D001' })
  insert(w, 'V28-BLK', 'B1', 10000, 1000, { handle: 'D002', sx: 0.5, sy: 0.5, rot: 90 })
  insert(w, 'V28-BLK', 'B1', 20000, 1000, { handle: 'D003', sx: -1, sy: 1 })
  // (B) 중첩 INSERT (기준점 100,100 보정 + 안쪽 INSERT 회전/스케일)
  insert(w, 'V28-BLK', 'B_NEST_OUT', 30000, 1000, { handle: 'D004' })
  // (C) 숨긴 INSERT · 숨긴 블록 내부 · OFF/동결 레이어 INSERT
  insert(w, 'V28-BLK', 'B1', 40000, 1000, { handle: 'D005', hidden: true })
  insert(w, 'V28-BLK', 'B_HIDE', 50000, 1000, { handle: 'D006' })
  insert(w, 'V28-OFF', 'B1', 60000, 1000, { handle: 'D007' })
  insert(w, 'V28-FROZ', 'B1', 70000, 1000, { handle: 'D008' })
  // (D) MINSERT 배열 2x2 · 순환 참조 블록
  insert(w, 'V28-BLK', 'B_DOT', 80000, 1000, { handle: 'D009', columns: 2, rows: 2, colSpacing: 2000, rowSpacing: 1000 })
  insert(w, 'V28-BLK', 'B_CYCLE', 90000, 1000, { handle: 'D00A' })
  // (E) 보조 스냅(PERP/NEAR) 검증용 — 블록 밖
  line(w, 'V28-MAIN', 0, -5000, 4000, -5000, { handle: 'D101' })
  circle(w, 'V28-MAIN', 2000, -8000, 1000, { handle: 'D102' })
  textEnt(w, 'V28-TXT', 'V28-SNAP', 100, -1200, 200, { handle: 'D103' })
  w.endsec()
  w.g(0, 'EOF')
  return w.text()
}

// 10) v29-display.dxf — 딱도면 v2.9 OCS(210/220/230) 미러 · 2D POLYLINE(VERTEX/SEQEND) · BLOCKS 가 ENTITIES 뒤 · 대소문자 블록명
//    모든 좌표·이름은 익명(V29-…). OCS (0,0,-1) 은 OCS→WCS 가 (x,y)→(-x,y) 인 미러다.
//      - B_BOLT(기준 0,0): CIRCLE(0,0) r200 · LINE(-400,0)-(400,0) · LINE(0,-400)-(0,400)
//        INSERT @(5000,2000) → 초록 서포트/볼트 원 중심+수평선 교차점 (5000,2000), 선 끝 (4600/5400,2000)·(5000,1600/2400)
//      - B_TEE(기준 0,0): LWPOLYLINE (0,0)-(1000,0)-(1000,500) · CIRCLE (500,250) r250 · LINE (0,100)-(1000,100)
//        INSERT @(25000,4000) 평면 → 끝 (25000,4000)·(26000,4000)·(26000,4500) · 중심 (25500,4250) · 교차 (25700,4100)·(25300,4100)
//        INSERT @(-15000,4000) OCS(0,0,-1) → 월드 (15000-x, 4000+y): 끝 (15000,4000)·(14000,4000)·(14000,4500) · 중심 (14500,4250) · 교차 (14700,4100)·(14300,4100)
//        INSERT @(-45000,4000) OCS(0,0,-1)+rot90 → 월드 (45000+y, 4000+x): 끝 (45000,4000)·(45000,5000)·(45500,5000) · 중심 (45250,4500) · 교차 (45100,4300)·(45100,4700)
//      - B_POLY: 2D POLYLINE (헤더 10/20=(0,0) 자리표시) 정점 (200,300)-(1200,300)-(1200,1100) → INSERT @(30000,4000): 끝 (30200,4300)·(31200,4300)·(31200,5100) · 중간 (30700,4300)·(31200,4700)
//        (헤더의 (0,0) 이 정점으로 들어가면 (30000,4000) 에 가짜 끝점·가짜 변이 생긴다)
//      - B_LOWER: LINE (0,0)-(400,0) → INSERT 이름을 소문자 'b_lower' @(20000,8000) 로 (대소문자 무시 매칭): 끝 (20000,8000)·(20400,8000)
//      - B_NEST: LINE (0,0)-(1000,0) + 중첩 INSERT B_BOLT @(500,0) sx=sy=0.5 OCS(0,0,-1) → 바깥 INSERT @(35000,9000):
//        바깥 끝 (35000,9000)·(36000,9000) · 중첩 원 중심/교차 (34500,9000) · 중첩 선 끝 (34700,9000)·(34300,9000)·(34500,8800)·(34500,9200)
//      - 최상위(ENTITIES) OCS: POLYLINE OCS (1000,3000)-(3000,3000)-(3000,4000) → 월드 (-1000,3000)·(-3000,3000)·(-3000,4000)
//        LWPOLYLINE OCS (1000,6000)-(3000,6000)-(3000,7000) → 월드 (-1000,6000)·(-3000,6000)·(-3000,7000)
//        CIRCLE OCS 중심 (2000,9000) r500 → 월드 중심 (-2000,9000) · 사분점 (-2500,9000)·(-2000,9500)·(-1500,9000)·(-2000,8500)
//        ARC OCS 중심 (4000,9000) r400 0°~90° → 월드 중심 (-4000,9000) · 끝 (-4400,9000)·(-4000,9400) · 중간 (-4282.842,9282.842)
//    ※ BLOCKS 섭션을 ENTITIES 뒤에 둘었다 — 섭션 순서가 바뀐 파일도 블록을 펼치는지 검증.
export function buildV29Display() {
  const w = new DxfWriter()
  writeHeader(w, { ltscale: 1 })
  writeLayerTable(w, [
    { name: '0', color: 7 },
    { name: 'V29-MAIN', color: 7 },
    { name: 'V29-BLK', color: 3 },
    { name: 'V29-INNER', color: 4 },
    { name: 'V29-OFF', color: -2 },
    { name: 'V29-TXT', color: 2 },
  ])

  // 먼저 ENTITIES (BLOCKS 는 뒤에)
  w.section('ENTITIES')
  insert(w, 'V29-BLK', 'B_BOLT', 5000, 2000, { handle: 'E001' })
  insert(w, 'V29-BLK', 'B_TEE', 25000, 4000, { handle: 'E002' })
  insert(w, 'V29-BLK', 'B_TEE', -15000, 4000, { handle: 'E003', ocs: [0, 0, -1] })
  insert(w, 'V29-BLK', 'B_TEE', -45000, 4000, { handle: 'E004', ocs: [0, 0, -1], rot: 90 })
  insert(w, 'V29-BLK', 'B_POLY', 30000, 4000, { handle: 'E005' })
  insert(w, 'V29-BLK', 'b_lower', 20000, 8000, { handle: 'E006' })
  insert(w, 'V29-BLK', 'B_NEST', 35000, 9000, { handle: 'E007' })
  // 최상위 OCS 엔티티 (렌더 씬 교차 검증용 — V29-MAIN 레이어)
  polyline2d(w, 'V29-MAIN', [[1000, 3000], [3000, 3000], [3000, 4000]], false, { handle: 'E101', ocs: [0, 0, -1] })
  lwpoly(w, 'V29-MAIN', [[1000, 6000], [3000, 6000], [3000, 7000]], false, { handle: 'E102', ocs: [0, 0, -1] })
  circle(w, 'V29-MAIN', 2000, 9000, 500, { handle: 'E103', ocs: [0, 0, -1] })
  arc(w, 'V29-MAIN', 4000, 9000, 400, 0, 90, { handle: 'E104', ocs: [0, 0, -1] })
  textEnt(w, 'V29-TXT', 'V29-LABEL', 100, 100, 200, { handle: 'E105' })
  w.endsec()

  // BLOCKS 섭션을 ENTITIES 뒤에 둔다
  w.section('BLOCKS')
  beginBlock(w, 'B_BOLT', [0, 0])
  circle(w, '0', 0, 0, 200)
  line(w, '0', -400, 0, 400, 0)
  line(w, '0', 0, -400, 0, 400)
  endBlock(w)

  beginBlock(w, 'B_TEE', [0, 0])
  lwpoly(w, '0', [[0, 0], [1000, 0], [1000, 500]], false)
  circle(w, '0', 500, 250, 250)
  line(w, '0', 0, 100, 1000, 100)
  endBlock(w)

  beginBlock(w, 'B_POLY', [0, 0])
  polyline2d(w, '0', [[200, 300], [1200, 300], [1200, 1100]], false)
  endBlock(w)

  beginBlock(w, 'B_LOWER', [0, 0])
  line(w, '0', 0, 0, 400, 0)
  endBlock(w)

  beginBlock(w, 'B_NEST', [0, 0])
  line(w, '0', 0, 0, 1000, 0)
  insert(w, '0', 'B_BOLT', 500, 0, { sx: 0.5, sy: 0.5, ocs: [0, 0, -1] })
  endBlock(w)
  w.endsec()

  w.g(0, 'EOF')
  return w.text()
}

// 11) v29-large-origin.dxf — 실제 현장 좌표처럼 큰 원점(1,500,000 / 2,300,000)에서도
//     dxf-viewer 의 GetOrigin() 장면 좌표 보정과 스냅 인덱스 월드 좌표가 일치하는지 교차 검증용.
//      - BL_BOLT: CIRCLE(0,0) r150 · LINE(-300,0)-(300,0) · LINE(0,-300)-(0,300) · LWPOLYLINE (-200,-200)~(200,200) 닫힘
//      - INSERT BL_BOLT @(OX+5000, OY+3000) 평면 → 중심 (OX+5000, OY+3000) · 선 끝 (OX+4700/5300, OY+3000)
//      - INSERT BL_BOLT @(-(OX+9000), OY+3000) OCS(0,0,-1) → 월드 (OX+9000-x, OY+3000+y): 중심 (OX+9000, OY+3000) · 선 끝 (OX+8700/9300, OY+3000)
//      - LINE (OX+2000, OY+6000)-(OX+6000, OY+6000) (V29L-MAIN)
//      - LWPOLYLINE OCS (0,0,-1) 정점 (-(OX+12000),OY+5000)~(-(OX+14000),OY+6000) → 월드 (OX+12000,OY+5000)·(OX+14000,OY+5000)·(OX+14000,OY+6000)
//      - TEXT (OX+2000, OY+3000) 'V29L-ORIGIN'
export function buildV29LargeOrigin() {
  const OX = 1500000
  const OY = 2300000
  const w = new DxfWriter()
  writeHeader(w, { ltscale: 1 })
  writeLayerTable(w, [
    { name: '0', color: 7 },
    { name: 'V29L-MAIN', color: 7 },
    { name: 'V29L-BLK', color: 3 },
    { name: 'V29L-TXT', color: 2 },
  ])

  w.section('BLOCKS')
  beginBlock(w, 'BL_BOLT', [0, 0])
  circle(w, '0', 0, 0, 150)
  line(w, '0', -300, 0, 300, 0)
  line(w, '0', 0, -300, 0, 300)
  lwpoly(w, '0', [[-200, -200], [200, -200], [200, 200], [-200, 200]], true)
  endBlock(w)
  w.endsec()

  w.section('ENTITIES')
  insert(w, 'V29L-BLK', 'BL_BOLT', OX + 5000, OY + 3000, { handle: 'F001' })
  insert(w, 'V29L-BLK', 'BL_BOLT', -(OX + 9000), OY + 3000, { handle: 'F002', ocs: [0, 0, -1] })
  line(w, 'V29L-MAIN', OX + 2000, OY + 6000, OX + 6000, OY + 6000, { handle: 'F101' })
  lwpoly(w, 'V29L-MAIN', [[-(OX + 12000), OY + 5000], [-(OX + 14000), OY + 5000], [-(OX + 14000), OY + 6000]], false, { handle: 'F102', ocs: [0, 0, -1] })
  textEnt(w, 'V29L-TXT', 'V29L-ORIGIN', OX + 2000, OY + 3000, 200, { handle: 'F103' })
  w.endsec()
  w.g(0, 'EOF')
  return w.text()
}

// 13) v211-huge-snap.dxf — 딱도면 v2.11 뷰포트 우선 스냅(대형 도면 상한 초과 근본 해소)
//     · 줌아웃 시 보조 스냅(최근접) 반경 일관성
//     앞쪽(원점 부근)에 더미 LINE 1,200개 → 옛 FIFO 상한(작은 maxTopEntities)이면 뒤쪽 구역이 잘려 누락된다.
//     맨 뒤쪽 구역(BX=500000)은 전부 익명 기하:
//       - V211-GREY  : 회색 사각 기둥 (닫힌 LWPOLYLINE, 레이어 색 8)  (BX-3000..BX-2000, -1500..-500)
//       - V211-WHITE : 무색(기본 흰색) 사각 기둥 (LINE 4개)            (BX+2000..BX+3000, -1500..-500)
//       - V211-RED   : 빨간 구조물 교차선 — 가로 y=2000 (BX±4000) · 세로 x=BX (y 0..4000) → 교차 (BX,2000)
//       - 조밀 수평선 150개 y=6000..6074.5 (0.5 간격, BX±10000) → 최근접(NEAR) 후보가 96개 상한을 넘는 상황
//     기대 인덱스(뒤쪽 구역만): 점 476 · 선 160 · 원 0 · 최상위 기하 157
// ===========================================================================
export function buildV211HugeSnap() {
  const BX = 500000
  const w = new DxfWriter()
  writeHeader(w, { ltscale: 1 })
  writeLayerTable(w, [
    { name: '0', color: 7 },
    { name: 'V211-DUMMY', color: 7 },
    { name: 'V211-GREY', color: 8 },
    { name: 'V211-WHITE', color: 7 },
    { name: 'V211-RED', color: 1 },
  ])
  w.section('BLOCKS')
  beginBlock(w, '*Model_Space', [0, 0])
  endBlock(w)
  w.endsec()
  w.section('ENTITIES')
  for (let k = 0; k < 1200; k++) {
    const x1 = (k % 40) * 500
    const y1 = Math.floor(k / 40) * 500
    line(w, 'V211-DUMMY', x1, y1, x1 + 300, y1 + 200)
  }
  lwpoly(w, 'V211-GREY', [[BX - 3000, -1500], [BX - 2000, -1500], [BX - 2000, -500], [BX - 3000, -500]], true)
  line(w, 'V211-WHITE', BX + 2000, -1500, BX + 3000, -1500)
  line(w, 'V211-WHITE', BX + 3000, -1500, BX + 3000, -500)
  line(w, 'V211-WHITE', BX + 3000, -500, BX + 2000, -500)
  line(w, 'V211-WHITE', BX + 2000, -500, BX + 2000, -1500)
  line(w, 'V211-RED', BX - 4000, 2000, BX + 4000, 2000)
  line(w, 'V211-RED', BX, 0, BX, 4000)
  for (let i = 0; i < 150; i++) {
    const y = 6000 + i * 0.5
    line(w, 'V211-RED', BX - 10000, y, BX + 10000, y)
  }
  w.endsec()
  w.g(0, 'EOF')
  return w.text()
}

// 14) v212-display.dxf — 딱도면 v2.12: 스냅 자력 축소(32→14px)·허공 자유점·보조 스냅 좁은 반경(0.6×)
//     · 얇은 선(굵은 폴리라인 헤어라인 보정) ON/OFF 검증용 익명 픽스처.
//   - V212-RED (레이어 색 1 빨강): 익명 '빨간 트러스/구조물'
//       · 상·하현 LWPOLYLINE 상수폭 43=80, 수직재 60, 대각재 50 → 리본(굵은 선)
//       · 가변폭 LWPOLYLINE 40/41 300→30 / 30→300 (y=-600)
//       · LINE 선 굵기 370=211(2.11mm)·50(0.50mm) 대조 — 뷰어는 370 미지원(헤어라인 유지)
//   - V212-SNAP (흰색): 스냅 반경 측정용
//       · H_LINE (0,-2000)-(6000,-2000)       : 최근접(NEAR)/수직(PERP) 시험용 긴 수평선 (x≈1500, 끝·중점에서 먼 곳)
//       · CIRCLE 중심 (1000,-3200) r=150
//       · CROSS-H (2000,-3600)-(5000,-3600) · CROSS-V (3500,-4000)-(3500,-2900) → 교차 (3500,-3600)
//       · DIAG (6000,-3600)-(8000,-1600)       : p1 (6000,-3000) 에서 수직발 (6300,-3300) — ORTHO 축과 무관한 45° 선
//     전체 bbox x 0..8000 · y -4000..2000 (뷰 폭 9600 · 중앙 (4000,-1000) 이면 화면에 꽉 참)
// ===========================================================================
export function buildV212Display() {
  const w = new DxfWriter()
  writeHeader(w, { ltscale: 1 })
  writeLayerTable(w, [
    { name: '0', color: 7 },
    { name: 'V212-RED', color: 1 },
    { name: 'V212-SNAP', color: 7 },
  ])
  w.section('BLOCKS')
  beginBlock(w, '*Model_Space', [0, 0])
  endBlock(w)
  w.endsec()
  w.section('ENTITIES')
  /* ---- 빨간 트러스/구조물 (상수폭·가변폭 LWPOLYLINE + 큰 lineweight LINE) ... */
  lwpoly(w, 'V212-RED', [[0, 2000], [5000, 2000]], false, { handle: 'C201', width: 80 }) // 상현
  lwpoly(w, 'V212-RED', [[0, 0], [5000, 0]], false, { handle: 'C202', width: 80 }) // 하현
  for (const [i, x] of [1200, 2500, 3800].entries()) {
    lwpoly(w, 'V212-RED', [[x, 0], [x, 2000]], false, { handle: `C21${i}`, width: 60 }) // 수직재
  }
  const diagonals = [
    [[0, 0], [1200, 2000]],
    [[1200, 0], [2500, 2000]],
    [[2500, 0], [3800, 2000]],
    [[3800, 0], [5000, 2000]],
  ]
  diagonals.forEach((pts, i) => lwpoly(w, 'V212-RED', pts, false, { handle: `C22${i}`, width: 50 }))
  /* 가변폭 40/41 — 300 → 30 → 300 */
  lwpoly(w, 'V212-RED', [[0, -600, 300, 30], [3000, -600]], false, { handle: 'C231' })
  lwpoly(w, 'V212-RED', [[3000, -600, 30, 300], [5000, -600]], false, { handle: 'C232' })
  /* 선 굵기(lineweight 370) 대조 — 큰 값 211(2.11mm)·50(0.50mm). 뷰어는 370 을 그리지 않는다 */
  line(w, 'V212-RED', 200, 1200, 4800, 1200, { handle: 'C241', lineweight: 211 })
  line(w, 'V212-RED', 200, -300, 4800, -300, { handle: 'C242', lineweight: 50 })
  /* ---- 스냅 반경·보조 스냅 반경 시험용 (V212-SNAP) ---- */
  line(w, 'V212-SNAP', 0, -2000, 6000, -2000, { handle: 'C301' }) // H_LINE
  circle(w, 'V212-SNAP', 1000, -3200, 150, { handle: 'C302' }) // CIRCLE 중심
  line(w, 'V212-SNAP', 2000, -3600, 5000, -3600, { handle: 'C311' }) // CROSS-H
  line(w, 'V212-SNAP', 3500, -4000, 3500, -2900, { handle: 'C312' }) // CROSS-V → 교차 (3500,-3600)
  line(w, 'V212-SNAP', 6000, -3600, 8000, -1600, { handle: 'C321' }) // DIAG 45°
  w.endsec()
  w.g(0, 'EOF')
  return w.text()
}

// 15) v213-display.dxf — 딱도면 v2.13: 2분할 보기(같은 도면 2곳 · 다른 도면 동시 열기) · UI 포인트 색상 4종 검증용 익명 픽스처.
//   - 레이어: V213-A(흰), V213-B(초록), V213-C(빨강) — 레이어 토글 독립성 검증용
//   - 엔티티 8: 사각 프레임 LINE 4 + 원 1 + 수평선 1 + 닫힌 LWPOLYLINE 1 + TEXT 1('V213 SPLIT')
//   - 전체 bbox x 0..4000 · y 0..3000
// ===========================================================================
export function buildV213Display() {
  const w = new DxfWriter()
  writeHeader(w, { ltscale: 1 })
  writeLayerTable(w, [
    { name: '0', color: 7 },
    { name: 'V213-A', color: 7 },
    { name: 'V213-B', color: 3 },
    { name: 'V213-C', color: 1 },
  ])
  w.section('BLOCKS')
  beginBlock(w, '*Model_Space', [0, 0])
  endBlock(w)
  w.endsec()
  w.section('ENTITIES')
  line(w, 'V213-A', 0, 0, 4000, 0, { handle: 'D301' })
  line(w, 'V213-A', 4000, 0, 4000, 3000, { handle: 'D302' })
  line(w, 'V213-A', 4000, 3000, 0, 3000, { handle: 'D303' })
  line(w, 'V213-A', 0, 3000, 0, 0, { handle: 'D304' })
  circle(w, 'V213-B', 2000, 1500, 600, { handle: 'D305' })
  line(w, 'V213-B', 1000, 1500, 3000, 1500, { handle: 'D306' })
  lwpoly(w, 'V213-C', [[2800, 500], [3600, 500], [3600, 1100], [2800, 1100]], true, { handle: 'D307' })
  textEnt(w, 'V213-A', 'V213 SPLIT', 600, 2650, 220, { handle: 'D308' })
  w.endsec()
  w.g(0, 'EOF')
  return w.text()
}

// 16) v103-dim-mask.dxf — 딱도면 v1.0.3: 치수 문자 배경 마스크(반투명·최소 여백) · 치수 글씨 크기(캡 높이·\H) 검증용 익명 픽스처.
//   - 레이어 V103-CH(초록) 찬넬 선 위로 V103-DIM(마젠타) 치수 글자가 지나간다.
//   - *D300/*D3300 미리 그려진 치수 블록의 MTEXT 에 배경 마스크(90=2 도면 배경색, 45=1.5) →
//     반투명(0.58) 이라 뒤 초록 선이 비쳐 보이고, 여백은 글자 높이의 8% 이하로 붙는다.
//   - 합성 DIMENSION(블록 없음, DIMSTYLE V103DIM: DIMTXT 100 · DIMSCALE 1) → 글씨 높이 100.
//   - MTEXT \H0.7x;(상대) · \H150;(절대) · 범위 {…} 복원 · TEXT 'HHH'(캡 높이 100) 검증.
//   - 전체 bbox x 0..3000 · y 0..2800
// ============================================================================
export function buildV103DimMask() {
  const w = new DxfWriter()
  writeHeader(w, { ltscale: 1 })
  writeLayerTable(
    w,
    [
      { name: '0', color: 7 },
      { name: 'V103-CH', color: 3 },
      { name: 'V103-DIM', color: 6 },
      { name: 'V103-TXT', color: 7 },
    ],
    [],
    [
      {
        name: 'V103DIM',
        values: [
          [40, '1.0'], // DIMSCALE
          [41, '100.0'], // DIMASZ
          [42, '50.0'], // DIMEXO
          [44, '50.0'], // DIMEXE
          [140, '100.0'], // DIMTXT — 치수 글씨 높이
          [147, '50.0'], // DIMGAP
          [271, '0'], // DIMDEC — 소수 0자리
          [278, '46'], // DIMDSEP '.'
          [78, '8'], // DIMZIN — 뒤쪽 0 생략
          [176, '256'], // DIMCLRD BYLAYER
          [177, '256'], // DIMCLRE BYLAYER
          [178, '256'], // DIMCLRT BYLAYER
        ],
      },
    ]
  )

  w.section('BLOCKS')
  beginBlock(w, '*Model_Space', [0, 0])
  endBlock(w)

  // 치수 '300' — 수평 찬넬(y 1000·1060) 위. 글자 중심 (1500, 1030) · 높이 100 · 배경 마스크.
  beginBlock(w, '*D300', [0, 0])
  line(w, '0', 1350, 1030, 1650, 1030, { handle: 'E401' })
  mtext(w, '0', '300', 1500, 1030, 100, { handle: 'E402', attachment: 5, bg: 2, bgScale: 1.5 })
  endBlock(w)

  // 치수 '3300' — 수직 찬넬(x 2300·2360) 위. 90° 회전 · 높이 100 · 배경 마스크.
  beginBlock(w, '*D3300', [0, 0])
  line(w, '0', 2330, 1300, 2330, 1600, { handle: 'E411' })
  mtext(w, '0', '3300', 2330, 1500, 100, { handle: 'E412', attachment: 5, rot: 90, bg: 2, bgScale: 1.5 })
  endBlock(w)
  w.endsec()

  w.section('ENTITIES')
  // 초록 찬넬: 수평 2줄(y 1000·1060) · 수직 2줄(x 2300·2360) · 합성 치수용 수평 2줄(y 1900·1960)
  line(w, 'V103-CH', 0, 1000, 3000, 1000, { handle: 'E001' })
  line(w, 'V103-CH', 0, 1060, 3000, 1060, { handle: 'E002' })
  line(w, 'V103-CH', 2300, 1200, 2300, 1800, { handle: 'E003' })
  line(w, 'V103-CH', 2360, 1200, 2360, 1800, { handle: 'E004' })
  line(w, 'V103-CH', 200, 1900, 1500, 1900, { handle: 'E005' })
  line(w, 'V103-CH', 200, 1960, 1500, 1960, { handle: 'E006' })

  // 미리 그려진 블록을 참조하는 DIMENSION 두 개
  dimension(w, 'V103-DIM', '*D300', 1500, 1030, 1500, 1030, { handle: 'E101', measurement: 300, style: 'V103DIM' })
  dimension(w, 'V103-DIM', '*D3300', 2330, 1500, 2330, 1500, { handle: 'E102', measurement: 300, dimType: 1, style: 'V103DIM' })

  // 블록 없는 합성 DIMENSION — DIMSTYLE V103DIM(DIMTXT 100 · DIMSCALE 1) → 글씨 높이 100
  w.g(0, 'DIMENSION')
  writeCommon(w, { handle: 'E103', layer: 'V103-DIM' })
  w.g(100, 'AcDbDimension')
  w.g(10, '300.0'); w.g(20, '1900.0'); w.g(30, '0.0')
  w.g(70, 0)
  w.g(71, 5)
  w.g(42, '600.0')
  w.g(1, '')
  w.g(3, 'V103DIM')
  w.g(100, 'AcDbAlignedDimension')
  w.g(13, '300.0'); w.g(23, '1900.0'); w.g(33, '0.0')
  w.g(14, '900.0'); w.g(24, '1900.0'); w.g(34, '0.0')

  // 글씨 높이 감사용 TEXT 'HHH' — 캡 높이 = 글자 높이 100 (대문자 H 기준)
  textEnt(w, 'V103-TXT', 'HHH', 300, 2400, 100, { handle: 'E201' })
  // MTEXT 기준 '3300' · \H0.7x; 상대 · \H150; 절대 · 범위 {…} 복원 · 대조군
  mtext(w, 'V103-TXT', '3300', 300, 2700, 100, { handle: 'E202', attachment: 1 })
  mtext(w, 'V103-TXT', '{\\H0.7x;1950}', 900, 2700, 100, { handle: 'E203', attachment: 1 })
  mtext(w, 'V103-TXT', '{\\H150;1950}', 1500, 2700, 100, { handle: 'E204', attachment: 1 })
  mtext(w, 'V103-TXT', 'A {\\H0.5x;B} C', 2100, 2700, 100, { handle: 'E205', attachment: 1 })
  mtext(w, 'V103-TXT', '1950', 2700, 2700, 100, { handle: 'E206', attachment: 1 })
  w.endsec()
  w.g(0, 'EOF')
  return w.text()
}

// 17) v103-layers.dxf — 딱도면 v1.0.3: 레이어 스마트 정렬(핀 고정 · 클릭 학습 · 유채색/객체 수 우선 · 꺼진 것만 · 접힘) 검증용 익명 픽스처.
//   - V103-GRN-BIG(초록 30줄) · V103-GRN-SMALL(초록 2줄) · V103-WHT-BIG(흰색 30줄 · 무채색) · V103-LEARN(회색 5줄)
//   - V103-OFF(빨강 3줄 · 62=-2 꺼짐) · V103-OFF2(파랑 1줄 · 꺼짐)
//   - V103-EMPTY(객체 0개) · DEFPOINTS(2줄) · 0(객체 0개)
// ============================================================================
export function buildV103Layers() {
  const w = new DxfWriter()
  writeHeader(w, { ltscale: 1 })
  writeLayerTable(w, [
    { name: '0', color: 7 },
    { name: 'V103-GRN-BIG', color: 3 },
    { name: 'V103-GRN-SMALL', color: 3 },
    { name: 'V103-WHT-BIG', color: 7 },
    { name: 'V103-LEARN', color: 8 },
    { name: 'V103-OFF', color: -2 },
    { name: 'V103-OFF2', color: -2 },
    { name: 'V103-EMPTY', color: 4 },
    { name: 'DEFPOINTS', color: 7 },
  ])
  w.section('BLOCKS')
  beginBlock(w, '*Model_Space', [0, 0])
  endBlock(w)
  w.endsec()
  w.section('ENTITIES')
  for (let i = 0; i < 30; i++) {
    line(w, 'V103-GRN-BIG', 0, i * 100, 1000, i * 100, { handle: w.nextHandle() })
  }
  line(w, 'V103-GRN-SMALL', 0, 3100, 500, 3100, { handle: w.nextHandle() })
  line(w, 'V103-GRN-SMALL', 0, 3150, 500, 3150, { handle: w.nextHandle() })
  for (let i = 0; i < 30; i++) {
    line(w, 'V103-WHT-BIG', 0, 4000 + i * 50, 1000, 4000 + i * 50, { handle: w.nextHandle() })
  }
  for (let i = 0; i < 5; i++) {
    line(w, 'V103-LEARN', 0, 6500 + i * 50, 1000, 6500 + i * 50, { handle: w.nextHandle() })
  }
  for (let i = 0; i < 3; i++) {
    line(w, 'V103-OFF', 0, 7500 + i * 50, 1000, 7500 + i * 50, { handle: w.nextHandle() })
  }
  line(w, 'V103-OFF2', 0, 8000, 1000, 8000, { handle: w.nextHandle() })
  line(w, 'DEFPOINTS', 0, 9000, 1000, 9000, { handle: w.nextHandle() })
  line(w, 'DEFPOINTS', 0, 9050, 1000, 9050, { handle: w.nextHandle() })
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
  const d = buildV22Display()
  fs.writeFileSync(path.join(FIX, 'v22-display.dxf'), d)
  const e = buildV23Display()
  fs.writeFileSync(path.join(FIX, 'v23-display.dxf'), e)
  const f = buildV24Display()
  fs.writeFileSync(path.join(FIX, 'v24-display.dxf'), f)
  const g = buildV25Display()
  fs.writeFileSync(path.join(FIX, 'v25-display.dxf'), g)
  const h = buildV26Display()
  fs.writeFileSync(path.join(FIX, 'v26-display.dxf'), h)
  const i = buildV27Display()
  fs.writeFileSync(path.join(FIX, 'v27-display.dxf'), i)
  const j = buildV28Display()
  fs.writeFileSync(path.join(FIX, 'v28-display.dxf'), j)
  const k29 = buildV29Display()
  fs.writeFileSync(path.join(FIX, 'v29-display.dxf'), k29)
  const l29 = buildV29LargeOrigin()
  fs.writeFileSync(path.join(FIX, 'v29-large-origin.dxf'), l29)
  const m211 = buildV211HugeSnap()
  fs.writeFileSync(path.join(FIX, 'v211-huge-snap.dxf'), m211)
  const n212 = buildV212Display()
  fs.writeFileSync(path.join(FIX, 'v212-display.dxf'), n212)
  const n213 = buildV213Display()
  fs.writeFileSync(path.join(FIX, 'v213-display.dxf'), n213)
  const v103dim = buildV103DimMask()
  fs.writeFileSync(path.join(FIX, 'v103-dim-mask.dxf'), v103dim)
  const v103lay = buildV103Layers()
  fs.writeFileSync(path.join(FIX, 'v103-layers.dxf'), v103lay)
  console.log(`[gen-stress-dxf] xclip-basic.dxf ${(a.length / 1024).toFixed(1)} KB`)
  console.log(`[gen-stress-dxf] stress-135layers.dxf ${(b.length / 1024 / 1024).toFixed(2)} MB`)
  console.log(`[gen-stress-dxf] v22-display.dxf ${(d.length / 1024).toFixed(1)} KB`)
  console.log(`[gen-stress-dxf] v23-display.dxf ${(e.length / 1024).toFixed(1)} KB`)
  console.log(`[gen-stress-dxf] v24-display.dxf ${(f.length / 1024).toFixed(1)} KB`)
  console.log(`[gen-stress-dxf] v25-display.dxf ${(g.length / 1024).toFixed(1)} KB`)
  console.log(`[gen-stress-dxf] v26-display.dxf ${(h.length / 1024).toFixed(1)} KB`)
  console.log(`[gen-stress-dxf] v27-display.dxf ${(i.length / 1024).toFixed(1)} KB`)
  console.log(`[gen-stress-dxf] v28-display.dxf ${(j.length / 1024).toFixed(1)} KB`)
  console.log(`[gen-stress-dxf] v29-display.dxf ${(k29.length / 1024).toFixed(1)} KB`)
  console.log(`[gen-stress-dxf] v29-large-origin.dxf ${(l29.length / 1024).toFixed(1)} KB`)
  console.log(`[gen-stress-dxf] v211-huge-snap.dxf ${(m211.length / 1024).toFixed(1)} KB`)
  console.log(`[gen-stress-dxf] v212-display.dxf ${(n212.length / 1024).toFixed(1)} KB`)
  console.log(`[gen-stress-dxf] v213-display.dxf ${(n213.length / 1024).toFixed(1)} KB`)
  console.log(`[gen-stress-dxf] v103-dim-mask.dxf ${(v103dim.length / 1024).toFixed(1)} KB`)
  console.log(`[gen-stress-dxf] v103-layers.dxf ${(v103lay.length / 1024).toFixed(1)} KB`)
  // --big: 성능 실측용 대형 변형(약 27만 엔티티, 21MB급 현장 DWG 의 DXF 규모에 가깝게)
  if (process.argv.includes('--big')) {
    const c = buildStress135(10)
    fs.writeFileSync(path.join(FIX, 'stress-270k.dxf'), c)
    console.log(`[gen-stress-dxf] stress-270k.dxf ${(c.length / 1024 / 1024).toFixed(2)} MB`)
  }
}
