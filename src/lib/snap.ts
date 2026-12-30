// 딱도면 v2.8 — 정밀 측정 OSNAP(끝점 □ · 교차점 ⊗ · 중심/중간점 ○) + 보조 스냅(수직 ⊥ · 최근접 ◇) + 직교(ORTHO) 보정
//
// - 포인트 스냅: 셀 그리드(CSR)로 화면 반경(32 CSS px) 안의 후보만 훑는다 (대형 도면 성능).
// - 교차점 스냅: 선분(LINE·POLYLINE 변)·원/호를 바운딩 박스 그리드에 넣고
//   포인터 주변 후보끼리만 교차 계산한다 (선분×선분, 선분×원/호, 원/호×원/호).
// - 보조 스냅(v2.8): 끝점/교차점/중점/중심이 반경 안에 없을 때
//   첫 점이 있으면 가까운 선분·원/호로의 수직발(PERP ⊥), 없으면 최근접점(NEAR ◇)에 붙는다.
//   우선순위: 끝점 > 교차점 > 중간점/중심 > 수직 > 최근접.
// - 직교 스냅: 첫 점 기준 0°/90°/180°/270° ±5° 안이면 수평·수직 축에 고정하고,
//   그 축 위의 OSNAP(교차 좌표 포함)을 우선 포착한다.
import type { Point2, SnapGrid, SnapIndex } from '../types'

export const K_END = 0
export const K_MID = 1
export const K_CENTER = 2
export const K_INTER = 3
export const K_PERP = 4
export const K_NEAR = 5

/** v2.12 스냅 자력(민감도) 3단계 — 설정 창의 약 / 보통 / 강 (CSS px) */
export type SnapStrength = 'low' | 'normal' | 'high'
export const SNAP_STRENGTH_PX: Record<SnapStrength, number> = { low: 6, normal: 10, high: 18 }
/** 기본 스냅 자력 = 보통(10 CSS px) — v2.12: 32 → 10 (사용자 확정 "6 10 18 좋다": 밀도 높은 도면에서 32px 자력이 허공까지 끌어당김) */
export const SNAP_RADIUS_PX = SNAP_STRENGTH_PX.normal
/** v2.12: 보조 스냅(PERP·NEAR) 허용 반경 배율 — 주 스냅보다 좁게(보통 10px → 6px) */
export const AUX_SNAP_RADIUS_SCALE = 0.6
/** 스냅 자력 선택 저장 키 (localStorage: 'low' | 'normal' | 'high') */
export const SNAP_STRENGTH_STORAGE_KEY = 'ttakdomyeon.snapStrength'

/** 저장값을 스냅 자력 선택으로 (알 수 없으면 기본 'normal') */
export function parseSnapStrength(v: unknown): SnapStrength {
  return v === 'low' || v === 'normal' || v === 'high' ? v : 'normal'
}

/** 스냅 자력 선택 → 반경(CSS px) */
export function snapStrengthRadiusPx(s: SnapStrength): number {
  return SNAP_STRENGTH_PX[s] ?? SNAP_RADIUS_PX
}

/** 직교(ORTHO) 자동 고정 허용 각도(±도) */
export const ORTHO_TOLERANCE_DEG = 5
/** 직교 고정 시 축 바로 위에 있는 것으로 볼 수직 여유(CSS px) */
export const ORTHO_PERP_PX = 2

export type SnapHitKind = 'end' | 'mid' | 'center' | 'intersection' | 'perp' | 'near'

export interface SnapHit {
  x: number
  y: number
  kind: SnapHitKind
}

export interface OrthoSnapResult {
  x: number
  y: number
  kind: 'end' | 'mid' | 'center' | 'intersection' | 'perp' | 'near' | 'free'
  orthoLocked: boolean
  axis: 'h' | 'v' | null
}

// ---------------------------------------------------------------------------
// 공간 분할 그리드 (CSR)
// ---------------------------------------------------------------------------

const EMPTY_GRID: SnapGrid = { cell: 1, minX: 0, minY: 0, cols: 0, rows: 0, offsets: new Int32Array(1), items: new Int32Array(0) }

function gridDims(minX: number, minY: number, maxX: number, maxY: number, n: number, targetPerCell: number) {
  const spanX = Math.max(0, maxX - minX)
  const spanY = Math.max(0, maxY - minY)
  const side = Math.max(1, Math.round(Math.sqrt(Math.max(1, n) / targetPerCell)))
  let cell = Math.max(spanX, spanY) / side
  if (!(cell > 0) || !Number.isFinite(cell)) cell = 1
  for (let iter = 0; iter < 12; iter++) {
    const cols = Math.floor(spanX / cell) + 1
    const rows = Math.floor(spanY / cell) + 1
    if (cols * rows <= 4_000_000) return { cell, cols, rows }
    cell *= 2
  }
  return { cell, cols: 1, rows: 1 }
}

function cellOf(v: number, min: number, cell: number, count: number): number {
  let c = Math.floor((v - min) / cell)
  if (c < 0) c = 0
  else if (c >= count) c = count - 1
  return c
}

/** 포인트(xs, ys)를 셀 그리드(CSR)로 묶는다 */
export function buildPointGrid(xs: Float64Array, ys: Float64Array): SnapGrid {
  const n = xs.length
  if (n === 0) return EMPTY_GRID
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (let i = 0; i < n; i++) {
    const x = xs[i]
    const y = ys[i]
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  const { cell, cols, rows } = gridDims(minX, minY, maxX, maxY, n, 4)
  const cells = cols * rows
  const counts = new Int32Array(cells)
  const cellIdx = (i: number) => cellOf(ys[i], minY, cell, rows) * cols + cellOf(xs[i], minX, cell, cols)
  for (let i = 0; i < n; i++) counts[cellIdx(i)]++
  const offsets = new Int32Array(cells + 1)
  for (let c = 0; c < cells; c++) offsets[c + 1] = offsets[c] + counts[c]
  const cursor = offsets.slice(0, cells)
  const items = new Int32Array(n)
  for (let i = 0; i < n; i++) items[cursor[cellIdx(i)]++] = i
  return { cell, minX, minY, cols, rows, offsets, items }
}

/**
 * 바운딩 박스 목록(boxes = [minX, minY, maxX, maxY] × n)을 셀 그리드로 묶는다.
 * 셀을 maxCellsPerItem 보다 많이 덮는(아주 긴) 항목은 big 목록으로 빼서 매 쿼리에서 함께 본다.
 */
export function buildBoxGrid(boxes: Float64Array, maxCellsPerItem = 48): { grid: SnapGrid; big: Int32Array } {
  const n = Math.floor(boxes.length / 4)
  if (n === 0) return { grid: EMPTY_GRID, big: new Int32Array(0) }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (let i = 0; i < n; i++) {
    if (boxes[i * 4] < minX) minX = boxes[i * 4]
    if (boxes[i * 4 + 1] < minY) minY = boxes[i * 4 + 1]
    if (boxes[i * 4 + 2] > maxX) maxX = boxes[i * 4 + 2]
    if (boxes[i * 4 + 3] > maxY) maxY = boxes[i * 4 + 3]
  }
  const { cell, cols, rows } = gridDims(minX, minY, maxX, maxY, n, 4)
  const cells = cols * rows
  const counts = new Int32Array(cells)
  const big: number[] = []
  const ranges = new Int32Array(n * 4) // cx0, cy0, cx1, cy1  (big 은 -1)
  for (let i = 0; i < n; i++) {
    const cx0 = cellOf(boxes[i * 4], minX, cell, cols)
    const cy0 = cellOf(boxes[i * 4 + 1], minY, cell, rows)
    const cx1 = cellOf(boxes[i * 4 + 2], minX, cell, cols)
    const cy1 = cellOf(boxes[i * 4 + 3], minY, cell, rows)
    const span = (cx1 - cx0 + 1) * (cy1 - cy0 + 1)
    if (span > maxCellsPerItem) {
      ranges[i * 4] = -1
      big.push(i)
      continue
    }
    ranges[i * 4] = cx0
    ranges[i * 4 + 1] = cy0
    ranges[i * 4 + 2] = cx1
    ranges[i * 4 + 3] = cy1
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) counts[cy * cols + cx]++
  }
  const offsets = new Int32Array(cells + 1)
  for (let c = 0; c < cells; c++) offsets[c + 1] = offsets[c] + counts[c]
  const cursor = offsets.slice(0, cells)
  const items = new Int32Array(offsets[cells])
  for (let i = 0; i < n; i++) {
    const cx0 = ranges[i * 4]
    if (cx0 < 0) continue
    const cy0 = ranges[i * 4 + 1]
    const cx1 = ranges[i * 4 + 2]
    const cy1 = ranges[i * 4 + 3]
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) items[cursor[cy * cols + cx]++] = i
  }
  return { grid: { cell, minX, minY, cols, rows, offsets, items }, big: Int32Array.from(big) }
}

// ---------------------------------------------------------------------------
// 레이어 가시성 (DXF OFF/동결 레이어 · 앱에서 끈 레이어)
// ---------------------------------------------------------------------------

function layerExcluded(index: SnapIndex, layerId: number, hidden: Set<string>): boolean {
  if (index.layerOff && index.layerOff[layerId]) return true
  if (hidden.size > 0 && hidden.has(index.layerNames[layerId])) return true
  return false
}

function rankOf(kind: number): number {
  // 끝점 > 교차점 > 중간점 > 중심 > 수직 > 최근접 (거리가 같을 때만)
  return kind === K_END ? 0 : kind === K_INTER ? 1 : kind === K_MID ? 2 : kind === K_CENTER ? 3 : kind === K_PERP ? 4 : 5
}

function kindOf(k: number): SnapHitKind {
  return k === K_END ? 'end' : k === K_MID ? 'mid' : k === K_INTER ? 'intersection' : k === K_CENTER ? 'center' : k === K_PERP ? 'perp' : 'near'
}

// ---------------------------------------------------------------------------
// 기하: 교차점 계산
// ---------------------------------------------------------------------------

const TWO_PI = Math.PI * 2

function angleOnArc(ang: number, a0: number, a1: number): boolean {
  const span = a1 - a0
  if (span >= TWO_PI - 1e-9) return true
  let rel = (ang - a0) % TWO_PI
  if (rel < 0) rel += TWO_PI
  return rel <= span + 1e-9
}

/** 선분 AB × 선분 CD (평행·겹침은 무시) */
function segSeg(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): [number, number] | null {
  const rx = bx - ax
  const ry = by - ay
  const sx = dx - cx
  const sy = dy - cy
  const den = rx * sy - ry * sx
  if (Math.abs(den) < 1e-12) return null
  const qpx = cx - ax
  const qpy = cy - ay
  const t = (qpx * sy - qpy * sx) / den
  const u = (qpx * ry - qpy * rx) / den
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null
  return [ax + t * rx, ay + t * ry]
}

/** 선분 × 원/호 → 최대 2점 */
function segArc(x1: number, y1: number, x2: number, y2: number, cx: number, cy: number, r: number, a0: number, a1: number, out: number[]): void {
  const dx = x2 - x1
  const dy = y2 - y1
  const fx = x1 - cx
  const fy = y1 - cy
  const A = dx * dx + dy * dy
  if (A < 1e-18) return
  const B = 2 * (fx * dx + fy * dy)
  const C = fx * fx + fy * fy - r * r
  let disc = B * B - 4 * A * C
  if (disc < -1e-7) return
  if (disc < 0) disc = 0
  const sq = Math.sqrt(disc)
  for (const sign of sq === 0 ? [-1] : [-1, 1]) {
    const t = (-B + sign * sq) / (2 * A)
    if (t < -1e-9 || t > 1 + 1e-9) continue
    const px = x1 + t * dx
    const py = y1 + t * dy
    if (angleOnArc(Math.atan2(py - cy, px - cx), a0, a1)) out.push(px, py)
  }
}

/** 원/호 × 원/호 → 최대 2점 */
function arcArc(
  c1x: number,
  c1y: number,
  r1: number,
  a10: number,
  a11: number,
  c2x: number,
  c2y: number,
  r2: number,
  a20: number,
  a21: number,
  out: number[]
): void {
  const dx = c2x - c1x
  const dy = c2y - c1y
  const d = Math.hypot(dx, dy)
  if (d < 1e-12) return
  if (d > r1 + r2 + 1e-9 || d < Math.abs(r1 - r2) - 1e-9) return
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d)
  let h2 = r1 * r1 - a * a
  if (h2 < 0) h2 = 0
  const h = Math.sqrt(h2)
  const ux = dx / d
  const uy = dy / d
  const xm = c1x + a * ux
  const ym = c1y + a * uy
  for (const sign of h === 0 ? [1] : [1, -1]) {
    const px = xm + sign * -uy * h
    const py = ym + sign * ux * h
    if (angleOnArc(Math.atan2(py - c1y, px - c1x), a10, a11) && angleOnArc(Math.atan2(py - c2y, px - c2x), a20, a21)) {
      out.push(px, py)
    }
  }
}

// 후보 중복 제거용 스탬프 (인덱스별)
const stampStore = new WeakMap<SnapIndex, { seg: Int32Array; arc: Int32Array; gen: number }>()

function stampsFor(index: SnapIndex) {
  let s = stampStore.get(index)
  if (!s || s.seg.length < index.segLayer.length || s.arc.length < index.arcLayer.length) {
    s = { seg: new Int32Array(index.segLayer.length), arc: new Int32Array(index.arcLayer.length), gen: 0 }
    stampStore.set(index, s)
  }
  s.gen = (s.gen + 1) % 2147483647 || 1
  return s
}

/** 포인터 주변(±tol)의 선분·원/호 후보를 모은다 */
function gatherNear(index: SnapIndex, hidden: Set<string>, x: number, y: number, tol: number) {
  const st = stampsFor(index)
  const gen = st.gen
  const segs: number[] = []
  const arcs: number[] = []
  // 선분
  const sg = index.segGrid
  if (sg.cols > 0 && index.segLayer.length > 0) {
    const cx0 = cellOf(x - tol, sg.minX, sg.cell, sg.cols)
    const cx1 = cellOf(x + tol, sg.minX, sg.cell, sg.cols)
    const cy0 = cellOf(y - tol, sg.minY, sg.cell, sg.rows)
    const cy1 = cellOf(y + tol, sg.minY, sg.cell, sg.rows)
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const cell = cy * sg.cols + cx
        for (let k = sg.offsets[cell]; k < sg.offsets[cell + 1]; k++) {
          const i = sg.items[k]
          if (st.seg[i] === gen) continue
          st.seg[i] = gen
          if (layerExcluded(index, index.segLayer[i], hidden)) continue
          segs.push(i)
        }
      }
    }
  }
  for (let k = 0; k < index.segBig.length; k++) {
    const i = index.segBig[k]
    if (st.seg[i] === gen) continue
    st.seg[i] = gen
    if (layerExcluded(index, index.segLayer[i], hidden)) continue
    segs.push(i)
  }
  // 원/호
  const ag = index.arcGrid
  if (ag.cols > 0 && index.arcLayer.length > 0) {
    const cx0 = cellOf(x - tol, ag.minX, ag.cell, ag.cols)
    const cx1 = cellOf(x + tol, ag.minX, ag.cell, ag.cols)
    const cy0 = cellOf(y - tol, ag.minY, ag.cell, ag.rows)
    const cy1 = cellOf(y + tol, ag.minY, ag.cell, ag.rows)
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const cell = cy * ag.cols + cx
        for (let k = ag.offsets[cell]; k < ag.offsets[cell + 1]; k++) {
          const i = ag.items[k]
          if (st.arc[i] === gen) continue
          st.arc[i] = gen
          if (layerExcluded(index, index.arcLayer[i], hidden)) continue
          arcs.push(i)
        }
      }
    }
  }
  for (let k = 0; k < index.arcBig.length; k++) {
    const i = index.arcBig[k]
    if (st.arc[i] === gen) continue
    st.arc[i] = gen
    if (layerExcluded(index, index.arcLayer[i], hidden)) continue
    arcs.push(i)
  }
  return { segs, arcs }
}

const MAX_INTER_CANDIDATES = 96

/** 점 → 축 정렬 박스 최소 거리 제곱 (후보 우선순위 정렬용) */
function boxDist2(px: number, py: number, minX: number, minY: number, maxX: number, maxY: number): number {
  const dx = px < minX ? minX - px : px > maxX ? px - maxX : 0
  const dy = py < minY ? minY - py : py > maxY ? py - maxY : 0
  return dx * dx + dy * dy
}

/**
 * v2.11: 후보가 상한을 넘으면 "가까운 것부터" 남긴다.
 * (이전에는 gatherNear 순서의 앞 96개를 그냥 잘라서, 줌아웃 시 엉뚱하게 먼 교차·최근접이
 *  잡혀 루페 십자선과 마커가 어긋났다.)
 */
function nearestSegs(snap: SnapIndex, segs: number[], x: number, y: number, cap: number): number[] {
  if (segs.length <= cap) return segs
  const scored = segs.map((i) => {
    const x1 = snap.segX1[i]
    const y1 = snap.segY1[i]
    const x2 = snap.segX2[i]
    const y2 = snap.segY2[i]
    return { i, d: boxDist2(x, y, Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)) }
  })
  scored.sort((a, b) => a.d - b.d)
  return scored.slice(0, cap).map((s) => s.i)
}

function nearestArcs(snap: SnapIndex, arcs: number[], x: number, y: number, cap: number): number[] {
  if (arcs.length <= cap) return arcs
  const scored = arcs.map((i) => {
    const cx = snap.arcCx[i]
    const cy = snap.arcCy[i]
    const r = snap.arcR[i]
    return { i, d: boxDist2(x, y, cx - r, cy - r, cx + r, cy + r) }
  })
  scored.sort((a, b) => a.d - b.d)
  return scored.slice(0, cap).map((s) => s.i)
}

/** 포인터 (x,y) 반경 tol 안의 교차점 중 가장 가까운 것 */
function nearestIntersection(index: SnapIndex, hidden: Set<string>, x: number, y: number, tol: number): SnapHit | null {
  if (index.segLayer.length === 0 && index.arcLayer.length === 0) return null
  const gathered = gatherNear(index, hidden, x, y, tol)
  const segs = nearestSegs(index, gathered.segs, x, y, MAX_INTER_CANDIDATES)
  const arcs = nearestArcs(index, gathered.arcs, x, y, MAX_INTER_CANDIDATES)
  const maxD2 = tol * tol
  let bestD2 = maxD2
  let bx = 0
  let by = 0
  let found = false
  const buf: number[] = []
  const check = (px: number, py: number) => {
    const dx = px - x
    const dy = py - y
    const d2 = dx * dx + dy * dy
    if (d2 < bestD2 - 1e-12) {
      bestD2 = d2
      bx = px
      by = py
      found = true
    }
  }
  const S = index
  // 선분 × 선분
  for (let i = 0; i < segs.length; i++) {
    const a = segs[i]
    const ax = S.segX1[a]
    const ay = S.segY1[a]
    const bx1 = S.segX2[a]
    const by1 = S.segY2[a]
    for (let j = i + 1; j < segs.length; j++) {
      const b = segs[j]
      const p = segSeg(ax, ay, bx1, by1, S.segX1[b], S.segY1[b], S.segX2[b], S.segY2[b])
      if (p) check(p[0], p[1])
    }
  }
  // 선분 × 원/호
  for (let i = 0; i < segs.length; i++) {
    const a = segs[i]
    const ax = S.segX1[a]
    const ay = S.segY1[a]
    const bx1 = S.segX2[a]
    const by1 = S.segY2[a]
    for (let j = 0; j < arcs.length; j++) {
      const c = arcs[j]
      buf.length = 0
      segArc(ax, ay, bx1, by1, S.arcCx[c], S.arcCy[c], S.arcR[c], S.arcA0[c], S.arcA1[c], buf)
      for (let k = 0; k < buf.length; k += 2) check(buf[k], buf[k + 1])
    }
  }
  // 원/호 × 원/호
  for (let i = 0; i < arcs.length; i++) {
    const a = arcs[i]
    for (let j = i + 1; j < arcs.length; j++) {
      const b = arcs[j]
      buf.length = 0
      arcArc(S.arcCx[a], S.arcCy[a], S.arcR[a], S.arcA0[a], S.arcA1[a], S.arcCx[b], S.arcCy[b], S.arcR[b], S.arcA0[b], S.arcA1[b], buf)
      for (let k = 0; k < buf.length; k += 2) check(buf[k], buf[k + 1])
    }
  }
  return found ? { x: bx, y: by, kind: 'intersection' } : null
}

// ---------------------------------------------------------------------------
// 포인트 스냅 조회
// ---------------------------------------------------------------------------

/** 도면 좌표 기준 tol 반경 안에서 가장 가까운 스냅 포인트(끝점·교차점·중간점·중심)를 찾는다. 숨긴 레이어 제외 */
export function findNearestSnap(snap: SnapIndex | null, hiddenLayers: Set<string>, x: number, y: number, tol: number): SnapHit | null {
  if (!snap || snap.xs.length === 0 || tol <= 0) return null
  let bestD2 = tol * tol
  let bestRank = 9
  let bestIdx = -1
  const g = snap.grid
  const consider = (i: number) => {
    const dx = snap.xs[i] - x
    const dy = snap.ys[i] - y
    const d2 = dx * dx + dy * dy
    if (d2 > bestD2 + 1e-9) return
    const rank = rankOf(snap.kinds[i])
    if (d2 < bestD2 - 1e-9 || (Math.abs(d2 - bestD2) <= 1e-9 && rank < bestRank)) {
      bestD2 = d2
      bestRank = rank
      bestIdx = i
    }
  }
  if (g && g.cols > 0) {
    const cx0 = cellOf(x - tol, g.minX, g.cell, g.cols)
    const cx1 = cellOf(x + tol, g.minX, g.cell, g.cols)
    const cy0 = cellOf(y - tol, g.minY, g.cell, g.rows)
    const cy1 = cellOf(y + tol, g.minY, g.cell, g.rows)
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const cell = cy * g.cols + cx
        for (let k = g.offsets[cell]; k < g.offsets[cell + 1]; k++) {
          const i = g.items[k]
          if (layerExcluded(snap, snap.layerIds[i], hiddenLayers)) continue
          consider(i)
        }
      }
    }
  } else {
    // 그리드가 없는 옛 인덱스 폴백
    for (let i = 0; i < snap.xs.length; i++) {
      const dx = snap.xs[i] - x
      if (dx > tol || dx < -tol) continue
      const dy = snap.ys[i] - y
      if (dy > tol || dy < -tol) continue
      if (layerExcluded(snap, snap.layerIds[i], hiddenLayers)) continue
      consider(i)
    }
  }
  let hit: SnapHit | null = bestIdx >= 0 ? { x: snap.xs[bestIdx], y: snap.ys[bestIdx], kind: kindOf(snap.kinds[bestIdx]) } : null
  // 교차점(⊗) — 포인트 후보와 거리로 겨룬다 (같으면 끝점 우선)
  if (snap.segLayer.length > 0 || snap.arcLayer.length > 0) {
    const inter = nearestIntersection(snap, hiddenLayers, x, y, tol)
    if (inter) {
      const d2i = (inter.x - x) * (inter.x - x) + (inter.y - y) * (inter.y - y)
      if (!hit || d2i < bestD2 - 1e-9 || (Math.abs(d2i - bestD2) <= 1e-9 && rankOf(K_INTER) < bestRank)) {
        hit = inter
        bestD2 = d2i
      }
    }
  }
  return hit
}

// ---------------------------------------------------------------------------
// v2.8 보조 스냅: 수직발(PERP ⊥) · 최근접점(NEAR ◇)
// ---------------------------------------------------------------------------

/**
 * 끝점/교차점/중점/중심이 반경 안에 없을 때의 보조 스냅. 숨긴 레이어 제외.
 * 1) p1 이 있으면: 가까운 선분·원/호 위로 p1 에서 내린 수직발(PERP)이 포인터 반경 안일 때 그 발
 * 2) 없으면(또는 p1 이 null 이면): 포인터에서 가장 가까운 선분/원/호 위 점(NEAR)
 */
export function findAuxSnap(
  snap: SnapIndex | null,
  hiddenLayers: Set<string>,
  x: number,
  y: number,
  tol: number,
  p1: Point2 | null = null
): SnapHit | null {
  if (!snap || tol <= 0) return null
  if (snap.segLayer.length === 0 && snap.arcLayer.length === 0) return null
  const gathered = gatherNear(snap, hiddenLayers, x, y, tol)
  // v2.11: 보조 스냅(NEAR·PERP)은 전수 선형 계산이라 후보를 자를 필요가 없다.
  // 예전에는 앞 96개만 남겨, 줌아웃 시 반경 안의 더 가까운 선을 놓치고 먼 곳에 마커가 튀었다.
  const segs = gathered.segs
  const arcs = gathered.arcs
  if (segs.length === 0 && arcs.length === 0) return null
  const maxD2 = tol * tol
  const S = snap

  if (p1) {
    let bestD2 = maxD2 + 1e-9
    let bx = 0
    let by = 0
    let found = false
    const consider = (px: number, py: number) => {
      const dx = px - x
      const dy = py - y
      const d2 = dx * dx + dy * dy
      if (d2 < bestD2 - 1e-12) {
        bestD2 = d2
        bx = px
        by = py
        found = true
      }
    }
    // 선분 위 수직발: p1 에서 선분의 직선으로 내린 발이 선분 구간 안이고 포인터 반경 안
    for (let i = 0; i < segs.length; i++) {
      const a = segs[i]
      const ax = S.segX1[a]
      const ay = S.segY1[a]
      const vx = S.segX2[a] - ax
      const vy = S.segY2[a] - ay
      const L2 = vx * vx + vy * vy
      if (L2 < 1e-18) continue
      const t = ((p1.x - ax) * vx + (p1.y - ay) * vy) / L2
      if (t < -1e-9 || t > 1 + 1e-9) continue
      const tt = Math.max(0, Math.min(1, t))
      consider(ax + tt * vx, ay + tt * vy)
    }
    // 원/호 위 수직발: 중심↔p1 직선이 원과 만나는 두 점 중 호 구간 안이고 포인터 반경 안인 것
    for (let i = 0; i < arcs.length; i++) {
      const a = arcs[i]
      const cx = S.arcCx[a]
      const cy = S.arcCy[a]
      const r = S.arcR[a]
      const dx = p1.x - cx
      const dy = p1.y - cy
      const d = Math.hypot(dx, dy)
      if (d < 1e-12) continue
      const ux = dx / d
      const uy = dy / d
      for (const sgn of [1, -1]) {
        const px = cx + sgn * r * ux
        const py = cy + sgn * r * uy
        if (angleOnArc(Math.atan2(py - cy, px - cx), S.arcA0[a], S.arcA1[a])) consider(px, py)
      }
    }
    if (found) return { x: bx, y: by, kind: 'perp' }
  }

  // 최근접점(NEAR): 포인터에서 선분/호 위로 가장 가까운 점
  let bestD2 = maxD2 + 1e-9
  let bx = 0
  let by = 0
  let found = false
  const considerNear = (px: number, py: number) => {
    const dx = px - x
    const dy = py - y
    const d2 = dx * dx + dy * dy
    if (d2 < bestD2 - 1e-12) {
      bestD2 = d2
      bx = px
      by = py
      found = true
    }
  }
  for (let i = 0; i < segs.length; i++) {
    const a = segs[i]
    const ax = S.segX1[a]
    const ay = S.segY1[a]
    const vx = S.segX2[a] - ax
    const vy = S.segY2[a] - ay
    const L2 = vx * vx + vy * vy
    if (L2 < 1e-18) continue
    let t = ((x - ax) * vx + (y - ay) * vy) / L2
    if (t < 0) t = 0
    else if (t > 1) t = 1
    considerNear(ax + t * vx, ay + t * vy)
  }
  for (let i = 0; i < arcs.length; i++) {
    const a = arcs[i]
    const cx = S.arcCx[a]
    const cy = S.arcCy[a]
    const r = S.arcR[a]
    const ang = Math.atan2(y - cy, x - cx)
    if (angleOnArc(ang, S.arcA0[a], S.arcA1[a])) {
      considerNear(cx + r * Math.cos(ang), cy + r * Math.sin(ang))
    } else {
      // 호 밖이면 호의 두 끝점 중 가까운 쪽이 호 위 최근접점
      const e0 = S.arcA0[a]
      const e1 = S.arcA1[a]
      considerNear(cx + r * Math.cos(e0), cy + r * Math.sin(e0))
      considerNear(cx + r * Math.cos(e1), cy + r * Math.sin(e1))
    }
  }
  return found ? { x: bx, y: by, kind: 'near' } : null
}

/** 직교 고정 축(p1 을 지나는 수평/수직 무한선) 위에서 (projX, projY) 에 가장 가까운 OSNAP (교차 좌표 포함) */
export function findAxisSnap(
  snap: SnapIndex | null,
  hidden: Set<string>,
  p1: Point2,
  axis: 'h' | 'v',
  projX: number,
  projY: number,
  tol: number,
  radiusPx: number = SNAP_RADIUS_PX
): SnapHit | null {
  if (!snap) return null
  let bestD = tol + 1e-9
  let bestRank = 9
  let best: SnapHit | null = null
  const consider = (hx: number, hy: number, kind: SnapHitKind, rank: number) => {
    const along = axis === 'h' ? Math.abs(hx - projX) : Math.abs(hy - projY)
    if (along > tol + 1e-9) return
    if (along < bestD - 1e-9 || (Math.abs(along - bestD) <= 1e-9 && rank < bestRank)) {
      bestD = along
      bestRank = rank
      best = { x: hx, y: hy, kind }
    }
  }
  const axisVal = axis === 'h' ? p1.y : p1.x
  const perpTol = Math.max(tol * (ORTHO_PERP_PX / Math.max(1e-9, radiusPx)), 1e-9)
  const lo = (axis === 'h' ? projX : projY) - tol
  const hi = (axis === 'h' ? projX : projY) + tol
  const box = axis === 'h' ? [lo, axisVal - perpTol, hi, axisVal + perpTol] : [axisVal - perpTol, lo, axisVal + perpTol, hi]

  // (1) 축 위에 놓인 포인트 스냅(끝점·중간점·중심)
  const g = snap.grid
  if (g && g.cols > 0) {
    const cx0 = cellOf(box[0], g.minX, g.cell, g.cols)
    const cx1 = cellOf(box[2], g.minX, g.cell, g.cols)
    const cy0 = cellOf(box[1], g.minY, g.cell, g.rows)
    const cy1 = cellOf(box[3], g.minY, g.cell, g.rows)
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const cell = cy * g.cols + cx
        for (let k = g.offsets[cell]; k < g.offsets[cell + 1]; k++) {
          const i = g.items[k]
          if (layerExcluded(snap, snap.layerIds[i], hidden)) continue
          const px = snap.xs[i]
          const py = snap.ys[i]
          const perp = axis === 'h' ? Math.abs(py - axisVal) : Math.abs(px - axisVal)
          if (perp > perpTol + 1e-9) continue
          const kk = snap.kinds[i]
          // 축 위의 포인트: 중간점·끝점·중심 모두
          consider(axis === 'h' ? px : axisVal, axis === 'h' ? axisVal : py, kindOf(kk), kk === K_END ? 1 : kk === K_MID ? 2 : 3)
        }
      }
    }
  }
  // (2) 축과 선분의 교차 좌표 (⊗)
  const sg = snap.segGrid
  if (sg.cols > 0 && snap.segLayer.length > 0) {
    const cx0 = cellOf(box[0], sg.minX, sg.cell, sg.cols)
    const cx1 = cellOf(box[2], sg.minX, sg.cell, sg.cols)
    const cy0 = cellOf(box[1], sg.minY, sg.cell, sg.rows)
    const cy1 = cellOf(box[3], sg.minY, sg.cell, sg.rows)
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const cell = cy * sg.cols + cx
        for (let k = sg.offsets[cell]; k < sg.offsets[cell + 1]; k++) {
          const i = sg.items[k]
          if (layerExcluded(snap, snap.segLayer[i], hidden)) continue
          const x1 = snap.segX1[i]
          const y1 = snap.segY1[i]
          const x2 = snap.segX2[i]
          const y2 = snap.segY2[i]
          if (axis === 'h') {
            const f1 = y1 - axisVal
            const f2 = y2 - axisVal
            if (f1 === 0 && f2 === 0) continue // 축과 겹치는(평행) 선분
            if (f1 * f2 > 0) continue
            const t = f1 / (f1 - f2)
            if (t < -1e-9 || t > 1 + 1e-9) continue
            consider(x1 + t * (x2 - x1), axisVal, 'intersection', 0)
          } else {
            const f1 = x1 - axisVal
            const f2 = x2 - axisVal
            if (f1 === 0 && f2 === 0) continue
            if (f1 * f2 > 0) continue
            const t = f1 / (f1 - f2)
            if (t < -1e-9 || t > 1 + 1e-9) continue
            consider(axisVal, y1 + t * (y2 - y1), 'intersection', 0)
          }
        }
      }
    }
  }
  for (let k = 0; k < snap.segBig.length; k++) {
    const i = snap.segBig[k]
    if (layerExcluded(snap, snap.segLayer[i], hidden)) continue
    const x1 = snap.segX1[i]
    const y1 = snap.segY1[i]
    const x2 = snap.segX2[i]
    const y2 = snap.segY2[i]
    if (axis === 'h') {
      const f1 = y1 - axisVal
      const f2 = y2 - axisVal
      if (f1 === 0 && f2 === 0) continue
      if (f1 * f2 > 0) continue
      const t = f1 / (f1 - f2)
      if (t < -1e-9 || t > 1 + 1e-9) continue
      consider(x1 + t * (x2 - x1), axisVal, 'intersection', 0)
    } else {
      const f1 = x1 - axisVal
      const f2 = x2 - axisVal
      if (f1 === 0 && f2 === 0) continue
      if (f1 * f2 > 0) continue
      const t = f1 / (f1 - f2)
      if (t < -1e-9 || t > 1 + 1e-9) continue
      consider(axisVal, y1 + t * (y2 - y1), 'intersection', 0)
    }
  }
  // (3) 축과 원/호의 교차 좌표 (⊗)
  const ag = snap.arcGrid
  if (ag.cols > 0 && snap.arcLayer.length > 0) {
    const cx0 = cellOf(box[0], ag.minX, ag.cell, ag.cols)
    const cx1 = cellOf(box[2], ag.minX, ag.cell, ag.cols)
    const cy0 = cellOf(box[1], ag.minY, ag.cell, ag.rows)
    const cy1 = cellOf(box[3], ag.minY, ag.cell, ag.rows)
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const cell = cy * ag.cols + cx
        for (let k = ag.offsets[cell]; k < ag.offsets[cell + 1]; k++) {
          const i = ag.items[k]
          if (layerExcluded(snap, snap.arcLayer[i], hidden)) continue
          checkAxisArc(snap, i, axis, axisVal, consider)
        }
      }
    }
  }
  for (let k = 0; k < snap.arcBig.length; k++) {
    const i = snap.arcBig[k]
    if (layerExcluded(snap, snap.arcLayer[i], hidden)) continue
    checkAxisArc(snap, i, axis, axisVal, consider)
  }
  return best
}

function checkAxisArc(
  snap: SnapIndex,
  i: number,
  axis: 'h' | 'v',
  axisVal: number,
  consider: (x: number, y: number, kind: SnapHitKind, rank: number) => void
): void {
  const cx = snap.arcCx[i]
  const cy = snap.arcCy[i]
  const r = snap.arcR[i]
  if (axis === 'h') {
    const dy = axisVal - cy
    const h2 = r * r - dy * dy
    if (h2 < 0) return
    const s = Math.sqrt(h2)
    for (const x of s === 0 ? [cx] : [cx - s, cx + s]) {
      if (angleOnArc(Math.atan2(axisVal - cy, x - cx), snap.arcA0[i], snap.arcA1[i])) consider(x, axisVal, 'intersection', 0)
    }
  } else {
    const dx = axisVal - cx
    const h2 = r * r - dx * dx
    if (h2 < 0) return
    const s = Math.sqrt(h2)
    for (const y of s === 0 ? [cy] : [cy - s, cy + s]) {
      if (angleOnArc(Math.atan2(y - cy, axisVal - cx), snap.arcA0[i], snap.arcA1[i])) consider(axisVal, y, 'intersection', 0)
    }
  }
}

/**
 * 측정 후보점 확정: OSNAP → (첫 점이 있고 직교 ON 이면) ORTHO 자동 고정.
 * - 직교 허용각(±5°) 안이면 수평/수직 축에 고정
 * - 고정된 축 위에 OSNAP(교차 좌표 포함)이 반경 안에 있으면 그 좌표를 우선 포착
 */
export function resolveMeasurePoint(
  snap: SnapIndex | null,
  hidden: Set<string>,
  p1: Point2 | null,
  x: number,
  y: number,
  tol: number,
  orthoOn: boolean,
  radiusPx: number = SNAP_RADIUS_PX
): OrthoSnapResult {
  const hit = snap ? findNearestSnap(snap, hidden, x, y, tol) : null
  // v2.8: 끝점/교차점/중점/중심이 없으면 수직발(PERP) → 최근접점(NEAR) 보조 스냅
  // v2.12: 보조 스냅(PERP/NEAR)은 주 스냅보다 좁은 반경(tol * 0.6) — 빈 공간 근처 선에 억지로 끌리지 않고
  //        주 스냅 반경 밖(16px+ 허공 등)은 자연스럽게 자유점(free)으로 찍힌다
  const aux = !hit && snap ? findAuxSnap(snap, hidden, x, y, tol * AUX_SNAP_RADIUS_SCALE, p1) : null
  const eff = hit ?? aux
  const base: OrthoSnapResult = eff ? { x: eff.x, y: eff.y, kind: eff.kind, orthoLocked: false, axis: null } : { x, y, kind: 'free', orthoLocked: false, axis: null }
  if (!p1 || !orthoOn) return base
  const dx = x - p1.x
  const dy = y - p1.y
  if (Math.abs(dx) < 1e-12 && Math.abs(dy) < 1e-12) return base
  let ang = (Math.atan2(dy, dx) * 180) / Math.PI
  ang = ((ang % 360) + 360) % 360
  let bestAxis: 'h' | 'v' = 'h'
  let bestDiff = Infinity
  for (const target of [0, 90, 180, 270]) {
    let diff = Math.abs(ang - target)
    if (diff > 180) diff = 360 - diff
    if (diff < bestDiff) {
      bestDiff = diff
      bestAxis = target % 180 === 0 ? 'h' : 'v'
    }
  }
  if (bestDiff > ORTHO_TOLERANCE_DEG + 1e-9) return base
  const projX = bestAxis === 'h' ? x : p1.x
  const projY = bestAxis === 'h' ? p1.y : y
  const axisHit = snap ? findAxisSnap(snap, hidden, p1, bestAxis, projX, projY, tol, radiusPx) : null
  if (axisHit) return { x: axisHit.x, y: axisHit.y, kind: axisHit.kind, orthoLocked: true, axis: bestAxis }
  return { x: projX, y: projY, kind: 'free', orthoLocked: true, axis: bestAxis }
}

// ---------------------------------------------------------------------------
// 실시간 측정값 (길이 · 각도 · ΔX · ΔY)
// ---------------------------------------------------------------------------

export interface MeasureMetrics {
  /** 도면 단위 길이 */
  length: number
  /** 도면 +X 축 기준 반시계 각도(0~360°) */
  angle: number
  dx: number
  dy: number
}

export function measureMetrics(a: Point2, b: Point2): MeasureMetrics {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length = Math.hypot(dx, dy)
  let angle = (Math.atan2(dy, dx) * 180) / Math.PI
  if (angle < 0) angle += 360
  if (angle >= 360) angle -= 360
  return { length, angle, dx, dy }
}

export function formatAngle(deg: number): string {
  return `${deg.toFixed(1)}°`
}
