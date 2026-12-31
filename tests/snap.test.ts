// 딱도면 v1.0.2 — 원터치 측정(선분·호·원 선택) · 2점 스냅 필터(끝점만 · 같은 레이어) 유닛 테스트
// 실행: npm test  (Node 22.6+ / 26 의 기본 TypeScript 실행 사용 · 의존성 0)
// 모든 기하는 합성(가짜) 좌표만 사용한다 — 실제 도면·현장 데이터 없음.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildBoxGrid,
  buildPointGrid,
  entityPickToMeasurement,
  findAuxSnap,
  findNearestSegment,
  findNearestSnap,
  K_CENTER,
  K_END,
  K_INTER,
  K_MID,
  measureMetrics,
  resolveMeasurePoint,
} from '../src/lib/snap.ts'
import type { SnapIndex } from '../src/types.ts'

interface PointSpec {
  x: number
  y: number
  kind: number
  layer: string
}
interface SegSpec {
  x1: number
  y1: number
  x2: number
  y2: number
  layer: string
}
interface ArcSpec {
  cx: number
  cy: number
  r: number
  a0: number
  a1: number
  layer: string
}

/** 합성 기하로 SnapIndex 를 만든다 (dxfScan.ts 의 buildSnapIndexFromDxf 와 같은 배열 구조) */
function makeSnap(opts: { points?: PointSpec[]; segs?: SegSpec[]; arcs?: ArcSpec[]; offLayers?: string[] }): SnapIndex {
  const layerNames: string[] = []
  const layerMap = new Map<string, number>()
  const layerIdOf = (name: string) => {
    let i = layerMap.get(name)
    if (i === undefined) {
      i = layerNames.length
      layerNames.push(name)
      layerMap.set(name, i)
    }
    return i
  }
  const points = opts.points ?? []
  const segs = opts.segs ?? []
  const arcs = opts.arcs ?? []
  // 레이어 id 가 안정적으로 먼저 등록되도록 점 → 선분 → 호 순으로 모은다
  for (const p of points) layerIdOf(p.layer)
  for (const s of segs) layerIdOf(s.layer)
  for (const a of arcs) layerIdOf(a.layer)

  const n = points.length
  const xs = new Float64Array(n)
  const ys = new Float64Array(n)
  const kinds = new Uint8Array(n)
  const layerIds = new Int32Array(n)
  points.forEach((p, i) => {
    xs[i] = p.x
    ys[i] = p.y
    kinds[i] = p.kind
    layerIds[i] = layerMap.get(p.layer)!
  })

  const ns = segs.length
  const segX1 = new Float64Array(ns)
  const segY1 = new Float64Array(ns)
  const segX2 = new Float64Array(ns)
  const segY2 = new Float64Array(ns)
  const segLayer = new Int32Array(ns)
  const segBoxes = new Float64Array(ns * 4)
  segs.forEach((s, i) => {
    segX1[i] = s.x1
    segY1[i] = s.y1
    segX2[i] = s.x2
    segY2[i] = s.y2
    segLayer[i] = layerMap.get(s.layer)!
    segBoxes[i * 4] = Math.min(s.x1, s.x2)
    segBoxes[i * 4 + 1] = Math.min(s.y1, s.y2)
    segBoxes[i * 4 + 2] = Math.max(s.x1, s.x2)
    segBoxes[i * 4 + 3] = Math.max(s.y1, s.y2)
  })
  const segGridPack = buildBoxGrid(segBoxes)

  const na = arcs.length
  const arcCx = new Float64Array(na)
  const arcCy = new Float64Array(na)
  const arcR = new Float64Array(na)
  const arcA0 = new Float64Array(na)
  const arcA1 = new Float64Array(na)
  const arcLayer = new Int32Array(na)
  const arcBoxes = new Float64Array(na * 4)
  arcs.forEach((a, i) => {
    arcCx[i] = a.cx
    arcCy[i] = a.cy
    arcR[i] = a.r
    arcA0[i] = a.a0
    arcA1[i] = a.a1
    arcLayer[i] = layerMap.get(a.layer)!
    arcBoxes[i * 4] = a.cx - a.r
    arcBoxes[i * 4 + 1] = a.cy - a.r
    arcBoxes[i * 4 + 2] = a.cx + a.r
    arcBoxes[i * 4 + 3] = a.cy + a.r
  })
  const arcGridPack = buildBoxGrid(arcBoxes)

  const off = new Set(opts.offLayers ?? [])
  const layerOff = new Uint8Array(layerNames.length)
  layerNames.forEach((name, i) => {
    layerOff[i] = off.has(name) ? 1 : 0
  })

  return {
    xs,
    ys,
    kinds,
    layerIds,
    layerNames,
    layerOff,
    region: null,
    truncated: false,
    stats: {
      topLevelEntities: 0,
      blockEntities: 0,
      blockInstances: 0,
      blockDefs: 0,
      matchedInserts: 0,
      unmatchedInserts: 0,
      truncated: false,
      truncationReasons: [],
      limits: { maxTopEntities: 0, maxBlockEntities: 0, maxBlockInstances: 0, maxBlockEntitiesPerInstance: 0 },
      buildMs: 0,
    },
    grid: buildPointGrid(xs, ys),
    segX1,
    segY1,
    segX2,
    segY2,
    segLayer,
    segGrid: segGridPack.grid,
    segBig: segGridPack.big,
    arcCx,
    arcCy,
    arcR,
    arcA0,
    arcA1,
    arcLayer,
    arcGrid: arcGridPack.grid,
    arcBig: arcGridPack.big,
  }
}

const NONE = new Set<string>()
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps

// ---------------------------------------------------------------------------
// 1) 원터치 측정 — findNearestSegment
// ---------------------------------------------------------------------------

test('원터치: 두 평행선 중 탭 지점에 가장 가까운 선분 하나를 고른다', () => {
  const snap = makeSnap({
    segs: [
      { x1: 0, y1: 0, x2: 1000, y2: 0, layer: 'PIPE' },
      { x1: 0, y1: 200, x2: 1000, y2: 200, layer: 'PIPE' },
    ],
  })
  const pick = findNearestSegment(snap, NONE, 500, 10, 30)
  assert.ok(pick)
  assert.equal(pick.kind, 'segment')
  assert.equal(pick.layerName, 'PIPE')
  assert.ok(near(pick.length, 1000))
  assert.ok(near(pick.angle, 0))
  assert.ok(near(pick.dx, 1000))
  assert.ok(near(pick.dy, 0))
  assert.ok(near(pick.dist, 10))
  assert.deepEqual(pick.p1, { x: 0, y: 0 })
  assert.deepEqual(pick.p2, { x: 1000, y: 0 })
})

test('원터치: 대각선 선분의 길이·각도(0~360°)·ΔX·ΔY 가 실제 끝점과 일치한다', () => {
  const snap = makeSnap({ segs: [{ x1: 0, y1: 0, x2: 300, y2: -400, layer: 'BRACE' }] })
  const pick = findNearestSegment(snap, NONE, 150, -195, 10)
  assert.ok(pick)
  assert.equal(pick.kind, 'segment')
  assert.ok(near(pick.length, 500, 1e-9))
  assert.ok(near(pick.angle, 306.86989764584405, 1e-9)) // atan2(-400, 300) → 306.87°
  assert.ok(near(pick.dx, 300))
  assert.ok(near(pick.dy, -400))
  // measureMetrics 와 같은 길이·각도
  const m = measureMetrics({ x: 0, y: 0 }, { x: 300, y: -400 })
  assert.ok(near(pick.length, m.length, 1e-9))
  assert.ok(near(pick.angle, m.angle, 1e-9))
})

test('원터치: DXF 에 저장된 끝점 순서가 반대여도 진행 방향을 +X 쪽으로 정규화한다', () => {
  const snap = makeSnap({ segs: [{ x1: 300, y1: -400, x2: 0, y2: 0, layer: 'BRACE' }] })
  const pick = findNearestSegment(snap, NONE, 150, -195, 10)
  assert.ok(pick)
  assert.ok(near(pick.dx, 300))
  assert.ok(near(pick.dy, -400))
  assert.ok(near(pick.angle, 306.86989764584405, 1e-9))
  assert.deepEqual(pick.p1, { x: 0, y: 0 })
  assert.deepEqual(pick.p2, { x: 300, y: -400 })
})

test('원터치: 수직선은 +Y 쪽이 두 번째 끝점(각도 90°)', () => {
  const snap = makeSnap({ segs: [{ x1: 5, y1: 100, x2: 5, y2: 0, layer: 'PIPE' }] })
  const pick = findNearestSegment(snap, NONE, 7, 50, 10)
  assert.ok(pick)
  assert.ok(near(pick.angle, 90, 1e-9))
  assert.ok(near(pick.dx, 0))
  assert.ok(near(pick.dy, 100))
  assert.ok(near(pick.length, 100))
})

test('원터치: 폴리라인(이어진 선분들)은 전체가 아니라 탭한 선분 하나만 고른다', () => {
  const snap = makeSnap({
    segs: [
      { x1: 0, y1: 0, x2: 1000, y2: 0, layer: 'CH' }, // 첫 변 1000
      { x1: 1000, y1: 0, x2: 1000, y2: 500, layer: 'CH' }, // 둘째 변 500
      { x1: 1000, y1: 500, x2: 1500, y2: 500, layer: 'CH' }, // 셋째 변 500
    ],
  })
  const pick = findNearestSegment(snap, NONE, 500, 6, 20)
  assert.ok(pick)
  assert.equal(pick.kind, 'segment')
  assert.ok(near(pick.length, 1000)) // 합산 2000 이 아니다
  assert.deepEqual(pick.p1, { x: 0, y: 0 })
  assert.deepEqual(pick.p2, { x: 1000, y: 0 })
  // 둘째 변을 탭하면 500 (수직)
  const pick2 = findNearestSegment(snap, NONE, 1004, 250, 20)
  assert.ok(pick2)
  assert.ok(near(pick2.length, 500))
  assert.ok(near(pick2.angle, 90, 1e-9))
})

test('원터치: 숨긴 레이어(앱 토글)와 DXF OFF/동결 레이어는 무시한다', () => {
  const snap = makeSnap({
    segs: [
      { x1: 0, y1: 0, x2: 1000, y2: 0, layer: 'HIDDEN' },
      { x1: 0, y1: 1000, x2: 1000, y2: 1000, layer: 'OFFL' },
    ],
    offLayers: ['OFFL'],
  })
  // HIDDEN 은 hiddenLayers 로 제외 · OFFL 은 layerOff 로 제외 → 둘 다 안 보임
  const hidden = new Set(['HIDDEN'])
  assert.equal(findNearestSegment(snap, hidden, 500, 2, 20), null)
  assert.equal(findNearestSegment(snap, hidden, 500, 1002, 20), null)
  // 숨김을 풀면 HIDDEN 선이 잡힌다
  const pick = findNearestSegment(snap, NONE, 500, 2, 20)
  assert.ok(pick)
  assert.equal(pick.layerName, 'HIDDEN')
})

test('원터치: 원(CIRCLE)을 탭하면 원 둘레·반지름·지름을 계산한다', () => {
  const snap = makeSnap({ arcs: [{ cx: 0, cy: 0, r: 100, a0: 0, a1: Math.PI * 2, layer: 'CIRC' }] })
  const pick = findNearestSegment(snap, NONE, 102, 0, 10)
  assert.ok(pick)
  assert.equal(pick.kind, 'circle')
  assert.ok(near(pick.length, 2 * Math.PI * 100, 1e-9))
  assert.ok(near(pick.radius ?? 0, 100))
  assert.ok(near(pick.sweepDeg ?? 0, 360))
  assert.ok(near(pick.dx, 0))
  assert.ok(near(pick.dy, 0))
  assert.ok(near(pick.dist, 2))
})

test('원터치: 호(ARC)를 탭하면 호 길이·반지름·중심각·현 방향 ΔX/ΔY를 계산한다', () => {
  const snap = makeSnap({ arcs: [{ cx: 0, cy: 0, r: 100, a0: 0, a1: Math.PI / 2, layer: 'ARC' }] })
  const p = 100 * Math.SQRT1_2
  const pick = findNearestSegment(snap, NONE, p + 1, p + 1, 10)
  assert.ok(pick)
  assert.equal(pick.kind, 'arc')
  assert.ok(near(pick.length, (100 * Math.PI) / 2, 1e-9)) // 157.0796…
  assert.ok(near(pick.radius ?? 0, 100))
  assert.ok(near(pick.sweepDeg ?? 0, 90, 1e-9))
  assert.ok(near(pick.dx, -100, 1e-9)) // 시작(100,0) → 끝(0,100)
  assert.ok(near(pick.dy, 100, 1e-9))
  assert.ok(near(pick.angle, 135, 1e-9))
  // 호 밖(1사분면 밖 — 호 끝점에서 tol 밖)은 null
  assert.equal(findNearestSegment(snap, NONE, -100, -100, 10), null)
})

test('원터치: 허용 반경 밖이면 null · 반경 안이면 선택 (18px 환산 tol 기준)', () => {
  const snap = makeSnap({ segs: [{ x1: 0, y1: 0, x2: 1000, y2: 0, layer: 'PIPE' }] })
  assert.ok(findNearestSegment(snap, NONE, 500, 15, 18))
  assert.equal(findNearestSegment(snap, NONE, 500, 25, 18), null)
  assert.equal(findNearestSegment(snap, NONE, 500, 0, 0), null)
  assert.equal(findNearestSegment(null, NONE, 0, 0, 18), null)
})

test('원터치: 선분과 원/호가 둘 다 반경 안일 때 더 가까운 것을 고른다', () => {
  const snap = makeSnap({
    segs: [{ x1: 0, y1: 0, x2: 1000, y2: 0, layer: 'SEG' }],
    arcs: [{ cx: 500, cy: 60, r: 50, a0: 0, a1: Math.PI * 2, layer: 'CIRC' }],
  })
  // y=10 : 선분까지 10, 원 아래 가장자리(500,10)까지 0 → 원
  const nearCircle = findNearestSegment(snap, NONE, 500, 10, 30)
  assert.ok(nearCircle)
  assert.equal(nearCircle.kind, 'circle')
  // y=-10 : 선분까지 10, 원 가장자리(500,10)까지 20 → 선분
  const nearSeg = findNearestSegment(snap, NONE, 500, -10, 30)
  assert.ok(nearSeg)
  assert.equal(nearSeg.kind, 'segment')
})

test('원터치: entityPickToMeasurement — 기존 Measurement 형식으로 변환되고 pick 이 보존된다', () => {
  const snap = makeSnap({ segs: [{ x1: 0, y1: 0, x2: 1000, y2: 0, layer: 'PIPE' }] })
  const pick = findNearestSegment(snap, NONE, 500, 3, 10)
  assert.ok(pick)
  const m = entityPickToMeasurement(pick)
  assert.deepEqual({ x: m.a.x, y: m.a.y }, { x: 0, y: 0 })
  assert.deepEqual({ x: m.b.x, y: m.b.y }, { x: 1000, y: 0 })
  assert.ok(m.pick)
  assert.equal(m.pick?.kind, 'segment')
  assert.ok(near(m.pick?.length ?? 0, 1000))
  assert.ok(near(m.pick?.angle ?? -1, 0))

  const arcSnap = makeSnap({ arcs: [{ cx: 0, cy: 0, r: 100, a0: 0, a1: Math.PI, layer: 'ARC' }] })
  const arcPick = findNearestSegment(arcSnap, NONE, 0, 101, 10)
  assert.ok(arcPick)
  const am = entityPickToMeasurement(arcPick)
  assert.equal(am.pick?.kind, 'arc')
  assert.ok(near(am.pick?.radius ?? 0, 100))
  assert.ok(near(am.pick?.diameter ?? 0, 200))
  assert.ok(near(am.pick?.sweepDeg ?? 0, 180, 1e-9))
  assert.ok(near(am.pick?.length ?? 0, Math.PI * 100, 1e-9))
})

// ---------------------------------------------------------------------------
// 2) 2점 스냅 필터 — endpointOnly
// ---------------------------------------------------------------------------

/** 끝점·중간점·중심·교차점·수직·최근접 후보가 골고루 있는 합성 도면 */
function filterSnap() {
  return makeSnap({
    points: [
      { x: 0, y: 0, kind: K_END, layer: 'A' }, // 끝점
      { x: 50, y: 0, kind: K_MID, layer: 'A' }, // 중간점
      { x: 100, y: 0, kind: K_CENTER, layer: 'A' }, // 중심
    ],
    segs: [
      { x1: 0, y1: 0, x2: 400, y2: 0, layer: 'A' }, // 가로선
      { x1: 200, y1: -100, x2: 200, y2: 100, layer: 'A' }, // 세로선 → (200,0) 교차점
      { x1: 300, y1: 50, x2: 400, y2: 50, layer: 'A' }, // NEAR 용 선분
    ],
  })
}

test('끝점만 OFF(기본): 기존처럼 중간점·중심·교차점·수직·최근접 6종 스냅이 모두 동작한다', () => {
  const snap = filterSnap()
  const mid = resolveMeasurePoint(snap, NONE, null, 50, 1, 10, false)
  assert.equal(mid.kind, 'mid')
  const center = resolveMeasurePoint(snap, NONE, null, 100, 1, 10, false)
  assert.equal(center.kind, 'center')
  const inter = resolveMeasurePoint(snap, NONE, null, 200, 2, 10, false)
  assert.equal(inter.kind, 'intersection')
  // 수직(PERP): p1 에서 선분 (300,50)-(400,50) 위로 내린 발 (350,50) — 포인터 (350,52) 는 tol*0.6 안
  const perp = resolveMeasurePoint(snap, NONE, { x: 350, y: 200 }, 350, 52, 10, false)
  assert.equal(perp.kind, 'perp')
  // 최근접(NEAR): p1 없이 선분 위 (350,50) 가까이
  const nearHit = findAuxSnap(snap, NONE, 350, 52, 6, null, { layerFilter: null })
  assert.ok(nearHit)
  assert.equal(nearHit.kind, 'near')
})

test('끝점만 ON: 끝점(K_END)은 잡고 중간점·중심·교차점·수직·최근접은 무시한다', () => {
  const snap = filterSnap()
  const opts = { endpointOnly: true }
  // 끝점은 잡힌다
  const end = resolveMeasurePoint(snap, NONE, null, 1, 2, 10, false, 6, opts)
  assert.equal(end.kind, 'end')
  assert.equal(end.x, 0)
  assert.equal(end.y, 0)
  // 중간점·중심은 같은 위치여도 무시 → 자유점
  const mid = resolveMeasurePoint(snap, NONE, null, 50, 1, 10, false, 6, opts)
  assert.equal(mid.kind, 'free')
  const center = resolveMeasurePoint(snap, NONE, null, 100, 1, 10, false, 6, opts)
  assert.equal(center.kind, 'free')
  // 교차점(200,0) 무시 → 자유점
  const inter = resolveMeasurePoint(snap, NONE, null, 200, 2, 10, false, 6, opts)
  assert.equal(inter.kind, 'free')
  // 수직(PERP) 보조 스냅 무시 → 자유점
  const perp = resolveMeasurePoint(snap, NONE, { x: 350, y: 200 }, 350, 52, 10, false, 6, opts)
  assert.equal(perp.kind, 'free')
  // 최근접(NEAR) 보조 스냅 무시 → 자유점
  const nearHit = resolveMeasurePoint(snap, NONE, null, 350, 52, 10, false, 6, opts)
  assert.equal(nearHit.kind, 'free')
  // findNearestSnap 도 교차점·중간점을 돌려주지 않는다
  assert.equal(findNearestSnap(snap, NONE, 200, 2, 10, { endpointOnly: true }), null)
  assert.equal(findNearestSnap(snap, NONE, 50, 1, 10, { endpointOnly: true }), null)
  assert.equal(findNearestSnap(snap, NONE, 1, 2, 10, { endpointOnly: true })?.kind, 'end')
})

test('끝점만 ON + 직교(ORTHO): 축 위에서도 끝점만 잡고 선분 교차점은 잡지 않는다', () => {
  const snap = filterSnap()
  // p1 = (0,0) 에서 오른쪽으로 (200,2) 근처 → 수평 축 고정 후보. 기본은 교차점 (200,0)
  const normal = resolveMeasurePoint(snap, NONE, { x: 0, y: 0 }, 200, 2, 10, true)
  assert.equal(normal.kind, 'intersection')
  assert.equal(normal.orthoLocked, true)
  // 끝점만: 축 위 교차점은 무시되고 수평 축 위 자유점(200,0) 으로 고정된다
  const onlyEnd = resolveMeasurePoint(snap, NONE, { x: 0, y: 0 }, 200, 2, 10, true, 6, { endpointOnly: true })
  assert.equal(onlyEnd.kind, 'free')
  assert.equal(onlyEnd.orthoLocked, true)
  assert.equal(onlyEnd.x, 200)
  assert.equal(onlyEnd.y, 0)
  // 축 위에 끝점이 있으면(미리 넣은 끝점 (300,0) 대신 — filterSnap 엔 없으므로 새 스냅)
  const snap2 = makeSnap({
    points: [{ x: 300, y: 0, kind: K_END, layer: 'A' }],
    segs: [{ x1: 0, y1: 0, x2: 200, y2: 0, layer: 'A' }],
  })
  const axisEnd = resolveMeasurePoint(snap2, NONE, { x: 0, y: 0 }, 297, 2, 10, true, 6, { endpointOnly: true })
  assert.equal(axisEnd.kind, 'end')
  assert.equal(axisEnd.x, 300)
  assert.equal(axisEnd.orthoLocked, true)
})

// ---------------------------------------------------------------------------
// 3) 2점 스냅 필터 — sameLayerId (같은 레이어)
// ---------------------------------------------------------------------------

function layerSnap() {
  // 레이어 id 0 = 'PIPE-A' · 1 = 'PIPE-B'
  return makeSnap({
    points: [
      { x: 0, y: 0, kind: K_END, layer: 'PIPE-A' },
      { x: 10, y: 0, kind: K_END, layer: 'PIPE-B' },
    ],
    segs: [
      { x1: 0, y1: 0, x2: 1000, y2: 0, layer: 'PIPE-A' },
      { x1: 0, y1: 50, x2: 1000, y2: 50, layer: 'PIPE-B' },
    ],
  })
}

test('같은 레이어: 다른 레이어의 더 가까운 점은 무시하고 지정 레이어의 점에 스냅한다', () => {
  const snap = layerSnap()
  // 탭 (8,0): PIPE-A 끝점 (0,0) 이 8, PIPE-B 끝점 (10,0) 이 2 — 두 점 모두 tol 10 안
  // 기본(필터 없음)은 더 가까운 (10,0) PIPE-B
  const normal = resolveMeasurePoint(snap, NONE, null, 8, 0, 10, false)
  assert.equal(normal.kind, 'end')
  assert.equal(normal.x, 10)
  assert.equal(normal.layerId, 1)
  // 같은 레이어 = PIPE-A(id 0) → PIPE-B (10,0) 은 무시되고 PIPE-A (0,0) 이 잡힌다
  const onlyA = resolveMeasurePoint(snap, NONE, null, 8, 0, 10, false, 6, { sameLayerId: 0 })
  assert.equal(onlyA.kind, 'end')
  assert.equal(onlyA.x, 0)
  assert.equal(onlyA.layerId, 0)
  // 같은 레이어 = PIPE-B(id 1) → (10,0)
  const onlyB = resolveMeasurePoint(snap, NONE, null, 8, 0, 10, false, 6, { sameLayerId: 1 })
  assert.equal(onlyB.kind, 'end')
  assert.equal(onlyB.x, 10)
  assert.equal(onlyB.layerId, 1)
})

test('같은 레이어: 지정 레이어에 반경 안 후보가 없으면 다른 레이어로 튀지 않고 자유점이 된다', () => {
  const snap = layerSnap()
  // 탭 (500,2): PIPE-A 선분(y=0) 이 2, PIPE-B 선분(y=50) 은 48 — 기본은 PIPE-A NEAR
  const normal = resolveMeasurePoint(snap, NONE, null, 500, 2, 10, false)
  assert.equal(normal.kind, 'near')
  assert.equal(normal.layerId, 0)
  // 같은 레이어 = PIPE-B(id 1): PIPE-A 선분은 무시되고 반경 안 PIPE-B 후보 없음 → 자유점
  const onlyB = resolveMeasurePoint(snap, NONE, null, 500, 2, 10, false, 6, { sameLayerId: 1 })
  assert.equal(onlyB.kind, 'free')
  assert.equal(onlyB.x, 500)
  assert.equal(onlyB.y, 2)
  assert.equal(onlyB.layerId, null)
  // 같은 레이어 = PIPE-B 인데 PIPE-B 선분이 반경 안(탭 y=52)이면 NEAR 로 잡힌다
  const nearB = resolveMeasurePoint(snap, NONE, null, 500, 52, 10, false, 6, { sameLayerId: 1 })
  assert.equal(nearB.kind, 'near')
  assert.equal(nearB.layerId, 1)
})

test('같은 레이어: sameLayerId=null 은 필터 없음과 완전히 같다', () => {
  const snap = layerSnap()
  const a = resolveMeasurePoint(snap, NONE, null, 8, 0, 10, false, 6, { sameLayerId: null })
  const b = resolveMeasurePoint(snap, NONE, null, 8, 0, 10, false)
  assert.deepEqual(a, b)
  const c = resolveMeasurePoint(snap, NONE, null, 500, 2, 10, false, 6, { sameLayerId: null })
  const d = resolveMeasurePoint(snap, NONE, null, 500, 2, 10, false)
  assert.deepEqual(c, d)
})

test('같은 레이어 + 끝점만 동시에: 지정 레이어의 끝점만 잡는다', () => {
  const snap = layerSnap()
  const opts = { sameLayerId: 1, endpointOnly: true }
  // (10,0) PIPE-B 끝점 — 잡힘
  const hit = resolveMeasurePoint(snap, NONE, null, 9, 1, 10, false, 6, opts)
  assert.equal(hit.kind, 'end')
  assert.equal(hit.x, 10)
  assert.equal(hit.layerId, 1)
  // (500,52) PIPE-B 선분 위 — 끝점만이라 NEAR 무시 → 자유점
  const free = resolveMeasurePoint(snap, NONE, null, 500, 52, 10, false, 6, opts)
  assert.equal(free.kind, 'free')
})

test('같은 레이어 + 직교(ORTHO): 축 위 후보도 같은 레이어만 본다', () => {
  // 레이어 등록 순서: 점(PIPE-B) = id 0 · 선분(PIPE-A) = id 1
  // PIPE-A: 수평선 (0,0)-(1000,0) · PIPE-B: 끝점 (500,0) 과 세로선 (500,100)-(500,300)
  const snap = makeSnap({
    points: [{ x: 500, y: 0, kind: K_END, layer: 'PIPE-B' }],
    segs: [
      { x1: 0, y1: 0, x2: 1000, y2: 0, layer: 'PIPE-A' },
      { x1: 500, y1: 100, x2: 500, y2: 300, layer: 'PIPE-B' },
    ],
  })
  const idB = snap.layerNames.indexOf('PIPE-B')
  const idA = snap.layerNames.indexOf('PIPE-A')
  assert.equal(idA, 1)
  assert.equal(idB, 0)
  // p1=(0,0), 포인터 (500,2) → 수평 축 고정. 필터 없음: PIPE-B 끝점 (500,0)
  const normal = resolveMeasurePoint(snap, NONE, { x: 0, y: 0 }, 500, 2, 10, true)
  assert.equal(normal.kind, 'end')
  assert.equal(normal.orthoLocked, true)
  assert.equal(normal.layerId, idB)
  // 같은 레이어 = PIPE-A: PIPE-B 끝점은 무시 → 축 위 자유점 (500,0)
  const onlyA = resolveMeasurePoint(snap, NONE, { x: 0, y: 0 }, 500, 2, 10, true, 6, { sameLayerId: idA })
  assert.equal(onlyA.kind, 'free')
  assert.equal(onlyA.orthoLocked, true)
  assert.equal(onlyA.x, 500)
  assert.equal(onlyA.y, 0)
  // 같은 레이어 = PIPE-B: PIPE-A 선분 교차(축 위)는 무시, PIPE-B 끝점 (500,0) 잡힘
  const onlyB = resolveMeasurePoint(snap, NONE, { x: 0, y: 0 }, 500, 2, 10, true, 6, { sameLayerId: idB })
  assert.equal(onlyB.kind, 'end')
  assert.equal(onlyB.layerId, idB)
  assert.equal(onlyB.x, 500)
})

// ---------------------------------------------------------------------------
// 4) 기존 2점 동작 호환
// ---------------------------------------------------------------------------

test('기존 2점 호환: opts 없이 호출해도 중심·끝점 스냅 좌표·직교 고정 결과가 종전과 같다', () => {
  const snap = makeSnap({
    points: [{ x: 100, y: 100, kind: K_END, layer: 'L' }],
    segs: [{ x1: 0, y1: 0, x2: 900, y2: 0, layer: 'L' }],
  })
  const r1 = resolveMeasurePoint(snap, NONE, null, 102, 101, 10, false)
  assert.equal(r1.kind, 'end')
  assert.equal(r1.x, 100)
  assert.equal(r1.y, 100)
  assert.equal(r1.layerId, 0)
  // 직교 수평 고정: p1=(0,0) → (500,3) 은 0° ±5° 안 → (500,0) 자유점에 직교 고정
  const r2 = resolveMeasurePoint(snap, NONE, { x: 0, y: 0 }, 500, 3, 10, true)
  assert.equal(r2.orthoLocked, true)
  assert.equal(r2.axis, 'h')
  assert.equal(r2.x, 500)
  assert.equal(r2.y, 0)
  // 숨긴 레이어 후보는 종전처럼 제외
  const hidden = new Set(['L'])
  const r3 = resolveMeasurePoint(snap, hidden, null, 102, 101, 10, false)
  assert.equal(r3.kind, 'free')
})

test('measureMetrics 는 v1.0.2 변경 없이 그대로다', () => {
  const m = measureMetrics({ x: 1000, y: 100 }, { x: 2000, y: -300 })
  assert.ok(near(m.length, Math.hypot(1000, -400)))
  assert.ok(near(m.dx, 1000))
  assert.ok(near(m.dy, -400))
  assert.ok(m.angle >= 0 && m.angle < 360)
})

// K_INTER 는 문서화용으로 import 사용
test('스냅 종류 상수는 기존 값 그대로', () => {
  assert.equal(K_END, 0)
  assert.equal(K_MID, 1)
  assert.equal(K_CENTER, 2)
  assert.equal(K_INTER, 3)
})
