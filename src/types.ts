export type Theme = 'dark' | 'light'
export type Unit = 'mm' | 'm' | 'in'

export interface LayerInfo {
  name: string
  displayName: string
  color: number
  visible: boolean
}

export interface Point2 {
  x: number
  y: number
}

export type SnapKind = 'end' | 'mid' | 'center' | 'intersection' | 'perp' | 'near' | 'free'

export interface MeasurePoint extends Point2 {
  snap: SnapKind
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

export interface Measurement {
  a: MeasurePoint
  b: MeasurePoint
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

export interface SnapIndex {
  xs: Float64Array
  ys: Float64Array
  kinds: Uint8Array
  layerIds: Int32Array
  layerNames: string[]
  /** DXF LAYER 표에서 OFF(62<0)·동결(70&1)인 레이어 id → 1 (스냅 제외) */
  layerOff: Uint8Array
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
