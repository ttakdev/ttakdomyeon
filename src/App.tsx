import { useCallback, useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { DxfViewer } from 'dxf-viewer'
import { assetUrl, FONT_PATHS, SAMPLE_DXF_PATH, TTAKGONGSU_STORE_URL } from './config'
import type { DrawingMeta, LayerInfo, LiveState, Measurement, MeasurePoint, MeasureModeKind, Point2, SnapIndex, SnapStatusInfo, TextHit, TextIndex, Theme, Unit } from './types'
import { setViewerPixelRatio, useDxfViewer } from './lib/useDxfViewer'
import { PALETTE_STORAGE_KEY, parsePalette, UI_PALETTES, type UiPalette } from './lib/theme'
import { convertDwgToDxf, createDxfWorker, drawingUnitToMm } from './lib/dwg'
import { dwgCacheStats, getDwgCache, putDwgCache } from './lib/dwgCache'
import {
  entityPickToMeasurement,
  findAuxSnap,
  findNearestSegment,
  findNearestSnap,
  measureMetrics,
  resolveMeasurePoint,
  SNAP_RADIUS_PX,
  type EntityPick,
} from './lib/snap'
import { buildSnapIndexFromDxf, buildTextIndexFromDxf, readDxfHeaderQuick, type SnapLimits, type SnapRegion } from './lib/dxfScan'
import { formatSnapStatusLine, IDLE_SNAP_STATUS } from './lib/snapStatus'
import {
  clearLayerSmart,
  learnLayerUse,
  loadLayerLearned,
  loadLayerPins,
  saveLayerLearned,
  saveLayerPins,
  type LayerLearned,
} from './lib/layerSmart'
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
import { ViewerStage, LONG_PRESS_MOVE_TOL, LONG_PRESS_MS, TOUCH_OFFSET_Y, LOUPE_DRAG_SCALE } from './components/ViewerStage'
import { Toolbar } from './components/Toolbar'
import { MeasurePanel } from './components/MeasurePanel'
import { LayersSheet } from './components/LayersSheet'
import { SearchSheet } from './components/SearchSheet'
import { RecentSheet } from './components/RecentSheet'
import { FolderPanel } from './components/FolderPanel'
import { FOLDER_GUIDE_TEXT, NativeHome } from './components/NativeHome'
import { NativeViewerHeader } from './components/NativeViewerHeader'
import {
  isNativeApp,
  nativeExitApp,
  nativeGetFolder,
  nativeOnFileOpened,
  nativeOnFileOpenProgress,
  nativeOnFileOpenRejected,
  nativePickFile,
  nativePickFolder,
  nativeReadFile,
  type NativeFileInfo,
} from './lib/native'
import { recordNativeRecent } from './lib/nativeRecent'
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
  /** v2.13: UI 포인트 색상 팔레트 4종 (기본 슬레이트) — 설정 창에서만 고른다 */
  const [palette, setPalette] = useState<UiPalette>(() => parsePalette(document.documentElement.dataset.palette ?? null))
  const paletteRef = useRef<UiPalette>(palette)
  paletteRef.current = palette
  const handleChangePalette = useCallback((p: UiPalette) => {
    setPalette(p)
    try {
      localStorage.setItem(PALETTE_STORAGE_KEY, p)
    } catch {
      /* 무시 */
    }
  }, [])

  const [drawing, setDrawing] = useState<DrawingMeta | null>(null)
  const [layers, setLayers] = useState<LayerInfo[]>([])
  const [hiddenLayers, setHiddenLayers] = useState<Set<string>>(new Set())
  /* v1.0.3: 레이어 스마트 정렬 — 별표(핀) 고정 · 클릭 학습 (localStorage 영속) */
  const [layerPins, setLayerPins] = useState<string[]>(() => loadLayerPins())
  const [layerLearned, setLayerLearned] = useState<LayerLearned>(() => loadLayerLearned())
  const layerLearnedRef = useRef<LayerLearned>(layerLearned)
  layerLearnedRef.current = layerLearned
  /** v1.0.3: 도면의 선을 콕 탭했을 때 뜨는 '이 레이어만 끄기 / 보기' 팝업 */
  const [layerTap, setLayerTap] = useState<{ pane: 'main' | 'sub'; name: string } | null>(null)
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
  // ---- v2.13: 2분할 보기 상태 (하단 바 분할 1탭 토글 · 활성 창) ----
  const [splitOn, setSplitOn] = useState(false)
  const splitOnRef = useRef(splitOn)
  splitOnRef.current = splitOn
  const [activePane, setActivePane] = useState<'main' | 'sub'>('main')
  const activePaneRef = useRef(activePane)
  activePaneRef.current = activePane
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
  /** v1.0.2: 측정 방식 — 2점(기본) · 원터치(탭한 선 하나) */
  const [measureKind, setMeasureKind] = useState<MeasureModeKind>('2pt')
  const measureKindRef = useRef<MeasureModeKind>(measureKind)
  measureKindRef.current = measureKind
  /** v1.0.2: 2점 모드 스냅 필터 — 끝점만(K_END) · 같은 레이어(첫 점 레이어) */
  const [endpointOnly, setEndpointOnly] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ttakdomyeon.snap.endpointOnly') === '1'
    } catch {
      return false
    }
  })
  const endpointOnlyRef = useRef(endpointOnly)
  endpointOnlyRef.current = endpointOnly
  const [sameLayerOnly, setSameLayerOnly] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ttakdomyeon.snap.sameLayer') === '1'
    } catch {
      return false
    }
  })
  const sameLayerOnlyRef = useRef(sameLayerOnly)
  sameLayerOnlyRef.current = sameLayerOnly
  /** v1.0.2: 원터치 모드 상단 안내 힌트 (잠시 표시 후 사라짐) */
  const [oneTouchHint, setOneTouchHint] = useState<string | null>(null)
  const oneTouchHintTimer = useRef<number | null>(null)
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
  /** v2.15: 스냅 자력(민감도) 6 CSS px 고정 — v2.12 의 약/보통/강 상태 · localStorage 읽기/쓰기 · 설정 창 선택 UI 제거 (과거 저장값이 남아 있어도 무시) */
  const snapRadiusPx = SNAP_RADIUS_PX
  /** v2.14: 얇은 선 — 항상 ON 고정 (과거 localStorage 값이 남아 있어도 무시 · 설정 창 토글 제거) */
  const thinLinesRef = useRef(true)
  const measureModeRef = useRef(measureMode)
  measureModeRef.current = measureMode
  const measurementsRef = useRef(measurements)
  measurementsRef.current = measurements
  const [highlight, setHighlight] = useState<Point2 | null>(null)
  const highlightTimer = useRef<number | null>(null)

  // ---- v2.13: 2분할 보조 창(두 번째 DxfViewer) — 분할 OFF 시 통째로 Destroy·해제 ----
  const subContainerRef = useRef<HTMLDivElement | null>(null)
  const subViewerRef = useRef<DxfViewer | null>(null)
  const [subViewerReady, setSubViewerReady] = useState(false)
  const subMessagesRef = useRef<string[]>([])
  const subFileInputRef = useRef<HTMLInputElement | null>(null)
  const [subDrawing, setSubDrawing] = useState<DrawingMeta | null>(null)
  const subDrawingRef = useRef<DrawingMeta | null>(null)
  subDrawingRef.current = subDrawing
  const [subLayers, setSubLayers] = useState<LayerInfo[]>([])
  const [subHiddenLayers, setSubHiddenLayers] = useState<Set<string>>(new Set())
  const subHiddenLayersRef = useRef<Set<string>>(new Set())
  subHiddenLayersRef.current = subHiddenLayers
  const [subMeasurements, setSubMeasurements] = useState<Measurement[]>([])
  const subMeasurementsRef = useRef<Measurement[]>([])
  subMeasurementsRef.current = subMeasurements
  const [subPending, setSubPending] = useState<MeasurePoint | null>(null)
  const subPendingRef = useRef<MeasurePoint | null>(null)
  const [subLive, setSubLive] = useState<LiveState | null>(null)
  const subLiveRef = useRef<LiveState | null>(null)
  subLiveRef.current = subLive
  const [subUnit, setSubUnit] = useState<Unit>(() => {
    try {
      const saved = localStorage.getItem('ttakdomyeon.unit.sub') ?? localStorage.getItem('ttakdomyeon.unit')
      if (saved === 'mm' || saved === 'm' || saved === 'in') return saved
    } catch {
      /* 무시 */
    }
    return 'mm'
  })
  const subUnitRef = useRef<Unit>(subUnit)
  subUnitRef.current = subUnit
  const [subHighlight, setSubHighlight] = useState<Point2 | null>(null)
  const subHighlightTimer = useRef<number | null>(null)
  const [subSnapState, setSubSnapState] = useState<SnapStatusInfo>(IDLE_SNAP_STATUS)
  const subSnapStateRef = useRef<SnapStatusInfo>(IDLE_SNAP_STATUS)
  const [subSnapProgress, setSubSnapProgress] = useState<number | null>(null)
  const subSnapRef = useRef<SnapIndex | null>(null)
  const subSnapTokenRef = useRef(0)
  const subSnapBuildingRef = useRef<Promise<SnapIndex | null> | null>(null)
  const subSourceRef = useRef<{ bytes: Uint8Array; encoding: string } | null>(null)
  /** 보조 창이 스스로 다른 파일을 열었는지 — 아니면 주 창 도면을 함께 보여 준다 */
  const subOwnFileRef = useRef(false)
  const [subBusy, setSubBusy] = useState<BusyState | null>(null)
  const subTextIndexRef = useRef<TextIndex | null>(null)
  const subTextBuildingRef = useRef<Promise<TextIndex | null> | null>(null)
  const [subTextItems, setSubTextItems] = useState<TextHit[]>([])
  const [subTextIndexState, setSubTextIndexState] = useState<'idle' | 'loading' | 'ready'>('idle')
  const [subTextProgress, setSubTextProgress] = useState(0)
  /** 주 창에서 새 도면을 열면 +1 — 보조 창이 같은 도면을 따라 열게 한다 */
  const [sourceVersion, setSourceVersion] = useState(0)
  const primarySourceMetaRef = useRef<{
    name: string
    kind: 'dwg' | 'dxf' | 'sample'
    fileSize: number
    encodingLabel: string
    insunits: number | null
    acadver: string | null
    dwgToDxfMs?: number
  } | null>(null)

  const [busy, setBusy] = useState<BusyState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef<number | null>(null)
  /** v1.0.4: 외부 앱(카톡 등)에서 연 도면을 앱 내부 캐시로 스트리밍 복사하는 동안의 진행률 */
  const [openProgress, setOpenProgress] = useState<{ name: string; percent: number } | null>(null)
  /** v1.0.4: 외부에서 연 도면을 보고 있고 도면 폴더가 아직 없을 때 — 얇은 1탭 「도면 폴더 연결하기」 안내 */
  const [viewerFolderHint, setViewerFolderHint] = useState(false)
  const [viewerFolderGuide, setViewerFolderGuide] = useState(false)
  /** v1.0.4: 방금 연 도면이 외부 앱(ACTION_VIEW/ACTION_SEND)에서 온 것인지 */
  const externalOpenRef = useRef(false)

  const [showInfo, setShowInfo] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  /** v1.0.1: Android 뒤로 가기 — 도면 닫기 확인 팝업 (v1.0.3: 로딩 시간 경고 문구만 제거하고 복원) */
  const [confirmCloseDrawing, setConfirmCloseDrawing] = useState(false)
  /** v1.0.1: Android 뒤로 가기 — 홈에서 앱 종료 확인 팝업 */
  const [confirmExit, setConfirmExit] = useState(false)
  /** v1.0.1: Android 앱 부팅 브랜드 로딩(스플래시) — show → fade → done */
  const [splashPhase, setSplashPhase] = useState<'show' | 'fade' | 'done'>(() => (isNativeApp() ? 'show' : 'done'))
  /** v1.0.1: Android 하드웨어/제스처 뒤로 가기 처리기 (MainActivity 가 window.__ttakHandleBack() 호출) */
  const backHandlerRef = useRef<() => boolean>(() => false)
  const [showTtak, setShowTtak] = useState(false)
  const [showNotice, setShowNotice] = useState(false)
  const [promoSlimDismissed, setPromoSlimDismissed] = useState<boolean>(() => {
    try {
      /* v1.0.1: Android 앱은 「현재 도면에만」 적용 — 저장하지 않고 도면마다 새로 노출 */
      if (isNativeApp()) return false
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
  /** showToast 를 앞쪽 보조 창 로직에서도 쓰기 위한 참조 (선언 순서 회피) */
  const showToastRef = useRef<(msg: string) => void>(() => {})
  /** v1.0.3(1-f): 마지막 DWG 열기가 변환 캐시를 맞혔는지 (진단·검증용) */
  const dwgCacheHitRef = useRef(false)
  /** v1.0.3(1-c): 레이어 스마트 정렬 초기화 횟수 — 레이어 시트가 '자주 본' 스냅샷을 비우게 */
  const [layerSmartResetTick, setLayerSmartResetTick] = useState(0)

  // ---------------------------------------------------------------------------
  // 스냅·문자 인덱스 — 처음 필요할 때만 만든다 (열 때 수십만 엔티티를 훑지 않는다)
  // ---------------------------------------------------------------------------
  const updateSnapState = useCallback((next: SnapStatusInfo) => {
    snapStateRef.current = next
    setSnapState(next)
  }, [])

  /** v2.11: 현재 카메라가 보는 월드 영역(사각형) + 여유 마진 — 뷰어를 인자로 받아 주/보조 창 모두 쓴다 */
  const viewWorldRectOf = useCallback((v: DxfViewer | null, margin = SNAP_VIEW_MARGIN): SnapRegion | null => {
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
  }, [])

  const viewWorldRect = useCallback(
    (margin = SNAP_VIEW_MARGIN): SnapRegion | null => viewWorldRectOf(viewerRef.current, margin),
    [viewWorldRectOf, viewerRef]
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

  // ---------------------------------------------------------------------------
  // v2.13: 2분할 보조 창 — 두 번째 DxfViewer 생명주기 · 스냅/문자 인덱스 · 파일 열기
  // ---------------------------------------------------------------------------
  /** 보조 창 뷰어 생성/해제 — 분할 OFF 시 Destroy() 로 WebGL·메모리 즉시 해제한다 */
  useEffect(() => {
    if (!splitOn) return
    const el = subContainerRef.current
    if (!el) return
    let viewer: DxfViewer | null = null
    try {
      viewer = new DxfViewer(el, {
        autoResize: true,
        clearColor: new THREE.Color(themeRef.current === 'dark' ? '#000000' : '#ffffff'),
        antialias: true,
        colorCorrection: true,
        blackWhiteInversion: true,
        retainParsedDxf: false,
        preserveDrawingBuffer: false,
      })
      setViewerPixelRatio(viewer, 2)
      const onMessage = (e: Event) => {
        const detail = (e as CustomEvent<{ message?: string; level?: string }>).detail
        if (detail && detail.message && (detail.level === 'warn' || detail.level === 'error')) {
          subMessagesRef.current.push(detail.message)
        }
      }
      viewer.Subscribe('message', onMessage)
      subViewerRef.current = viewer
      setSubViewerReady(true)
    } catch (err) {
      console.warn('[딱도면] 보조 뷰어를 만들지 못했어요:', err)
      showToastRef.current('보조 창을 열지 못했어요. 다시 시도해 주세요.')
      setSplitOn(false)
      return
    }
    return () => {
      try {
        viewer?.Destroy()
      } catch {
        /* 정리 중 오류는 무시 */
      }
      subViewerRef.current = null
      setSubViewerReady(false)
      // 분할 OFF: 보조 창의 인덱스·상태·메모리 참조를 모두 비운다
      subSnapTokenRef.current += 1
      subSnapRef.current = null
      subSnapBuildingRef.current = null
      subSnapStateRef.current = IDLE_SNAP_STATUS
      setSubSnapState(IDLE_SNAP_STATUS)
      setSubSnapProgress(null)
      subSourceRef.current = null
      subOwnFileRef.current = false
      subTextIndexRef.current = null
      subTextBuildingRef.current = null
      setSubTextItems([])
      setSubTextIndexState('idle')
      setSubTextProgress(0)
      subHiddenLayersRef.current = new Set()
      setSubHiddenLayers(new Set())
      setSubLayers([])
      subMeasurementsRef.current = []
      setSubMeasurements([])
      subPendingRef.current = null
      setSubPending(null)
      subLiveRef.current = null
      setSubLive(null)
      setSubHighlight(null)
      subDrawingRef.current = null
      setSubDrawing(null)
      setSubBusy(null)
      setActivePane('main')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [splitOn])

  /** 보조 창에 DXF 바이트를 열고 레이어·시점을 세팅한다 (같은 파일이면 주 창과 같은 바이트를 그대로 공유) */
  const subLoadBytes = useCallback(
    async (req: {
      bytes: Uint8Array
      encoding: string
      encodingLabel: string
      name: string
      kind: 'dwg' | 'dxf' | 'sample'
      fileSize: number
      insunits: number | null
      acadver: string | null
      dwgToDxfMs?: number
    }): Promise<boolean> => {
      const viewer = subViewerRef.current
      if (!viewer) return false
      const token = ++subSnapTokenRef.current
      subSourceRef.current = { bytes: req.bytes, encoding: req.encoding }
      subSnapRef.current = null
      subSnapBuildingRef.current = null
      subTextIndexRef.current = null
      subTextBuildingRef.current = null
      subSnapStateRef.current = IDLE_SNAP_STATUS
      setSubSnapState(IDLE_SNAP_STATUS)
      setSubSnapProgress(null)
      setSubTextItems([])
      setSubTextIndexState('idle')
      setSubTextProgress(0)
      subMessagesRef.current = []
      try {
        const vAny = viewer as unknown as { options: { fileEncoding: string } }
        vAny.options.fileEncoding = req.encoding
        viewer.SetClearColor(themeRef.current === 'dark' ? '#000000' : '#ffffff')
        const blobUrl = URL.createObjectURL(new Blob([req.bytes as unknown as BlobPart], { type: 'application/dxf' }))
        try {
          await viewer.Load({ url: blobUrl, fonts: FONT_URLS, workerFactory: createDxfWorker })
        } finally {
          URL.revokeObjectURL(blobUrl)
        }
        if (subViewerRef.current !== viewer || subSnapTokenRef.current !== token) return false
        const stats = viewer.GetStats()
        setViewerPixelRatio(viewer, stats.entityCount > 60000 ? 1.25 : 2)
        try {
          viewer.SetThinLines(thinLinesRef.current)
        } catch {
          /* 무시 */
        }
        const layerList = Array.from(viewer.GetLayers(false)) as LayerInfo[]
        const mapped: LayerInfo[] = layerList.map((l) => ({ ...l }))
        setSubLayers(mapped)
        const hidden = new Set(mapped.filter((l) => !l.visible).map((l) => l.name))
        subHiddenLayersRef.current = hidden
        setSubHiddenLayers(hidden)
        try {
          const b = viewer.GetBounds()
          const o = viewer.GetOrigin()
          const ox = o?.x ?? 0
          const oy = o?.y ?? 0
          if (b) viewer.FitView(b.minX - ox, b.maxX - ox, b.minY - oy, b.maxY - oy, FIT_PADDING)
        } catch {
          /* 무시 */
        }
        subMeasurementsRef.current = []
        setSubMeasurements([])
        subPendingRef.current = null
        setSubPending(null)
        subLiveRef.current = null
        setSubLive(null)
        const meta: DrawingMeta = {
          fileName: req.name,
          kind: req.kind,
          fileSize: req.fileSize,
          encoding: req.encodingLabel,
          insunits: req.insunits,
          acadver: req.acadver,
          entityCount: stats.entityCount,
          textCount: stats.textCount,
          bounds: null,
          dwgToDxfMs: req.dwgToDxfMs,
          loadMs: 0,
          warnings: [...subMessagesRef.current],
        }
        subDrawingRef.current = meta
        setSubDrawing(meta)
        return true
      } catch (err) {
        if (subViewerRef.current === viewer) console.warn('[딱도면] 보조 창 도면 열기 실패:', err)
        showToastRef.current('보조 창에서 도면을 열지 못했어요. 다른 파일로 다시 시도해 주세요.')
        return false
      }
    },
    []
  )

  /** 분할 ON · 주 창 도면이 바뀌면(보조 창이 다른 파일을 연 게 아니면) 보조 창이 같은 도면을 따라 연다 */
  useEffect(() => {
    if (!splitOn || !subViewerReady) return
    if (subOwnFileRef.current) return
    const src = dxfSourceRef.current
    const pm = primarySourceMetaRef.current
    if (!src || !pm) return
    setSubBusy({ label: '보조 창에 도면을 여는 중…', progress: null })
    void subLoadBytes({
      bytes: src.bytes,
      encoding: src.encoding,
      encodingLabel: pm.encodingLabel,
      name: pm.name,
      kind: pm.kind,
      fileSize: pm.fileSize,
      insunits: pm.insunits,
      acadver: pm.acadver,
      dwgToDxfMs: pm.dwgToDxfMs,
    }).finally(() => setSubBusy(null))
  }, [splitOn, subViewerReady, sourceVersion, subLoadBytes])

  /** 보조 창 뷰포트 우선 스냅 인덱스 빌드 */
  const runSubSnapBuild = useCallback(async (): Promise<SnapIndex | null> => {
    const src = subSourceRef.current
    const v = subViewerRef.current
    if (!src || !v) return null
    const token = subSnapTokenRef.current
    const region = viewWorldRectOf(v, SNAP_VIEW_MARGIN)
    subSnapStateRef.current = { status: 'building', progress: 0, error: null, errorDetail: null, stats: null, points: null, segs: null, arcs: null }
    setSubSnapState(subSnapStateRef.current)
    setSubSnapProgress(0)
    try {
      const snap = await buildSnapIndexFromDxf(src.bytes, src.encoding, {
        onProgress: (f) => {
          if (subSnapTokenRef.current !== token) return
          setSubSnapProgress(f)
          const prev = subSnapStateRef.current
          if (prev.status === 'building') {
            const next: SnapStatusInfo = { ...prev, progress: f }
            subSnapStateRef.current = next
            setSubSnapState(next)
          }
        },
        isCancelled: () => subSnapTokenRef.current !== token,
        region,
      })
      if (subSnapTokenRef.current !== token) return null
      subSnapRef.current = snap
      const next: SnapStatusInfo = {
        status: snap.truncated ? 'truncated' : 'ready',
        progress: null,
        error: null,
        errorDetail: null,
        stats: snap.stats,
        points: snap.xs.length,
        segs: snap.segLayer.length,
        arcs: snap.arcLayer.length,
      }
      subSnapStateRef.current = next
      setSubSnapState(next)
      return snap
    } catch (err) {
      if (subSnapTokenRef.current !== token) return null
      const message = err instanceof Error ? err.message : String(err ?? '')
      console.warn('[딱도면] 보조 창 스냅 인덱스 생성 실패:', err)
      subSnapRef.current = null
      const next: SnapStatusInfo = { status: 'error', progress: null, error: message || '알 수 없는 오류', errorDetail: null, stats: null, points: null, segs: null, arcs: null }
      subSnapStateRef.current = next
      setSubSnapState(next)
      return null
    } finally {
      if (subSnapTokenRef.current === token) setSubSnapProgress(null)
    }
  }, [viewWorldRectOf])

  const ensureSubSnapIndex = useCallback(async (): Promise<SnapIndex | null> => {
    const cur = subSnapRef.current
    if (cur) {
      const view = cur.region ? viewWorldRectOf(subViewerRef.current, 0.05) : null
      if (!cur.region || !view || viewCoveredBy(cur.region, view)) return cur
    }
    if (subSnapBuildingRef.current) return subSnapBuildingRef.current
    if (!subSourceRef.current || !subViewerRef.current) return null
    const p = runSubSnapBuild()
    subSnapBuildingRef.current = p
    try {
      return await p
    } finally {
      if (subSnapBuildingRef.current === p) subSnapBuildingRef.current = null
    }
  }, [runSubSnapBuild, viewWorldRectOf, viewCoveredBy])

  /** 보조 창 문자 인덱스 — 보조 창이 활성일 때 검색 */
  const ensureSubTextIndex = useCallback(async (): Promise<TextIndex | null> => {
    if (subTextIndexRef.current) return subTextIndexRef.current
    if (subTextBuildingRef.current) return subTextBuildingRef.current
    const src = subSourceRef.current
    if (!src) return null
    const token = subSnapTokenRef.current
    setSubTextIndexState('loading')
    setSubTextProgress(0)
    const p = (async () => {
      try {
        const idx = await buildTextIndexFromDxf(src.bytes, src.encoding, {
          onProgress: (f) => {
            if (subSnapTokenRef.current === token) setSubTextProgress(f)
          },
          isCancelled: () => subSnapTokenRef.current !== token,
        })
        if (subSnapTokenRef.current !== token) return null
        subTextIndexRef.current = idx
        setSubTextItems(idx.items)
        setSubTextIndexState('ready')
        setSubDrawing((prev) => (prev && prev.textCount !== idx.items.length ? { ...prev, textCount: idx.items.length } : prev))
        return idx
      } finally {
        if (subSnapTokenRef.current === token) subTextBuildingRef.current = null
      }
    })()
    subTextBuildingRef.current = p
    return p
  }, [])

  // 보조 창도 측정 중 도면을 이동/확대해 수집 영역 밖으로 나가면 그 영역을 다시 모은다
  useEffect(() => {
    const v = subViewerRef.current
    if (!v || !subViewerReady || !splitOn) return
    let timer = 0
    const scheduleCheck = () => {
      if (timer) window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        timer = 0
        if (!measureModeRef.current || activePaneRef.current !== 'sub') return
        const cur = subSnapRef.current
        if (!cur || !cur.region) return
        const view = viewWorldRectOf(subViewerRef.current, 0.05)
        if (!view || viewCoveredBy(cur.region, view)) return
        if (subSnapBuildingRef.current) {
          scheduleCheck()
          return
        }
        const p = runSubSnapBuild()
        subSnapBuildingRef.current = p
        void p.finally(() => {
          if (subSnapBuildingRef.current === p) subSnapBuildingRef.current = null
        })
      }, SNAP_REGION_DEBOUNCE_MS)
    }
    const onView = () => {
      if (!measureModeRef.current || activePaneRef.current !== 'sub') return
      const cur = subSnapRef.current
      if (!cur || !cur.region) return
      const view = viewWorldRectOf(subViewerRef.current, 0.05)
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
  }, [subViewerReady, splitOn, runSubSnapBuild, viewWorldRectOf, viewCoveredBy])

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
      /* v1.0.3(1-f): DWG→DXF 변환 캐시 진단 */
      getDwgCacheState: async () => ({ hit: dwgCacheHitRef.current, ...(await dwgCacheStats()) }),
      getFitLog: () => fitLogRef.current.slice(-30),
      /* v2.7 정밀 측정 검증용 핸들 — 모두 기기 안 계산 */
      getMeasureState: () => ({
        measureMode: measureModeRef.current,
        pending: pendingRef.current,
        live: liveRef.current,
        measurements: measurementsRef.current,
        ortho: orthoRef.current,
        kind: measureKindRef.current,
        endpointOnly: endpointOnlyRef.current,
        sameLayerOnly: sameLayerOnlyRef.current,
      }),
      /* v1.0.2: 원터치 선택 검증용 — 도면 좌표에서 가장 가까운 단일 선분·호·원 */
      pickAtWorld: (x: number, y: number, tol: number) => findNearestSegment(snapRef.current, hiddenLayersRef.current, x, y, tol),
      pickSubAtWorld: (x: number, y: number, tol: number) => findNearestSegment(subSnapRef.current, subHiddenLayersRef.current, x, y, tol),
      snapAtWorld: (x: number, y: number, tol: number) => findNearestSnap(snapRef.current, hiddenLayersRef.current, x, y, tol),
      /* v2.8 보조 스냅(수직·최근접) 검증용 */
      snapAuxAtWorld: (x: number, y: number, tol: number, p1: Point2 | null = null) => findAuxSnap(snapRef.current, hiddenLayersRef.current, x, y, tol, p1),
      /* v2.15: 스냅 자력 반경 6 CSS px 고정 (v2.12 약/보통/강 3단계 제거) */
      getSnapRadiusPx: () => SNAP_RADIUS_PX,
      /* v2.14: 얇은 선 모드 — 항상 ON 고정 */
      getThinLines: () => true,
      /* v2.11: 1손가락 제스처 설정값 (롱프레스 ms · 이동 허용 px) — v2.16: 터치 루페 위쪽 오프셋(52) · 드래그 감속(0.75×) */
      getGestureConfig: () => ({ longPressMs: LONG_PRESS_MS, moveTolPx: LONG_PRESS_MOVE_TOL, touchOffsetY: TOUCH_OFFSET_Y, loupeDragScale: LOUPE_DRAG_SCALE }),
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
      resolvePoint: (p1: Point2 | null, x: number, y: number, tol: number, orthoOn: boolean, radiusPx?: number, opts?: { endpointOnly?: boolean; sameLayerId?: number | null }) =>
        resolveMeasurePoint(snapRef.current, hiddenLayersRef.current, p1, x, y, tol, orthoOn, radiusPx ?? SNAP_RADIUS_PX, opts),
      measureMetrics: (a: Point2, b: Point2) => measureMetrics(a, b),
      /* v2.13: 2분할 보기 · UI 포인트 색상 팔레트 검증용 핸들 */
      getSplitState: () => ({
        splitOn: splitOnRef.current,
        activePane: activePaneRef.current,
        hasSubViewer: !!subViewerRef.current,
        subReady: !!subDrawingRef.current,
        subFileName: subDrawingRef.current?.fileName ?? null,
        subEntityCount: subDrawingRef.current?.entityCount ?? null,
        subOwnFile: subOwnFileRef.current,
        subSnapPoints: subSnapRef.current?.xs.length ?? null,
        subSnapStatus: subSnapStateRef.current.status,
        subHiddenLayers: [...subHiddenLayersRef.current],
      }),
      getPaneViewer: (pane: 'main' | 'sub') => (pane === 'sub' ? subViewerRef.current : viewerRef.current),
      setSplit: (on: boolean) => setSplitOn(on),
      activatePane: (pane: 'main' | 'sub') => {
        if (splitOnRef.current) setActivePane(pane)
      },
      getHiddenLayers: (pane: 'main' | 'sub' = 'main') => [...(pane === 'sub' ? subHiddenLayersRef.current : hiddenLayersRef.current)],
      getSubSnapState: () => subSnapStateRef.current,
      getSubSnapIndexStats: () => {
        const s = subSnapRef.current
        if (!s) return null
        return {
          points: s.xs.length,
          segs: s.segLayer.length,
          arcs: s.arcLayer.length,
          layers: s.layerNames,
          truncated: s.truncated,
          region: s.region ?? null,
          stats: s.stats,
        }
      },
      getSubMeasureState: () => ({
        measureMode: measureModeRef.current,
        pending: subPendingRef.current,
        live: subLiveRef.current,
        measurements: subMeasurementsRef.current,
        unit: subUnitRef.current,
      }),
      getSubUnit: () => subUnitRef.current,
      getSubInsunits: () => subDrawingRef.current?.insunits ?? null,
      resolveSubPoint: (p1: Point2 | null, x: number, y: number, tol: number, orthoOn: boolean, radiusPx?: number, opts?: { endpointOnly?: boolean; sameLayerId?: number | null }) =>
        resolveMeasurePoint(subSnapRef.current, subHiddenLayersRef.current, p1, x, y, tol, orthoOn, radiusPx ?? SNAP_RADIUS_PX, opts),
      getPalette: () => paletteRef.current,
      setPalette: (p: UiPalette) => handleChangePalette(p),
      getPaletteDefs: () => UI_PALETTES,
      vault: {
        list: listDrawings,
        stats: getStorageStats,
        limits: VAULT_LIMITS,
        save: saveDrawing,
        updateView: updateViewState,
      },
    }
  }, [viewerRef, ensureSnapIndex, ensureTextIndex, runSnapBuild, viewWorldRect, handleChangePalette])

  const showToast = useCallback((msg: string) => {
    setToast(msg)
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 3200)
  }, [])
  showToastRef.current = showToast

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
    setActivePane('main')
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
          /* v1.0.3(1-f): 같은 내용(해시 같음)의 변환 결과(DXF)가 로컬 캐시에 있으면 LibreDWG
           * 변환을 건너뛴다 — 두 번째 열기부터 빨라진다. 캐시를 못 쓰면 기존 변환 경로.
           */
          let hash: string | null = null
          let cached: ArrayBuffer | null = null
          try {
            hash = await hashBuffer(buffer)
            cached = await getDwgCache(hash)
          } catch {
            cached = null
          }
          if (cached && cached.byteLength > 0) {
            dxfBytes = new Uint8Array(cached)
            dwgToDxfMs = 0
            dwgCacheHitRef.current = true
            setBusy({ label: '도면을 그리는 중…', progress: null })
          } else {
            dwgCacheHitRef.current = false
            const result = await convertDwgToDxf(buffer)
            dxfBytes = result.dxf
            dwgToDxfMs = result.convertMs
            setBusy({ label: '도면을 그리는 중…', progress: null })
            if (hash) {
              try {
                await putDwgCache(hash, dxfBytes.slice().buffer, name)
              } catch {
                /* 캐시 저장 실패 — 다음에도 그냥 변환한다 */
              }
            }
          }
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
            /* v1.0.3(1-f): 해석·그리기 단계도 진행률(%)을 보여 준다 — 큰 도면에서 스피너가 멈춘
             * 것처럼 보이지 않게. total 이 없으면(단계 시작 신호) 퍼센트 없이 단계 이름만.
             */
            const pct = total > 0 ? Math.max(0, Math.min(100, Math.round((processed / total) * 100))) : null
            const frac = pct === null ? null : pct / 100
            if (phase === 'font') setBusy({ label: '한글 글꼴을 불러오는 중…', progress: null })
            else if (phase === 'parse') setBusy({ label: pct === null ? '도면을 해석하는 중…' : `도면을 해석하는 중 ${pct}%`, progress: frac })
            else if (phase === 'prepare') setBusy({ label: pct === null ? '도면을 그리는 중…' : `도면을 그리는 중 ${pct}%`, progress: frac })
            else if (phase === 'instantiate') setBusy({ label: pct === null ? '도면을 표시하는 중…' : `도면을 표시하는 중 ${pct}%`, progress: frac })
            else if (phase === 'fetch') setBusy({ label: pct === null ? '도면을 여는 중…' : `도면을 여는 중 ${pct}%`, progress: frac })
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
      /* v2.13: 보조 창이 같은 도면을 따라 열 수 있게 원본 바이트 메타를 기록한다 */
      primarySourceMetaRef.current = {
        name,
        kind,
        fileSize,
        encodingLabel: enc.label,
        insunits: quickHeader.insunits,
        acadver: quickHeader.acadver,
        dwgToDxfMs,
      }
      setSourceVersion((v) => v + 1)
      /* 대형 도면(수만 엔티티+)은 모바일 DPR 3에서 WebGL 셰이더 부하가 크므로 픽셀 비율을 낮춘다 */
      setViewerPixelRatio(viewer, stats.entityCount > 60000 ? 1.25 : 2)

      // 레이어 — 보관함에서 연 도면이면 저장된 숨김 레이어를 복원한다
      // v1.0.3: 빈 레이어(객체 0개)도 받아서 접힘 섹션에 넣는다 — GetLayers(false)
      const layerList = Array.from(viewer.GetLayers(false)) as LayerInfo[]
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
      setLayerTap(null)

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
      /* v1.0.1: Android 앱 — 새 도면을 열면 닫았던 딱공수 배너를 다시 보여 준다 */
      if (isNativeApp()) setPromoSlimDismissed(false)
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

  // -------------------------------------------------------------------------
  // v1.0.1 Android 네이티브 — 도면 닫고 홈(도면 목록)으로 복귀 · 다른 파일 열기(파일 선택기)
  // -------------------------------------------------------------------------
  const handleGoHome = useCallback(() => {
    setConfirmCloseDrawing(false)
    setPromoSlimDismissed(false)
    pendingRef.current = null
    setPending(null)
    setMeasurements([])
    setMeasureMode(false)
    setLive(null)
    setReadoutClosed(false)
    setHighlight(null)
    setHiddenLayers(new Set())
    setLayers([])
    setTextItems([])
    setTextIndexState('idle')
    setTextProgress(0)
    setSnapProgress(null)
    setSnapState(IDLE_SNAP_STATUS)
    setDrawer(null)
    setSplitOn(false)
    setActivePane('main')
    setSubDrawing(null)
    setSubLayers([])
    setSubHiddenLayers(new Set())
    setSubMeasurements([])
    setSubPending(null)
    setSubLive(null)
    setSubBusy(null)
    setError(null)
    setBusy(null)
    setCurrentVaultId(null)
    setDrawing(null)
  }, [])
  const goHomeRef = useRef(handleGoHome)
  goHomeRef.current = handleGoHome

  const pickAndOpenNativeFile = useCallback(async () => {
    const res = await nativePickFile()
    if (!res) {
      // 브리지 미지원(구버전) → 숨은 파일 입력으로 폴백
      fileInputRef.current?.click()
      return
    }
    if (res.cancelled || !res.file) return
    const f = res.file
    const ext = f.name.split('.').pop()?.toLowerCase() ?? ''
    if (ext !== 'dwg' && ext !== 'dxf') {
      showToast(`DWG 또는 DXF 파일만 열 수 있어요. 선택한 파일: ${f.name}`)
      return
    }
    recordNativeRecent({ uri: f.uri, name: f.name, size: f.size, lastModified: f.lastModified, source: 'file', canWrite: res.canWrite, openedAt: Date.now() })
    try {
      const file = await nativeReadFile(f)
      await openFile(file)
    } catch {
      showToast(`도면을 열지 못했어요: ${f.name}`)
    }
  }, [openFile, showToast])

  // Android 하드웨어/제스처 뒤로 가기: 열린 팝업 → 보조 상태 → 도면 닫기 확인 → 홈이면 종료 확인
  useEffect(() => {
    if (!isNativeApp()) return
    const w = window as unknown as { __ttakHandleBack?: () => boolean }
    const handler = (): boolean => backHandlerRef.current()
    w.__ttakHandleBack = handler
    return () => {
      if (w.__ttakHandleBack === handler) delete w.__ttakHandleBack
    }
  }, [])

  // v1.0.1: Android 앱 부팅 직후 브랜드 로딩 화면 — 약 1초 표시 후 페이드아웃
  useEffect(() => {
    if (splashPhase === 'show') {
      const t = window.setTimeout(() => setSplashPhase('fade'), 950)
      return () => window.clearTimeout(t)
    }
    if (splashPhase === 'fade') {
      const t = window.setTimeout(() => setSplashPhase('done'), 350)
      return () => window.clearTimeout(t)
    }
  }, [splashPhase])

  // -------------------------------------------------------------------------
  // v1.0.0 Android 앱 — 파일 관리자·카톡에서 .dwg/.dxf 를 탭해 전달된 파일(ACTION_VIEW) 열기
  //   · 콜드 스타트분은 네이티브 플러그인이 보관했다가 fileOpened 이벤트로 전달한다
  //   · 뷰어가 준비되기 전에 오면 launchFileRef 에 두고 viewerReady 가 되면 연다
  // -------------------------------------------------------------------------
  const launchFileRef = useRef<File | null>(null)
  const viewerReadyRef = useRef(viewerReady)
  viewerReadyRef.current = viewerReady
  useEffect(() => {
    if (!isNativeApp()) return
    let cancelled = false
    const removers: Array<() => void> = []
    const handleOpened = async (info: NativeFileInfo) => {
      try {
        const file = await nativeReadFile(info)
        if (cancelled) return
        setOpenProgress(null)
        // v1.0.4: 외부 앱(카톡 등)에서 연 도면을 「최근 연 파일」에 자동 등록한다.
        //   임시 content URI 가 만료돼도 다시 열 수 있게 플러그인이 내부 캐시(opened/)로 복사해 둔 경로(cachePath)를 함께 저장한다.
        recordNativeRecent({
          uri: info.uri || `cache://${info.path ?? info.name}`,
          name: info.name,
          size: info.size,
          lastModified: info.lastModified,
          source: 'file',
          openedAt: Date.now(),
          cachePath: info.path || undefined,
        })
        externalOpenRef.current = true
        launchFileRef.current = file
        if (viewerReadyRef.current) {
          launchFileRef.current = null
          void openFileRef.current(file)
        }
      } catch {
        if (!cancelled) {
          setOpenProgress(null)
          showToast('전달받은 도면을 열지 못했어요. 파일 관리자에서 다시 열어 보세요.')
        }
      }
    }
    void (async () => {
      try {
        const off = await nativeOnFileOpened((info) => {
          void handleOpened(info)
        })
        if (cancelled) off()
        else removers.push(off)
      } catch {
        /* 네이티브 브리지 없음 */
      }
      // v1.0.4: 외부 앱에서 연 파일이 도면이 아니거나 열 수 없으면 크래시 없이 안내 문구만 보여 준다
      try {
        const offRejected = await nativeOnFileOpenRejected((rej) => {
          if (cancelled) return
          setOpenProgress(null)
          const base = rej.message || 'DWG 또는 DXF 파일만 열 수 있어요.'
          showToast(rej.name ? `${base} (${rej.name})` : base)
        })
        if (cancelled) offRejected()
        else removers.push(offRejected)
      } catch {
        /* 무시 */
      }
      // v1.0.4: 대용량 도면 내부 캐시 복사 진행률 표시
      try {
        const offProgress = await nativeOnFileOpenProgress((p) => {
          if (cancelled) return
          setOpenProgress({ name: p.name || '도면', percent: typeof p.percent === 'number' ? p.percent : -1 })
        })
        if (cancelled) offProgress()
        else removers.push(offProgress)
      } catch {
        /* 무시 */
      }
    })()
    return () => {
      cancelled = true
      for (const off of removers) off()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!viewerReady) return
    const f = launchFileRef.current
    if (!f) return
    launchFileRef.current = null
    void openFileRef.current(f)
  }, [viewerReady])

  // v1.0.4: 외부에서 연 도면이 열리면 — 도면 폴더가 아직 없을 때만 얇은 1탭 「도면 폴더 연결하기」 안내를 보여 준다(과하지 않게 · 세션당 1회)
  useEffect(() => {
    if (!isNativeApp() || !drawing || !externalOpenRef.current) {
      setViewerFolderHint(false)
      return
    }
    externalOpenRef.current = false
    try {
      if (sessionStorage.getItem('ttakdomyeon.viewer.folderHintDismissed') === '1') return
    } catch {
      /* 무시 */
    }
    let alive = true
    void nativeGetFolder()
      .then((f) => {
        if (alive && !f.connected) setViewerFolderHint(true)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [drawing])

  const dismissViewerFolderHint = useCallback(() => {
    setViewerFolderHint(false)
    try {
      sessionStorage.setItem('ttakdomyeon.viewer.folderHintDismissed', '1')
    } catch {
      /* 무시 */
    }
  }, [])

  const confirmViewerFolderConnect = useCallback(async () => {
    setViewerFolderGuide(false)
    try {
      const picked = await nativePickFolder()
      if (!picked) return
      setViewerFolderHint(false)
      showToast('도면 폴더를 연결했어요. 폴더 안의 .dwg / .dxf 를 모아 보여요.')
    } catch {
      showToast('도면 폴더를 열지 못했어요.')
    }
  }, [showToast])

  const openSample = () => {
    void loadRequestRef.current({ type: 'sample', name: '배관 평면 샘플.dxf' })
  }

  const openVaultItem = useCallback((m: SavedDrawingMeta) => {
    void loadRequestRef.current({ type: 'vault', meta: m })
  }, [])

  /** v2.13: 보조 창에서 다른 도면 파일(DWG/DXF)을 따로 연다 — 주 창에는 영향 없음 */
  const openSubFile = useCallback(
    async (file: File) => {
      const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
      if (ext !== 'dwg' && ext !== 'dxf') {
        showToast(`DWG 또는 DXF 파일만 열 수 있어요. 선택한 파일: ${file.name}`)
        return
      }
      if (file.size === 0) {
        showToast(`빈 파일이에요: ${file.name}`)
        return
      }
      if (file.size > MAX_FILE_BYTES) {
        showToast(`${Math.round(MAX_FILE_BYTES / 1024 / 1024)}MB보다 큰 도면은 열지 못했어요: ${file.name}`)
        return
      }
      setActivePane('sub')
      setSubBusy({ label: ext === 'dwg' ? 'DWG를 해석하는 중…' : '도면을 여는 중…', progress: null })
      try {
        const buffer = await file.arrayBuffer()
        let dxfBytes: Uint8Array
        let dwgMs: number | undefined
        if (ext === 'dwg') {
          if (!looksLikeDwg(buffer)) throw new Error('DWG 파일 형식이 아니에요. 확장자만 .dwg인 다른 파일일 수 있어요.')
          const result = await convertDwgToDxf(buffer)
          dxfBytes = result.dxf
          dwgMs = result.convertMs
          setSubBusy({ label: '도면을 그리는 중…', progress: null })
        } else {
          dxfBytes = new Uint8Array(buffer)
          if (!looksLikeAsciiDxf(dxfBytes)) throw new Error('DXF 파일을 읽지 못했어요. ASCII DXF(텍스트) 파일인지 확인해 주세요.')
        }
        const enc = detectDxfEncoding(dxfBytes)
        const quick = readDxfHeaderQuick(dxfBytes)
        subOwnFileRef.current = true
        await subLoadBytes({
          bytes: dxfBytes,
          encoding: enc.encoding,
          encodingLabel: enc.label,
          name: file.name,
          kind: ext as 'dwg' | 'dxf',
          fileSize: file.size,
          insunits: quick.insunits,
          acadver: quick.acadver,
          dwgToDxfMs: dwgMs,
        })
      } catch (err) {
        console.warn('[딱도면] 보조 창 파일 열기 실패:', err)
        showToast(friendlyError(err))
      } finally {
        setSubBusy(null)
      }
    },
    [subLoadBytes, showToast]
  )
  const openSubFileRef = useRef(openSubFile)
  openSubFileRef.current = openSubFile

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
    try {
      subViewerRef.current?.SetClearColor(theme === 'dark' ? '#000000' : '#ffffff')
    } catch {
      /* 무시 */
    }
    const v = viewerRef.current
    if (v && viewerReady && drawing) {
      try {
        setLayers(Array.from(v.GetLayers(false)) as LayerInfo[])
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

  // v2.13: UI 포인트 색상 팔레트 — html[data-palette] 로 CSS 변수 적용 (저장은 설정에서 바꿀 때만)
  useEffect(() => {
    document.documentElement.dataset.palette = palette
  }, [palette])

  useEffect(() => {
    try {
      localStorage.setItem('ttakdomyeon.unit.sub', subUnit)
    } catch {
      /* 무시 */
    }
  }, [subUnit])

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
  const isSubPaneActive = () => splitOnRef.current && activePaneRef.current === 'sub'

  /** v2.13: 분할 중 탭한 창을 활성 창으로 (테두리 표시 · 측정/레이어/맞춤이 이 창에 적용) */
  const activatePane = useCallback(
    (pane: 'main' | 'sub') => {
      if (!splitOnRef.current) return
      if (activePaneRef.current === pane) return
      setActivePane(pane)
      if (measureModeRef.current) {
        if (pane === 'sub') {
          if (!subSnapRef.current) void ensureSubSnapIndex()
        } else if (!snapRef.current) {
          void ensureSnapIndex()
        }
      }
    },
    [ensureSnapIndex, ensureSubSnapIndex]
  )

  /** v2.13: 하단 바 '분할' 1탭 토글 — 켜면 2분할, 다시 누르면 단일 화면 복귀(보조 뷰어 즉시 해제) */
  const handleToggleSplit = useCallback(() => {
    const next = !splitOnRef.current
    setActivePane('main')
    if (measureModeRef.current) {
      pendingRef.current = null
      setPending(null)
      subPendingRef.current = null
      setSubPending(null)
      setLive(null)
      setSubLive(null)
    }
    setSplitOn(next)
  }, [])

  const handleFit = () => {
    if (!drawing) return
    if (isSubPaneActive()) {
      const v = subViewerRef.current
      if (!v) return
      try {
        const b = v.GetBounds()
        const o = v.GetOrigin()
        const ox = o?.x ?? 0
        const oy = o?.y ?? 0
        if (b) v.FitView(b.minX - ox, b.maxX - ox, b.minY - oy, b.maxY - oy, FIT_PADDING)
      } catch {
        /* 무시 */
      }
      return
    }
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

  /** v1.0.3: 사용자가 실제로 누른 레이어(측정·선택·토글)를 학습해 '자주 본' 상단 배치에 쓴다. */
  const noteLayerUse = useCallback((name: string | null | undefined) => {
    const key = (name ?? '').trim()
    if (!key) return
    setLayerLearned((prev) => {
      const next = learnLayerUse(prev, key)
      saveLayerLearned(next)
      return next
    })
  }, [])

  /** v1.0.3: 별표(핀) 켜기/끄기 */
  const handleToggleLayerPin = useCallback((name: string) => {
    setLayerPins((prev) => {
      const next = prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]
      saveLayerPins(next)
      return next
    })
  }, [])

  /** v1.0.3: 별표 고정·자주 본 학습 기록 초기화 */
  const handleResetLayerSmart = useCallback(() => {
    clearLayerSmart()
    setLayerPins([])
    setLayerLearned({})
    setLayerSmartResetTick((n) => n + 1)
  }, [])

  const handleToggleLayer = (name: string, show: boolean) => {
    noteLayerUse(name)
    if (isSubPaneActive()) {
      const sv = subViewerRef.current
      if (!sv) return
      sv.ShowLayer(name, show)
      setSubLayers((prev) => prev.map((l) => (l.name === name ? { ...l, visible: show } : l)))
      setSubHiddenLayers((prev) => {
        const next = new Set(prev)
        if (show) next.delete(name)
        else next.add(name)
        return next
      })
      return
    }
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
    if (isSubPaneActive()) {
      const sv = subViewerRef.current
      if (!sv) return
      for (const l of subLayers) {
        if (l.visible !== show) sv.ShowLayer(l.name, show)
      }
      setSubLayers((prev) => prev.map((l) => ({ ...l, visible: show })))
      setSubHiddenLayers(show ? new Set() : new Set(subLayers.map((l) => l.name)))
      return
    }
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
    if (isSubPaneActive()) {
      const sv = subViewerRef.current
      if (!sv) return
      const setSub = new Set(names)
      for (const l of subLayers) {
        if (setSub.has(l.name) && l.visible !== show) sv.ShowLayer(l.name, show)
      }
      setSubLayers((prev) => prev.map((l) => (setSub.has(l.name) ? { ...l, visible: show } : l)))
      setSubHiddenLayers((prev) => {
        const next = new Set(prev)
        for (const n of names) {
          if (show) next.delete(n)
          else next.add(n)
        }
        return next
      })
      return
    }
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

  /** v1.0.3: '이 레이어만 보기' — 그 레이어만 켜고 나머지는 끈다 (같은 창의 레이어 전부). */
  const handleSoloLayer = (pane: 'main' | 'sub', name: string) => {
    if (pane === 'sub') {
      const sv = subViewerRef.current
      if (!sv) return
      for (const l of subLayers) {
        const show = l.name === name
        if (l.visible !== show) sv.ShowLayer(l.name, show)
      }
      setSubLayers((prev) => prev.map((l) => ({ ...l, visible: l.name === name })))
      const next = new Set(subLayers.filter((l) => l.name !== name).map((l) => l.name))
      subHiddenLayersRef.current = next
      setSubHiddenLayers(next)
      return
    }
    const v = viewerRef.current
    if (!v) return
    for (const l of layers) {
      const show = l.name === name
      if (l.visible !== show) v.ShowLayer(l.name, show)
    }
    setLayers((prev) => prev.map((l) => ({ ...l, visible: l.name === name })))
    const next = new Set(layers.filter((l) => l.name !== name).map((l) => l.name))
    hiddenLayersRef.current = next
    setHiddenLayers(next)
    scheduleStateSave()
  }

  /** v1.0.3: 도면의 선을 콕 탭(일반 보기 모드) → 가까운 선의 레이어를 찾아 액션 팝업을 띄운다. */
  const handleLayerTapMain = useCallback(
    async (wx: number, wy: number, tol: number) => {
      if (!snapRef.current) showToastRef.current('레이어 확인 중…')
      const snap = snapRef.current ?? (await ensureSnapIndex())
      if (!snap) return
      const pick = findNearestSegment(snap, hiddenLayersRef.current, wx, wy, tol)
      if (!pick) {
        setLayerTap(null)
        return
      }
      setLayerTap({ pane: 'main', name: pick.layerName })
      noteLayerUse(pick.layerName)
    },
    [ensureSnapIndex, noteLayerUse]
  )

  const handleLayerTapSub = useCallback(
    async (wx: number, wy: number, tol: number) => {
      if (!subSnapRef.current) showToastRef.current('레이어 확인 중…')
      const snap = subSnapRef.current ?? (await ensureSubSnapIndex())
      if (!snap) return
      const pick = findNearestSegment(snap, subHiddenLayersRef.current, wx, wy, tol)
      if (!pick) {
        setLayerTap(null)
        return
      }
      setLayerTap({ pane: 'sub', name: pick.layerName })
      noteLayerUse(pick.layerName)
    },
    [ensureSubSnapIndex, noteLayerUse]
  )

  const handleOpenSearch = () => {
    setDrawer('search')
    if (isSubPaneActive()) {
      if (!subTextIndexRef.current) void ensureSubTextIndex()
    } else if (!textIndexRef.current) void ensureTextIndex()
  }

  const handleTapPoint = (p: MeasurePoint) => {
    /* v1.0.3: 측정으로 스냅된 레이어도 '자주 본' 학습에 들어간다 */
    if (p.layerId !== undefined && p.layerId !== null) noteLayerUse(snapRef.current?.layerNames[p.layerId])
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

  /** v2.13: 보조 창 측정 점 확정 */
  const handleSubTapPoint = (p: MeasurePoint) => {
    if (p.layerId !== undefined && p.layerId !== null) noteLayerUse(subSnapRef.current?.layerNames[p.layerId])
    if (subPendingRef.current === null) {
      subPendingRef.current = p
      setSubPending(p)
      setReadoutClosed(false)
      setSubLive(null)
    } else {
      const a = subPendingRef.current
      subPendingRef.current = null
      setSubPending(null)
      setSubMeasurements((prev) => [...prev, { a, b: p }])
      setReadoutClosed(false)
      setSubLive(null)
    }
  }

  /** ViewerStage 의 실시간 후보(OSNAP·ORTHO) 업데이트 */
  const handleLiveChange = useCallback((next: LiveState | null) => {
    setLive(next)
  }, [])
  const handleSubLiveChange = useCallback((next: LiveState | null) => {
    setSubLive(next)
  }, [])

  /** v1.0.2: 원터치 모드 상단 안내 힌트 (잠시 표시 후 사라짐) */
  const flashOneTouchHint = useCallback((msg: string | null) => {
    if (oneTouchHintTimer.current) {
      window.clearTimeout(oneTouchHintTimer.current)
      oneTouchHintTimer.current = null
    }
    setOneTouchHint(msg)
    if (msg) {
      oneTouchHintTimer.current = window.setTimeout(() => {
        oneTouchHintTimer.current = null
        setOneTouchHint(null)
      }, 2400)
    }
  }, [])

  /** v1.0.2: 측정 방식 전환 (2점 ↔ 원터치) — 진행 중인 첫 점·실시간 후보 정리 */
  const handleMeasureKind = useCallback(
    (kind: MeasureModeKind) => {
      setMeasureKind(kind)
      pendingRef.current = null
      setPending(null)
      subPendingRef.current = null
      setSubPending(null)
      setLive(null)
      setSubLive(null)
      setReadoutClosed(false)
      flashOneTouchHint(null)
      if (kind === 'onetouch') {
        // 원터치도 스냅 인덱스가 필요하다 — 미리 준비해 둔다
        if (isSubPaneActive()) {
          if (!subSnapRef.current) void ensureSubSnapIndex()
        } else if (!snapRef.current) {
          void ensureSnapIndex()
        }
      }
    },
    [flashOneTouchHint, ensureSnapIndex, ensureSubSnapIndex]
  )

  /** v1.0.2: 2점 스냅 필터 토글 (localStorage 저장) */
  const handleToggleEndpointOnly = useCallback(() => {
    setEndpointOnly((v) => {
      const next = !v
      try {
        localStorage.setItem('ttakdomyeon.snap.endpointOnly', next ? '1' : '0')
      } catch {
        /* 무시 */
      }
      return next
    })
  }, [])

  const handleToggleSameLayerOnly = useCallback(() => {
    setSameLayerOnly((v) => {
      const next = !v
      try {
        localStorage.setItem('ttakdomyeon.snap.sameLayer', next ? '1' : '0')
      } catch {
        /* 무시 */
      }
      return next
    })
  }, [])

  /** v1.0.2: 원터치 선택 결과를 기록에 추가 (해당 창의 측정 목록) */
  const addPickToPane = useCallback(
    (pane: 'main' | 'sub', pick: EntityPick) => {
      /* v1.0.3: 원터치로 고른 선의 레이어를 학습한다 */
      noteLayerUse(pick.layerName)
      const m = entityPickToMeasurement(pick)
      if (pane === 'sub') {
        subPendingRef.current = null
        setSubPending(null)
        subMeasurementsRef.current = [...subMeasurementsRef.current, m]
        setSubMeasurements((prev) => [...prev, m])
      } else {
        pendingRef.current = null
        setPending(null)
        measurementsRef.current = [...measurementsRef.current, m]
        setMeasurements((prev) => [...prev, m])
      }
      setLive(null)
      setSubLive(null)
      setReadoutClosed(false)
      flashOneTouchHint(null)
    },
    [flashOneTouchHint, noteLayerUse]
  )

  /** v1.0.2: 주 창 원터치 탭 — 가까운 단일 선분·호·원 선택 (스냅 인덱스가 아직 없으면 먼저 만든다) */
  const handlePickMain = useCallback(
    async (wx: number, wy: number, tol: number) => {
      if (!measureModeRef.current || measureKindRef.current !== 'onetouch') return
      const snap = await ensureSnapIndex()
      if (!measureModeRef.current || measureKindRef.current !== 'onetouch') return
      const pick = snap ? findNearestSegment(snap, hiddenLayersRef.current, wx, wy, tol) : null
      if (!pick) {
        flashOneTouchHint('가까운 선을 탭해 주세요')
        return
      }
      addPickToPane('main', pick)
    },
    [ensureSnapIndex, addPickToPane, flashOneTouchHint]
  )

  /** v1.0.2: 보조 창 원터치 탭 */
  const handlePickSub = useCallback(
    async (wx: number, wy: number, tol: number) => {
      if (!measureModeRef.current || measureKindRef.current !== 'onetouch') return
      const snap = await ensureSubSnapIndex()
      if (!measureModeRef.current || measureKindRef.current !== 'onetouch') return
      const pick = snap ? findNearestSegment(snap, subHiddenLayersRef.current, wx, wy, tol) : null
      if (!pick) {
        flashOneTouchHint('가까운 선을 탭해 주세요')
        return
      }
      addPickToPane('sub', pick)
    },
    [ensureSubSnapIndex, addPickToPane, flashOneTouchHint]
  )

  const handleToggleMeasure = () => {
    setLayerTap(null)
    setMeasureMode((m) => {
      const subActive = isSubPaneActive()
      if (m) {
        pendingRef.current = null
        setPending(null)
        subPendingRef.current = null
        setSubPending(null)
      } else if (subActive) {
        if (!subSnapRef.current) void ensureSubSnapIndex()
      } else if (!snapRef.current) {
        /* 스냅 포인트는 측정을 처음 켤 때만 만든다 */
        void ensureSnapIndex()
      }
      setLive(null)
      setSubLive(null)
      setReadoutClosed(false)
      flashOneTouchHint(null)
      return !m
    })
  }

  const handleClearMeasure = () => {
    if (isSubPaneActive()) {
      subPendingRef.current = null
      setSubPending(null)
      setSubMeasurements([])
      setSubLive(null)
    } else {
      pendingRef.current = null
      setPending(null)
      setMeasurements([])
      setLive(null)
    }
    setReadoutClosed(true)
  }

  /** 하단 바 ×: 진행 중인 첫 점을 버리거나, 방금 완료한 측정을 삭제한다 */
  const handleMeasureCancel = () => {
    if (isSubPaneActive()) {
      if (subPendingRef.current) {
        subPendingRef.current = null
        setSubPending(null)
        setSubLive(null)
        return
      }
      subPendingRef.current = null
      setSubPending(null)
      setSubLive(null)
      setReadoutClosed(true)
      setSubMeasurements((prev) => prev.slice(0, -1))
      return
    }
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
    if (isSubPaneActive()) {
      subPendingRef.current = null
      setSubPending(null)
      setSubLive(null)
      setReadoutClosed(true)
      return
    }
    pendingRef.current = null
    setPending(null)
    setLive(null)
    setReadoutClosed(true)
  }

  /** v2.13: 활성 창의 측정 단위 변경 (보조 창은 별도 ttakdomyeon.unit.sub 저장) */
  const handleChangeUnit = (u: Unit) => {
    if (isSubPaneActive()) setSubUnit(u)
    else setUnit(u)
  }

  const handleToggleOrtho = useCallback((on: boolean) => {
    setOrtho(on)
    try {
      localStorage.setItem('ttakdomyeon.ortho', on ? '1' : '0')
    } catch {
      /* 무시 */
    }
  }, [])

  /** v2.14: 얇은 선은 항상 ON 고정 — 토글·localStorage 저장 없음. 과거 저장값(false)도 무시한다 */
  useEffect(() => {
    const v = viewerRef.current
    if (!v || !viewerReady) return
    try {
      v.SetThinLines(true)
    } catch {
      /* 무시 */
    }
  }, [viewerReady, viewerRef])

  const handleSearchJump = (hit: TextHit) => {
    if (isSubPaneActive()) {
      const sv = subViewerRef.current
      if (sv) {
        const so = sv.GetOrigin()
        const sox = so?.x ?? 0
        const soy = so?.y ?? 0
        try {
          const scam = sv.GetCamera()
          const scurW = scam.right - scam.left
          const sfactor = drawingUnitToMm(subDrawing?.insunits ?? null).factor
          const starget = Math.min(scurW, Math.max(scurW * 0.35, 1200 / sfactor))
          sv.SetView(new THREE.Vector3(hit.x - sox, hit.y - soy, 0), starget)
        } catch {
          /* 무시 */
        }
      }
      setSubHighlight({ x: hit.x, y: hit.y })
      if (subHighlightTimer.current) window.clearTimeout(subHighlightTimer.current)
      subHighlightTimer.current = window.setTimeout(() => setSubHighlight(null), 3000)
      setDrawer(null)
      return
    }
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
    if (isNativeApp()) return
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

  const snapStatusLine = formatSnapStatusLine(snapState)
  // v2.13: 활성 창(분할 중 탭한 창)의 상태 — 측정 패널·레이어·검색·설정이 활성 창을 따른다
  const isSubActive = splitOn && activePane === 'sub'
  const activeMeasurements = isSubActive ? subMeasurements : measurements
  const activePending = isSubActive ? subPending : pending
  const activeLive = isSubActive ? subLive : live
  const activeUnit = isSubActive ? subUnit : unit
  const activeInsunits = isSubActive ? (subDrawing?.insunits ?? null) : (drawing?.insunits ?? null)
  const activeSnapProgress = isSubActive ? subSnapProgress : snapProgress
  const activeSnapState = isSubActive ? subSnapState : snapState
  const activeSnapStatusLine = isSubActive ? formatSnapStatusLine(subSnapState) : snapStatusLine
  const activeLayers = isSubActive ? subLayers : layers
  const activeVisibleLayers = activeLayers.filter((l) => l.visible).length
  const activeTextItems = isSubActive ? subTextItems : textItems
  const activeTextIndexState = isSubActive ? subTextIndexState : textIndexState
  const activeTextProgress = isSubActive ? subTextProgress : textProgress
  const showMeasurePanel = !!drawing && (measureMode || activeMeasurements.length > 0)
  const currentVaultMeta = currentVaultId ? vaultItems.find((m) => m.id === currentVaultId) ?? null : null
  const currentFavorite = currentVaultMeta?.favorite ?? false

  const native = isNativeApp()

  // v1.0.1: Android 뒤로 가기 처리 (MainActivity 가 window.__ttakHandleBack() 을 호출)
  //   1) 열린 모달/시트/팝업(더보기 메뉴·검색창 포함) → 그것만 닫기
  //   2) 도면의 측정 모드 · 2분할 → 도면은 유지하고 그것만 끄기
  //   3) 도면이 열려 있으면 → 「현재 도면을 닫을까요?」 확인 팝업 (v1.0.3: 경고 문구 없이 짧게)
  //   4) 홈(도면 목록) → 「딱도면을 종료할까요?」 확인 팝업
  backHandlerRef.current = () => {
    if (document.querySelector('.nv-menu')) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      return true
    }
    const overlays = Array.from(document.querySelectorAll<HTMLElement>('.modal-backdrop, .sheet-backdrop'))
    if (overlays.length > 0) {
      const top = overlays[overlays.length - 1]
      const closeBtn = top.querySelector<HTMLButtonElement>('button[aria-label="닫기"]')
      if (closeBtn) closeBtn.click()
      else top.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
      return true
    }
    const searchClose = document.querySelector<HTMLButtonElement>('[data-testid="native-search-close"]')
    if (searchClose) {
      searchClose.click()
      return true
    }
    if (drawing) {
      if (measureMode) {
        handleToggleMeasure()
        return true
      }
      if (splitOn) {
        handleToggleSplit()
        return true
      }
      setConfirmCloseDrawing(true)
      return true
    }
    setConfirmExit(true)
    return true
  }

  // v1.0.2 UI(요청 1701): 2점/원터치 전환 · 2점 스냅 필터 칩 — 화면 상단 우측이 아니라
  //   하단 측정 패널 바로 위(measure-dock)에 붙여 손이 닿는 곳에서 바로 바꿀 수 있게 한다.
  const measureOptionsNode = drawing && measureMode ? (
    <div className="measure-options" data-testid="measure-options" role="group" aria-label="측정 방식과 스냅 필터">
      <div className="measure-chips" role="group" aria-label="측정 모드">
        <button
          type="button"
          className={`measure-chip${measureKind === '2pt' ? ' is-active' : ''}`}
          aria-pressed={measureKind === '2pt'}
          onClick={() => handleMeasureKind('2pt')}
          data-testid="measure-mode-2pt"
        >
          2점
        </button>
        <button
          type="button"
          className={`measure-chip${measureKind === 'onetouch' ? ' is-active' : ''}`}
          aria-pressed={measureKind === 'onetouch'}
          aria-label="원터치 측정"
          title="원터치 측정 — 선을 한 번 탭하면 길이·각도가 바로 기록돼요"
          onClick={() => handleMeasureKind('onetouch')}
          data-testid="measure-mode-onetouch"
        >
          원터치
        </button>
      </div>
      {measureKind === '2pt' && (
        <div className="measure-chips" role="group" aria-label="스냅 필터">
          <button
            type="button"
            className={`measure-chip${endpointOnly ? ' is-active' : ''}`}
            aria-pressed={endpointOnly}
            title="끝점만 스냅 — 중간점·중심·교차점을 건너뛰고 선 끝점에만 붙어요"
            onClick={handleToggleEndpointOnly}
            data-testid="measure-filter-endpoint"
          >
            끝점만
          </button>
          <button
            type="button"
            className={`measure-chip${sameLayerOnly ? ' is-active' : ''}`}
            aria-pressed={sameLayerOnly}
            title="같은 레이어 — 첫 점과 같은 레이어에만 스냅돼요"
            onClick={handleToggleSameLayerOnly}
            data-testid="measure-filter-samelayer"
          >
            같은 레이어
          </button>
        </div>
      )}
    </div>
  ) : null

  return (
    <div className={`app${dragOver ? ' is-dragover' : ''}`} data-testid="app-root">
      {!native && <Header onOpenFile={() => fileInputRef.current?.click()} onSample={openSample} onInfo={() => setShowInfo(true)} onSettings={() => setShowSettings(true)} busy={!!busy} />}
      {native && drawing && (
        <NativeViewerHeader
          fileName={drawing.fileName}
          favorite={currentVaultId ? currentFavorite : null}
          onBack={handleGoHome}
          onToggleFavorite={() => {
            if (currentVaultId) void handleToggleFavorite(currentVaultId)
          }}
          onOpenFile={() => void pickAndOpenNativeFile()}
          onSettings={() => setShowSettings(true)}
          onInfo={() => setShowInfo(true)}
        />
      )}

      {/* v1.0.4: 외부 앱(카톡 등)에서 연 도면 + 도면 폴더 미연결 — 얇은 1탭 「도면 폴더 연결하기」 안내(과하지 않게) */}
      {native && drawing && viewerFolderHint && (
        <div className="nv-folder-hint" data-testid="viewer-folder-connect">
          <button type="button" className="nv-folder-hint-btn" onClick={() => setViewerFolderGuide(true)} data-testid="viewer-folder-connect-btn">
            도면 폴더 연결하기
          </button>
          <span className="nv-folder-hint-text">폴더를 연결하면 도면을 한꺼번에 모아 봐요</span>
          <button type="button" className="nv-folder-hint-close" onClick={dismissViewerFolderHint} aria-label="폴더 연결 안내 닫기" data-testid="viewer-folder-connect-close">
            <IconClose width={15} height={15} />
          </button>
        </div>
      )}

      <main className="app-main">
        <div className={`stage${splitOn ? ' is-split' : ''}`} data-testid="stage" data-split={splitOn ? '1' : '0'}>
          <div className="split-panes" data-testid="split-panes">
            <div
              className={`split-pane split-pane-primary${splitOn && activePane === 'main' ? ' is-active' : ''}`}
              data-testid="split-pane-primary"
              data-active={splitOn && activePane === 'main' ? '1' : '0'}
              onPointerDownCapture={() => activatePane('main')}
            >
              <ViewerStage
                containerRef={containerRef}
                viewerRef={viewerRef}
                viewerReady={viewerReady}
                measureMode={measureMode && (!splitOn || activePane === 'main')}
                measureKind={measureKind}
                endpointOnly={endpointOnly}
                sameLayerOnly={sameLayerOnly}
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
                onPickEntity={handlePickMain}
                paneActive={!splitOn || activePane === 'main'}
                onLayerTap={handleLayerTapMain}
              />
              {splitOn && drawing && (
                <span className="split-pane-tag" data-testid="split-primary-tag">
                  1 · {drawing.fileName}
                </span>
              )}
            </div>

            {splitOn && (
              <>
                <div className="split-divider" data-testid="split-divider" aria-hidden />
                <div
                  className={`split-pane split-pane-secondary${activePane === 'sub' ? ' is-active' : ''}`}
                  data-testid="split-pane-secondary"
                  data-active={activePane === 'sub' ? '1' : '0'}
                  onPointerDownCapture={() => activatePane('sub')}
                >
                  <ViewerStage
                    containerRef={subContainerRef}
                    viewerRef={subViewerRef}
                    viewerReady={subViewerReady}
                    testIdPrefix="sub-"
                    measureMode={measureMode && activePane === 'sub'}
                    measureKind={measureKind}
                    endpointOnly={endpointOnly}
                    sameLayerOnly={sameLayerOnly}
                    ortho={ortho}
                    snapRadiusPx={snapRadiusPx}
                    unit={subUnit}
                    insunits={subDrawing?.insunits ?? null}
                    measurements={subMeasurements}
                    pending={subPending}
                    highlight={subHighlight}
                    hiddenLayers={subHiddenLayers}
                    snapRef={subSnapRef}
                    onTapPoint={handleSubTapPoint}
                    onLive={handleSubLiveChange}
                    onPickEntity={handlePickSub}
                    paneActive={activePane === 'sub'}
                    onLayerTap={handleLayerTapSub}
                  />
                  <div className="split-secondary-bar" data-testid="split-secondary-bar">
                    <span className="split-file-badge" data-testid="split-secondary-badge" title={subDrawing?.fileName ?? '보조 창'}>
                      {subBusy ? '여는 중…' : subDrawing ? subDrawing.fileName : '보조 창'}
                    </span>
                    <button
                      type="button"
                      className="split-open-btn"
                      onClick={() => subFileInputRef.current?.click()}
                      aria-label="보조 창에서 다른 도면 열기"
                      data-testid="split-secondary-open"
                    >
                      파일 열기
                    </button>
                  </div>
                  <input
                    ref={subFileInputRef}
                    type="file"
                    accept=".dwg,.dxf,application/acad,application/x-acad,image/vnd.dwg,application/dxf"
                    className="visually-hidden-input"
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      e.target.value = ''
                      if (f) void openSubFileRef.current(f)
                    }}
                    tabIndex={-1}
                    aria-hidden="true"
                    data-testid="split-secondary-file-input"
                  />
                  {subBusy && (
                    <div className="split-busy" data-testid="split-secondary-busy" role="status">
                      <span className="spinner" aria-hidden />
                      <span>{subBusy.label}</span>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          {drawing && measureMode && (
            <div className="measure-guide" data-testid="measure-guide" role="status">
              <span className="measure-guide-text" data-testid="measure-guide-text">
                {measureKind === 'onetouch' ? (oneTouchHint ?? '원터치 측정') : activePending ? '2점 선택' : '1점 선택'}
              </span>
              <button type="button" className="measure-guide-close" onClick={handleToggleMeasure} aria-label="측정 모드 닫기" data-testid="measure-guide-close">
                <IconClose width={16} height={16} />
              </button>
            </div>
          )}

          {!drawing && !native && (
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
              folderPanel={<FolderPanel onOpenFile={openFile} onToast={showToast} />}
            />
          )}

          {drawing && layerTap && !measureMode && (
            <div className="layer-tap-popup" data-testid="layer-tap-popup" role="dialog" aria-label="선택한 선의 레이어">
              <div className="layer-tap-head">
                <span
                  className="swatch"
                  style={{ background: `#${((activeLayers.find((l) => l.name === layerTap.name)?.color ?? 0x888888) & 0xffffff).toString(16).padStart(6, '0')}` }}
                  aria-hidden
                />
                <span className="layer-tap-label">선택한 선의 레이어</span>
                <span className="layer-tap-name" data-testid="layer-tap-name">{layerTap.name}</span>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setLayerTap(null)}
                  aria-label="닫기"
                  data-testid="layer-tap-close"
                >
                  <IconClose width={16} height={16} />
                </button>
              </div>
              <div className="layer-tap-actions">
                <button
                  type="button"
                  className="btn btn-ghost layer-tap-btn"
                  onClick={() => {
                    const target = layerTap
                    setLayerTap(null)
                    noteLayerUse(target.name)
                    handleSoloLayer(target.pane, target.name)
                  }}
                  data-testid="layer-tap-only"
                >
                  이 레이어만 보기
                </button>
                <button
                  type="button"
                  className="btn btn-ghost layer-tap-btn"
                  onClick={() => {
                    const target = layerTap
                    setLayerTap(null)
                    handleToggleLayer(target.name, false)
                  }}
                  data-testid="layer-tap-off"
                >
                  이 레이어만 끄기
                </button>
              </div>
            </div>
          )}

          {drawing && !measureMode && !native && (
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
            <div className="measure-dock" data-testid="measure-dock">
              {measureOptionsNode}
              <MeasurePanel
                unit={activeUnit}
                onUnit={handleChangeUnit}
                insunits={activeInsunits}
                measurements={activeMeasurements}
                pending={activePending}
                live={activeLive}
                readoutClosed={readoutClosed}
                measureMode={measureMode}
                snapProgress={activeSnapProgress}
                onClear={handleClearMeasure}
                onCancel={handleMeasureCancel}
                onDone={handleMeasureDone}
              />
            </div>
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
              splitOn={splitOn}
              visibleCount={activeVisibleLayers}
              layerCount={activeLayers.length}
              onFit={handleFit}
              onToggleTheme={handleToggleTheme}
              onLayers={() => setDrawer('layers')}
              onToggleSplit={handleToggleSplit}
              onToggleMeasure={handleToggleMeasure}
              onSearch={handleOpenSearch}
            />
            {!promoSlimDismissed && <PromoSlimBar native={native} onOpen={() => setShowTtak(true)} onDismiss={dismissPromoSlim} />}
          </>
        )}
        {/* v1.0.1: Android 네이티브 홈 — ViewerStage(캔버스)는 항상 마운트 유지하고 그 위를 덮는다 */}
        {native && !drawing && (
          <NativeHome
            onOpenFile={openFile}
            onSample={openSample}
            onInfo={() => setShowInfo(true)}
            onSettings={() => setShowSettings(true)}
            onTtakOpen={() => setShowTtak(true)}
            onToast={showToast}
            onFallbackPickFile={() => fileInputRef.current?.click()}
          />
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
        <LayersSheet
          layers={activeLayers}
          onToggle={handleToggleLayer}
          onAll={handleAllLayers}
          onBulkToggle={handleBulkLayers}
          pins={layerPins}
          learned={layerLearned}
          onTogglePin={handleToggleLayerPin}
          onResetSmart={handleResetLayerSmart}
          resetTick={layerSmartResetTick}
          onClose={() => setDrawer(null)}
        />
      )}
      {drawer === 'search' && (
        <SearchSheet items={activeTextItems} loading={activeTextIndexState === 'loading'} progress={activeTextProgress} onJump={handleSearchJump} onClose={() => setDrawer(null)} />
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
          folderPanel={<FolderPanel onOpenFile={openFile} onToast={showToast} />}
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
        native={native}
      />
      <SettingsModal
        open={showSettings}
        onClose={() => setShowSettings(false)}
        palette={palette}
        onChangePalette={handleChangePalette}
        ortho={ortho}
        onToggleOrtho={handleToggleOrtho}
        snapStatus={activeSnapState}
        snapStatusLine={activeSnapStatusLine}
        onTtakOpen={() => setShowTtak(true)}
        native={native}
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

      {confirmCloseDrawing && (
        <Modal
          title="도면 닫기"
          onClose={() => setConfirmCloseDrawing(false)}
          testId="native-close-modal"
          size="small"
          layer={140}
        >
          <div className="confirm-body">
            <p data-testid="native-close-message">현재 도면을 닫을까요?</p>
            <div className="confirm-actions">
              <button type="button" className="btn" onClick={() => setConfirmCloseDrawing(false)} data-testid="native-close-cancel">
                취소
              </button>
              <button type="button" className="btn btn-accent" onClick={() => handleGoHome()} data-testid="native-close-confirm">
                닫기
              </button>
            </div>
          </div>
        </Modal>
      )}

      {confirmExit && (
        <Modal
          title="딱도면 종료"
          onClose={() => setConfirmExit(false)}
          testId="native-exit-modal"
          size="small"
          layer={140}
        >
          <div className="confirm-body">
            <p data-testid="native-exit-message">딱도면을 종료할까요?</p>
            <div className="confirm-actions">
              <button type="button" className="btn" onClick={() => setConfirmExit(false)} data-testid="native-exit-cancel">
                취소
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  setConfirmExit(false)
                  void nativeExitApp()
                }}
                data-testid="native-exit-confirm"
              >
                종료
              </button>
            </div>
          </div>
        </Modal>
      )}

      {splashPhase !== 'done' && (
        <div className={`boot-splash${splashPhase === 'fade' ? ' is-fade' : ''}`} data-testid="native-boot-splash" aria-hidden={splashPhase === 'fade'}>
          <div className="boot-splash-inner">
            <img className="boot-splash-icon" src={assetUrl('icons/icon-192.png')} alt="" width={104} height={104} />
            <div className="boot-splash-title">딱도면</div>
            <div className="boot-splash-sub">DWG · DXF 도면 뷰어</div>
            <div className="boot-splash-dots" aria-hidden>
              <i />
              <i />
              <i />
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}

      {/* v1.0.4: 외부 앱(카톡 등)에서 연 대용량 도면을 내부 캐시로 복사하는 동안 진행률 표시 */}
      {openProgress && (
        <div className="open-progress" data-testid="open-progress" role="status" aria-live="polite">
          <span className="spinner" aria-hidden />
          <span data-testid="open-progress-text">
            {openProgress.percent >= 0 ? `도면을 준비하는 중… ${openProgress.percent}%` : '도면을 준비하는 중…'}
          </span>
        </div>
      )}

      {/* v1.0.4: 외부에서 연 도면 보기 중 — 도면 폴더 연결 안내(기존 Download 힌트 문구 재사용) */}
      {viewerFolderGuide && (
        <Modal title="도면 폴더 설정" onClose={() => setViewerFolderGuide(false)} testId="viewer-folder-guide" size="small" layer={130}>
          <div className="confirm-body nh-guide-body">
            <p className="nh-guide-text" data-testid="viewer-folder-guide-text">
              {FOLDER_GUIDE_TEXT}
            </p>
            <div className="confirm-actions">
              <button type="button" className="btn" onClick={() => setViewerFolderGuide(false)} data-testid="viewer-folder-guide-cancel">
                취소
              </button>
              <button type="button" className="btn btn-accent" onClick={() => void confirmViewerFolderConnect()} data-testid="viewer-folder-guide-confirm">
                폴더 선택하기
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
