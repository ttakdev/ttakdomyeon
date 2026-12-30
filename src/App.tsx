import { useCallback, useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import type { DxfViewer } from 'dxf-viewer'
import { assetUrl, FONT_PATHS, SAMPLE_DXF_PATH, TTAKGONGSU_STORE_URL } from './config'
import type { DrawingMeta, LayerInfo, LiveState, Measurement, MeasurePoint, Point2, SnapIndex, SnapStatusInfo, TextHit, TextIndex, Theme, Unit } from './types'
import { setViewerPixelRatio, useDxfViewer } from './lib/useDxfViewer'
import { convertDwgToDxf, createDxfWorker, drawingUnitToMm } from './lib/dwg'
import {
  findAuxSnap,
  findNearestSnap,
  measureMetrics,
  parseSnapStrength,
  resolveMeasurePoint,
  SNAP_STRENGTH_STORAGE_KEY,
  snapStrengthRadiusPx,
  type SnapStrength,
} from './lib/snap'
import { buildSnapIndexFromDxf, buildTextIndexFromDxf, readDxfHeaderQuick, type SnapLimits, type SnapRegion } from './lib/dxfScan'
import { formatSnapStatusLine, IDLE_SNAP_STATUS } from './lib/snapStatus'
import { detectDxfEncoding, looksLikeAsciiDxf, looksLikeDwg } from './lib/encoding'
import {
  VAULT_LIMITS,
  clearAllDrawings,
  computeStats,
  deleteDrawing,
  formatBytes,
  getDrawingBuffer,
  getDrawingMeta,
  getStorageStats,
  hashBuffer,
  isAutoSaveEnabled,
  listDrawings,
  saveDrawing,
  setAutoSaveEnabled,
  toggleFavorite,
  touchDrawing,
  updateViewState,
  type CameraState,
  type SavedDrawingMeta,
  type VaultStats,
} from './lib/storage'
import { Header } from './components/Header'
import { EmptyState } from './components/EmptyState'
import { ViewerStage, LONG_PRESS_MOVE_TOL, LONG_PRESS_MS } from './components/ViewerStage'
import { Toolbar } from './components/Toolbar'
import { MeasurePanel } from './components/MeasurePanel'
import { LayersSheet } from './components/LayersSheet'
import { SearchSheet } from './components/SearchSheet'
import { RecentSheet } from './components/RecentSheet'
import { InfoModal } from './components/InfoModal'
import { SettingsModal } from './components/SettingsModal'
import { Modal } from './components/Modal'
import { PromoSlimBar, TtakGongsuModal, TtakStoreNotice } from './components/Promo'
import { IconArchive, IconClose, IconStar } from './components/Icons'

interface BusyState {
  label: string
  progress: number | null
}

type LoadSource =
  | { type: 'sample'; name: string }
  | { type: 'file'; name: string; kind: 'dwg' | 'dxf'; file: File }
  | { type: 'vault'; meta: SavedDrawingMeta }

const FONT_URLS = FONT_PATHS.map((p) => assetUrl(p))
const MAX_FILE_BYTES = 300 * 1024 * 1024
/** 맞춤/초기 로드 여백 — FitView의 padding(전체 여유 비율)이라 0.16 → 좌우/상하 각 약 8% */
const FIT_PADDING = 0.16
/** v2.11: 뷰포트 우선 스냅 수집 — 현재 화면의 이 비율만큼 사방으로 여유를 둔 영역까지 한 번에 모은다 */
const SNAP_VIEW_MARGIN = 0.5
/** v2.11: 도면을 이동/확대한 뒤 뷰포트 밖으로 나가면 이만큼 쉬었다가 그 영역을 다시 모은다 */
const SNAP_REGION_DEBOUNCE_MS = 260
const VIEW_SAVE_DEBOUNCE_MS = 450
const STATE_SAVE_DEBOUNCE_MS = 400

function friendlyError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '')
  const low = raw.toLowerCase()
  if (low.includes('out of memory') || low.includes('outofmem') || low.includes('memory') || low.includes('allocation')) {
    return '도면이 너무 커서 메모리가 부족해요. 더 작은 도면이나 나뉜 도면으로 다시 시도해 주세요.'
  }
  if (low.includes('cannot parse group code') || low.includes('empty file') || low.includes('unexpected')) {
    return '도면 파일을 해석하지 못했어요. 손상되었거나 지원하지 않는 형식일 수 있어요.'
  }
  if (low.includes('worker')) {
    return '도면 처리 워커를 시작하지 못했어요. 페이지를 새로고침한 뒤 다시 시도해 주세요.'
  }
  if (low.includes('fetch') || low.includes('http')) {
    return '도면을 불러오는 중 문제가 생겼어요. 다시 시도해 주세요.'
  }
  return raw || '도면을 열지 못했어요. 다른 파일로 다시 시도해 주세요.'
}

/** 현재 카메라를 보관함에 저장할 수 있는 값으로 (씬 좌표 중심 + 보이는 가로 폭) */
function cameraOf(v: DxfViewer): CameraState | null {
  try {
    const cam = v.GetCamera()
    const width = (cam.right - cam.left) / cam.zoom
    if (!Number.isFinite(width) || width <= 0) return null
    const x = cam.position.x
    const y = cam.position.y
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null
    return { x: Number(x.toFixed(3)), y: Number(y.toFixed(3)), width: Number(width.toFixed(3)) }
  } catch {
    return null
  }
}

const EMPTY_STATS: VaultStats = computeStats([])

export function App() {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'))
  const { viewerRef, viewerReady, messagesRef } = useDxfViewer(containerRef, theme)

  const [drawing, setDrawing] = useState<DrawingMeta | null>(null)
  const [layers, setLayers] = useState<LayerInfo[]>([])
  const [hiddenLayers, setHiddenLayers] = useState<Set<string>>(new Set())
  const [textItems, setTextItems] = useState<TextHit[]>([])
  const [textIndexState, setTextIndexState] = useState<'idle' | 'loading' | 'ready'>('idle')
  const [textProgress, setTextProgress] = useState(0)
  const [snapProgress, setSnapProgress] = useState<number | null>(null)
  /** v2.9: 스냅 인덱스 빌드 상태 (idle/building/ready/truncated/error + 통계) */
  const [snapState, setSnapState] = useState<SnapStatusInfo>(IDLE_SNAP_STATUS)
  const snapStateRef = useRef<SnapStatusInfo>(IDLE_SNAP_STATUS)
  const [drawer, setDrawer] = useState<'layers' | 'search' | 'vault' | null>(null)

  // ---- 보관함(기기 내부 IndexedDB 전용) 상태 ----
  const [vaultItems, setVaultItems] = useState<SavedDrawingMeta[]>([])
  const [vaultStats, setVaultStats] = useState<VaultStats>(EMPTY_STATS)
  const [autoSave, setAutoSave] = useState<boolean>(() => isAutoSaveEnabled())
  const [currentVaultId, setCurrentVaultId] = useState<string | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)

  const [measureMode, setMeasureMode] = useState(false)
  const [unit, setUnit] = useState<Unit>(() => {
    try {
      const saved = localStorage.getItem('ttakdomyeon.unit')
      if (saved === 'mm' || saved === 'm' || saved === 'in') return saved
    } catch {
      /* 무시 */
    }
    return 'mm'
  })
  const [measurements, setMeasurements] = useState<Measurement[]>([])
  const [pending, setPending] = useState<MeasurePoint | null>(null)
  const pendingRef = useRef<MeasurePoint | null>(null)
  /** v2.7 실시간 측정 후보(OSNAP·ORTHO 적용) */
  const [live, setLive] = useState<LiveState | null>(null)
  const liveRef = useRef<LiveState | null>(null)
  liveRef.current = live
  /** 완료(✓)를 눌러 하단 실시간 값을 닫은 상태 */
  const [readoutClosed, setReadoutClosed] = useState(false)
  /** v2.7 직교(ORTHO) 스냅 — 기본 ON, 설정 창에서 켜고 끈다 */
  const [ortho, setOrtho] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ttakdomyeon.ortho') !== '0'
    } catch {
      return true
    }
  })
  const orthoRef = useRef(ortho)
  orthoRef.current = ortho
  /** v2.12 스냅 자력(민감도) — 약 6 / 보통 10(기본) / 강 18 CSS px, 설정 창에서 고른다 (사용자 확정 "6 10 18 좋다") */
  const [snapStrength, setSnapStrength] = useState<SnapStrength>(() => {
    try {
      return parseSnapStrength(localStorage.getItem(SNAP_STRENGTH_STORAGE_KEY))
    } catch {
      return 'normal'
    }
  })
  const snapStrengthRef = useRef(snapStrength)
  snapStrengthRef.current = snapStrength
  const snapRadiusPx = snapStrengthRadiusPx(snapStrength)
  const snapRadiusPxRef = useRef(snapRadiusPx)
  snapRadiusPxRef.current = snapRadiusPx
  /** v2.12 얇은 선 — 굵은 폴리라인(LWPOLYLINE/POLYLINE 폭)을 헤어라인 중심선으로 (기본 ON) */
  const [thinLines, setThinLines] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ttakdomyeon.thinLines') !== '0'
    } catch {
      return true
    }
  })
  const thinLinesRef = useRef(thinLines)
  thinLinesRef.current = thinLines
  const measureModeRef = useRef(measureMode)
  measureModeRef.current = measureMode
  const measurementsRef = useRef(measurements)
  measurementsRef.current = measurements
  const [highlight, setHighlight] = useState<Point2 | null>(null)
  const highlightTimer = useRef<number | null>(null)

  const [busy, setBusy] = useState<BusyState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef<number | null>(null)

  const [showInfo, setShowInfo] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [showTtak, setShowTtak] = useState(false)
  const [showNotice, setShowNotice] = useState(false)
  const [promoSlimDismissed, setPromoSlimDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('ttakdomyeon.promo-slim.dismissed') === '1'
    } catch {
      return false
    }
  })

  const [dragOver, setDragOver] = useState(false)
  const snapRef = useRef<SnapIndex | null>(null)
  /** 지연 인덱스(스냅·문자)를 만들 원본 DXF 바이트. 새 도면을 열면 바뀌고, 이전 스캔은 취소된다. */
  const dxfSourceRef = useRef<{ bytes: Uint8Array; encoding: string } | null>(null)
  const scanTokenRef = useRef(0)
  const snapBuildingRef = useRef<Promise<SnapIndex | null> | null>(null)
  const textBuildingRef = useRef<Promise<TextIndex | null> | null>(null)
  const textIndexRef = useRef<TextIndex | null>(null)
  const drawingRef = useRef<DrawingMeta | null>(null)
  drawingRef.current = drawing
  const textItemsRef = useRef<TextHit[]>([])
  textItemsRef.current = textItems
  const hiddenLayersRef = useRef<Set<string>>(hiddenLayers)
  hiddenLayersRef.current = hiddenLayers
  const themeRef = useRef<Theme>(theme)
  themeRef.current = theme
  const currentVaultIdRef = useRef<string | null>(null)
  /** 로드·맞춤·복원 중에는 viewChanged를 저장하지 않는다 */
  const suppressViewRef = useRef(false)
  const viewSaveTimer = useRef<number | null>(null)
  const stateSaveTimer = useRef<number | null>(null)
  /** React가 도면 화면(툴바·슬림 바)을 커밋한 뒤에 실행할 초기 시점 적용 요청 */
  const pendingViewRef = useRef<{ restore: CameraState | null; resolve: () => void } | null>(null)
  const [viewTick, setViewTick] = useState(0)
  /** 초기 시점/맞춤 적용 기록 (테스트·진단용) */
  const fitLogRef = useRef<string[]>([])

  // ---------------------------------------------------------------------------
  // 스냅·문자 인덱스 — 처음 필요할 때만 만든다 (열 때 수십만 엔티티를 훑지 않는다)
  // ---------------------------------------------------------------------------
  const updateSnapState = useCallback((next: SnapStatusInfo) => {
    snapStateRef.current = next
    setSnapState(next)
  }, [])

  /** v2.11: 현재 카메라가 보는 월드 영역(사각형) + 여유 마진 */
  const viewWorldRect = useCallback(
    (margin = SNAP_VIEW_MARGIN): SnapRegion | null => {
      const v = viewerRef.current
      if (!v) return null
      try {
        const c = v.GetCanvas()
        const w = c.clientWidth || c.width
        const h = c.clientHeight || c.height
        if (!(w > 0) || !(h > 0)) return null
        const o = v.GetOrigin()
        const ox = o?.x ?? 0
        const oy = o?.y ?? 0
        const pts = [v.CanvasToSceneCoord(0, 0), v.CanvasToSceneCoord(w, 0), v.CanvasToSceneCoord(0, h), v.CanvasToSceneCoord(w, h)]
        let minX = Infinity
        let minY = Infinity
        let maxX = -Infinity
        let maxY = -Infinity
        for (const p of pts) {
          const x = p.x + ox
          const y = p.y + oy
          if (!Number.isFinite(x) || !Number.isFinite(y)) return null
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
        if (!(maxX > minX) || !(maxY > minY)) return null
        const padX = (maxX - minX) * margin
        const padY = (maxY - minY) * margin
        return { minX: minX - padX, minY: minY - padY, maxX: maxX + padX, maxY: maxY + padY }
      } catch {
        return null
      }
    },
    [viewerRef]
  )

  /**
   * v2.9: 스냅 인덱스 빌드 실행 — 예외를 반드시 붙잡아 상태(error)로 남기고,
   * 결과가 상한에 걸렸으면 truncated 상태·통계를 표시한다. snapRef 가 조용히 null 로 남지 않는다.
   * v2.11: 현재 뷰포트 영역(+여유 마진) 안의 기하만 우선 수집한다 — 대형 도면에서 앞쪽에서 상한으로
   * 잘려 다른 구역이 통째로 누락되던 문제를 없앤다. (region: null 을 넘기면 전체 도면을 옛 방식으로 수집)
   */
  const runSnapBuild = useCallback(
    async (buildOpts?: { limits?: SnapLimits; debugFail?: string; region?: SnapRegion | null }): Promise<SnapIndex | null> => {
      const src = dxfSourceRef.current
      if (!src) return null
      const token = scanTokenRef.current
      const region = buildOpts?.region === undefined ? viewWorldRect(SNAP_VIEW_MARGIN) : buildOpts.region
      updateSnapState({ status: 'building', progress: 0, error: null, errorDetail: null, stats: null, points: null, segs: null, arcs: null })
      setSnapProgress(0)
      try {
        const snap = await buildSnapIndexFromDxf(src.bytes, src.encoding, {
          onProgress: (f) => {
            if (scanTokenRef.current !== token) return
            setSnapProgress(f)
            const prev = snapStateRef.current
            if (prev.status === 'building') {
              const next: SnapStatusInfo = { ...prev, progress: f }
              snapStateRef.current = next
              setSnapState(next)
            }
          },
          isCancelled: () => scanTokenRef.current !== token,
          limits: buildOpts?.limits,
          region,
          debugFail: buildOpts?.debugFail,
        })
        if (scanTokenRef.current !== token) return null
        snapRef.current = snap
        updateSnapState({
          status: snap.truncated ? 'truncated' : 'ready',
          progress: null,
          error: null,
          errorDetail: null,
          stats: snap.stats,
          points: snap.xs.length,
          segs: snap.segLayer.length,
          arcs: snap.arcLayer.length,
        })
        return snap
      } catch (err) {
        if (scanTokenRef.current !== token) return null
        const message = err instanceof Error ? err.message : String(err ?? '')
        const detail =
          err instanceof Error && err.stack
            ? err.stack
                .split('\n')
                .slice(0, 3)
                .map((s) => s.trim())
                .join(' | ')
            : null
        console.warn('[딱도면] 스냅 인덱스 생성 실패:', err)
        snapRef.current = null
        updateSnapState({
          status: 'error',
          progress: null,
          error: message || '알 수 없는 오류',
          errorDetail: detail,
          stats: null,
          points: null,
          segs: null,
          arcs: null,
        })
        return null
      } finally {
        if (scanTokenRef.current === token) setSnapProgress(null)
      }
    },
    [updateSnapState, viewWorldRect]
  )

  /** v2.11: 현재 뷰가 이미 수집된 영역 안에 있는지 */
  const viewCoveredBy = useCallback(
    (region: SnapRegion | null, view: SnapRegion): boolean => {
      if (!region) return true
      return view.minX >= region.minX && view.maxX <= region.maxX && view.minY >= region.minY && view.maxY <= region.maxY
    },
    []
  )

  const ensureSnapIndex = useCallback(async (): Promise<SnapIndex | null> => {
    const cur = snapRef.current
    if (cur) {
      // v2.11: 영역 기반 인덱스인데 카메라가 영역 밖으로 나갔으면 다시 모은다
      const view = cur.region ? viewWorldRect(0.05) : null
      if (!cur.region || !view || viewCoveredBy(cur.region, view)) return cur
    }
    if (snapBuildingRef.current) return snapBuildingRef.current
    if (!dxfSourceRef.current) return null
    const p = runSnapBuild()
    snapBuildingRef.current = p
    try {
      return await p
    } finally {
      if (snapBuildingRef.current === p) snapBuildingRef.current = null
    }
  }, [runSnapBuild, viewWorldRect, viewCoveredBy])

  // v2.11: 측정 모드에서 도면을 이동/확대해 현재 뷰가 수집 영역 밖으로 나가면 그 영역을 다시 모은다 (디바운스)
  useEffect(() => {
    const v = viewerRef.current
    if (!v || !viewerReady) return
    let timer = 0
    const scheduleCheck = () => {
      if (timer) window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        timer = 0
        if (!measureModeRef.current) return
        const cur = snapRef.current
        if (!cur || !cur.region) return
        const view = viewWorldRect(0.05)
        if (!view || viewCoveredBy(cur.region, view)) return
        if (snapBuildingRef.current) {
          scheduleCheck()
          return
        }
        const p = runSnapBuild()
        snapBuildingRef.current = p
        void p.finally(() => {
          if (snapBuildingRef.current === p) snapBuildingRef.current = null
        })
      }, SNAP_REGION_DEBOUNCE_MS)
    }
    const onView = () => {
      if (!measureModeRef.current) return
      const cur = snapRef.current
      if (!cur || !cur.region) return
      const view = viewWorldRect(0.05)
      if (!view || viewCoveredBy(cur.region, view)) return
      scheduleCheck()
    }
    v.Subscribe('viewChanged', onView)
    return () => {
      try {
        v.Unsubscribe('viewChanged', onView)
      } catch {
        /* 무시 */
      }
      if (timer) window.clearTimeout(timer)
    }
  }, [viewerReady, viewerRef, runSnapBuild, viewWorldRect, viewCoveredBy])

  const ensureTextIndex = useCallback(async (): Promise<TextIndex | null> => {
    if (textIndexRef.current) return textIndexRef.current
    if (textBuildingRef.current) return textBuildingRef.current
    const src = dxfSourceRef.current
    if (!src) return null
    const token = scanTokenRef.current
    setTextIndexState('loading')
    setTextProgress(0)
    const p = (async () => {
      try {
        const idx = await buildTextIndexFromDxf(src.bytes, src.encoding, {
          onProgress: (f) => {
            if (scanTokenRef.current === token) setTextProgress(f)
          },
          isCancelled: () => scanTokenRef.current !== token,
        })
        if (scanTokenRef.current !== token) return null
        textIndexRef.current = idx
        textItemsRef.current = idx.items
        setTextItems(idx.items)
        setTextIndexState('ready')
        // 메타의 문자 수도 실제 색인 결과로 맞춘다
        setDrawing((prev) => (prev && prev.textCount !== idx.items.length ? { ...prev, textCount: idx.items.length } : prev))
        return idx
      } finally {
        if (scanTokenRef.current === token) textBuildingRef.current = null
      }
    })()
    textBuildingRef.current = p
    return p
  }, [])

  // 테스트·디버깅용 핸들 (모든 처리는 기기 안에서 실행)
  useEffect(() => {
    const w = window as unknown as { __ttakdomyeon?: Record<string, unknown> }
    w.__ttakdomyeon = {
      getViewer: () => viewerRef.current,
      getMeta: () => drawingRef.current,
      getSnapCount: async () => (await ensureSnapIndex())?.xs.length ?? 0,
      getTextItems: async () => (await ensureTextIndex())?.items ?? [],
      getIndexState: () => ({
        snap: snapRef.current !== null,
        text: textIndexRef.current !== null ? 'ready' : textBuildingRef.current !== null ? 'loading' : 'idle',
        snapBuilding: snapBuildingRef.current !== null,
        textBuilding: textBuildingRef.current !== null,
        snapStatus: snapStateRef.current.status,
      }),
      /* v2.9 스냅 진단·오류 방어 검증용 */
      getSnapState: () => snapStateRef.current,
      getSnapStatusLine: () => formatSnapStatusLine(snapStateRef.current),
      formatSnapStatus: (st: Partial<SnapStatusInfo>) => formatSnapStatusLine({ ...IDLE_SNAP_STATUS, ...st }),
      debugSnapBuild: async (opts?: { limits?: SnapLimits; debugFail?: string; region?: SnapRegion | null }) => {
        if (!dxfSourceRef.current) return { ok: false, state: snapStateRef.current }
        const p = runSnapBuild(opts)
        snapBuildingRef.current = p
        try {
          const snap = await p
          return { ok: !!snap, state: snapStateRef.current }
        } finally {
          if (snapBuildingRef.current === p) snapBuildingRef.current = null
        }
      },
      getVaultId: () => currentVaultIdRef.current,
      getFitLog: () => fitLogRef.current.slice(-30),
      /* v2.7 정밀 측정 검증용 핸들 — 모두 기기 안 계산 */
      getMeasureState: () => ({
        measureMode: measureModeRef.current,
        pending: pendingRef.current,
        live: liveRef.current,
        measurements: measurementsRef.current,
        ortho: orthoRef.current,
      }),
      snapAtWorld: (x: number, y: number, tol: number) => findNearestSnap(snapRef.current, hiddenLayersRef.current, x, y, tol),
      /* v2.8 보조 스냅(수직·최근접) 검증용 */
      snapAuxAtWorld: (x: number, y: number, tol: number, p1: Point2 | null = null) => findAuxSnap(snapRef.current, hiddenLayersRef.current, x, y, tol, p1),
      getSnapRadiusPx: () => snapRadiusPxRef.current,
      /* v2.12: 스냅 자력(약/보통/강) · 얇은 선 모드 */
      getSnapStrength: () => snapStrengthRef.current,
      setSnapStrength: (s: SnapStrength) => handleChangeSnapStrength(s),
      getThinLines: () => thinLinesRef.current,
      setThinLines: (on: boolean) => handleToggleThinLines(on),
      /* v2.11: 1손가락 제스처 설정값 (롱프레스 ms · 이동 허용 px) */
      getGestureConfig: () => ({ longPressMs: LONG_PRESS_MS, moveTolPx: LONG_PRESS_MOVE_TOL }),
      /* v2.11: 현재 뷰포트 영역(여유 마진 포함) */
      getViewRegion: (margin = SNAP_VIEW_MARGIN) => viewWorldRect(margin),
      getSnapIndexStats: () => {
        const s = snapRef.current
        if (!s) return null
        return {
          points: s.xs.length,
          segs: s.segLayer.length,
          arcs: s.arcLayer.length,
          gridCells: s.grid.cols * s.grid.rows,
          offLayers: s.layerNames.filter((_, i) => s.layerOff[i] === 1),
          layers: s.layerNames,
          truncated: s.truncated,
          region: s.region ?? null,
          stats: s.stats,
        }
      },
      resolvePoint: (p1: Point2 | null, x: number, y: number, tol: number, orthoOn: boolean, radiusPx?: number) =>
        resolveMeasurePoint(snapRef.current, hiddenLayersRef.current, p1, x, y, tol, orthoOn, radiusPx ?? snapRadiusPxRef.current),
      measureMetrics: (a: Point2, b: Point2) => measureMetrics(a, b),
      vault: {
        list: listDrawings,
        stats: getStorageStats,
        limits: VAULT_LIMITS,
        save: saveDrawing,
        updateView: updateViewState,
      },
    }
  }, [viewerRef, ensureSnapIndex, ensureTextIndex, runSnapBuild, viewWorldRect])

  const showToast = useCallback((msg: string) => {
    setToast(msg)
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 3200)
  }, [])

  // -------------------------------------------------------------------------
  // 보관함 목록 새로고침
  // -------------------------------------------------------------------------
  const refreshVault = useCallback(async () => {
    try {
      const list = await listDrawings()
      setVaultItems(list)
      setVaultStats(computeStats(list))
    } catch (err) {
      console.warn('[딱도면] 보관함 목록을 읽지 못했어요:', err)
    }
  }, [])

  useEffect(() => {
    void refreshVault()
  }, [refreshVault])

  const setCurrentVault = useCallback((id: string | null) => {
    currentVaultIdRef.current = id
    setCurrentVaultId(id)
  }, [])

  const clearViewTimers = useCallback(() => {
    if (viewSaveTimer.current) {
      window.clearTimeout(viewSaveTimer.current)
      viewSaveTimer.current = null
    }
    if (stateSaveTimer.current) {
      window.clearTimeout(stateSaveTimer.current)
      stateSaveTimer.current = null
    }
  }, [])

  // -------------------------------------------------------------------------
  // 도면 열기 (샘플 / DXF / DWG / 보관함)
  // -------------------------------------------------------------------------
  const fitWithPadding = useCallback((padding = FIT_PADDING) => {
    const v = viewerRef.current
    if (!v) {
      fitLogRef.current.push('fit:no-viewer')
      return
    }
    try {
      const b = v.GetBounds()
      if (!b) {
        fitLogRef.current.push('fit:no-bounds')
        return
      }
      const o = v.GetOrigin()
      const ox = o?.x ?? 0
      const oy = o?.y ?? 0
      v.FitView(b.minX - ox, b.maxX - ox, b.minY - oy, b.maxY - oy, padding)
      const c = v.GetCanvas()
      fitLogRef.current.push(`fit:${padding} canvas=${c.width}x${c.height}`)
    } catch (err) {
      fitLogRef.current.push('fit:err:' + String(err))
    }
  }, [viewerRef])

  // 도면 화면(툴바·슬림 바)이 배치되어 캔버스 크기가 확정된 다음 시점에
  // 저장된 시점 복원 또는 여백 맞춤을 적용한다 (rAF 없이 레이아웃을 직접 읽는다).
  // 적용 직후 카메라를 검증해서, 레이아웃/리사이즈 타이밍이 어긋나면 잠시 뒤 다시 적용한다.
  useEffect(() => {
    const pending = pendingViewRef.current
    if (!pending) return
    pendingViewRef.current = null
    let attempt = 0
    const run = () => {
      attempt += 1
      const v = viewerRef.current
      const el = containerRef.current
      if (!v || !el) {
        pending.resolve()
        return
      }
      try {
        const w = Math.floor(el.clientWidth)
        const h = Math.floor(el.clientHeight)
        if (w > 0 && h > 0) v.SetSize(w, h)
      } catch {
        /* 무시 */
      }
      if (pending.restore) {
        try {
          v.SetView(new THREE.Vector3(pending.restore.x, pending.restore.y, 0), pending.restore.width)
        } catch {
          fitWithPadding()
        }
      } else {
        fitWithPadding()
      }
      let ok = false
      let detail = ''
      try {
        const cam = v.GetCamera()
        const width = (cam.right - cam.left) / cam.zoom
        let expected = width
        if (pending.restore) {
          expected = pending.restore.width
        } else {
          const b = v.GetBounds()
          const c = v.GetCanvas()
          if (b && c.clientHeight > 0) {
            const aspect = c.clientWidth / c.clientHeight
            expected = Math.max(b.maxX - b.minX, (b.maxY - b.minY) * aspect) * (1 + FIT_PADDING)
          }
        }
        ok = Math.abs(width - expected) / Math.max(1, expected) < 0.01
        detail = `w=${Math.round(width)} exp=${Math.round(expected)} host=${el.clientWidth}x${el.clientHeight}`
      } catch (err) {
        detail = 'err:' + String(err)
      }
      fitLogRef.current.push(`apply#${attempt} ok=${ok} ${detail}`)
      if (!ok && attempt < 3) {
        window.setTimeout(run, 120)
        return
      }
      pending.resolve()
    }
    run()
  }, [viewTick, fitWithPadding, viewerRef])

  const maybeSaveToVault = useCallback(
    async (file: File, meta: DrawingMeta) => {
      if (!isAutoSaveEnabled()) return
      let big = false
      try {
        if (file.size > VAULT_LIMITS.maxFileBytes) {
          showToast(`${Math.round(VAULT_LIMITS.maxFileBytes / 1024 / 1024)}MB를 넘어 자동 저장하지 않았어요. 지금 보시는 건 문제없어요.`)
          return
        }
        big = file.size > 3 * 1024 * 1024
        if (big) setBusy({ label: '보관함에 저장하는 중…', progress: null })
        // DWG 원본 버퍼는 워커로 넘어가 비워졌을 수 있어 파일에서 다시 읽는다 (기기 안에서만)
        const buffer = await file.arrayBuffer()
        const hash = await hashBuffer(buffer)
        const res = await saveDrawing({ fileName: file.name, kind: meta.kind === 'dwg' ? 'dwg' : 'dxf', buffer, hash })
        if (res.status === 'saved' || res.status === 'updated') {
          if (res.id) setCurrentVault(res.id)
          await refreshVault()
        } else if (res.status === 'too-large') {
          showToast(`${Math.round(VAULT_LIMITS.maxFileBytes / 1024 / 1024)}MB를 넘어 자동 저장하지 않았어요. 지금 보시는 건 문제없어요.`)
        } else if (res.status === 'favorites-full') {
          showToast(
            `보관함이 즐겨찾기 ${VAULT_LIMITS.maxCount}개로 가득 차 새 도면은 자동 저장하지 않았어요. 즐겨찾기를 해제하거나 지우면 저장돼요.`
          )
        } else if (res.status === 'quota-full') {
          showToast(
            `보관함 용량(최대 ${Math.round(VAULT_LIMITS.maxTotalBytes / 1024 / 1024)}MB)이 가득 차 자동 저장하지 않았어요. 오래된 도면을 지우면 다음부터 저장돼요.`
          )
        } else if (res.status === 'quota') {
          showToast('브라우저 저장 공간이 부족해 보관함에 저장하지 못했어요. 오래된 도면을 지우거나 브라우저 저장 공간을 비워 주세요.')
        } else if (res.status === 'error') {
          showToast('보관함에 저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요.')
        }
      } catch (err) {
        console.warn('[딱도면] 보관함 자동 저장 실패:', err)
        showToast('보관함에 저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요.')
      } finally {
        if (big) setBusy(null)
      }
    },
    [refreshVault, setCurrentVault, showToast]
  )

  async function loadRequest(src: LoadSource): Promise<boolean> {
    const viewer = viewerRef.current
    if (!viewer) {
      setError('뷰어가 아직 준비되지 않았어요. 잠시 후 다시 시도해 주세요.')
      return false
    }
    setError(null)
    setDrawer(null)
    clearViewTimers()
    suppressViewRef.current = true
    currentVaultIdRef.current = null
    setCurrentVaultId(null)

    const t0 = performance.now()
    setBusy({ label: src.type === 'file' && src.kind === 'dwg' ? 'DWG를 해석하는 중…' : '도면을 여는 중…', progress: null })
    try {
      let name = src.type === 'vault' ? src.meta.fileName : src.name
      let kind: 'dwg' | 'dxf' | 'sample' = src.type === 'sample' ? 'sample' : src.type === 'vault' ? src.meta.kind : src.kind
      let fileSize = 0
      let buffer: ArrayBuffer | null = null
      let dxfBytes: Uint8Array
      let dwgToDxfMs: number | undefined
      let vaultMeta: SavedDrawingMeta | null = null

      if (src.type === 'sample') {
        const res = await fetch(assetUrl(SAMPLE_DXF_PATH))
        if (!res.ok) throw new Error(`샘플 도면을 불러오지 못했어요 (HTTP ${res.status})`)
        dxfBytes = new Uint8Array(await res.arrayBuffer())
        fileSize = dxfBytes.length
      } else {
        if (src.type === 'vault') {
          vaultMeta = (await getDrawingMeta(src.meta.id)) ?? src.meta
          name = vaultMeta.fileName
          kind = vaultMeta.kind
          fileSize = vaultMeta.size
          buffer = await getDrawingBuffer(src.meta.id)
          if (!buffer) throw new Error('보관함에서 도면 데이터를 찾지 못했어요. 파일을 다시 열어 보관함에 저장해 주세요.')
        } else {
          buffer = await src.file.arrayBuffer()
          fileSize = src.file.size
        }
        if (kind === 'dwg') {
          if (!buffer || !looksLikeDwg(buffer)) {
            throw new Error('DWG 파일 형식이 아니에요. 확장자만 .dwg인 다른 파일일 수 있어요.')
          }
          const result = await convertDwgToDxf(buffer)
          dxfBytes = result.dxf
          dwgToDxfMs = result.convertMs
          setBusy({ label: '도면을 그리는 중…', progress: null })
        } else {
          if (!buffer) throw new Error('파일을 읽지 못했어요.')
          dxfBytes = new Uint8Array(buffer)
          if (!looksLikeAsciiDxf(dxfBytes)) {
            throw new Error('DXF 파일을 읽지 못했어요. ASCII DXF(텍스트) 파일인지 확인해 주세요.')
          }
        }
      }
      if (dxfBytes.length === 0) throw new Error('도면 파일이 비어 있어요.')

      const enc = detectDxfEncoding(dxfBytes)
      const vAny = viewer as unknown as { options: { fileEncoding: string } }
      vAny.options.fileEncoding = enc.encoding
      messagesRef.current = []
      /* 새 도면: 이전 도면의 스냅·문자 인덱스를 버리고 원본 바이트만 들고 있는다.
       * 인덱스는 측정·검색을 처음 쓸 때 scanTokenRef 가 같을 때만 지연 생성된다.
       */
      scanTokenRef.current += 1
      dxfSourceRef.current = { bytes: dxfBytes, encoding: enc.encoding }
      snapRef.current = null
      snapBuildingRef.current = null
      textBuildingRef.current = null
      textIndexRef.current = null
      textItemsRef.current = []
      setTextItems([])
      setTextIndexState('idle')
      setTextProgress(0)
      snapStateRef.current = IDLE_SNAP_STATUS
      setSnapState(IDLE_SNAP_STATUS)
      setSnapProgress(null)

      const blobUrl = URL.createObjectURL(new Blob([dxfBytes as unknown as BlobPart], { type: 'application/dxf' }))
      try {
        await viewer.Load({
          url: blobUrl,
          fonts: FONT_URLS,
          workerFactory: createDxfWorker,
          progressCbk: (phase, processed, total) => {
            if (phase === 'font') setBusy({ label: '한글 글꼴을 불러오는 중…', progress: null })
            else if (phase === 'parse') setBusy({ label: '도면을 해석하는 중…', progress: null })
            else if (phase === 'prepare') setBusy({ label: '도면을 그리는 중…', progress: null })
            else if (phase === 'fetch' && total > 0) {
              setBusy({ label: '도면을 여는 중…', progress: Math.max(0, Math.min(1, processed / total)) })
            }
          },
        })
      } finally {
        URL.revokeObjectURL(blobUrl)
      }

      /* parsedDxf 는 워커에서 복사해 오지 않는다(retainParsedDxf: false).
       * 엔티티/문자 수는 씬을 만들며 센 값(GetStats)을 쓰고, 헤더 값은 DXF 앞부분에서 읽는다.
       */
      const stats = viewer.GetStats()
      const quickHeader = readDxfHeaderQuick(dxfBytes)
      /* 대형 도면(수만 엔티티+)은 모바일 DPR 3에서 WebGL 셰이더 부하가 크므로 픽셀 비율을 낮춘다 */
      setViewerPixelRatio(viewer, stats.entityCount > 60000 ? 1.25 : 2)

      // 레이어 — 보관함에서 연 도면이면 저장된 숨김 레이어를 복원한다
      const layerList = Array.from(viewer.GetLayers(true)) as LayerInfo[]
      const savedVs = vaultMeta?.viewState ?? null
      const savedHidden = savedVs && Array.isArray(savedVs.hiddenLayers) ? savedVs.hiddenLayers : null
      const mappedLayers: LayerInfo[] = layerList.map((l) => {
        const visible = savedHidden ? !savedHidden.includes(l.name) : l.visible
        if (l.visible !== visible) viewer.ShowLayer(l.name, visible)
        return { ...l, visible }
      })
      setLayers(mappedLayers)
      setHiddenLayers(new Set(mappedLayers.filter((l) => !l.visible).map((l) => l.name)))

      pendingRef.current = null
      setPending(null)
      setMeasurements([])
      setMeasureMode(false)
      setLive(null)
      setReadoutClosed(false)
      setHighlight(null)

      const bounds = viewer.GetBounds()
      const insunits = quickHeader.insunits
      const acadver = quickHeader.acadver
      const meta: DrawingMeta = {
        fileName: name,
        kind,
        fileSize,
        encoding: enc.label,
        insunits,
        acadver,
        entityCount: stats.entityCount,
        textCount: stats.textCount,
        bounds: bounds ?? null,
        dwgToDxfMs,
        loadMs: Math.round(performance.now() - t0),
        warnings: [...messagesRef.current],
      }
      setDrawing(meta)
      viewer.SetClearColor(themeRef.current === 'dark' ? '#000000' : '#ffffff')

      // 저장된 배경이 있으면 복원
      const savedTheme = savedVs?.theme === 'light' || savedVs?.theme === 'dark' ? savedVs.theme : null
      if (savedTheme && savedTheme !== themeRef.current) setTheme(savedTheme)

      // 툴바·슬림 바가 배치되어 캔버스 크기가 확정된 다음 시점/맞춤을 적용한다
      const savedCam = savedVs?.camera ?? null
      const restoreCam =
        src.type === 'vault' &&
        savedCam &&
        Number.isFinite(savedCam.width) &&
        savedCam.width > 0 &&
        Number.isFinite(savedCam.x) &&
        Number.isFinite(savedCam.y)
          ? savedCam
          : null
      await new Promise<void>((resolve) => {
        pendingViewRef.current = { restore: restoreCam, resolve }
        setViewTick((t) => t + 1)
      })

      if (src.type === 'vault' && vaultMeta) {
        setCurrentVault(vaultMeta.id)
        void touchDrawing(vaultMeta.id)
          .then(() => refreshVault())
          .catch(() => undefined)
      } else if (src.type === 'file') {
        await maybeSaveToVault(src.file, meta)
      }

      setBusy(null)
      suppressViewRef.current = false
      if (meta.warnings.length > 0) {
        showToast(`도면을 열었어요 · 일부 요소는 표시하지 못했어요 (${meta.warnings.length}건)`)
      }
      return true
    } catch (err) {
      console.warn('[딱도면] 도면 열기 실패:', err)
      setBusy(null)
      suppressViewRef.current = false
      setError(friendlyError(err))
      return false
    }
  }

  const loadRequestRef = useRef(loadRequest)
  loadRequestRef.current = loadRequest

  const openFile = useCallback(
    async (file: File) => {
      const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
      if (ext !== 'dwg' && ext !== 'dxf') {
        setError(`DWG 또는 DXF 파일만 열 수 있어요. 선택한 파일: ${file.name}`)
        return
      }
      if (file.size === 0) {
        setError(`빈 파일이에요: ${file.name}`)
        return
      }
      if (file.size > MAX_FILE_BYTES) {
        setError(`${Math.round(MAX_FILE_BYTES / 1024 / 1024)}MB보다 큰 도면은 열지 못해요: ${file.name}`)
        return
      }
      try {
        await loadRequestRef.current({ type: 'file', name: file.name, kind: ext as 'dwg' | 'dxf', file })
      } catch (err) {
        setBusy(null)
        setError(friendlyError(err))
      }
    },
    []
  )
  const openFileRef = useRef(openFile)
  openFileRef.current = openFile

  const openSample = () => {
    void loadRequestRef.current({ type: 'sample', name: '배관 평면 샘플.dxf' })
  }

  const openVaultItem = useCallback((m: SavedDrawingMeta) => {
    void loadRequestRef.current({ type: 'vault', meta: m })
  }, [])

  // -------------------------------------------------------------------------
  // 보관함 동작 (즐겨찾기 · 삭제 · 전체 비우기 · 자동 저장 설정)
  // -------------------------------------------------------------------------
  const handleToggleFavorite = useCallback(
    async (id: string) => {
      try {
        const next = await toggleFavorite(id)
        if (next === null) {
          showToast('보관함에서 항목을 찾지 못했어요.')
          return
        }
        await refreshVault()
      } catch {
        showToast('즐겨찾기를 바꾸지 못했어요.')
      }
    },
    [refreshVault, showToast]
  )

  const handleDeleteVaultItem = useCallback(
    async (id: string) => {
      try {
        await deleteDrawing(id)
        if (currentVaultIdRef.current === id) setCurrentVault(null)
        await refreshVault()
      } catch {
        showToast('보관함에서 지우지 못했어요.')
      }
    },
    [refreshVault, setCurrentVault, showToast]
  )

  const handleConfirmClear = useCallback(async () => {
    try {
      await clearAllDrawings()
      setCurrentVault(null)
      setConfirmClear(false)
      await refreshVault()
      showToast('보관함을 비웠어요.')
    } catch {
      showToast('보관함을 비우지 못했어요.')
    }
  }, [refreshVault, setCurrentVault, showToast])

  const handleToggleAutoSave = useCallback(
    (on: boolean) => {
      setAutoSaveEnabled(on)
      setAutoSave(on)
      if (on) showToast('이 기기 자동 저장을 켰어요. 새로 여는 도면부터 보관함에 저장돼요.')
      else showToast('이 기기 자동 저장을 껐어요. 이미 저장된 도면은 그대로 남아 있어요.')
    },
    [showToast]
  )

  // -------------------------------------------------------------------------
  // 마지막 시점 · 레이어 · 배경 기억 (디바운스 후 IndexedDB meta만 갱신)
  // -------------------------------------------------------------------------
  const scheduleStateSave = useCallback(() => {
    if (!currentVaultIdRef.current || suppressViewRef.current) return
    if (stateSaveTimer.current) window.clearTimeout(stateSaveTimer.current)
    stateSaveTimer.current = window.setTimeout(() => {
      stateSaveTimer.current = null
      const id = currentVaultIdRef.current
      if (!id || suppressViewRef.current) return
      void updateViewState(id, { hiddenLayers: [...hiddenLayersRef.current], theme: themeRef.current })
        .then(() => refreshVault())
        .catch(() => undefined)
    }, STATE_SAVE_DEBOUNCE_MS)
  }, [refreshVault])

  useEffect(() => {
    const v = viewerRef.current
    if (!v || !viewerReady) return
    const onView = () => {
      if (!currentVaultIdRef.current || suppressViewRef.current) return
      if (viewSaveTimer.current) window.clearTimeout(viewSaveTimer.current)
      viewSaveTimer.current = window.setTimeout(() => {
        viewSaveTimer.current = null
        const id = currentVaultIdRef.current
        const vv = viewerRef.current
        if (!id || !vv || suppressViewRef.current) return
        const cam = cameraOf(vv)
        if (cam) {
          void updateViewState(id, { camera: cam })
            .then(() => refreshVault())
            .catch(() => undefined)
        }
      }, VIEW_SAVE_DEBOUNCE_MS)
    }
    v.Subscribe('viewChanged', onView)
    return () => {
      try {
        v.Unsubscribe('viewChanged', onView)
      } catch {
        /* 무시 */
      }
      if (viewSaveTimer.current) {
        window.clearTimeout(viewSaveTimer.current)
        viewSaveTimer.current = null
      }
    }
  }, [viewerReady, viewerRef, refreshVault])

  // -------------------------------------------------------------------------
  // 테마(배경 검정/흰색)
  // -------------------------------------------------------------------------
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      localStorage.setItem('ttakdomyeon.theme', theme)
    } catch {
      /* 무시 */
    }
    const metaEl = document.querySelector('meta[name="theme-color"]')
    metaEl?.setAttribute('content', theme === 'dark' ? '#0a0e14' : '#f4f7fb')
    const v = viewerRef.current
    if (v && viewerReady && drawing) {
      try {
        setLayers(Array.from(v.GetLayers(true)) as LayerInfo[])
      } catch {
        /* 무시 */
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme])

  useEffect(() => {
    try {
      localStorage.setItem('ttakdomyeon.unit', unit)
    } catch {
      /* 무시 */
    }
  }, [unit])

  // -------------------------------------------------------------------------
  // 드래그 & 드롭
  // -------------------------------------------------------------------------
  useEffect(() => {
    let depth = 0
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files')
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth += 1
      setDragOver(true)
    }
    const onOver = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault()
    }
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setDragOver(false)
    }
    const onDrop = (e: DragEvent) => {
      if (!e.dataTransfer?.files?.length) return
      e.preventDefault()
      depth = 0
      setDragOver(false)
      void openFileRef.current(e.dataTransfer.files[0])
    }
    window.addEventListener('dragenter', onEnter)
    window.addEventListener('dragover', onOver)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragenter', onEnter)
      window.removeEventListener('dragover', onOver)
      window.removeEventListener('dragleave', onLeave)
      window.removeEventListener('drop', onDrop)
    }
  }, [])

  // -------------------------------------------------------------------------
  // 뷰어 조작
  // -------------------------------------------------------------------------
  const handleFit = () => {
    if (!drawing) return
    fitWithPadding()
  }

  const handleToggleTheme = () => {
    const next: Theme = themeRef.current === 'dark' ? 'light' : 'dark'
    setTheme(next)
    if (currentVaultIdRef.current && !suppressViewRef.current) {
      if (stateSaveTimer.current) window.clearTimeout(stateSaveTimer.current)
      stateSaveTimer.current = window.setTimeout(() => {
        stateSaveTimer.current = null
        const id = currentVaultIdRef.current
        if (!id || suppressViewRef.current) return
        void updateViewState(id, { hiddenLayers: [...hiddenLayersRef.current], theme: next })
          .then(() => refreshVault())
          .catch(() => undefined)
      }, STATE_SAVE_DEBOUNCE_MS)
    }
  }

  const handleToggleLayer = (name: string, show: boolean) => {
    const v = viewerRef.current
    if (!v) return
    v.ShowLayer(name, show)
    setLayers((prev) => prev.map((l) => (l.name === name ? { ...l, visible: show } : l)))
    setHiddenLayers((prev) => {
      const next = new Set(prev)
      if (show) next.delete(name)
      else next.add(name)
      return next
    })
    scheduleStateSave()
  }

  const handleAllLayers = (show: boolean) => {
    const v = viewerRef.current
    if (!v) return
    for (const l of layers) {
      if (l.visible !== show) v.ShowLayer(l.name, show)
    }
    setLayers((prev) => prev.map((l) => ({ ...l, visible: show })))
    setHiddenLayers(show ? new Set() : new Set(layers.map((l) => l.name)))
    scheduleStateSave()
  }

  const handleBulkLayers = (names: string[], show: boolean) => {
    const v = viewerRef.current
    if (!v) return
    const set = new Set(names)
    for (const l of layers) {
      if (set.has(l.name) && l.visible !== show) v.ShowLayer(l.name, show)
    }
    setLayers((prev) => prev.map((l) => (set.has(l.name) ? { ...l, visible: show } : l)))
    setHiddenLayers((prev) => {
      const next = new Set(prev)
      for (const n of names) {
        if (show) next.delete(n)
        else next.add(n)
      }
      return next
    })
    scheduleStateSave()
  }

  const handleOpenSearch = () => {
    setDrawer('search')
    if (!textIndexRef.current) void ensureTextIndex()
  }

  const handleTapPoint = (p: MeasurePoint) => {
    if (pendingRef.current === null) {
      pendingRef.current = p
      setPending(p)
      setReadoutClosed(false)
      setLive(null)
    } else {
      const a = pendingRef.current
      pendingRef.current = null
      setPending(null)
      setMeasurements((prev) => [...prev, { a, b: p }])
      setReadoutClosed(false)
      setLive(null)
    }
  }

  /** ViewerStage 의 실시간 후보(OSNAP·ORTHO) 업데이트 */
  const handleLiveChange = useCallback((next: LiveState | null) => {
    setLive(next)
  }, [])

  const handleToggleMeasure = () => {
    setMeasureMode((m) => {
      if (m) {
        pendingRef.current = null
        setPending(null)
      } else if (!snapRef.current) {
        /* 스냅 포인트는 측정을 처음 켤 때만 만든다 */
        void ensureSnapIndex()
      }
      setLive(null)
      setReadoutClosed(false)
      return !m
    })
  }

  const handleClearMeasure = () => {
    pendingRef.current = null
    setPending(null)
    setMeasurements([])
    setLive(null)
    setReadoutClosed(true)
  }

  /** 하단 바 ×: 진행 중인 첫 점을 버리거나, 방금 완료한 측정을 삭제한다 */
  const handleMeasureCancel = () => {
    if (pendingRef.current) {
      pendingRef.current = null
      setPending(null)
      setLive(null)
      return
    }
    pendingRef.current = null
    setPending(null)
    setLive(null)
    setReadoutClosed(true)
    setMeasurements((prev) => prev.slice(0, -1))
  }

  /** 하단 바 ✓: 측정을 유지하고 실시간 값 표시를 닫는다 */
  const handleMeasureDone = () => {
    pendingRef.current = null
    setPending(null)
    setLive(null)
    setReadoutClosed(true)
  }

  const handleToggleOrtho = useCallback((on: boolean) => {
    setOrtho(on)
    try {
      localStorage.setItem('ttakdomyeon.ortho', on ? '1' : '0')
    } catch {
      /* 무시 */
    }
  }, [])

  /** v2.12: 설정 창 스냅 자력 3단계 (약 6 / 보통 10 / 강 18px) — localStorage 저장 */
  const handleChangeSnapStrength = useCallback((s: SnapStrength) => {
    setSnapStrength(s)
    try {
      localStorage.setItem(SNAP_STRENGTH_STORAGE_KEY, s)
    } catch {
      /* 무시 */
    }
  }, [])

  /** v2.12: 얇은 선 ON/OFF — 즉시 씬 가시성만 바꾸므로 재로드 없음 */
  const handleToggleThinLines = useCallback(
    (on: boolean) => {
      setThinLines(on)
      try {
        localStorage.setItem('ttakdomyeon.thinLines', on ? '1' : '0')
      } catch {
        /* 무시 */
      }
      try {
        viewerRef.current?.SetThinLines(on)
      } catch {
        /* 무시 */
      }
    },
    [viewerRef]
  )

  /** 뷰어가 준비되면 저장된 얇은 선 모드를 적용한다 (기본 ON) */
  useEffect(() => {
    const v = viewerRef.current
    if (!v || !viewerReady) return
    try {
      v.SetThinLines(thinLinesRef.current)
    } catch {
      /* 무시 */
    }
  }, [viewerReady, viewerRef])

  const handleSearchJump = (hit: TextHit) => {
    const v = viewerRef.current
    if (!v) return
    const o = v.GetOrigin()
    const ox = o?.x ?? 0
    const oy = o?.y ?? 0
    try {
      const cam = v.GetCamera()
      const curW = cam.right - cam.left
      const factor = drawingUnitToMm(drawing?.insunits ?? null).factor
      const target = Math.min(curW, Math.max(curW * 0.35, 1200 / factor))
      v.SetView(new THREE.Vector3(hit.x - ox, hit.y - oy, 0), target)
    } catch {
      /* 무시 */
    }
    setHighlight({ x: hit.x, y: hit.y })
    if (highlightTimer.current) window.clearTimeout(highlightTimer.current)
    highlightTimer.current = window.setTimeout(() => setHighlight(null), 3000)
    setDrawer(null)
  }

  const dismissPromoSlim = () => {
    setPromoSlimDismissed(true)
    try {
      sessionStorage.setItem('ttakdomyeon.promo-slim.dismissed', '1')
    } catch {
      /* 무시 */
    }
  }

  const handleTtakStoreClick = () => {
    if (/^https?:\/\//.test(TTAKGONGSU_STORE_URL)) {
      window.open(TTAKGONGSU_STORE_URL, '_blank', 'noopener,noreferrer')
      return
    }
    // 아직 공개 전(비공개 테스트) — 가짜 URL 대신 정직하게 안내
    setShowNotice(true)
  }

  const visibleLayers = layers.filter((l) => l.visible).length
  const snapStatusLine = formatSnapStatusLine(snapState)
  const showMeasurePanel = !!drawing && (measureMode || measurements.length > 0)
  const currentVaultMeta = currentVaultId ? vaultItems.find((m) => m.id === currentVaultId) ?? null : null
  const currentFavorite = currentVaultMeta?.favorite ?? false

  return (
    <div className={`app${dragOver ? ' is-dragover' : ''}`} data-testid="app-root">
      <Header onOpenFile={() => fileInputRef.current?.click()} onSample={openSample} onInfo={() => setShowInfo(true)} onSettings={() => setShowSettings(true)} busy={!!busy} />

      <main className="app-main">
        <div className="stage">
          <ViewerStage
            containerRef={containerRef}
            viewerRef={viewerRef}
            viewerReady={viewerReady}
            measureMode={measureMode}
            ortho={ortho}
            snapRadiusPx={snapRadiusPx}
            unit={unit}
            insunits={drawing?.insunits ?? null}
            measurements={measurements}
            pending={pending}
            highlight={highlight}
            hiddenLayers={hiddenLayers}
            snapRef={snapRef}
            onTapPoint={handleTapPoint}
            onLive={handleLiveChange}
          />

          {drawing && measureMode && (
            <div className="measure-guide" data-testid="measure-guide" role="status">
              <span className="measure-guide-text">{pending ? '2점 선택' : '1점 선택'}</span>
              <button type="button" className="measure-guide-close" onClick={handleToggleMeasure} aria-label="측정 모드 닫기" data-testid="measure-guide-close">
                <IconClose width={16} height={16} />
              </button>
            </div>
          )}

          {!drawing && (
            <EmptyState
              onOpenFile={() => fileInputRef.current?.click()}
              onSample={openSample}
              onTtakOpen={() => setShowTtak(true)}
              busy={!!busy}
              vaultItems={vaultItems}
              vaultStats={vaultStats}
              onOpenVault={openVaultItem}
              onToggleFavorite={(m) => void handleToggleFavorite(m.id)}
              onDeleteVaultItem={(m) => void handleDeleteVaultItem(m.id)}
              onClearVault={() => setConfirmClear(true)}
            />
          )}

          {drawing && !measureMode && (
            <div className="stage-fabs" data-testid="stage-fabs">
              {currentVaultId && (
                <button
                  type="button"
                  className={`fab fab-star${currentFavorite ? ' is-on' : ''}`}
                  onClick={() => void handleToggleFavorite(currentVaultId)}
                  aria-pressed={currentFavorite}
                  aria-label={currentFavorite ? '현재 도면 즐겨찾기 해제' : '현재 도면 즐겨찾기 추가'}
                  title={currentFavorite ? '즐겨찾기 해제' : '즐겨찾기 추가'}
                  data-testid="btn-star"
                >
                  <IconStar width={16} height={16} filled={currentFavorite} />
                  <span>{currentFavorite ? '즐겨찾기됨' : '즐겨찾기'}</span>
                </button>
              )}
              <button
                type="button"
                className="fab"
                onClick={() => setDrawer('vault')}
                aria-label="보관함 열기"
                title="이 기기 보관함"
                data-testid="btn-vault"
              >
                <IconArchive width={16} height={16} />
                <span>보관함</span>
              </button>
            </div>
          )}

          {showMeasurePanel && (
            <MeasurePanel
              unit={unit}
              onUnit={setUnit}
              insunits={drawing?.insunits ?? null}
              measurements={measurements}
              pending={pending}
              live={live}
              readoutClosed={readoutClosed}
              measureMode={measureMode}
              snapProgress={snapProgress}
              onClear={handleClearMeasure}
              onCancel={handleMeasureCancel}
              onDone={handleMeasureDone}
            />
          )}

          {busy && (
            <div className="busy-overlay" data-testid="busy-overlay" role="status" aria-live="polite">
              <div className="busy-card">
                <div className="spinner" aria-hidden />
                <div className="busy-label">{busy.label}</div>
                {typeof busy.progress === 'number' && (
                  <div className="busy-bar">
                    <span style={{ width: `${Math.round(busy.progress * 100)}%` }} />
                  </div>
                )}
              </div>
            </div>
          )}

          {error && (
            <div className="error-banner" role="alert" data-testid="error-banner">
              <span>{error}</span>
              <button type="button" onClick={() => setError(null)} aria-label="안내 닫기">
                <IconClose width={16} height={16} />
              </button>
            </div>
          )}

          {dragOver && (
            <div className="drop-overlay" aria-hidden>
              <div className="drop-card">
                <b>여기에 놓으면 도면이 열려요</b>
                <span>DWG · DXF · 기기 안에서만 처리</span>
              </div>
            </div>
          )}
        </div>

        {drawing && (
          <>
            <Toolbar
              theme={theme}
              measureMode={measureMode}
              visibleCount={visibleLayers}
              layerCount={layers.length}
              onFit={handleFit}
              onToggleTheme={handleToggleTheme}
              onLayers={() => setDrawer('layers')}
              onToggleMeasure={handleToggleMeasure}
              onSearch={handleOpenSearch}
            />
            {!promoSlimDismissed && <PromoSlimBar onOpen={() => setShowTtak(true)} onDismiss={dismissPromoSlim} />}
          </>
        )}
      </main>

      <input
        ref={fileInputRef}
        type="file"
        accept=".dwg,.dxf,application/acad,application/x-acad,image/vnd.dwg,application/dxf"
        className="visually-hidden-input"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void openFile(f)
        }}
        tabIndex={-1}
        aria-hidden="true"
        data-testid="file-input"
      />

      {drawer === 'layers' && (
        <LayersSheet layers={layers} onToggle={handleToggleLayer} onAll={handleAllLayers} onBulkToggle={handleBulkLayers} onClose={() => setDrawer(null)} />
      )}
      {drawer === 'search' && (
        <SearchSheet items={textItems} loading={textIndexState === 'loading'} progress={textProgress} onJump={handleSearchJump} onClose={() => setDrawer(null)} />
      )}
      {drawer === 'vault' && (
        <RecentSheet
          items={vaultItems}
          stats={vaultStats}
          onOpen={openVaultItem}
          onToggleFavorite={(m) => void handleToggleFavorite(m.id)}
          onDelete={(m) => void handleDeleteVaultItem(m.id)}
          onClearAll={() => setConfirmClear(true)}
          onClose={() => setDrawer(null)}
        />
      )}

      <InfoModal
        open={showInfo}
        onClose={() => setShowInfo(false)}
        meta={drawing}
        onTtakOpen={() => setShowTtak(true)}
        autoSave={autoSave}
        vaultStats={vaultStats}
        onToggleAutoSave={handleToggleAutoSave}
        onClearVault={() => setConfirmClear(true)}
      />
      <SettingsModal
        open={showSettings}
        onClose={() => setShowSettings(false)}
        ortho={ortho}
        onToggleOrtho={handleToggleOrtho}
        snapStrength={snapStrength}
        snapRadiusPx={snapRadiusPx}
        onChangeSnapStrength={handleChangeSnapStrength}
        thinLines={thinLines}
        onToggleThinLines={handleToggleThinLines}
        snapStatus={snapState}
        snapStatusLine={snapStatusLine}
      />
      <TtakGongsuModal open={showTtak} onClose={() => setShowTtak(false)} onStoreClick={handleTtakStoreClick} />
      <TtakStoreNotice open={showNotice} onClose={() => setShowNotice(false)} />

      {confirmClear && (
        <Modal title="저장된 파일 모두 지우기" onClose={() => setConfirmClear(false)} testId="vault-clear-modal" size="small" layer={120}>
          <div className="confirm-body">
            <p>
              이 기기 보관함에 저장된 도면 <b>{vaultStats.count}개</b>({formatBytes(vaultStats.totalBytes)})를 모두 지울까요?
            </p>
            <p className="confirm-sub">되돌릴 수 없어요. 원본 파일은 기기에 그대로 남아 있으니 필요할 때 다시 열 수 있어요.</p>
            <div className="confirm-actions">
              <button type="button" className="btn" onClick={() => setConfirmClear(false)} data-testid="vault-clear-cancel">
                취소
              </button>
              <button type="button" className="btn btn-danger" onClick={() => void handleConfirmClear()} data-testid="vault-clear-confirm">
                모두 지우기
              </button>
            </div>
          </div>
        </Modal>
      )}

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  )
}
