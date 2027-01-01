import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import * as THREE from 'three'
import type { DxfViewer } from 'dxf-viewer'
import type { LiveState, MeasureModeKind, MeasurePoint, Measurement, Point2, SnapIndex, SnapKind, Unit } from '../types'
import { drawingUnitToMm, formatDistance, measureMetrics, resolveMeasurePoint, snapKindLabel } from '../lib/dwg'
import { PICK_TOLERANCE_PX } from '../lib/snap'

interface ViewerStageProps {
  containerRef: RefObject<HTMLDivElement | null>
  viewerRef: RefObject<DxfViewer | null>
  viewerReady: boolean
  measureMode: boolean
  /** v1.0.2: 측정 방식 — 2점(기본) · 원터치(탭한 선 하나) */
  measureKind: MeasureModeKind
  /** v1.0.2: 2점 모드 스냅 필터 — 끝점만 */
  endpointOnly: boolean
  /** v1.0.2: 2점 모드 스냅 필터 — 첫 점과 같은 레이어만 */
  sameLayerOnly: boolean
  ortho: boolean
  /** v2.12: 현재 스냅 자력 반경(CSS px) — 설정 창 약 6 / 보통 10(기본) / 강 18 */
  snapRadiusPx: number
  unit: Unit
  insunits: number | null
  measurements: Measurement[]
  pending: MeasurePoint | null
  highlight: Point2 | null
  hiddenLayers: Set<string>
  snapRef: RefObject<SnapIndex | null>
  onTapPoint: (p: MeasurePoint) => void
  onLive: (live: LiveState | null) => void
  /** v1.0.2: 원터치 탭 — 도면 좌표와 허용 반경(도면 단위)을 넘긴다 */
  onPickEntity: (x: number, y: number, tol: number) => void
  /** v1.0.3: 이 창이 활성 창인가 (2분할에서 비활성 창을 누르는 첫 탭은 창 전환에만 쓴다) */
  paneActive?: boolean
  /** v1.0.3: 일반 보기 모드에서 도면을 콕 탭 → 그 위치의 선 레이어 액션 팝업 */
  onLayerTap?: (x: number, y: number, tol: number) => void
  /** v2.13: 2분할 보조 창이면 'sub-' — 오버레이·캔버스 testid 를 겹치지 않게 구분한다 */
  testIdPrefix?: string
}

interface Marker {
  key: string
  x: number
  y: number
  snap: SnapKind
}

/** v2.14: 측정 모드 1손가락 터치 제스처 — 제자리 길게 누르기(ms) → 루페 활성 (v2.11 1초 → v2.14 0.5초 단축) */
export const LONG_PRESS_MS = 500
/** v2.11: 롱프레스 전에 이만큼(CSS px) 움직이면 롱프레스 취소 + 1손가락 도면 이동(Pan) */
export const LONG_PRESS_MOVE_TOL = 10
/** v2.16: 터치 롱프레스 루페 활성 중 커서를 손가락보다 위로 띄우는 오프셋(CSS px) — 엄지에 가리지 않게 */
export const TOUCH_OFFSET_Y = 52
/** v2.16: 터치 루페 활성 중 드래그 감속 배율(×5 미세 조작) — 마우스·펜은 1.0× 유지
 *  v1.0.0: 0.5 → 0.75 완화(사용자 지시 "커서가 너무 늦게 따라온다" · "앱화하면서 0.75 해버려도되고") */
export const LOUPE_DRAG_SCALE = 0.75

/** v2.16: 터치 롱프레스 루페 진입 순간의 기준 좌표(캔버스 CSS px) — 위쪽 오프셋 + 0.75× 감속 기준점 */
interface TouchAnchor {
  pointerX: number
  pointerY: number
  cursorX: number
  cursorY: number
}

/** v2.16: 정밀 캡처 세션 — 마우스·펜은 touchAnchor=null (오프셋 0 · 1.0×), 터치는 롱프레스 진입 시 기준점 기록 */
interface CaptureSession {
  pointerId: number
  pointerType: string
  touchAnchor: TouchAnchor | null
}

/** 흰 테두리 정사각형 돋보기(루페) 크기(CSS px)와 확대 배율 */
const LOUPE_CSS = 148
/** v2.15: 루페 확대 배율 3 → 5 (사용자 선택 "×5 (볼트·작은 교차점 딱 맞추기 좋은 추천!)") */
export const LOUPE_ZOOM = 5
const LOUPE_MARGIN = 10
/** 상단 안내 바 아래에 루페를 둔다 */
const LOUPE_TOP = 54
/** v2.15: 루페 백킹 해상도 상한 DPR — LOUPE_CSS * Math.min(devicePixelRatio, 3) */
const LOUPE_MAX_DPR = 3
/** 루페 벡터 재렌더 RenderTarget 멀티샘플(MSAA) — 메인 캔버스(antialias:true)와 같은 선 가장자리 품질 */
const LOUPE_TARGET_SAMPLES = 4

/** v2.15: 루페 캔버스 백킹 해상도(px) = LOUPE_CSS * Math.min(devicePixelRatio, 3) */
export function loupeBackingSize(dprInput?: number): number {
  const raw = dprInput ?? (typeof window !== 'undefined' ? window.devicePixelRatio : 1)
  const ratio = Number.isFinite(raw) && raw > 0 ? raw : 1
  return Math.max(1, Math.round(LOUPE_CSS * Math.min(ratio, LOUPE_MAX_DPR)))
}

/** v2.15: 루페 벡터 재렌더 진단(검증용) — 모듈 전역 누적 · `window.__ttakdomyeonLoupe` 로도 읽힌다 */
export const loupeDiag = {
  vectorFrames: 0,
  fallbackFrames: 0,
  targetsCreated: 0,
  targetsDisposed: 0,
  lastMode: '' as '' | 'vector' | 'fallback',
  lastError: '',
  lastBacking: 0,
  lastZoom: LOUPE_ZOOM,
  lastCameraWidth: 0,
  lastCenter: { x: 0, y: 0 },
  /** v2.16: 마지막 computeAt 이 사용한 커서(캔버스 CSS px) · 포인터 종류 · 감속 배율 · 터치 기준점 */
  lastCursor: { x: 0, y: 0 },
  lastPointerType: '',
  lastDragScale: 1,
  lastAnchor: null as TouchAnchor | null,
}
if (typeof window !== 'undefined') {
  ;(window as unknown as Record<string, unknown>).__ttakdomyeonLoupe = loupeDiag
}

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
  const captureRef = useRef<CaptureSession | null>(null)
  // ---- v2.15: 루페 벡터 실렌더용 GPU 자원 + requestAnimationFrame 스로틀 ----
  const loupeCamRef = useRef<THREE.OrthographicCamera | null>(null)
  const loupeTargetRef = useRef<THREE.WebGLRenderTarget | null>(null)
  const loupePixelBufRef = useRef<Uint8Array | null>(null)
  const loupeImageDataRef = useRef<ImageData | null>(null)
  const loupeRafRef = useRef(0)
  const loupeQueuedRef = useRef<{ live: LiveState; cx: number; cy: number } | null>(null)
  const loupeFramesRef = useRef({ vector: 0, fallback: 0 })

  /** v2.15: 언마운트·뷰어 리셋 시 루페용 GPU 자원(WebGLRenderTarget · 카메라 · 픽셀 버퍼)을 dispose() */
  const disposeLoupeGpu = () => {
    const rt = loupeTargetRef.current
    if (rt) {
      try {
        rt.dispose()
        loupeDiag.targetsDisposed += 1
      } catch {
        /* 무시 */
      }
    }
    loupeTargetRef.current = null
    loupePixelBufRef.current = null
    loupeImageDataRef.current = null
    loupeCamRef.current = null
  }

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

  /**
   * v2.16: 포인터 클라이언트 좌표 → 측정 커서(캔버스 CSS px).
   *  - 마우스·펜(또는 캡처 없음): 포인터 그대로(오프셋 0 · 1.0×), 캔버스 밖이면 null.
   *  - 터치 롱프레스 루페: 진입 순간 기준점(anchor)에서 위로 TOUCH_OFFSET_Y(52px) 띄운 커서 +
   *    드래그 델타 × LOUPE_DRAG_SCALE(0.75). 화면 경계(0..width, 0..height)로 클램핑한다.
   */
  const resolveCursor = (clientX: number, clientY: number, session: CaptureSession | null): { cx: number; cy: number } | null => {
    const v = viewerRef.current
    if (!v) return null
    const rect = v.GetCanvas().getBoundingClientRect()
    const px = clientX - rect.left
    const py = clientY - rect.top
    const anchor = session?.pointerType === 'touch' ? session.touchAnchor : null
    if (anchor) {
      const cx = Math.min(rect.width, Math.max(0, anchor.cursorX + (px - anchor.pointerX) * LOUPE_DRAG_SCALE))
      const cy = Math.min(rect.height, Math.max(0, anchor.cursorY + (py - anchor.pointerY) * LOUPE_DRAG_SCALE))
      return { cx, cy }
    }
    if (px < 0 || py < 0 || px > rect.width || py > rect.height) return null
    return { cx: px, cy: py }
  }

  /** v1.0.2: 캔버스 좌표(캔버스 원점 기준 CSS px) → 도면 좌표 + 1 CSS px 당 도면 단위 (원터치 탭 선택용) */
  const tapWorldAtCanvas = (px: number, py: number): { wx: number; wy: number; unitsPerPx: number } | null => {
    const v = viewerRef.current
    if (!v) return null
    try {
      const rect = v.GetCanvas().getBoundingClientRect()
      if (px < 0 || py < 0 || px > rect.width || py > rect.height) return null
      const scene = v.CanvasToSceneCoord(px, py)
      const origin = v.GetOrigin()
      const wx = scene.x + (origin?.x ?? 0)
      const wy = scene.y + (origin?.y ?? 0)
      const s0 = v.CanvasToSceneCoord(0, 0)
      const s1 = v.CanvasToSceneCoord(1, 1)
      const unitsPerPx = Math.max(Math.abs(s1.x - s0.x), Math.abs(s1.y - s0.y)) || 1
      return { wx, wy, unitsPerPx }
    } catch {
      return null
    }
  }

  /** v1.0.2: 화면 포인터 위치 → 도면 좌표 + 1 CSS px 당 도면 단위 (원터치 탭 선택용) */
  const tapWorldAt = (clientX: number, clientY: number): { wx: number; wy: number; unitsPerPx: number } | null => {
    const v = viewerRef.current
    if (!v) return null
    const rect = v.GetCanvas().getBoundingClientRect()
    return tapWorldAtCanvas(clientX - rect.left, clientY - rect.top)
  }

  /** 화면 포인터 위치 → 도면 좌표 · OSNAP · ORTHO 후보 계산 (v2.16: 터치 루페는 위쪽 오프셋 + 0.75× 감속 커서를 쓴다) */
  const computeAt = (clientX: number, clientY: number, active: boolean, sessionOverride?: CaptureSession | null): { live: LiveState; cx: number; cy: number; corner: 'top-left' | 'top-right' } | null => {
    const p = propsRef.current
    const v = viewerRef.current
    if (!v) return null
    const session = sessionOverride !== undefined ? sessionOverride : captureRef.current
    const cur = resolveCursor(clientX, clientY, session)
    if (!cur) return null
    const { cx, cy } = cur
    const anchor = session?.pointerType === 'touch' ? session.touchAnchor : null
    loupeDiag.lastCursor = { x: cx, y: cy }
    loupeDiag.lastPointerType = session?.pointerType ?? ''
    loupeDiag.lastDragScale = anchor ? LOUPE_DRAG_SCALE : 1
    loupeDiag.lastAnchor = anchor ? { ...anchor } : null
    const scene = v.CanvasToSceneCoord(cx, cy)
    const origin = v.GetOrigin()
    const wx = scene.x + (origin?.x ?? 0)
    const wy = scene.y + (origin?.y ?? 0)
    // 화면 1 CSS px 에 해당하는 도면 단위
    const s0 = v.CanvasToSceneCoord(0, 0)
    const s1 = v.CanvasToSceneCoord(1, 1)
    const unitsPerPx = Math.max(Math.abs(s1.x - s0.x), Math.abs(s1.y - s0.y)) || 1
    const radiusPx = p.snapRadiusPx
    const tol = unitsPerPx * radiusPx
    // v1.0.2: 끝점만 · 같은 레이어(첫 점이 스냅된 레이어) 스냅 필터
    const sameLayerId = p.sameLayerOnly && p.pending ? (p.pending.layerId ?? null) : null
    const res = resolveMeasurePoint(p.snapRef.current, p.hiddenLayers, p.pending, wx, wy, tol, p.ortho, radiusPx, {
      endpointOnly: p.endpointOnly,
      sameLayerId,
    })
    const next: LiveState = { b: { x: res.x, y: res.y, snap: res.kind, layerId: res.layerId ?? undefined }, orthoLocked: res.orthoLocked, axis: res.axis, active }
    return { live: next, cx, cy, corner: loupeCornerFor(cx, cy) }
  }

  /**
   * v2.15 루페 벡터 실렌더 — 메인 dxf-viewer 와 **같은 Three.js scene · 같은 WebGLRenderer** 를 재사용해
   * 터치/커서 좌표 중심의 ×5 OrthographicCamera 로 오프스크린 WebGLRenderTarget 에 한 번 더 그린다.
   * (도면 재파싱 · 두 번째 dxf-viewer 씬 생성 없음 → 21MB 도면 메모리 2배 방지)
   * 루페 백킹 해상도는 LOUPE_CSS * Math.min(devicePixelRatio, 3).
   * 렌더러 손실 등으로 실패하면 false 를 돌려 drawImage 래스터 폴백으로 넘긴다.
   */
  const renderLoupeVector = (v: DxfViewer, ctx: CanvasRenderingContext2D, W: number, cx: number, cy: number): boolean => {
    const renderer = v.GetRenderer()
    const scene = v.GetScene()
    const mainCam = v.GetCamera()
    const glCanvas = v.GetCanvas()
    if (!renderer || !scene || !mainCam || !glCanvas) return false
    const glCtx = renderer.getContext()
    if (!glCtx || (typeof glCtx.isContextLost === 'function' && glCtx.isContextLost())) return false
    const pixelRatio = renderer.getPixelRatio() || 1
    const cssW = glCanvas.width / pixelRatio
    const cssH = glCanvas.height / pixelRatio
    if (!(cssW > 0) || !(cssH > 0)) return false
    const camZoom = mainCam.zoom || 1
    const unitsPerCssX = (mainCam.right - mainCam.left) / camZoom / cssW
    const unitsPerCssY = (mainCam.top - mainCam.bottom) / camZoom / cssH
    const unitsPerCss = Math.max(Math.abs(unitsPerCssX), Math.abs(unitsPerCssY))
    if (!(unitsPerCss > 0) || !Number.isFinite(unitsPerCss)) return false
    // 루페 중심 = 포인터의 캔버스 좌표를 메인 카메라로 씬 좌표에 투영한 위치
    const center = v.CanvasToSceneCoord(cx, cy)
    if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.y)) return false
    const half = (unitsPerCss * (LOUPE_CSS / LOUPE_ZOOM)) / 2
    let cam = loupeCamRef.current
    if (!cam) {
      cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 2)
      cam.position.z = 1
      loupeCamRef.current = cam
    }
    cam.left = -half
    cam.right = half
    cam.top = half
    cam.bottom = -half
    cam.zoom = 1
    cam.position.set(center.x, center.y, 1)
    cam.rotation.set(0, 0, 0)
    cam.updateMatrix()
    cam.updateMatrixWorld(true)
    cam.updateProjectionMatrix()
    let rt = loupeTargetRef.current
    if (!rt || rt.width !== W || rt.height !== W) {
      if (rt) {
        try {
          rt.dispose()
          loupeDiag.targetsDisposed += 1
        } catch {
          /* 무시 */
        }
      }
      rt = new THREE.WebGLRenderTarget(W, W, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
        type: THREE.UnsignedByteType,
        depthBuffer: false,
        stencilBuffer: false,
        samples: LOUPE_TARGET_SAMPLES,
      })
      rt.texture.generateMipmaps = false
      loupeTargetRef.current = rt
      loupePixelBufRef.current = new Uint8Array(W * W * 4)
      loupeImageDataRef.current = null
      loupeDiag.targetsCreated += 1
    }
    let buf = loupePixelBufRef.current
    if (!buf || buf.length !== W * W * 4) {
      buf = new Uint8Array(W * W * 4)
      loupePixelBufRef.current = buf
    }
    const prevTarget = renderer.getRenderTarget()
    try {
      renderer.setRenderTarget(rt)
      // 같은 씬 · 같은 렌더러로 루페 카메라를 1회 추가 렌더 (메인 캔버스는 건드리지 않는다)
      renderer.render(scene, cam)
      renderer.readRenderTargetPixels(rt, 0, 0, W, W, buf)
    } finally {
      try {
        renderer.setRenderTarget(prevTarget ?? null)
      } catch {
        /* 무시 */
      }
    }
    // readRenderTargetPixels 는 아래→위 순서 — 2D 캔버스용으로 위→아래 뒤집어 putImageData
    let img = loupeImageDataRef.current
    if (!img || img.width !== W || img.height !== W) {
      img = new ImageData(W, W)
      loupeImageDataRef.current = img
    }
    const dst = img.data
    const rowBytes = W * 4
    for (let y = 0; y < W; y++) {
      const srcOff = (W - 1 - y) * rowBytes
      dst.set(buf.subarray(srcOff, srcOff + rowBytes), y * rowBytes)
    }
    ctx.putImageData(img, 0, 0)
    loupeDiag.lastCameraWidth = cam.right - cam.left
    loupeDiag.lastCenter = { x: center.x, y: center.y }
    return true
  }

  /** v2.15 폴백: WebGL 씬 직접 렌더가 실패했을 때만 기존처럼 메인 캔버스를 drawImage 로 확대한다 */
  const drawLoupeRasterFallback = (v: DxfViewer, ctx: CanvasRenderingContext2D, gl: HTMLCanvasElement, rect: DOMRect, W: number, cx: number, cy: number) => {
    try {
      v.Render()
    } catch {
      /* 렌더러 손실 등은 무시 */
    }
    const scale = rect.width > 0 ? gl.width / rect.width : 1
    const regionCss = LOUPE_CSS / LOUPE_ZOOM
    const sw = regionCss * scale
    const sx = (cx - regionCss / 2) * scale
    const sy = (cy - regionCss / 2) * scale
    ctx.save()
    ctx.fillStyle = '#000000'
    ctx.fillRect(0, 0, W, W)
    try {
      ctx.drawImage(gl, sx, sy, sw, sw, 0, 0, W, W)
    } catch {
      /* 화면 복사 실패 시 십자선만이라도 그린다 */
    }
    ctx.restore()
  }

  /** 루페 캔버스에 현재 포인터 주변 도면을(벡터 실렌더) 확대해 그리고 십자선·진행 측정선·스냅 마커를 겹친다 */
  const drawLoupe = (res: { live: LiveState; cx: number; cy: number }) => {
    const lc = loupeCanvasRef.current
    const v = viewerRef.current
    if (!lc || !v) return
    const ctx = lc.getContext('2d')
    if (!ctx) return
    const gl = v.GetCanvas()
    const rect = gl.getBoundingClientRect()
    const W = loupeBackingSize()
    if (lc.width !== W || lc.height !== W) {
      lc.width = W
      lc.height = W
    }
    let vectorOk = false
    let errMsg = ''
    try {
      vectorOk = renderLoupeVector(v, ctx, W, res.cx, res.cy)
    } catch (err) {
      vectorOk = false
      errMsg = err instanceof Error ? err.message : String(err)
    }
    if (!vectorOk) drawLoupeRasterFallback(v, ctx, gl, rect, W, res.cx, res.cy)
    if (vectorOk) loupeFramesRef.current.vector += 1
    else loupeFramesRef.current.fallback += 1
    loupeDiag.lastMode = vectorOk ? 'vector' : 'fallback'
    loupeDiag.lastBacking = W
    if (errMsg) loupeDiag.lastError = errMsg
    lc.dataset.render = vectorOk ? 'vector' : 'fallback'
    lc.dataset.zoom = String(LOUPE_ZOOM)
    lc.dataset.backing = String(W)
    lc.dataset.vectorFrames = String(loupeFramesRef.current.vector)
    lc.dataset.fallbackFrames = String(loupeFramesRef.current.fallback)
    lc.dataset.sceneShared = vectorOk ? '1' : '0'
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
      let accent = '#D6DEE8'
      try {
        accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || accent
      } catch {
        /* 무시 */
      }
      ctx.strokeStyle = accent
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

  /** v2.15: 포인터 이동 중 루페 갱신은 requestAnimationFrame 으로 합쳐 한 프레임에 한 번만 그린다 */
  const scheduleLoupeDraw = (res: { live: LiveState; cx: number; cy: number }) => {
    loupeQueuedRef.current = res
    if (loupeRafRef.current) return
    loupeRafRef.current = requestAnimationFrame(() => {
      loupeRafRef.current = 0
      const q = loupeQueuedRef.current
      loupeQueuedRef.current = null
      if (!q || !captureRef.current) return
      drawLoupe(q)
    })
  }

  const applyLive = (res: { live: LiveState; cx: number; cy: number; corner: 'top-left' | 'top-right' }) => {
    liveRef.current = res.live
    setLive(res.live)
    setLoupeCorner(res.corner)
    propsRef.current.onLive(res.live)
    if (captureRef.current) {
      setLoupeOn(true)
      scheduleLoupeDraw(res)
    }
  }

  const clearLive = () => {
    liveRef.current = null
    setLive(null)
    setLoupeOn(false)
    propsRef.current.onLive(null)
  }

  // 측정 모드 포인터 상태 기계 (v2.11):
  //  - 마우스·펜: 누르면 즉시 정밀 포착 세션 시작 → 루페 표시 → 드래그 미세 조정 → pointerup 점 확정 (기존 유지)
  //  - 터치 1손가락 (상용 CAD 와 같은 제스처 구분):
  //      · 제자리 LONG_PRESS_MS(1000ms) 이상 꾹 누르기 → 루페 활성 + 정밀 스냅 포착 → 움직이면 미세 이동 → 손을 떼면 점 확정
  //      · 1초가 되기 전에 LONG_PRESS_MOVE_TOL(10px) 이상 움직임 → 롱프레스 취소 + OrbitControls 1손가락 도면 이동(Pan) (루페 안 뜸)
  //      · 1초 미만 짧은 탭(10px 미만) → 그 위치 점 확정
  //  - 터치 2손가락: 즉시 롱프레스·루페 취소 후 OrbitControls 핀치 줌/이동
  //
  //  OrbitControls 는 touchstart 를 받아야 1손가락 Pan 상태가 된다. 그래서 1손가락 터치의 touchstart 는 그대로 넘기고,
  //  롱프레스 대기·루페 활성 중에만 window 캡처 단계에서 touchmove 를 막아 도면이 끌려가지 않게 한다.
  //  Pan 단계(10px 이상 이동)가 되면 touchmove 를 통과시켜 OrbitControls 가 처음 누른 지점 기준으로 도면을 민다.
  useEffect(() => {
    const viewer = viewerRef.current
    if (!viewer || !viewerReady) return
    const canvas = viewer.GetCanvas()
    let raf = 0
    let queued: { x: number; y: number; active: boolean } | null = null

    // 터치 1손가락 제스처 상태 (v2.11)
    type TouchGesture =
      | { stage: 'idle' }
      | { stage: 'pending'; pointerId: number; startX: number; startY: number; lastX: number; lastY: number; timer: number }
      | { stage: 'loupe'; pointerId: number }
      | { stage: 'pan'; pointerId: number }
      | { stage: 'pinch' }
    let gesture: TouchGesture = { stage: 'idle' }
    // v1.0.2: 원터치 모드 탭 추적 — 짧은 제자리 탭(움직임 < LONG_PRESS_MOVE_TOL)이면 그 위치의 선을 고른다
    let tapCand: { pointerId: number; x: number; y: number; moved: boolean } | null = null
    // v1.0.3: 일반 보기 모드(측정 꺼짐) 콕 탭 추적 — 짧고 제자리인 탭이면 그 선의 레이어 팝업
    let plainTap: { pointerId: number; x: number; y: number; t: number; moved: boolean } | null = null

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
      // v2.16: 마우스·펜은 오프셋 0 · 1.0× (touchAnchor 없음)
      captureRef.current = { pointerId: e.pointerId, pointerType: e.pointerType, touchAnchor: null }
      setLoupeOn(true)
      const res = computeAt(e.clientX, e.clientY, true)
      if (res) applyLive(res)
    }

    const cancelCapture = () => {
      captureRef.current = null
      queued = null
      clearLive()
    }

    /**
     * v1.0.2 UI(1702): 원터치 캡처(꾹 누르기 루페 · 마우스 즉시 캡처) 종료 —
     * 루페 십자선 커서(터치면 손가락보다 52px 위 · 0.5× 감속) 위치에서 가장 가까운 선 하나를 고른다.
     */
    const finishOneTouch = (pointerId: number, clientX: number, clientY: number) => {
      const cap = captureRef.current
      if (!cap || cap.pointerId !== pointerId) return false
      queued = null
      const cur = resolveCursor(clientX, clientY, cap)
      captureRef.current = null
      clearLive()
      if (cur) {
        const hit = tapWorldAtCanvas(cur.cx, cur.cy)
        if (hit) propsRef.current.onPickEntity(hit.wx, hit.wy, hit.unitsPerPx * PICK_TOLERANCE_PX)
      }
      return true
    }

    /** 루페 캡처 세션 종료 — 손을 떼면(commit=true) 그 위치에 점 확정 (v2.16: 같은 touchAnchor 로 커서를 계산해 확정점도 동일 좌표) */
    const finishAt = (pointerId: number, clientX: number, clientY: number, commit: boolean) => {
      const cap = captureRef.current
      if (!cap || cap.pointerId !== pointerId) return false
      queued = null
      let res: { live: LiveState; cx: number; cy: number; corner: 'top-left' | 'top-right' } | null = null
      if (commit && propsRef.current.measureMode) res = computeAt(clientX, clientY, true, cap)
      captureRef.current = null
      if (res) propsRef.current.onTapPoint(res.live.b)
      clearLive()
      return true
    }

    /** 제자리 1초 홀드 → 루페 활성 + 정밀 스냅 포착 시작 */
    const activateLongPress = () => {
      if (gesture.stage !== 'pending') return
      const g = gesture
      if (!propsRef.current.measureMode) {
        gesture = { stage: 'idle' }
        return
      }
      gesture = { stage: 'loupe', pointerId: g.pointerId }
      // v2.16: 터치 롱프레스 진입 순간의 기준 커서(포인터보다 위로 TOUCH_OFFSET_Y)와 기준 손가락 좌표를 기록
      //        → 이후 드래그는 anchor 기준 0.75× 감속 · 상단/좌우 경계 클램핑
      let touchAnchor: TouchAnchor | null = null
      try {
        const rect = viewer.GetCanvas().getBoundingClientRect()
        const pointerX = Math.min(rect.width, Math.max(0, g.lastX - rect.left))
        const pointerY = Math.min(rect.height, Math.max(0, g.lastY - rect.top))
        touchAnchor = {
          pointerX,
          pointerY,
          cursorX: pointerX,
          cursorY: Math.min(rect.height, Math.max(0, pointerY - TOUCH_OFFSET_Y)),
        }
      } catch {
        touchAnchor = null
      }
      captureRef.current = { pointerId: g.pointerId, pointerType: 'touch', touchAnchor }
      try {
        navigator.vibrate?.(20)
      } catch {
        /* 햅틱 미지원 환경 */
      }
      setLoupeOn(true)
      const res = computeAt(g.lastX, g.lastY, true)
      if (res) applyLive(res)
    }

    /** 1초 전에 10px 이상 움직임 → 롱프레스 취소 + OrbitControls 1손가락 Pan 에 넘긴다 */
    const beginPan = (g: Extract<TouchGesture, { stage: 'pending' }>) => {
      window.clearTimeout(g.timer)
      gesture = { stage: 'pan', pointerId: g.pointerId }
      // 터치 시작 때 OrbitControls 에 touchstart 를 넘겼으므로 이제 touchmove 를 통과시키면 그대로 도면이 밀린다
    }

    // 캡처 단계(창)에서 먼저 받아 OrbitControls(같은 캔버스의 버블 리스너)보다 앞선다
    const onWinPointerDown = (e: PointerEvent) => {
      if (!propsRef.current.measureMode) {
        /* v1.0.3: 일반 보기 모드 — 도면을 콕 탭하면 그 선의 레이어 액션(이 레이어만 끄기/보기).
         * 드래그(이동) · 핀치 · 비활성 창 전환 탭은 제외한다.
         */
        plainTap = null
        if (!propsRef.current.onLayerTap) return
        if (propsRef.current.paneActive === false) return
        if (e.target !== canvas) return
        if (e.pointerType === 'mouse' && e.button !== 0) return
        if (!e.isPrimary) return
        plainTap = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), moved: false }
        return
      }
      if (e.target !== canvas) return
      // v1.0.2 원터치 측정: 짧은 탭 = 그 위치의 선 하나 선택.
      // v1.0.2 UI(1702): 원터치에서도 꾹 누르면(터치 0.5초 롱프레스) 2점 모드와 똑같이 루페(×5 확대경)로
      //   선 위를 정밀 조준하고, 손을 떼는 순간 루페 커서 위치의 선을 고른다. 마우스는 2점 모드처럼 누르는 즉시 루페.
      if (propsRef.current.measureKind === 'onetouch') {
        if (e.pointerType === 'mouse') {
          if (e.button !== 0) return
          if (e.shiftKey || e.ctrlKey || e.metaKey) return
        } else if (!e.isPrimary) {
          tapCand = null
          return
        }
        if (captureRef.current || gesture.stage !== 'idle') return
        tapCand = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, moved: false }
        if (e.pointerType === 'touch') {
          const pointerId = e.pointerId
          const startX = e.clientX
          const startY = e.clientY
          const timer = window.setTimeout(activateLongPress, LONG_PRESS_MS)
          gesture = { stage: 'pending', pointerId, startX, startY, lastX: startX, lastY: startY, timer }
          return
        }
        // 마우스·펜: 누르는 즉시 루페 캡처 (2점 모드 데스크톱과 동일)
        e.stopPropagation()
        e.preventDefault()
        startCapture(e)
        return
      }
      if (e.pointerType === 'touch') {
        // v2.11: 1손가락 터치는 즉시 캡처하지 않는다 — 롱프레스 타이머만 걸고,
        // OrbitControls 의 touchstart(1손가락 Pan 대기)는 그대로 받게 둔다.
        if (!e.isPrimary) return // 두 번째 손가락은 touchstart(2손가락)에서 핀치로 처리
        if (captureRef.current || gesture.stage !== 'idle') return
        const pointerId = e.pointerId
        const startX = e.clientX
        const startY = e.clientY
        const timer = window.setTimeout(activateLongPress, LONG_PRESS_MS)
        gesture = { stage: 'pending', pointerId, startX, startY, lastX: startX, lastY: startY, timer }
        return
      }
      // 마우스·펜: 기존처럼 즉시 정밀 포착 (데스크톱 회귀 없음)
      if (e.pointerType === 'mouse') {
        if (e.button !== 0) return // 가운데 버튼 등은 통과
        if (e.shiftKey || e.ctrlKey || e.metaKey) return // Shift+드래그 등은 팬/줌에 양보
      } else if (!e.isPrimary) {
        return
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
        // 두 손가락: 진행 중이던 롱프레스 타이머·루페 캡처를 즉시 취소하고 핀치 줌/이동은 OrbitControls 에 넘긴다
        tapCand = null
        if (gesture.stage === 'pending') window.clearTimeout(gesture.timer)
        if (captureRef.current) cancelCapture()
        gesture = { stage: 'pinch' }
        return
      }
      // 한 손가락: OrbitControls 가 touchstart(1손가락 Pan)를 받도록 막지 않는다.
      // 도면 이동은 onWinTouchMove 가 pending/loupe 인 동안에만 막는다.
    }

    const onWinTouchMove = (e: TouchEvent) => {
      if (!propsRef.current.measureMode) return
      if (e.target !== canvas) return
      // 롱프레스 대기/루페 활성 중에는 OrbitControls 에 touchmove 를 넘기지 않는다 → 도면이 끌려가지 않음
      if (gesture.stage === 'pending' || gesture.stage === 'loupe') {
        e.stopPropagation()
      }
    }

    const onWinTouchEnd = (e: TouchEvent) => {
      if (e.touches.length > 0) return
      if (gesture.stage === 'pending') {
        // touchend 가 pointerup 보다 먼저 오는 환경 대비 — 짧은 탭 확정
        window.clearTimeout(gesture.timer)
        const t = e.changedTouches[0]
        gesture = { stage: 'idle' }
        if (t && propsRef.current.measureMode) {
          if (propsRef.current.measureKind === 'onetouch') {
            // v1.0.2 UI(1702): 원터치 짧은 탭 — 그 위치의 선 하나 선택
            tapCand = null
            const hit = tapWorldAt(t.clientX, t.clientY)
            if (hit) propsRef.current.onPickEntity(hit.wx, hit.wy, hit.unitsPerPx * PICK_TOLERANCE_PX)
          } else {
            const res = computeAt(t.clientX, t.clientY, true)
            if (res) propsRef.current.onTapPoint(res.live.b)
          }
        }
        return
      }
      if (gesture.stage === 'loupe') {
        const t = e.changedTouches[0]
        const g = gesture
        gesture = { stage: 'idle' }
        if (t) {
          if (propsRef.current.measureKind === 'onetouch') {
            // v1.0.2 UI(1702): 원터치 롱프레스 루페 — 손을 떼면 루페 커서 위치의 선 선택
            tapCand = null
            finishOneTouch(g.pointerId, t.clientX, t.clientY)
          } else {
            finishAt(g.pointerId, t.clientX, t.clientY, true)
          }
        }
        return
      }
      if (gesture.stage === 'pinch' || gesture.stage === 'pan') gesture = { stage: 'idle' }
    }

    const onWinPointerMove = (e: PointerEvent) => {
      if (!propsRef.current.measureMode) {
        if (
          plainTap && e.pointerId === plainTap.pointerId &&
          Math.hypot(e.clientX - plainTap.x, e.clientY - plainTap.y) >= LONG_PRESS_MOVE_TOL
        ) {
          plainTap.moved = true
        }
        return
      }
      // v1.0.2 원터치: 탭 후보가 움직이면 탭 취소 (도면 팬/줌으로 통과)
      // v1.0.2 UI(1702): 롱프레스 대기·루페 캡처 중 이동은 아래 공통 경로(팬 전환 · 0.5× 미세 이동)로 흐른다
      if (propsRef.current.measureKind === 'onetouch') {
        if (tapCand && e.pointerId === tapCand.pointerId) {
          if (Math.hypot(e.clientX - tapCand.x, e.clientY - tapCand.y) >= LONG_PRESS_MOVE_TOL) tapCand.moved = true
        }
      }
      if (gesture.stage === 'pending') {
        if (e.pointerId !== gesture.pointerId) return
        gesture.lastX = e.clientX
        gesture.lastY = e.clientY
        const dist = Math.hypot(e.clientX - gesture.startX, e.clientY - gesture.startY)
        if (dist >= LONG_PRESS_MOVE_TOL) beginPan(gesture)
        return
      }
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
      if (!propsRef.current.measureMode) {
        const t = plainTap
        plainTap = null
        if (!t || t.pointerId !== e.pointerId || t.moved) return
        if (Math.hypot(e.clientX - t.x, e.clientY - t.y) >= LONG_PRESS_MOVE_TOL) return
        if (performance.now() - t.t > 400) return
        const hit = tapWorldAt(e.clientX, e.clientY)
        if (hit && propsRef.current.onLayerTap) propsRef.current.onLayerTap(hit.wx, hit.wy, hit.unitsPerPx * PICK_TOLERANCE_PX)
        return
      }
      // v1.0.2 원터치: 제자리 탭이면 그 지점에서 가장 가까운 선 하나를 고른다
      // v1.0.2 UI(1702): 꾹 누르기 루페 캡처 중이면 루페 커서 위치의 선을 고른다
      if (propsRef.current.measureKind === 'onetouch') {
        const t = tapCand
        tapCand = null
        if (!propsRef.current.measureMode) return
        if (captureRef.current && captureRef.current.pointerId === e.pointerId) {
          gesture = { stage: 'idle' }
          finishOneTouch(e.pointerId, e.clientX, e.clientY)
          return
        }
        if (gesture.stage === 'pending' && e.pointerId === gesture.pointerId) {
          // 터치 짧은 탭 — pointerup 이 touchend 보다 먼저 온 경우
          window.clearTimeout(gesture.timer)
          gesture = { stage: 'idle' }
          if (t && !t.moved) {
            const hit = tapWorldAt(e.clientX, e.clientY)
            if (hit) propsRef.current.onPickEntity(hit.wx, hit.wy, hit.unitsPerPx * PICK_TOLERANCE_PX)
          }
          return
        }
        if (gesture.stage === 'pan' && e.pointerId === gesture.pointerId) {
          gesture = { stage: 'idle' }
          return
        }
        if (gesture.stage === 'loupe' && e.pointerId === gesture.pointerId) {
          gesture = { stage: 'idle' }
          finishOneTouch(e.pointerId, e.clientX, e.clientY)
          return
        }
        if (!t || e.pointerId !== t.pointerId || t.moved) return
        const hit = tapWorldAt(e.clientX, e.clientY)
        if (hit) propsRef.current.onPickEntity(hit.wx, hit.wy, hit.unitsPerPx * PICK_TOLERANCE_PX)
        return
      }
      if (gesture.stage === 'pending' && e.pointerId === gesture.pointerId) {
        // 1초 미만 짧은 탭: 그 위치 점 확정 (스냅 적용)
        window.clearTimeout(gesture.timer)
        gesture = { stage: 'idle' }
        if (propsRef.current.measureMode) {
          const res = computeAt(e.clientX, e.clientY, true)
          if (res) propsRef.current.onTapPoint(res.live.b)
        }
        return
      }
      if (gesture.stage === 'loupe' && e.pointerId === gesture.pointerId) {
        gesture = { stage: 'idle' }
        finishAt(e.pointerId, e.clientX, e.clientY, true)
        return
      }
      if (gesture.stage === 'pan' && e.pointerId === gesture.pointerId) {
        gesture = { stage: 'idle' }
        return
      }
      if (!captureRef.current) return
      if (e.pointerId !== captureRef.current.pointerId) return
      finishAt(e.pointerId, e.clientX, e.clientY, true)
    }

    const onWinPointerCancel = (e: PointerEvent) => {
      tapCand = null
      if (!propsRef.current.measureMode) {
        plainTap = null
        return
      }
      if (gesture.stage === 'pending' && e.pointerId === gesture.pointerId) {
        window.clearTimeout(gesture.timer)
        gesture = { stage: 'idle' }
        return
      }
      if (gesture.stage === 'loupe' && e.pointerId === gesture.pointerId) {
        gesture = { stage: 'idle' }
        finishAt(e.pointerId, e.clientX, e.clientY, false)
        return
      }
      if (gesture.stage === 'pan' && e.pointerId === gesture.pointerId) {
        gesture = { stage: 'idle' }
        return
      }
      if (!captureRef.current) return
      if (e.pointerId !== captureRef.current.pointerId) return
      finishAt(e.pointerId, e.clientX, e.clientY, false)
    }

    const onCanvasLeave = () => {
      if (!captureRef.current && liveRef.current) clearLive()
    }

    window.addEventListener('pointerdown', onWinPointerDown, true)
    window.addEventListener('touchstart', onWinTouchStart, true)
    window.addEventListener('touchmove', onWinTouchMove, true)
    window.addEventListener('touchend', onWinTouchEnd, true)
    window.addEventListener('pointermove', onWinPointerMove, true)
    window.addEventListener('pointerup', onWinPointerUp, true)
    window.addEventListener('pointercancel', onWinPointerCancel, true)
    canvas.addEventListener('pointerleave', onCanvasLeave)
    return () => {
      window.removeEventListener('pointerdown', onWinPointerDown, true)
      window.removeEventListener('touchstart', onWinTouchStart, true)
      window.removeEventListener('touchmove', onWinTouchMove, true)
      window.removeEventListener('touchend', onWinTouchEnd, true)
      window.removeEventListener('pointermove', onWinPointerMove, true)
      window.removeEventListener('pointerup', onWinPointerUp, true)
      window.removeEventListener('pointercancel', onWinPointerCancel, true)
      canvas.removeEventListener('pointerleave', onCanvasLeave)
      if (raf) cancelAnimationFrame(raf)
      if (loupeRafRef.current) {
        cancelAnimationFrame(loupeRafRef.current)
        loupeRafRef.current = 0
      }
      loupeQueuedRef.current = null
      if (gesture.stage === 'pending') window.clearTimeout(gesture.timer)
      gesture = { stage: 'idle' }
      tapCand = null
      plainTap = null
      captureRef.current = null
      // v2.15: 뷰어가 바뀌거나 언마운트될 때 루페용 GPU 자원을 해제한다
      disposeLoupeGpu()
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

  // v1.0.2: 측정 방식(2점 ↔ 원터치)을 바꾸면 진행 중인 캡처·루페·후보를 비운다
  useEffect(() => {
    captureRef.current = null
    liveRef.current = null
    setLive(null)
    setLoupeOn(false)
  }, [props.measureKind])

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
  const lines: { key: string; a: Point2; b: Point2; label: string; mid: Point2; path?: Point2[] }[] = []

  for (let i = 0; i < props.measurements.length; i++) {
    const m = props.measurements[i]
    const pick = m.pick
    // v1.0.2: 원터치로 탭한 호·원은 곡선 경로로 그리고, 라벨은 실제 길이(호 길이·원 둘레)
    if (pick && pick.kind !== 'segment' && pick.cx !== undefined && pick.cy !== undefined && pick.radius !== undefined) {
      const cx = pick.cx
      const cy = pick.cy
      const r = pick.radius
      const a0 = pick.a0 ?? 0
      const span = pick.kind === 'circle' ? Math.PI * 2 : Math.max(0, (pick.a1 ?? a0) - a0)
      const N = pick.kind === 'circle' ? 64 : Math.max(8, Math.min(64, Math.ceil((span / (Math.PI * 2)) * 64)))
      const path: Point2[] = []
      for (let k = 0; k <= N; k++) {
        const ang = a0 + (span * k) / N
        const c = toCanvas({ x: cx + r * Math.cos(ang), y: cy + r * Math.sin(ang) })
        if (c) path.push(c)
      }
      const midAng = a0 + span / 2
      const mid = toCanvas({ x: cx + r * Math.cos(midAng), y: cy + r * Math.sin(midAng) })
      if (path.length < 2 || !mid) continue
      const mm = pick.length * unitInfo.factor
      lines.push({
        key: `m${i}`,
        a: path[0],
        b: path[path.length - 1],
        label: formatDistance(mm, props.unit),
        mid,
        path,
      })
      if (pick.kind === 'arc') {
        markers.push({ key: `ma${i}`, x: path[0].x, y: path[0].y, snap: m.a.snap })
        markers.push({ key: `mb${i}`, x: path[path.length - 1].x, y: path[path.length - 1].y, snap: m.b.snap })
      }
      continue
    }
    const a = toCanvas(m.a)
    const b = toCanvas(m.b)
    if (!a || !b) continue
    const dUnits = pick ? pick.length : Math.hypot(m.b.x - m.a.x, m.b.y - m.a.y)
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

  // v2.13: 2분할 보조 창은 'sub-' 접두사로 testid 를 구분한다 (기본 단일/주 창은 접두사 없음)
  const tp = props.testIdPrefix ?? ''
  const tid = (id: string) => `${tp}${id}`

  return (
    <>
      <div
        ref={containerRef}
        className={`viewer-canvas-host${props.measureMode ? ' is-measuring' : ''}`}
        data-testid={tid('viewer-host')}
      />
      <svg className="measure-overlay" aria-hidden="true" data-testid={tid('measure-overlay')}>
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
              {l.path ? (
                <polyline
                  className="ov-measure-path"
                  data-testid={tid('measure-entity-path')}
                  points={l.path.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
                />
              ) : (
                <line x1={l.a.x} y1={l.a.y} x2={l.b.x} y2={l.b.y} />
              )}
              <g className="ov-label" data-testid={tid('measure-line-label')} transform={`translate(${lx.toFixed(1)}, ${ly.toFixed(1)})`}>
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
          <g className="ov-live" data-testid={tid('measure-live-overlay')} data-ortho={live.orthoLocked ? '1' : '0'} data-axis={live.axis ?? ''} data-active={live.active ? '1' : '0'}>
            {pendingPos && (
              <>
                <line className="ov-live-line" x1={pendingPos.x} y1={pendingPos.y} x2={livePos.x} y2={livePos.y} />
                {liveLabel && (
                  <g className="ov-label ov-label-live" data-testid={tid('measure-live-label')} transform={`translate(${liveLabel.x.toFixed(1)}, ${liveLabel.y.toFixed(1)})`}>
                    <rect width={liveLabel.w} height={liveLabel.h} rx="6" />
                    <text x={liveLabel.w / 2} y="17" textAnchor="middle">
                      {liveLabel.text}
                    </text>
                  </g>
                )}
                {live.orthoLocked && (
                  <g className="ov-ortho-tag" data-testid={tid('measure-ortho-tag')} transform={`translate(${(livePos.x + 12).toFixed(1)}, ${(livePos.y - 26).toFixed(1)})`}>
                    <rect width="42" height="18" rx="4" />
                    <text x="21" y="13" textAnchor="middle">
                      직교
                    </text>
                  </g>
                )}
              </>
            )}
            <SnapMarker x={livePos.x} y={livePos.y} kind={live.b.snap} testId={tid('live-snap-marker')} className={live.active ? 'is-active' : ''} />
            {live.b.snap !== 'free' && (
              <SnapKindTag x={livePos.x} y={livePos.y} kind={live.b.snap} viewW={viewW} viewH={viewH} testId={tid('live-snap-label')} />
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
              data-testid={tid('measure-pending-label')}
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

      {/* v2.7 흰 테두리 정사각형 루페(돋보기) — v1.0.2 UI(1702): 원터치 모드에서도 꾹 누르면 표시한다 */}
      {props.measureMode && (
        <div
          ref={loupeBoxRef}
          className={`measure-loupe${loupeOn ? ' is-on' : ''}`}
          data-testid={tid('measure-loupe')}
          data-active={loupeOn ? '1' : '0'}
          data-corner={loupeCorner}
          data-zoom={LOUPE_ZOOM}
          data-snap={live?.b.snap ?? 'free'}
          data-snap-label={live && live.b.snap !== 'free' ? snapKindLabel(live.b.snap) : ''}
          data-ortho={live?.orthoLocked ? '1' : '0'}
          style={boxStyle}
          aria-hidden={!loupeOn}
        >
          {/* v2.15: 백킹 해상도 = LOUPE_CSS * Math.min(devicePixelRatio, 3) — drawLoupe 가 현재 DPR 로 맞춘다 */}
          <canvas ref={loupeCanvasRef} width={loupeBackingSize()} height={loupeBackingSize()} />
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
function SnapKindTag({ x, y, kind, viewW, viewH, testId }: { x: number; y: number; kind: SnapKind; viewW: number; viewH: number; testId?: string }) {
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
    <g className="ov-snap-tag" data-testid={testId ?? 'live-snap-label'} data-snap={kind} transform={`translate(${tx.toFixed(1)}, ${ty.toFixed(1)})`}>
      <rect width={w} height={h} rx="4" />
      <text x={w / 2} y="13" textAnchor="middle">
        {text}
      </text>
    </g>
  )
}

