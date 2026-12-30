import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import type { DxfViewer } from 'dxf-viewer'
import type { LiveState, MeasurePoint, Measurement, Point2, SnapIndex, SnapKind, Unit } from '../types'
import { drawingUnitToMm, formatDistance, measureMetrics, resolveMeasurePoint, snapKindLabel, SNAP_RADIUS_PX } from '../lib/dwg'

interface ViewerStageProps {
  containerRef: RefObject<HTMLDivElement | null>
  viewerRef: RefObject<DxfViewer | null>
  viewerReady: boolean
  measureMode: boolean
  ortho: boolean
  unit: Unit
  insunits: number | null
  measurements: Measurement[]
  pending: MeasurePoint | null
  highlight: Point2 | null
  hiddenLayers: Set<string>
  snapRef: RefObject<SnapIndex | null>
  onTapPoint: (p: MeasurePoint) => void
  onLive: (live: LiveState | null) => void
}

interface Marker {
  key: string
  x: number
  y: number
  snap: SnapKind
}

/** 흰 테두리 정사각형 돋보기(루페) 크기(CSS px)와 확대 배율 */
const LOUPE_CSS = 148
const LOUPE_ZOOM = 3
const LOUPE_MARGIN = 10
/** 상단 안내 바 아래에 루페를 둔다 */
const LOUPE_TOP = 54
const LOUPE_BACKING = LOUPE_CSS * 2

function loupeCornerFor(cx: number, cy: number): 'top-left' | 'top-right' {
  // 기본은 좌상단. 포인터가 좌상단 루페 영역 안(또는 가까이)이면 반대편(우상단)으로 비켜 둔다.
  if (cx < LOUPE_MARGIN + LOUPE_CSS + 30 && cy < LOUPE_TOP + LOUPE_CSS + 30) return 'top-right'
  return 'top-left'
}

/** OSNAP 종류별 초록 마커: 끝점 □ · 교차점 ⊗ · 중심/중간점 ○ · 수직 ⊥ · 최근접 ◇ · 자유점 + */
function SnapMarker({ x, y, kind, testId, className = '' }: { x: number; y: number; kind: SnapKind; testId?: string; className?: string }) {
  return (
    <g
      transform={`translate(${x.toFixed(1)}, ${y.toFixed(1)})`}
      className={`ov-point ov-snap ov-snap-${kind}${className ? ' ' + className : ''}`}
      data-snap={kind}
      data-testid={testId}
    >
      {kind === 'end' && <rect x="-6" y="-6" width="12" height="12" className="ov-snap-mark" />}
      {kind === 'intersection' && (
        <>
          <circle r="7.5" className="ov-snap-mark" />
          <path d="M-4.6 -4.6L4.6 4.6M4.6 -4.6L-4.6 4.6" className="ov-snap-mark" />
        </>
      )}
      {(kind === 'mid' || kind === 'center') && <circle r="7" className="ov-snap-mark" />}
      {kind === 'perp' && <path d="M0 -7.5V6.5M-6.5 6.5H6.5M0 1.5H5V6.5" className="ov-snap-mark" />}
      {kind === 'near' && <path d="M0 -7.5L7.5 0L0 7.5L-7.5 0Z" className="ov-snap-mark" />}
      {kind === 'free' && <path d="M-8 0H8M0 -8V8" className="ov-snap-mark" />}
    </g>
  )
}

/** v2.9 측정 라벨 배치 — 바운딩 박스가 서로 겹치지 않게 후보 위치를 골라 화면 안으로 자른다 */
interface LabelBox {
  x: number
  y: number
  w: number
  h: number
}

const LABEL_GAP = 4

function boxesOverlap(a: LabelBox, b: LabelBox, pad = LABEL_GAP): boolean {
  return !(a.x + a.w + pad <= b.x || b.x + b.w + pad <= a.x || a.y + a.h + pad <= b.y || b.y + b.h + pad <= a.y)
}

function boxOverlapArea(a: LabelBox, b: LabelBox): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return w > 0 && h > 0 ? w * h : 0
}

function clampLabel(box: LabelBox, viewW: number, viewH: number): LabelBox {
  let x = box.x
  let y = box.y
  if (viewW > 0) x = Math.max(4, Math.min(Math.max(4, viewW - box.w - 4), x))
  if (viewH > 0) y = Math.max(4, Math.min(Math.max(4, viewH - box.h - 4), y))
  return { x, y, w: box.w, h: box.h }
}

function fitsViewport(box: LabelBox, viewW: number, viewH: number): boolean {
  if (viewW > 0 && (box.x < 4 || box.x + box.w > viewW - 4)) return false
  if (viewH > 0 && (box.y < 4 || box.y + box.h > viewH - 4)) return false
  return true
}

/** 화면 안에 다 들어가는 후보를 앞으로 (같은 순서 유지) */
function preferOnScreen(cands: LabelBox[], viewW: number, viewH: number): LabelBox[] {
  const fit = cands.filter((c) => fitsViewport(c, viewW, viewH))
  const rest = cands.filter((c) => !fitsViewport(c, viewW, viewH))
  return fit.concat(rest)
}

/** 이미 놓은 라벨(placed)과 겹치지 않는 첫 후보를 고른다 — 다 겹치면 겹침 면적이 가장 작은 후보 */
function pickLabelBox(cands: LabelBox[], placed: LabelBox[], viewW: number, viewH: number): LabelBox {
  let best: LabelBox | null = null
  let bestArea = Infinity
  for (const cand of cands) {
    const box = clampLabel(cand, viewW, viewH)
    let area = 0
    for (const p of placed) if (boxesOverlap(box, p)) area += boxOverlapArea(box, p) + 1
    if (area === 0) return box
    if (area < bestArea) {
      bestArea = area
      best = box
    }
  }
  return best ?? clampLabel(cands[0], viewW, viewH)
}

export function ViewerStage(props: ViewerStageProps) {
  const { containerRef, viewerRef, viewerReady } = props
  const [, setViewTick] = useState(0)
  const rafRef = useRef(0)
  const propsRef = useRef(props)
  propsRef.current = props

  // ---- v2.7 정밀 측정 상태 (루페 · 실시간 후보) ----
  const [live, setLive] = useState<LiveState | null>(null)
  const liveRef = useRef<LiveState | null>(null)
  const [loupeOn, setLoupeOn] = useState(false)
  const [loupeCorner, setLoupeCorner] = useState<'top-left' | 'top-right'>('top-left')
  const loupeBoxRef = useRef<HTMLDivElement | null>(null)
  const loupeCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const captureRef = useRef<{ pointerId: number; pointerType: string } | null>(null)

  // 뷰(이동/확대)가 바뀌면 측정 오버레이 좌표를 다시 계산한다
  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer || !viewerReady) return
    const onView = () => {
      if (rafRef.current) return
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0
        setViewTick((t) => t + 1)
      })
    }
    viewer.Subscribe('viewChanged', onView)
    viewer.Subscribe('resized', onView)
    return () => {
      try {
        viewer.Unsubscribe('viewChanged', onView)
        viewer.Unsubscribe('resized', onView)
      } catch {
        /* 무시 */
      }
      if (rafRef.current) cancelAnimationFrame(rafRef.current)
    }
  }, [viewerReady, viewerRef])

  /** 화면 포인터 위치 → 도면 좌표 · OSNAP · ORTHO 후보 계산 */
  const computeAt = (clientX: number, clientY: number, active: boolean): { live: LiveState; cx: number; cy: number; corner: 'top-left' | 'top-right' } | null => {
    const p = propsRef.current
    const v = viewerRef.current
    if (!v) return null
    const canvas = v.GetCanvas()
    const rect = canvas.getBoundingClientRect()
    const cx = clientX - rect.left
    const cy = clientY - rect.top
    if (cx < 0 || cy < 0 || cx > rect.width || cy > rect.height) return null
    const scene = v.CanvasToSceneCoord(cx, cy)
    const origin = v.GetOrigin()
    const wx = scene.x + (origin?.x ?? 0)
    const wy = scene.y + (origin?.y ?? 0)
    // 화면 1 CSS px 에 해당하는 도면 단위
    const s0 = v.CanvasToSceneCoord(0, 0)
    const s1 = v.CanvasToSceneCoord(1, 1)
    const unitsPerPx = Math.max(Math.abs(s1.x - s0.x), Math.abs(s1.y - s0.y)) || 1
    const tol = unitsPerPx * SNAP_RADIUS_PX
    const res = resolveMeasurePoint(p.snapRef.current, p.hiddenLayers, p.pending, wx, wy, tol, p.ortho)
    const next: LiveState = { b: { x: res.x, y: res.y, snap: res.kind }, orthoLocked: res.orthoLocked, axis: res.axis, active }
    return { live: next, cx, cy, corner: loupeCornerFor(cx, cy) }
  }

  /** 루페 캔버스에 현재 포인터 주변 도면을 확대해 그리고 십자선·진행 측정선·스냅 마커를 겹친다 */
  const drawLoupe = (res: { live: LiveState; cx: number; cy: number }) => {
    const lc = loupeCanvasRef.current
    const v = viewerRef.current
    if (!lc || !v) return
    const ctx = lc.getContext('2d')
    if (!ctx) return
    const gl = v.GetCanvas()
    const rect = gl.getBoundingClientRect()
    const W = lc.width
    const scale = rect.width > 0 ? gl.width / rect.width : 1
    try {
      v.Render()
    } catch {
      /* 렌더러 손실 등은 무시 */
    }
    const regionCss = LOUPE_CSS / LOUPE_ZOOM
    const sw = regionCss * scale
    const sx = (res.cx - regionCss / 2) * scale
    const sy = (res.cy - regionCss / 2) * scale
    ctx.save()
    ctx.fillStyle = '#000000'
    ctx.fillRect(0, 0, W, W)
    try {
      ctx.drawImage(gl, sx, sy, sw, sw, 0, 0, W, W)
    } catch {
      /* 화면 복사 실패 시 십자선만이라도 그린다 */
    }
    ctx.restore()
    const k = W / LOUPE_CSS // 루페 백킹 px / CSS px
    const zk = LOUPE_ZOOM * k
    const origin = v.GetOrigin()
    const ox = origin?.x ?? 0
    const oy = origin?.y ?? 0
    const toLoupe = (pt: Point2) => {
      const c = v.SceneToCanvasCoord(pt.x - ox, pt.y - oy)
      return { x: W / 2 + (c.x - res.cx) * zk, y: W / 2 + (c.y - res.cy) * zk }
    }
    // 진행 중 측정선(첫 점 → 현재 후보)
    const pending = propsRef.current.pending
    if (pending) {
      const a = toLoupe(pending)
      const b = toLoupe(res.live.b)
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.95)'
      ctx.lineWidth = 2 * k
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
    }
    // 중앙 십자선 (+)
    const c0 = W / 2
    const gap = 10 * k
    ctx.lineCap = 'round'
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)'
    ctx.lineWidth = 3.5 * k
    for (let pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass === 0 ? 'rgba(0, 0, 0, 0.8)' : 'rgba(255, 255, 255, 0.95)'
      ctx.lineWidth = (pass === 0 ? 3.2 : 1.6) * k
      ctx.beginPath()
      ctx.moveTo(0, c0)
      ctx.lineTo(c0 - gap, c0)
      ctx.moveTo(c0 + gap, c0)
      ctx.lineTo(W, c0)
      ctx.moveTo(c0, 0)
      ctx.lineTo(c0, c0 - gap)
      ctx.moveTo(c0, c0 + gap)
      ctx.lineTo(c0, W)
      ctx.stroke()
    }
    // 스냅 마커(초록) — 확대된 위치에 함께 그린다
    if (res.live.b.snap !== 'free') {
      const sp = toLoupe(res.live.b)
      drawSnapMarker2D(ctx, sp.x, sp.y, res.live.b.snap, 9 * k, 2.2 * k)
      drawSnapLabel2D(ctx, sp.x, sp.y, snapKindLabel(res.live.b.snap), k, W)
    }
  }

  const applyLive = (res: { live: LiveState; cx: number; cy: number; corner: 'top-left' | 'top-right' }) => {
    liveRef.current = res.live
    setLive(res.live)
    setLoupeCorner(res.corner)
    propsRef.current.onLive(res.live)
    if (captureRef.current) {
      setLoupeOn(true)
      drawLoupe(res)
    }
  }

  const clearLive = () => {
    liveRef.current = null
    setLive(null)
    setLoupeOn(false)
    propsRef.current.onLive(null)
  }

  // 측정 모드 포인터 상태 기계:
  //  - 측정 모드에서 한 포인터를 누르면(마우스 왼쪽 · 터치 한 손가락) 정밀 포착 세션 시작 → 루페 표시
  //  - 드래그로 미세 조정, 손을 떼면(pointerup) 그 위치에 점 확정
  //  - 두 손가락(핀치)·휠·Shift+드래그·우클릭은 일반 팬/줌(OrbitControls)에 그대로 넘긴다
  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer || !viewerReady) return
    const canvas = viewer.GetCanvas()
    let raf = 0
    let queued: { x: number; y: number; active: boolean } | null = null

    const flush = () => {
      raf = 0
      const m = queued
      queued = null
      if (!m || !propsRef.current.measureMode) return
      const res = computeAt(m.x, m.y, m.active)
      if (res) applyLive(res)
    }
    const schedule = (x: number, y: number, active: boolean) => {
      queued = { x, y, active }
      if (!raf) raf = requestAnimationFrame(flush)
    }

    const startCapture = (e: PointerEvent) => {
      captureRef.current = { pointerId: e.pointerId, pointerType: e.pointerType }
      setLoupeOn(true)
      const res = computeAt(e.clientX, e.clientY, true)
      if (res) applyLive(res)
    }

    const cancelCapture = () => {
      captureRef.current = null
      queued = null
      clearLive()
    }

    const finishCapture = (e: PointerEvent, commit: boolean) => {
      const cap = captureRef.current
      if (!cap || cap.pointerId !== e.pointerId) return
      captureRef.current = null
      queued = null
      if (commit && propsRef.current.measureMode) {
        const res = computeAt(e.clientX, e.clientY, true)
        if (res) propsRef.current.onTapPoint(res.live.b)
      }
      clearLive()
    }

    // 캡처 단계(창)에서 먼저 받아 OrbitControls(같은 캔버스의 버블 리스너)보다 앞선다
    const onWinPointerDown = (e: PointerEvent) => {
      if (!propsRef.current.measureMode) return
      if (e.target !== canvas) return
      if (e.pointerType === 'mouse') {
        if (e.button !== 0) return // 가운데 버튼 등은 통과
        if (e.shiftKey || e.ctrlKey || e.metaKey) return // Shift+드래그 등은 팬/줌에 양보
      } else if (!e.isPrimary) {
        return // 두 번째 손가락: 핀치로 넘긴다
      }
      if (captureRef.current) return
      e.stopPropagation()
      e.preventDefault()
      startCapture(e)
    }

    const onWinTouchStart = (e: TouchEvent) => {
      if (!propsRef.current.measureMode) return
      if (e.target !== canvas) return
      if (e.touches.length >= 2) {
        // 두 손가락: 핀치 줌/이동은 OrbitControls 에 넘긴다 (진행 중이던 점 캡처는 취소)
        if (captureRef.current) cancelCapture()
        return
      }
      // 한 손가락 이동(팬)으로 새지 않게 막는다 — 측정 중에는 정밀 포착 드래그
      e.stopPropagation()
    }

    const onWinPointerMove = (e: PointerEvent) => {
      if (!propsRef.current.measureMode) return
      const cap = captureRef.current
      if (cap) {
        if (e.pointerId !== cap.pointerId) return
        e.preventDefault()
        schedule(e.clientX, e.clientY, true)
        return
      }
      // 마우스 호버 미리보기: 첫 점이 있고 버튼을 누르지 않은 상태에서만
      if (e.target === canvas && e.pointerType === 'mouse' && e.buttons === 0 && propsRef.current.pending) {
        schedule(e.clientX, e.clientY, false)
      }
    }

    const onWinPointerUp = (e: PointerEvent) => {
      if (!captureRef.current) return
      if (e.pointerId !== captureRef.current.pointerId) return
      finishCapture(e, true)
    }

    const onWinPointerCancel = (e: PointerEvent) => {
      if (!captureRef.current) return
      if (e.pointerId !== captureRef.current.pointerId) return
      finishCapture(e, false)
    }

    const onCanvasLeave = () => {
      if (!captureRef.current && liveRef.current) clearLive()
    }

    window.addEventListener('pointerdown', onWinPointerDown, true)
    window.addEventListener('touchstart', onWinTouchStart, true)
    window.addEventListener('pointermove', onWinPointerMove, true)
    window.addEventListener('pointerup', onWinPointerUp, true)
    window.addEventListener('pointercancel', onWinPointerCancel, true)
    canvas.addEventListener('pointerleave', onCanvasLeave)
    return () => {
      window.removeEventListener('pointerdown', onWinPointerDown, true)
      window.removeEventListener('touchstart', onWinTouchStart, true)
      window.removeEventListener('pointermove', onWinPointerMove, true)
      window.removeEventListener('pointerup', onWinPointerUp, true)
      window.removeEventListener('pointercancel', onWinPointerCancel, true)
      canvas.removeEventListener('pointerleave', onCanvasLeave)
      if (raf) cancelAnimationFrame(raf)
      captureRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewerReady, viewerRef])

  // 측정 모드를 끄면 진행 중인 캡처·후보를 모두 비운다
  useEffect(() => {
    if (!props.measureMode) {
      captureRef.current = null
      liveRef.current = null
      setLive(null)
      setLoupeOn(false)
    }
  }, [props.measureMode])

  const viewer = viewerRef.current
  const origin = viewer && viewerReady ? viewer.GetOrigin() : null
  const ox = origin?.x ?? 0
  const oy = origin?.y ?? 0
  const toCanvas = (pt: Point2): Point2 | null => {
    if (!viewer || !viewerReady) return null
    try {
      return viewer.SceneToCanvasCoord(pt.x - ox, pt.y - oy)
    } catch {
      return null
    }
  }

  const unitInfo = drawingUnitToMm(props.insunits)
  const viewW = containerRef.current?.clientWidth ?? 0
  const viewH = containerRef.current?.clientHeight ?? 0

  const markers: Marker[] = []
  const lines: { key: string; a: Point2; b: Point2; label: string; mid: Point2 }[] = []

  for (let i = 0; i < props.measurements.length; i++) {
    const m = props.measurements[i]
    const a = toCanvas(m.a)
    const b = toCanvas(m.b)
    if (!a || !b) continue
    const dUnits = Math.hypot(m.b.x - m.a.x, m.b.y - m.a.y)
    const mm = dUnits * unitInfo.factor
    lines.push({
      key: `m${i}`,
      a,
      b,
      label: formatDistance(mm, props.unit),
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    })
    markers.push({ key: `ma${i}`, x: a.x, y: a.y, snap: m.a.snap })
    markers.push({ key: `mb${i}`, x: b.x, y: b.y, snap: m.b.snap })
  }

  const pendingPos = props.pending ? toCanvas(props.pending) : null
  const highlightPos = props.highlight ? toCanvas(props.highlight) : null
  const livePos = live ? toCanvas(live.b) : null

  // ---- v2.9 라벨 겹침 방지 배치 ----
  //  1) 시작점 라벨 `1점 · ~` 는 시작점 아래/왼쪽 → 이후 놓는 길이 라벨들이 이 박스를 피해 간다
  //  2) 길이 라벨은 측정선 중앙 위 → 겹치면 아래·양끝·좌우 순으로 자리를 바꾼다
  const placedLabels: LabelBox[] = []
  let pendingLabel: (LabelBox & { text: string }) | null = null
  if (props.pending && pendingPos) {
    const text = `1점 · ${snapKindLabel(props.pending.snap)}`
    const w = Math.max(62, Math.round(text.length * 11.5 + 18))
    const h = 20
    const px = pendingPos.x
    const py = pendingPos.y
    const cands: LabelBox[] = [
      { x: px - w + 8, y: py + 16, w, h }, // 시작점 아래(왼쪽으로 붙임)
      { x: px - w - 14, y: py - h / 2, w, h }, // 시작점 왼쪽
      { x: px - w / 2, y: py - h - 16, w, h }, // 시작점 위
      { x: px + 14, y: py - h / 2, w, h }, // 시작점 오른쪽
    ]
    const box = pickLabelBox(preferOnScreen(cands, viewW, viewH), placedLabels, viewW, viewH)
    placedLabels.push(box)
    pendingLabel = { ...box, text }
  }

  const lineLabels: { key: string; box: LabelBox }[] = []
  for (const l of lines) {
    const w = Math.max(54, Math.round(l.label.length * 7.2 + 14))
    const h = 22
    const mx = l.mid.x
    const my = l.mid.y
    const cands: LabelBox[] = [
      { x: mx - w / 2, y: my - h - 10, w, h }, // 측정선 중앙 위
      { x: mx - w / 2, y: my + 10, w, h }, // 아래
      { x: mx + 14, y: my - h / 2, w, h }, // 오른쪽
      { x: mx - w - 14, y: my - h / 2, w, h }, // 왼쪽
    ]
    const box = pickLabelBox(preferOnScreen(cands, viewW, viewH), placedLabels, viewW, viewH)
    placedLabels.push(box)
    lineLabels.push({ key: l.key, box })
  }

  let liveLabel: (LabelBox & { text: string }) | null = null
  if (live && pendingPos && livePos) {
    const met = measureMetrics(props.pending as MeasurePoint, live.b)
    const text = formatDistance(met.length * unitInfo.factor, props.unit)
    const w = Math.max(64, Math.round(text.length * 8.4 + 16))
    const h = 24
    const mx = (pendingPos.x + livePos.x) / 2
    const my = (pendingPos.y + livePos.y) / 2
    const cands: LabelBox[] = [
      { x: mx - w / 2, y: my - h - 12, w, h }, // 측정선 중앙 위 (기본)
      { x: mx - w / 2, y: my + 12, w, h }, // 중앙 아래 (반대편)
      { x: livePos.x - w / 2, y: livePos.y - h - 14, w, h }, // 현재 점 위
      { x: livePos.x - w / 2, y: livePos.y + 14, w, h }, // 현재 점 아래
      { x: mx + 14, y: my - h / 2, w, h }, // 중앙 오른쪽
      { x: mx - w - 14, y: my - h / 2, w, h }, // 중앙 왼쪽
    ]
    const box = pickLabelBox(preferOnScreen(cands, viewW, viewH), placedLabels, viewW, viewH)
    placedLabels.push(box)
    liveLabel = { ...box, text }
  }
  const boxStyle: CSSProperties =
    loupeCorner === 'top-left'
      ? { top: LOUPE_TOP, left: LOUPE_MARGIN }
      : { top: LOUPE_TOP, right: LOUPE_MARGIN }

  return (
    <>
      <div
        ref={containerRef}
        className={`viewer-canvas-host${props.measureMode ? ' is-measuring' : ''}`}
        data-testid="viewer-host"
      />
      <svg className="measure-overlay" aria-hidden="true" data-testid="measure-overlay">
        {props.highlight && highlightPos && (
          <g transform={`translate(${highlightPos.x.toFixed(1)}, ${highlightPos.y.toFixed(1)})`} className="ov-highlight">
            <circle r="16" />
            <circle r="3" className="ov-fill" />
            <path d="M-22 0h10M12 0h10M0 -22v10M0 12v10" />
          </g>
        )}

        {lines.map((l, idx) => {
          const lb = lineLabels[idx]?.box
          const labelW = lb ? lb.w : Math.max(54, Math.round(l.label.length * 7.2 + 14))
          const labelH = lb ? lb.h : 22
          const lx = lb ? lb.x : l.mid.x - labelW / 2
          const ly = lb ? lb.y : l.mid.y - labelH - 10
          return (
            <g key={l.key} className="ov-measure">
              <line x1={l.a.x} y1={l.a.y} x2={l.b.x} y2={l.b.y} />
              <g className="ov-label" data-testid="measure-line-label" transform={`translate(${lx.toFixed(1)}, ${ly.toFixed(1)})`}>
                <rect width={labelW} height={labelH} rx="6" />
                <text x={labelW / 2} y="15" textAnchor="middle">
                  {l.label}
                </text>
              </g>
            </g>
          )
        })}

        {markers.map((mk) => (
          <SnapMarker key={mk.key} x={mk.x} y={mk.y} kind={mk.snap} />
        ))}

        {/* v2.7 실시간 측정: 첫 점 → 현재 후보(OSNAP·ORTHO 적용) 선 + 길이 라벨 + 스냅 마커 */}
        {props.measureMode && live && livePos && (
          <g className="ov-live" data-testid="measure-live-overlay" data-ortho={live.orthoLocked ? '1' : '0'} data-axis={live.axis ?? ''} data-active={live.active ? '1' : '0'}>
            {pendingPos && (
              <>
                <line className="ov-live-line" x1={pendingPos.x} y1={pendingPos.y} x2={livePos.x} y2={livePos.y} />
                {liveLabel && (
                  <g className="ov-label ov-label-live" data-testid="measure-live-label" transform={`translate(${liveLabel.x.toFixed(1)}, ${liveLabel.y.toFixed(1)})`}>
                    <rect width={liveLabel.w} height={liveLabel.h} rx="6" />
                    <text x={liveLabel.w / 2} y="17" textAnchor="middle">
                      {liveLabel.text}
                    </text>
                  </g>
                )}
                {live.orthoLocked && (
                  <g className="ov-ortho-tag" data-testid="measure-ortho-tag" transform={`translate(${(livePos.x + 12).toFixed(1)}, ${(livePos.y - 26).toFixed(1)})`}>
                    <rect width="42" height="18" rx="4" />
                    <text x="21" y="13" textAnchor="middle">
                      직교
                    </text>
                  </g>
                )}
              </>
            )}
            <SnapMarker x={livePos.x} y={livePos.y} kind={live.b.snap} testId="live-snap-marker" className={live.active ? 'is-active' : ''} />
            {live.b.snap !== 'free' && (
              <SnapKindTag x={livePos.x} y={livePos.y} kind={live.b.snap} viewW={viewW} viewH={viewH} />
            )}
          </g>
        )}

        {props.pending && pendingPos && pendingLabel && (
          <g transform={`translate(${pendingPos.x.toFixed(1)}, ${pendingPos.y.toFixed(1)})`} className="ov-point is-pending">
            <circle r="13" className="ov-pulse" />
            <circle r="5.5" className="ov-fill" />
            <circle r="10" className="ov-ring" />
            <g
              className="ov-label ov-label-pending"
              data-testid="measure-pending-label"
              transform={`translate(${(pendingLabel.x - pendingPos.x).toFixed(1)}, ${(pendingLabel.y - pendingPos.y).toFixed(1)})`}
            >
              <rect width={pendingLabel.w} height={pendingLabel.h} rx="5" />
              <text x={pendingLabel.w / 2} y="14" textAnchor="middle">
                {pendingLabel.text}
              </text>
            </g>
          </g>
        )}
      </svg>

      {/* v2.7 흰 테두리 정사각형 루페(돋보기) */}
      {props.measureMode && (
        <div
          ref={loupeBoxRef}
          className={`measure-loupe${loupeOn ? ' is-on' : ''}`}
          data-testid="measure-loupe"
          data-active={loupeOn ? '1' : '0'}
          data-corner={loupeCorner}
          data-zoom={LOUPE_ZOOM}
          data-snap={live?.b.snap ?? 'free'}
          data-snap-label={live && live.b.snap !== 'free' ? snapKindLabel(live.b.snap) : ''}
          data-ortho={live?.orthoLocked ? '1' : '0'}
          style={boxStyle}
          aria-hidden={!loupeOn}
        >
          <canvas ref={loupeCanvasRef} width={LOUPE_BACKING} height={LOUPE_BACKING} />
          <span className="measure-loupe-zoom" aria-hidden>
            ×{LOUPE_ZOOM}
          </span>
        </div>
      )}
    </>
  )
}

/** 루페 2D 캔버스에 초록 OSNAP 마커 그리기 */
function drawSnapMarker2D(ctx: CanvasRenderingContext2D, x: number, y: number, kind: SnapKind, r: number, lw: number) {
  ctx.save()
  ctx.lineWidth = lw
  ctx.strokeStyle = '#22c55e'
  ctx.shadowColor = 'rgba(0, 0, 0, 0.9)'
  ctx.shadowBlur = lw * 1.4
  ctx.beginPath()
  if (kind === 'end') {
    ctx.rect(x - r, y - r, r * 2, r * 2)
    ctx.stroke()
  } else if (kind === 'intersection') {
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.stroke()
    const d = r * 0.62
    ctx.beginPath()
    ctx.moveTo(x - d, y - d)
    ctx.lineTo(x + d, y + d)
    ctx.moveTo(x + d, y - d)
    ctx.lineTo(x - d, y + d)
    ctx.stroke()
  } else if (kind === 'perp') {
    // 수직발 ⊥: 세로선 + 바닥 가로선 + 직각 표시
    ctx.moveTo(x, y - r)
    ctx.lineTo(x, y + r * 0.8)
    ctx.moveTo(x - r * 0.85, y + r * 0.8)
    ctx.lineTo(x + r * 0.85, y + r * 0.8)
    ctx.moveTo(x, y + r * 0.15)
    ctx.lineTo(x + r * 0.65, y + r * 0.15)
    ctx.lineTo(x + r * 0.65, y + r * 0.8)
    ctx.stroke()
  } else if (kind === 'near') {
    // 최근접 ◇ 마름모
    ctx.moveTo(x, y - r)
    ctx.lineTo(x + r, y)
    ctx.lineTo(x, y + r)
    ctx.lineTo(x - r, y)
    ctx.closePath()
    ctx.stroke()
  } else {
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()
}

/** 루페 캔버스에 스냅 종류 라벨(초록 글자 + 어두운 알약 배경)을 마커 옆에 그린다 */
function drawSnapLabel2D(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, k: number, W: number) {
  ctx.save()
  const fs = 11 * k
  ctx.font = `800 ${fs}px system-ui, -apple-system, 'Malgun Gothic', sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const tw = ctx.measureText(text).width
  const pw = tw + 9 * k
  const ph = 16 * k
  let px = x - pw / 2
  if (px < 3 * k) px = 3 * k
  if (px + pw > W - 3 * k) px = W - 3 * k - pw
  let py = y + 12 * k
  if (py + ph > W - 3 * k) py = y - 12 * k - ph
  if (py < 3 * k) py = 3 * k
  ctx.fillStyle = 'rgba(8, 15, 24, 0.92)'
  ctx.strokeStyle = '#22c55e'
  ctx.lineWidth = 1.2 * k
  ctx.beginPath()
  const rad = 3 * k
  ctx.moveTo(px + rad, py)
  ctx.lineTo(px + pw - rad, py)
  ctx.quadraticCurveTo(px + pw, py, px + pw, py + rad)
  ctx.lineTo(px + pw, py + ph - rad)
  ctx.quadraticCurveTo(px + pw, py + ph, px + pw - rad, py + ph)
  ctx.lineTo(px + rad, py + ph)
  ctx.quadraticCurveTo(px, py + ph, px, py + ph - rad)
  ctx.lineTo(px, py + rad)
  ctx.quadraticCurveTo(px, py, px + rad, py)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#22c55e'
  ctx.fillText(text, px + pw / 2, py + ph / 2 + 0.5 * k)
  ctx.restore()
}

/** 도면 SVG 오버레이의 스냅 종류 라벨(초록 테두리 + 어두운 배경) — 루페와 양쪽에서 보인다 */
function SnapKindTag({ x, y, kind, viewW, viewH }: { x: number; y: number; kind: SnapKind; viewW: number; viewH: number }) {
  const text = snapKindLabel(kind)
  const w = Math.max(34, text.length * 11 + 12)
  const h = 18
  let tx = x + 12
  if (viewW > 0 && tx + w > viewW - 4) tx = x - 12 - w
  if (tx < 4) tx = 4
  let ty = y + 11
  if (viewH > 0 && ty + h > viewH - 4) ty = y - 11 - h
  if (ty < 4) ty = 4
  return (
    <g className="ov-snap-tag" data-testid="live-snap-label" data-snap={kind} transform={`translate(${tx.toFixed(1)}, ${ty.toFixed(1)})`}>
      <rect width={w} height={h} rx="4" />
      <text x={w / 2} y="13" textAnchor="middle">
        {text}
      </text>
    </g>
  )
}

