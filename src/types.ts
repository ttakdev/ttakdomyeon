export type Theme = 'dark' | 'light'
export type Unit = 'mm' | 'm' | 'in'

export interface LayerInfo {
  name: string
  displayName: string
  color: number
  visible: boolean
  /** v1.0.3: 레이어 스마트 정렬용 — 씬 객체(배치 묶음) 수. 0 이면 빈 레이어. */
  objectCount?: number
  /** v1.0.3: 레이어의 씬 객체 정점 수 합 (객체 수 많은 레이어 우선 정렬용) */
  vertexCount?: number
}

export interface Point2 {
  x: number
  y: number
}

export type SnapKind = 'end' | 'mid' | 'center' | 'intersection' | 'perp' | 'near' | 'free'

export interface MeasurePoint extends Point2 {
  snap: SnapKind
  /** v1.0.2: 스냅된 엔티티의 레이어 id (같은 레이어 필터용 · 자유점이면 없음) */
  layerId?: number
}

/** 측정 중 두 번째 점의 실시간 후보 (OSNAP·ORTHO 적용 결과) */
export interface LiveState {
  b: MeasurePoint
  /** 직교(ORTHO) 자동 고정 중인지 */
  orthoLocked: boolean
  /** 직교 고정 축: h = 수평(0°/180°), v = 수직(90°/270°) */
  axis: 'h' | 'v' | null
  /** 포인터를 누른 채 드래그 중인지 (false 면 마우스 호버 미리보기) */
  active: boolean
}

export type MeasureEntityKind = 'segment' | 'arc' | 'circle'

/** v1.0.2 측정 방식 — 2점(기본) · 원터치(탭한 선 하나) */
export type MeasureModeKind = '2pt' | 'onetouch'

/** v1.0.2 원터치 측정 — 탭한 단일 엔티티(선분·호·원)에서 계산한 실제 측정값 */
export interface MeasurePick {
  kind: MeasureEntityKind
  /** 도면 단위 실제 길이 — 선분 길이 · 호 길이 · 원 둘레 */
  length: number
  angle: number
  dx: number
  dy: number
  /** 호/원 반지름 (도면 단위) */
  radius?: number
  diameter?: number
  /** 호 중심각(도) */
  sweepDeg?: number
  /** 호/원 중심과 각도(rad, CCW) — 오버레이 곡선 그리기용 */
  cx?: number
  cy?: number
  a0?: number
  a1?: number
}

export interface Measurement {
  a: MeasurePoint
  b: MeasurePoint
  /** v1.0.2: 원터치로 탭한 선분·호·원의 정확한 측정값 (없으면 2점 측정) */
  pick?: MeasurePick
}

export interface TextHit {
  text: string
  x: number
  y: number
  layer: string
  type: string
  height?: number
}

export interface SnapGrid {
  cell: number
  minX: number
  minY: number
  cols: number
  rows: number
  /** 셀별 items 구간 (길이 cols*rows+1) */
  offsets: Int32Array
  items: Int32Array
}

/** v2.11: 스냅 인덱스를 수집한 월드 영역(현재 뷰포트 + 여유 마진) */
export interface SnapRegion {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export interface SnapStats {
  /** 최상위(ENTITIES)에서 스냅 인덱스에 넣은 기하 엔티티 수 */
  topLevelEntities: number
  /** 블록(INSERT) 확장으로 넣은 기하 엔티티 수 */
  blockEntities: number
  /** 펼친 블록 인스턴스 수 (MINSERT 배열 포함) */
  blockInstances: number
  /** BLOCKS 정의 수 */
  blockDefs: number
  /** 블록 정의를 찾아 펼친 INSERT 수 / 못 찾은(미매칭) INSERT 수 */
  matchedInserts: number
  unmatchedInserts: number
  /** 상한(truncated) 플래그와 사유 키 목록 */
  truncated: boolean
  truncationReasons: string[]
  /** 이번 빌드에 적용된 상한 */
  limits: {
    maxTopEntities: number
    maxBlockEntities: number
    maxBlockInstances: number
    maxBlockEntitiesPerInstance: number
  }
  /** 스냅 인덱스 생성에 걸린 시간(ms) */
  buildMs: number
}

export interface SnapIndex {
  xs: Float64Array
  ys: Float64Array
  kinds: Uint8Array
  layerIds: Int32Array
  layerNames: string[]
  /** DXF LAYER 표에서 OFF(62<0)·동결(70&1)인 레이어 id → 1 (스냅 제외) */
  layerOff: Uint8Array
  /** v2.11: 뷰포트 우선 수집 영역 — 이 영역 안에서만 후보를 모았다 (null = 전체 도면) */
  region: SnapRegion | null
  /** v2.9: 상한 초과로 일부를 생략했는지와 빌드 통계 */
  truncated: boolean
  stats: SnapStats
  /** v2.7: 포인트 스냅 공간 분할 그리드 */
  grid: SnapGrid
  /** v2.7: 교차점 스냅용 선분(LINE·POLYLINE 변) */
  segX1: Float64Array
  segY1: Float64Array
  segX2: Float64Array
  segY2: Float64Array
  segLayer: Int32Array
  segGrid: SnapGrid
  segBig: Int32Array
  /** v2.7: 교차점 스냅용 원·호 */
  arcCx: Float64Array
  arcCy: Float64Array
  arcR: Float64Array
  arcA0: Float64Array
  arcA1: Float64Array
  arcLayer: Int32Array
  arcGrid: SnapGrid
  arcBig: Int32Array
}

export interface TextIndex {
  items: TextHit[]
}

export type SnapStatusKind = 'idle' | 'building' | 'ready' | 'truncated' | 'error'

/** v2.9: 스냅 인덱스 빌드 상태 (측정 패널·설정 창의 1줄 상태 표시 + 진단용) */
export interface SnapStatusInfo {
  status: SnapStatusKind
  /** 생성 중 진행률 0~1 (building 일 때) */
  progress: number | null
  /** 빌드 실패 시 원인 메시지 */
  error: string | null
  /** 빌드 실패 시 스택 요약 (앞 3줄) */
  errorDetail: string | null
  /** ready/truncated 일 때의 통계 */
  stats: SnapStats | null
  /** ready/truncated 일 때의 인덱스 규모 */
  points: number | null
  segs: number | null
  arcs: number | null
}

export interface DrawingMeta {
  fileName: string
  kind: 'dwg' | 'dxf' | 'sample'
  fileSize: number
  /** DXF 텍스트 판별에 쓴 인코딩 (utf-8 / euc-kr / ...) */
  encoding: string
  /** $INSUNITS (4 = mm). 없으면 도면 단위를 mm로 가정 */
  insunits: number | null
  /** $ACADVER (예: AC1021 = AutoCAD 2007) */
  acadver: string | null
  entityCount: number
  textCount: number
  bounds: { minX: number; maxX: number; minY: number; maxY: number } | null
  dwgToDxfMs?: number
  loadMs: number
  warnings: string[]
}
