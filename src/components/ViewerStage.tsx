import { useEffect, useRef, useState, type RefObject } from 'react'
import type { DxfViewer } from 'dxf-viewer'
import type { MeasurePoint, Measurement, Point2, SnapIndex, Unit } from '../types'
import { drawingUnitToMm, findNearestSnap, formatDistance, snapKindLabel } from '../lib/dwg'

interface ViewerStageProps {
  containerRef: RefObject<HTMLDivElement | null>
  viewerRef: RefObject<DxfViewer | null>
  viewerReady: boolean
  measureMode: boolean
  unit: Unit
  insunits: number | null
  measurements: Measurement[]
  pending: MeasurePoint | null
  highlight: Point2 | null
  hiddenLayers: Set<string>
  snapRef: RefObject<SnapIndex | null>
  onTapPoint: (p: MeasurePoint) => void
}

interface Marker {
  key: string
  x: number
  y: number
  snap: MeasurePoint['snap']
}

export function ViewerStage(props: ViewerStageProps) {
  const { containerRef, viewerRef, viewerReady } = props
  const [, setViewTick] = useState(0)
  const rafRef = useRef(0)
  const propsRef = useRef(props)
  propsRef.current = props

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

  // 측정 모드에서 '탭'(짧고 거의 안 움직인 포인터)을 감지해 점을 찍는다.
  // 드래그 이동·핀치 줌은 그대로 dxf-viewer의 OrbitControls가 처리한다.
  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer || !viewerReady) return
    const canvas = viewer.GetCanvas()
    const pointers = new Map<number, { x: number; y: number; t: number }>()
    let multi = false

    const onDown = (e: PointerEvent) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now() })
      if (pointers.size > 1) multi = true
    }
    const onUp = (e: PointerEvent) => {
      const down = pointers.get(e.pointerId)
      pointers.delete(e.pointerId)
      const wasMulti = multi || pointers.size > 0
      if (pointers.size === 0) multi = false
      if (!down) return
      if (wasMulti) return
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return
      const dt = performance.now() - down.t
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y)
      if (dt > 550 || moved > 9) return

      const p = propsRef.current
      if (!p.measureMode) return
      const v = p.viewerRef.current
      if (!v) return
      const rect = canvas.getBoundingClientRect()
      const cx = e.clientX - rect.left
      const cy = e.clientY - rect.top
      const scene = v.CanvasToSceneCoord(cx, cy)
      const origin = v.GetOrigin()
      const dx = scene.x + (origin?.x ?? 0)
      const dy = scene.y + (origin?.y ?? 0)
      // 화면 1px에 해당하는 도면 단위 → 20px 반경 안의 끝점/중점/중심에 스냅
      const s0 = v.CanvasToSceneCoord(0, 0)
      const s1 = v.CanvasToSceneCoord(1, 1)
      const unitsPerPx = Math.max(Math.abs(s1.x - s0.x), Math.abs(s1.y - s0.y))
      const hit = findNearestSnap(p.snapRef.current, p.hiddenLayers, dx, dy, unitsPerPx * 20)
      if (hit) p.onTapPoint({ x: hit.x, y: hit.y, snap: hit.kind })
      else p.onTapPoint({ x: dx, y: dy, snap: 'free' })
    }
    const onCancel = (e: PointerEvent) => {
      pointers.delete(e.pointerId)
      if (pointers.size === 0) multi = false
    }

    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointerup', onUp)
    canvas.addEventListener('pointercancel', onCancel)
    return () => {
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointercancel', onCancel)
    }
  }, [viewerReady, viewerRef])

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

  let pendingPos: Point2 | null = null
  if (props.pending) pendingPos = toCanvas(props.pending)
  const highlightPos = props.highlight ? toCanvas(props.highlight) : null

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

        {lines.map((l) => {
          const labelW = Math.max(54, l.label.length * 7.2 + 14)
          const labelH = 22
          let ly = l.mid.y - labelH - 10
          if (ly < 4) ly = l.mid.y + 10
          if (ly + labelH > viewH - 4 && viewH > 0) ly = Math.max(4, l.mid.y - labelH - 10)
          let lx = l.mid.x - labelW / 2
          if (viewW > 0) lx = Math.max(4, Math.min(viewW - labelW - 4, lx))
          return (
            <g key={l.key} className="ov-measure">
              <line x1={l.a.x} y1={l.a.y} x2={l.b.x} y2={l.b.y} />
              <g className="ov-label" transform={`translate(${lx.toFixed(1)}, ${ly.toFixed(1)})`}>
                <rect width={labelW} height={labelH} rx="6" />
                <text x={labelW / 2} y="15" textAnchor="middle">
                  {l.label}
                </text>
              </g>
            </g>
          )
        })}

        {markers.map((mk) => (
          <g key={mk.key} transform={`translate(${mk.x.toFixed(1)}, ${mk.y.toFixed(1)})`} className={`ov-point${mk.snap === 'free' ? '' : ' is-snap'}`}>
            {mk.snap === 'center' ? <rect x="-4.5" y="-4.5" width="9" height="9" className="ov-fill" /> : <circle r="4.5" className="ov-fill" />}
            <circle r="8" className="ov-ring" />
          </g>
        ))}

        {props.pending && pendingPos && (
          <g transform={`translate(${pendingPos.x.toFixed(1)}, ${pendingPos.y.toFixed(1)})`} className="ov-point is-pending">
            <circle r="13" className="ov-pulse" />
            <circle r="5.5" className="ov-fill" />
            <circle r="10" className="ov-ring" />
            <g className="ov-label" transform="translate(14, -28)">
              <rect width={Math.max(46, snapKindLabel(props.pending.snap).length * 12 + 14)} height="20" rx="5" />
              <text x="26" y="14" textAnchor="middle">
                1점 · {snapKindLabel(props.pending.snap)}
              </text>
            </g>
          </g>
        )}
      </svg>
    </>
  )
}
