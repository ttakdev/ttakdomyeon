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

export type SnapKind = 'end' | 'mid' | 'center' | 'free'

export interface MeasurePoint extends Point2 {
  snap: SnapKind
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

export interface SnapIndex {
  xs: Float64Array
  ys: Float64Array
  kinds: Uint8Array
  layerIds: Int32Array
  layerNames: string[]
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
