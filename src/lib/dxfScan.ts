// 대형 DXF를 위한 경량 바이트 스캐너.
//
// 21MB 급 DWG는 DXF로 바꾸면 수백 MB가 되고, dxf-viewer가 이를 전부 JS 객체로 파싱한 결과(parsedDxf)를
// 메인 스레드로 복사하면 메모리·GC·대기 시간이 폭발한다. 그래서 뷰어에는 parsedDxf를 남기지 않고
// (retainParsedDxf: false) 원본 DXF 바이트만 들고 있다가,
//   - 측정(스냅) 인덱스는 '측정' 모드를 처음 켤 때
//   - 문자 검색 인덱스는 '검색' 시트를 처음 열 때
// 이 스캐너로 필요로 하는 엔티티(ENTITIES 섹션)만 한 번 훑어 만든다. 청크 단위로 양보(yield)해
// 진행률을 보여 주고 UI가 멈추지 않게 한다.
import type { SnapIndex, SnapStats, TextHit, TextIndex } from '../types'
import { buildBoxGrid, buildPointGrid } from './snap'

const K_END = 0
const K_MID = 1
const K_CENTER = 2

function decodeEscapes(s: string): string {
  return s
    .replace(/\\U\+([0-9A-Fa-f]{4})/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\M\+([1-5])([0-9A-Fa-f]{4})/g, (_m, _cp: string, h: string) => String.fromCharCode(parseInt(h, 16)))
}
function decodePercent(s: string): string {
  return s.replace(/%%([dDpPcCoOuU%])/g, (_m, c: string) => {
    switch (c.toLowerCase()) {
      case 'd':
        return '°'
      case 'p':
        return '±'
      case 'c':
        return 'Ø'
      case 'o':
      case 'u':
        return ''
      case '%':
        return '%'
      default:
        return ''
    }
  })
}
export function cleanDxfText(raw: unknown): string {
  if (raw === null || raw === undefined) return ''
  return decodePercent(decodeEscapes(String(raw))).trim()
}
export function cleanMText(raw: unknown): string {
  if (raw === null || raw === undefined) return ''
  let s = String(raw)
  s = decodeEscapes(s)
  s = s.replace(/\\P/g, ' ')
  s = s.replace(/\\S([^;]*);/g, (_m, g: string) => g.replace(/[\^#]/g, '/'))
  s = s.replace(/\\[fFhHwWqQaAcCtTp][^;]*;/g, '')
  s = s.replace(/\\[LlOoKk~]/g, ' ')
  s = s.replace(/\\[\\{}]/g, (m: string) => m[1] ?? '')
  s = s.replace(/[{}]/g, '')
  s = decodePercent(s)
  return s.replace(/\s+/g, ' ').trim()
}

export interface DxfHeaderQuick {
  acadver: string | null
  insunits: number | null
}

/** DXF 앞부분(HEADER)만 빠르게 읽어 $ACADVER · $INSUNITS 를 얻는다. */
export function readDxfHeaderQuick(bytes: Uint8Array): DxfHeaderQuick {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 64 * 1024)))
  const ver = head.match(/\$ACADVER[\r\n ]+1[\r\n ]+([^\r\n]+)/)
  const ins = head.match(/\$INSUNITS[\r\n ]+70[\r\n ]+(-?\d+)/)
  const insNum = ins ? parseInt(ins[1], 10) : NaN
  return {
    acadver: ver ? ver[1].trim() : null,
    insunits: Number.isFinite(insNum) && insNum > 0 ? insNum : null,
  }
}

/** UTF-16 DXF는 드물지만 있으므로 UTF-8 바이트로 바꿔 같은 스캐너를 쓴다. */
function toScannableBytes(bytes: Uint8Array, encoding: string): Uint8Array {
  if (/^utf-16/i.test(encoding)) {
    try {
      const text = new TextDecoder(encoding).decode(bytes)
      return new TextEncoder().encode(text)
    } catch {
      return bytes
    }
  }
  return bytes
}

/** 그룹코드/값 쌍을 바이트에서 직접 읽는 스캐너. */
class PairScanner {
  bytes: Uint8Array
  pos = 0
  private decoder: TextDecoder
  code = -1
  vs = 0
  ve = 0
  eof = false

  constructor(bytes: Uint8Array, encoding: string) {
    this.bytes = bytes
    this.decoder = new TextDecoder(/^utf-16/i.test(encoding) ? 'utf-8' : encoding)
  }

  /** 다음 줄의 [시작, 끝) — 줄바꿈(\r\n, \n, \r)은 끝에서 제외 */
  private readLine(from: number): { s: number; e: number; next: number } | null {
    const b = this.bytes
    const n = b.length
    if (from >= n) return null
    let i = from
    while (i < n && b[i] !== 0x0a && b[i] !== 0x0d) i++
    let next = i
    if (next < n) {
      if (b[next] === 0x0d && next + 1 < n && b[next + 1] === 0x0a) next += 2
      else next += 1
    }
    return { s: from, e: i, next }
  }

  next(): boolean {
    if (this.eof) return false
    // 그룹코드 줄
    let codeLine = this.readLine(this.pos)
    while (codeLine) {
      // 숫자가 아닌 줄(빈 줄 등)은 건너뛴다
      let i = codeLine.s
      while (i < codeLine.e && (this.bytes[i] === 0x20 || this.bytes[i] === 0x09)) i++
      if (i < codeLine.e) {
        let sign = 1
        if (this.bytes[i] === 0x2d) {
          sign = -1
          i++
        }
        let v = 0
        let digits = 0
        while (i < codeLine.e && this.bytes[i] >= 0x30 && this.bytes[i] <= 0x39) {
          v = v * 10 + (this.bytes[i] - 0x30)
          digits++
          i++
        }
        if (digits > 0) {
          this.code = sign * v
          const valLine = this.readLine(codeLine.next)
          if (!valLine) {
            this.eof = true
            return false
          }
          this.vs = valLine.s
          this.ve = valLine.e
          this.pos = valLine.next
          return true
        }
      }
      this.pos = codeLine.next
      codeLine = this.readLine(this.pos)
    }
    this.eof = true
    return false
  }

  /** 값 줄의 앞뒤 공백을 뺀 바이트 범위 */
  trimmed(): { s: number; e: number } {
    let s = this.vs
    let e = this.ve
    while (s < e && (this.bytes[s] === 0x20 || this.bytes[s] === 0x09)) s++
    while (e > s && (this.bytes[e - 1] === 0x20 || this.bytes[e - 1] === 0x09)) e--
    return { s, e }
  }

  str(): string {
    const { s, e } = this.trimmed()
    return this.decoder.decode(this.bytes.subarray(s, e))
  }

  /** 숫자 값(앞뒤 공백 무시). 실패 시 NaN */
  num(): number {
    const { s, e } = this.trimmed()
    const b = this.bytes
    let i = s
    let sign = 1
    if (i < e && (b[i] === 0x2d || b[i] === 0x2b)) {
      if (b[i] === 0x2d) sign = -1
      i++
    }
    let mant = 0
    let digits = 0
    while (i < e && b[i] >= 0x30 && b[i] <= 0x39) {
      mant = mant * 10 + (b[i] - 0x30)
      digits++
      i++
    }
    if (digits === 0) return NaN
    let frac = 0
    let scale = 1
    if (i < e && b[i] === 0x2e) {
      i++
      while (i < e && b[i] >= 0x30 && b[i] <= 0x39) {
        frac = frac * 10 + (b[i] - 0x30)
        scale *= 10
        i++
      }
    }
    let val = mant + frac / scale
    if (i < e && (b[i] === 0x65 || b[i] === 0x45)) {
      // 지수 표기
      const exp = Number(this.decoder.decode(b.subarray(s, e)))
      return exp
    }
    return sign * val
  }

  /** ASCII 로만 이뤄진 짧은 값(타입·섹션 이름·속성) 비교용 */
  eqAscii(literal: string): boolean {
    const { s, e } = this.trimmed()
    if (e - s !== literal.length) return false
    for (let i = 0; i < literal.length; i++) {
      let c = this.bytes[s + i]
      if (c >= 0x61 && c <= 0x7a) c -= 0x20
      if (c !== literal.charCodeAt(i)) return false
    }
    return true
  }
}

/** v2.9: 스냅 인덱스 빌드 상한(진단·검증용으로 일부만 덮어쓸 수 있다) */
export interface SnapLimits {
  /** 최상위(ENTITIES)에서 스냅 인덱스에 넣는 기하 엔티티 상한 */
  maxTopEntities?: number
  /** 블록(INSERT) 확장으로 넣는 기하 엔티티 상한 */
  maxBlockEntities?: number
  /** 펼치는 블록 인스턴스( MINSERT 배열 포함) 상한 */
  maxBlockInstances?: number
  /** 블록 인스턴스 하나가 넣을 수 있는 기하 엔티티 상한 (한 거대 블록이 전체 예산을 먹지 않게) */
  maxBlockEntitiesPerInstance?: number
  /** 중첩 INSERT 최대 깊이 */
  maxBlockDepth?: number
}

export const DEFAULT_SNAP_LIMITS: Required<SnapLimits> = {
  maxTopEntities: 1_500_000,
  maxBlockEntities: 1_000_000,
  maxBlockInstances: 400_000,
  maxBlockEntitiesPerInstance: 40_000,
  maxBlockDepth: 8,
}

function resolveLimits(limits?: SnapLimits): Required<SnapLimits> {
  const out = { ...DEFAULT_SNAP_LIMITS }
  if (!limits) return out
  for (const k of Object.keys(out) as (keyof SnapLimits)[]) {
    const v = limits[k]
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[k] = Math.floor(v)
  }
  return out
}

/** v2.11: 스냅 인덱스 월드 영역(현재 뷰포트 + 여유 마진). 지정하면 이 영역과 겹치는 기하만 수집한다 */
export interface SnapRegion {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

interface ScanOptions {
  yieldEvery?: number
  onProgress?: (fraction: number) => void
  isCancelled?: () => boolean
  /** v2.9: 상한 조정 (기본값 DEFAULT_SNAP_LIMITS) */
  limits?: SnapLimits
  /** v2.11: 뷰포트 우선 수집 — 이 월드 영역과 겹치는 기하만 스냅 인덱스에 넣는다 (없으면 전체 도면) */
  region?: SnapRegion | null
  /** v2.9: 예외 방어 검증용 — 지정하면 빌드 시작 시 그 메시지로 예외를 던진다 */
  debugFail?: string
}

interface RawEntity {
  type: string
  layer: string
  hidden: boolean
  // 공통
  x: number
  y: number
  x2: number
  y2: number
  radius: number
  height: number
  rot: number
  flags: number
  text1: string
  text3: string
  textChunks3: string[]
  pts: { x: number; y: number }[]
  // ARC
  startAngle: number
  endAngle: number
  hasStart: boolean
  hasEnd: boolean
  // 상태
  curX: number | null
  // v2.8 INSERT/MINSERT (그룹 2 블록 이름 · 41/42 스케일 · 70/71 배열 · 44/45 간격)
  blockName: string
  sx: number
  sy: number
  rows: number
  colSpacing: number
  rowSpacing: number
  // v2.9 OCS(돌출 방향 210/220/230)와 고도(elevation — 중심 Z/38/30)
  extX: number
  extY: number
  extZ: number
  elev: number
}

function newRaw(type: string): RawEntity {
  return {
    type,
    layer: '0',
    hidden: false,
    x: NaN,
    y: NaN,
    x2: NaN,
    y2: NaN,
    radius: NaN,
    height: NaN,
    rot: 0,
    flags: 0,
    text1: '',
    text3: '',
    textChunks3: [],
    pts: [],
    startAngle: NaN,
    endAngle: NaN,
    hasStart: false,
    hasEnd: false,
    curX: null,
    blockName: '',
    sx: 1,
    sy: 1,
    rows: 1,
    colSpacing: 0,
    rowSpacing: 0,
    extX: NaN,
    extY: NaN,
    extZ: NaN,
    elev: NaN,
  }
}

// ---------------------------------------------------------------------------
// v2.8: BLOCKS 정의와 INSERT/중첩 INSERT → 월드 좌표 2D 아핀 변환
//   world = T(삽입점) · R(50 회전) · S(41/42 스케일) · T(-블록 기준점)
//   (dxf-viewer 의 BlockContext.GetInsertionTransform 과 같은 순서. 음수 스케일/미러 포함)
// ---------------------------------------------------------------------------
interface Mat2D {
  a: number
  b: number
  c: number
  d: number
  tx: number
  ty: number
}

interface BlockDef {
  /** 대문자·trim 정규화 이름 */
  key: string
  baseX: number
  baseY: number
  entities: RawEntity[]
}

/** 블록 정의의 로컬 바운딩 박스 (중첩 INSERT 포함, 보수적) — v2.11 영역 밖 인스턴스 enqueue 생략용 */
function blockLocalBBox(
  key: string,
  blockDefs: Map<string, BlockDef>,
  cache: Map<string, Box2 | null>,
  stack: string[] = []
): Box2 | null {
  if (cache.has(key)) return cache.get(key) ?? null
  const def = blockDefs.get(key)
  if (!def) {
    cache.set(key, null)
    return null
  }
  if (stack.includes(key) || stack.length >= 8) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const addBox = (b: Box2) => {
    if (b.minX < minX) minX = b.minX
    if (b.minY < minY) minY = b.minY
    if (b.maxX > maxX) maxX = b.maxX
    if (b.maxY > maxY) maxY = b.maxY
  }
  let any = false
  for (const e of def.entities) {
    if (e.hidden) continue
    if (e.type === 'INSERT') {
      const ck = e.blockName.trim().toUpperCase()
      const cdef = blockDefs.get(ck)
      const cb = blockLocalBBox(ck, blockDefs, cache, stack.concat(key))
      if (!cdef || !cb) continue
      const sx = Number.isFinite(e.sx) && e.sx !== 0 ? e.sx : 1
      const sy = Number.isFinite(e.sy) && e.sy !== 0 ? e.sy : 1
      const rot = Number.isFinite(e.rot) ? e.rot : 0
      const th = (rot * Math.PI) / 180
      const cos = Math.cos(th)
      const sin = Math.sin(th)
      const base = insertMatrix(cdef.baseX, cdef.baseY, sx, sy, cos, sin, e.x, e.y)
      const ocs = ocsMatrix(e.extX, e.extY, e.extZ, e.elev)
      const M = ocs ? compose(ocs, base) : base
      if (!Number.isFinite(M.tx) || !Number.isFinite(M.ty)) continue
      const corners = [
        applyMat(M, cb.minX, cb.minY),
        applyMat(M, cb.maxX, cb.minY),
        applyMat(M, cb.maxX, cb.maxY),
        applyMat(M, cb.minX, cb.maxY),
      ]
      addBox({
        minX: Math.min(...corners.map((c) => c.x)),
        minY: Math.min(...corners.map((c) => c.y)),
        maxX: Math.max(...corners.map((c) => c.x)),
        maxY: Math.max(...corners.map((c) => c.y)),
      })
      any = true
      continue
    }
    if (!isSnapGeometryType(e.type)) continue
    const ocs = entityOcsMatrix(e)
    const b = entityWorldBBox(e, ocs ?? IDENTITY)
    if (b) {
      addBox(b)
      any = true
    }
  }
  const out = any ? { minX, minY, maxX, maxY } : null
  cache.set(key, out)
  return out
}

const IDENTITY: Mat2D = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 }

/** 스냅 인덱스에 넣는 기하 엔티티 타입인지 (TEXT/MTEXT/DIMENSION/ATTRIB 등 제외) */
function isSnapGeometryType(t: string): boolean {
  switch (t) {
    case 'LINE':
    case 'LWPOLYLINE':
    case 'POLYLINE':
    case 'CIRCLE':
    case 'ARC':
    case 'ELLIPSE':
    case 'SPLINE':
    case 'POINT':
    case 'SOLID':
    case '3DFACE':
      return true
    default:
      return false
  }
}

/**
 * v2.9 OCS(객체 좌표계) → WCS 2D 아핀 행렬.
 * dxf-viewer 의 math/Ocs.js `OcsBasis` + `OcsToWcsMatrix` 와 같은 "임의 축 알고리즘".
 * 210=(0,0,-1) 미러(예: AutoCAD MIRROR 가 남기는 돌출 방향)나 기울어진 평면에서
 * 스냅 좌표가 렌더 좌표와 어긋나지 않게 한다. 기본 WCS(+Z)면 null.
 */
function ocsMatrix(extX: number, extY: number, extZ: number, elev: number): Mat2D | null {
  if (!Number.isFinite(extX) && !Number.isFinite(extY) && !Number.isFinite(extZ)) return null
  let x = Number.isFinite(extX) ? extX : 0
  let y = Number.isFinite(extY) ? extY : 0
  const z = Number.isFinite(extZ) ? extZ : 1
  // 기본 돌출 방향 +Z → OCS = WCS
  if (x === 0 && y === 0 && z > 0) return null
  const len = Math.hypot(x, y, z)
  if (!(len > 0) || !Number.isFinite(len)) return null
  x /= len
  y /= len
  const nz = z / len
  // 임의 축 알고리즘: ax = WORLD_Y × az (|ax|,|ay| < 1/64) 아니면 WORLD_Z × az
  let axx: number
  let axy: number
  let axz: number
  if (Math.abs(x) < 1 / 64 && Math.abs(y) < 1 / 64) {
    axx = nz
    axy = 0
    axz = -x
  } else {
    axx = -y
    axy = x
    axz = 0
  }
  const axLen = Math.hypot(axx, axy, axz) || 1
  axx /= axLen
  axy /= axLen
  axz /= axLen
  // ay = az × ax
  const ayx = y * axz - nz * axy
  const ayy = nz * axx - x * axz
  const e = Number.isFinite(elev) ? elev : 0
  return {
    a: axx,
    b: ayx,
    c: axy,
    d: ayy,
    tx: x * e,
    ty: y * e,
  }
}

/** 이 엔티티에 dxf-viewer 가 적용하는 OCS 변환 (없으면 null). LINE·POINT·SPLINE·3DFACE·ELLIPSE 는 WCS. */
function entityOcsMatrix(e: RawEntity): Mat2D | null {
  switch (e.type) {
    case 'ARC':
    case 'CIRCLE':
    case 'LWPOLYLINE':
    case 'SOLID':
      return ocsMatrix(e.extX, e.extY, e.extZ, e.elev)
    case 'POLYLINE':
      // 3D 폴리라인·메시·폴리페이스 메시는 WCS 좌표 (dxf-viewer 와 동일)
      if ((e.flags & (8 | 16 | 64)) !== 0) return null
      return ocsMatrix(e.extX, e.extY, e.extZ, e.elev)
    default:
      return null
  }
}

function applyMat(M: Mat2D, x: number, y: number): { x: number; y: number } {
  return { x: M.a * x + M.b * y + M.tx, y: M.c * x + M.d * y + M.ty }
}

function insertMatrix(bx: number, by: number, sx: number, sy: number, cos: number, sin: number, px: number, py: number): Mat2D {
  const a = cos * sx
  const b = -sin * sy
  const c = sin * sx
  const d = cos * sy
  return { a, b, c, d, tx: px - (a * bx + b * by), ty: py - (c * bx + d * by) }
}

function compose(M: Mat2D, N: Mat2D): Mat2D {
  return {
    a: M.a * N.a + M.b * N.c,
    b: M.a * N.b + M.b * N.d,
    c: M.c * N.a + M.d * N.c,
    d: M.c * N.b + M.d * N.d,
    tx: M.a * N.tx + M.b * N.ty + M.tx,
    ty: M.c * N.tx + M.d * N.ty + M.ty,
  }
}

/** 블록 내부 엔티티 하나를 변환 행렬 M 으로 월드에 펼쳐 스냅 인덱스(Accum)에 넣는다 */
function emitTransformed(e: RawEntity, M: Mat2D, layer: string, acc: Accum) {
  const det = M.a * M.d - M.b * M.c
  const k = Math.sqrt(Math.abs(det)) || 1
  const tp = (x: number, y: number) => ({ x: M.a * x + M.b * y + M.tx, y: M.c * x + M.d * y + M.ty })
  switch (e.type) {
    case 'LINE': {
      if (!Number.isFinite(e.x) || !Number.isFinite(e.y) || !Number.isFinite(e.x2) || !Number.isFinite(e.y2)) break
      const p1 = tp(e.x, e.y)
      const p2 = tp(e.x2, e.y2)
      pushSnap(acc, p1.x, p1.y, K_END, layer)
      pushSnap(acc, p2.x, p2.y, K_END, layer)
      pushSnap(acc, (p1.x + p2.x) / 2, (p1.y + p2.y) / 2, K_MID, layer)
      pushSeg(acc, p1.x, p1.y, p2.x, p2.y, layer)
      break
    }
    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const v: { x: number; y: number }[] = []
      for (const p of e.pts) {
        if (Number.isFinite(p.x) && Number.isFinite(p.y)) v.push(tp(p.x, p.y))
      }
      if (v.length === 0) break
      for (const p of v) pushSnap(acc, p.x, p.y, K_END, layer)
      const closed = (e.flags & 1) === 1
      const n = v.length
      const segs = closed ? n : n - 1
      for (let i = 0; i < segs; i++) {
        const a = v[i]
        const b = v[(i + 1) % n]
        pushSnap(acc, (a.x + b.x) / 2, (a.y + b.y) / 2, K_MID, layer)
        pushSeg(acc, a.x, a.y, b.x, b.y, layer)
      }
      break
    }
    case 'CIRCLE': {
      if (!Number.isFinite(e.x) || !Number.isFinite(e.y) || !Number.isFinite(e.radius) || !(e.radius > 0)) break
      const c = tp(e.x, e.y)
      const r = e.radius
      pushSnap(acc, c.x, c.y, K_CENTER, layer)
      for (const a of [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2]) {
        const q = tp(e.x + r * Math.cos(a), e.y + r * Math.sin(a))
        pushSnap(acc, q.x, q.y, K_END, layer)
      }
      // 비균일 스케일이면 원이 타원이 되지만 교차 계산용으로는 기하평균 반지름 원으로 근사한다
      pushArc(acc, c.x, c.y, r * k, 0, Math.PI * 2, layer)
      break
    }
    case 'ARC': {
      if (!Number.isFinite(e.x) || !Number.isFinite(e.y) || !Number.isFinite(e.radius) || !(e.radius > 0)) break
      const r = e.radius
      const c = tp(e.x, e.y)
      const a0 = e.hasStart ? (e.startAngle * Math.PI) / 180 : 0
      const a1 = e.hasEnd ? (e.endAngle * Math.PI) / 180 : 0
      let mid = (a0 + a1) / 2
      if (a1 < a0) mid = (a0 + a1 + Math.PI * 2) / 2
      const p0 = tp(e.x + r * Math.cos(a0), e.y + r * Math.sin(a0))
      const p1 = tp(e.x + r * Math.cos(a1), e.y + r * Math.sin(a1))
      const pm = tp(e.x + r * Math.cos(mid), e.y + r * Math.sin(mid))
      pushSnap(acc, c.x, c.y, K_CENTER, layer)
      pushSnap(acc, p0.x, p0.y, K_END, layer)
      pushSnap(acc, p1.x, p1.y, K_END, layer)
      pushSnap(acc, pm.x, pm.y, K_MID, layer)
      const TWO = Math.PI * 2
      let s0 = Math.atan2(p0.y - c.y, p0.x - c.x)
      let s1 = Math.atan2(p1.y - c.y, p1.x - c.x)
      const sm = Math.atan2(pm.y - c.y, pm.x - c.x)
      const span01 = ((((s1 - s0) % TWO) + TWO) % TWO) || TWO
      const rel = (((sm - s0) % TWO) + TWO) % TWO
      // 미러(음수 스케일)로 호 방향이 뒤집히면 시작·끝을 맞바꿔 반시계(CCW) 호로 정규화한다
      if (rel > span01 + 1e-9) {
        const tmp = s0
        s0 = s1
        s1 = tmp
      }
      pushArc(acc, c.x, c.y, r * k, s0, s1, layer)
      break
    }
    case 'ELLIPSE': {
      if (Number.isFinite(e.x) && Number.isFinite(e.y)) {
        const c = tp(e.x, e.y)
        pushSnap(acc, c.x, c.y, K_CENTER, layer)
      }
      break
    }
    case 'SPLINE': {
      for (const p of e.pts) {
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue
        const q = tp(p.x, p.y)
        pushSnap(acc, q.x, q.y, K_END, layer)
      }
      break
    }
    case 'POINT': {
      if (Number.isFinite(e.x) && Number.isFinite(e.y)) {
        const q = tp(e.x, e.y)
        pushSnap(acc, q.x, q.y, K_END, layer)
      }
      break
    }
    case 'SOLID':
    case '3DFACE': {
      for (const p of e.pts) {
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue
        const q = tp(p.x, p.y)
        pushSnap(acc, q.x, q.y, K_END, layer)
      }
      break
    }
    default:
      break
  }
}

interface ExpandTask {
  blockKey: string
  M: Mat2D
  layer: string
  stack: string[]
}

interface ExpandSeed {
  e: RawEntity
  layer: string
}

/**
 * ENTITIES 의 INSERT 목록을 BLOCKS 정의로 펼쳐 스냅 인덱스에 넣는다 (v2.8, v2.9 개선).
 * - Layer 0 상속: 블록 내부 엔티티가 레이어 0(또는 빈 값)이면 부모 INSERT 의 유효 레이어를 따른다
 * - OFF(62<0)·동결(70&1) 레이어, 60=1 숨김 엔티티/숨김 INSERT 는 제외
 * - OCS(210/220/230): INSERT 의 돌출 방향(예: (0,0,-1) 미러)을 삽입 변환에 곱하고,
 *   블록 내부 CIRCLE/ARC/LWPOLYLINE/POLYLINE/SOLID 의 OCS 도 엔티티별로 적용한다 (dxf-viewer 와 동일).
 * - 순환 참조는 스택 검사로, 깊이는 maxBlockDepth(기본 8)로 막는다.
 * - v2.9: 상한에 걸리면 조용히 버리지 않고 truncationReasons 에 남긴다.
 *   처리 순서는 FIFO(먼저 만난 INSERT 부터) + 인스턴스당 상한(maxBlockEntitiesPerInstance)으로
 *   한 거대 블록이 전체 예산을 먹지 않게 했다.
 */
async function expandBlocks(expansions: ExpandSeed[], blockDefs: Map<string, BlockDef>, acc: Accum, opts: ScanOptions): Promise<void> {
  const limits = acc.limits
  const maxDepth = limits.maxBlockDepth
  const queue: ExpandTask[] = []
  let head = 0
  let instanceCount = 0
  const bboxCache = new Map<string, Box2 | null>()
  /** v2.11: 블록 인스턴스의 월드 bbox 가 영역 밖이면 enqueue·예산 소비를 생략 */
  const instanceOutsideRegion = (key: string, W: Mat2D): boolean => {
    const r = acc.region
    if (!r) return false
    const b = blockLocalBBox(key, blockDefs, bboxCache)
    if (!b) return false // bbox 를 모르면(순환 등) 안전하게 포함
    const c0 = applyMat(W, b.minX, b.minY)
    const c1 = applyMat(W, b.maxX, b.minY)
    const c2 = applyMat(W, b.maxX, b.maxY)
    const c3 = applyMat(W, b.minX, b.maxY)
    const minX = Math.min(c0.x, c1.x, c2.x, c3.x)
    const maxX = Math.max(c0.x, c1.x, c2.x, c3.x)
    const minY = Math.min(c0.y, c1.y, c2.y, c3.y)
    const maxY = Math.max(c0.y, c1.y, c2.y, c3.y)
    return !regionHasBox(r, minX, minY, maxX, maxY)
  }
  const enqueueInsert = (e: RawEntity, parentM: Mat2D, parentLayer: string, stack: string[]) => {
    const key = e.blockName.trim().toUpperCase()
    if (!key) return
    const def = blockDefs.get(key)
    if (!def) {
      // 블록 정의를 찾지 못한 INSERT — dxf-viewer 도 "Unresolved block reference" 로 그리지 않는다
      acc.unmatchedInserts++
      return
    }
    acc.matchedInserts++
    if (stack.includes(key) || stack.length >= maxDepth) return
    const normIns = (e.layer || '').trim().toUpperCase()
    const insLayer = normIns === '' || normIns === '0' ? parentLayer : e.layer
    if (acc.layerOff.get(insLayer.trim().toUpperCase())) return
    const sx = Number.isFinite(e.sx) && e.sx !== 0 ? e.sx : 1
    const sy = Number.isFinite(e.sy) && e.sy !== 0 ? e.sy : 1
    const rot = Number.isFinite(e.rot) ? e.rot : 0
    const cols = Math.max(1, Math.min(1000, Math.floor(e.flags) || 1))
    const rows = Math.max(1, Math.min(1000, Math.floor(e.rows) || 1))
    const cs = Number.isFinite(e.colSpacing) ? e.colSpacing : 0
    const rs = Number.isFinite(e.rowSpacing) ? e.rowSpacing : 0
    const th = (rot * Math.PI) / 180
    const cos = Math.cos(th)
    const sin = Math.sin(th)
    const nextStack = stack.concat(key)
    // dxf-viewer 의 BlockContext.GetInsertionTransform 과 같은 순서:
    //   world = OCS · T(삽입점) · R(회전) · S(스케일) · T(-블록 기준점)   (OCS 는 있으면 premultiply)
    const base = insertMatrix(def.baseX, def.baseY, sx, sy, cos, sin, e.x, e.y)
    const ocs = ocsMatrix(e.extX, e.extY, e.extZ, e.elev)
    const worldBase = ocs ? compose(ocs, base) : base
    outer: for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        if (instanceCount >= limits.maxBlockInstances) {
          acc.truncReasons.add('block-instances')
          break outer
        }
        // MINSERT 배열 간격은 INSERT 의 회전 축을 따라 WCS 로 더한다(스케일은 곱하지 않는다 — dxf-viewer 와 동일)
        const ox = c * cs
        const oy = r * rs
        const shiftX = ox * cos - oy * sin
        const shiftY = ox * sin + oy * cos
        if (!Number.isFinite(shiftX) || !Number.isFinite(shiftY)) continue
        if (!Number.isFinite(e.x) || !Number.isFinite(e.y)) continue
        const Nw = ox !== 0 || oy !== 0 ? compose({ a: 1, b: 0, c: 0, d: 1, tx: shiftX, ty: shiftY }, worldBase) : worldBase
        const W = compose(parentM, Nw)
        // v2.11: 현재 뷰포트 영역 밖 블록 인스턴스는 펼치지 않는다 (예산·큐 소비 없음)
        if (instanceOutsideRegion(key, W)) continue
        queue.push({ blockKey: key, M: W, layer: insLayer, stack: nextStack })
        instanceCount++
        acc.blockInstanceCount++
      }
    }
  }

  for (const seed of expansions) enqueueInsert(seed.e, IDENTITY, seed.layer, [])
  let work = 0
  let cappedGlobal = false
  while (head < queue.length && !cappedGlobal) {
    const task = queue[head++]
    if (task.stack.length > maxDepth) continue
    const def = blockDefs.get(task.blockKey)
    if (!def) continue
    let instEmitted = 0
    for (const e of def.entities) {
      if (e.hidden) continue
      const norm = (e.layer || '').trim().toUpperCase()
      const layer = norm === '' || norm === '0' ? task.layer : e.layer
      if (acc.layerOff.get(layer.trim().toUpperCase())) continue
      if (e.type === 'INSERT') {
        enqueueInsert(e, task.M, layer, task.stack)
        continue
      }
      if (!isSnapGeometryType(e.type)) continue
      const ocs = entityOcsMatrix(e)
      const M = ocs ? compose(task.M, ocs) : task.M
      // v2.11: 영역 밖 기하는 펼치지 않고 예산(blockCount·instEmitted)도 소비하지 않는다
      if (!entityIntersectsRegion(e, M, acc.region)) continue
      if (acc.blockCount >= limits.maxBlockEntities) {
        acc.truncReasons.add('block-entities')
        cappedGlobal = true
        break
      }
      if (instEmitted >= limits.maxBlockEntitiesPerInstance) {
        acc.truncReasons.add('block-instance-limit')
        break
      }
      emitTransformed(e, M, layer, acc)
      instEmitted++
      acc.blockCount++
      work++
      if ((work & 8191) === 0) {
        opts.onProgress?.(Math.min(0.99, 0.5 + 0.49 * (head / Math.max(1, queue.length))))
        await new Promise((r) => setTimeout(r, 0))
        if (opts.isCancelled?.()) return
      }
    }
  }
}

/** 되돌릴 수 있는 Float64Array (v2.9: 대형 도면 메모리 절약 — 숫자 JS 배열 대신 TypedArray 로 바로 누적) */
class NumBuf {
  data: Float64Array
  len = 0
  constructor(cap = 1024) {
    this.data = new Float64Array(cap)
  }
  push(v: number) {
    if (this.len >= this.data.length) {
      const next = new Float64Array(this.data.length * 2)
      next.set(this.data)
      this.data = next
    }
    this.data[this.len++] = v
  }
  finish(): Float64Array {
    return this.len === this.data.length ? this.data : this.data.slice(0, this.len)
  }
}

class IntBuf {
  data: Int32Array
  len = 0
  constructor(cap = 1024) {
    this.data = new Int32Array(cap)
  }
  push(v: number) {
    if (this.len >= this.data.length) {
      const next = new Int32Array(this.data.length * 2)
      next.set(this.data)
      this.data = next
    }
    this.data[this.len++] = v
  }
  finish(): Int32Array {
    return this.len === this.data.length ? this.data : this.data.slice(0, this.len)
  }
}

class ByteBuf {
  data: Uint8Array
  len = 0
  constructor(cap = 1024) {
    this.data = new Uint8Array(cap)
  }
  push(v: number) {
    if (this.len >= this.data.length) {
      const next = new Uint8Array(this.data.length * 2)
      next.set(this.data)
      this.data = next
    }
    this.data[this.len++] = v
  }
  finish(): Uint8Array {
    return this.len === this.data.length ? this.data : this.data.slice(0, this.len)
  }
}

interface Accum {
  xs: NumBuf
  ys: NumBuf
  kinds: ByteBuf
  layerIds: IntBuf
  layerNames: string[]
  layerMap: Map<string, number>
  texts: TextHit[]
  // v2.7 교차점 스냅용 선분(LINE·POLYLINE 변)과 원/호
  segX1: NumBuf
  segY1: NumBuf
  segX2: NumBuf
  segY2: NumBuf
  segLayer: IntBuf
  arcCx: NumBuf
  arcCy: NumBuf
  arcR: NumBuf
  arcA0: NumBuf
  arcA1: NumBuf
  arcLayer: IntBuf
  /** DXF LAYER 표 — 정규화 이름(trim·대문자) → OFF/동결 여부 */
  layerOff: Map<string, boolean>
  /** 레이어 id 별 OFF/동결 여부 (lid 에서 한 번만 계산) — v2.11 빌드 단계 제외용 */
  layerOffById: number[]
  /** v2.11: 뷰포트 우선 수집 영역 (null 이면 전체 도면) */
  region: SnapRegion | null
  // v2.9 진단·상한
  limits: Required<SnapLimits>
  topCount: number
  blockCount: number
  blockInstanceCount: number
  blockDefCount: number
  matchedInserts: number
  unmatchedInserts: number
  truncReasons: Set<string>
}

function newAccum(limits?: SnapLimits, region?: SnapRegion | null): Accum {
  return {
    xs: new NumBuf(4096),
    ys: new NumBuf(4096),
    kinds: new ByteBuf(4096),
    layerIds: new IntBuf(4096),
    layerNames: [],
    layerMap: new Map(),
    texts: [],
    segX1: new NumBuf(2048),
    segY1: new NumBuf(2048),
    segX2: new NumBuf(2048),
    segY2: new NumBuf(2048),
    segLayer: new IntBuf(2048),
    arcCx: new NumBuf(512),
    arcCy: new NumBuf(512),
    arcR: new NumBuf(512),
    arcA0: new NumBuf(512),
    arcA1: new NumBuf(512),
    arcLayer: new IntBuf(512),
    layerOff: new Map(),
    layerOffById: [],
    region: region ?? null,
    limits: resolveLimits(limits),
    topCount: 0,
    blockCount: 0,
    blockInstanceCount: 0,
    blockDefCount: 0,
    matchedInserts: 0,
    unmatchedInserts: 0,
    truncReasons: new Set(),
  }
}

function lid(acc: Accum, name: string): number {
  let i = acc.layerMap.get(name)
  if (i === undefined) {
    i = acc.layerNames.length
    acc.layerMap.set(name, i)
    acc.layerNames.push(name)
    // v2.11: OFF/동결 레이어는 후보·예산에서 모두 제외 — 레이어 이름은 통계(offLayers)에 남긴다
    acc.layerOffById.push(acc.layerOff.get(name.trim().toUpperCase()) ? 1 : 0)
  }
  return i
}

/** 점이 스냅 수집 영역 안인지 (region 이 없으면 항상 참) */
function regionHasPoint(r: SnapRegion | null, x: number, y: number): boolean {
  if (!r) return true
  return x >= r.minX && x <= r.maxX && y >= r.minY && y <= r.maxY
}

/** 두 점의 바운딩 박스가 스냅 수집 영역과 겹치는지 (region 이 없으면 항상 참) */
function regionHasBox(r: SnapRegion | null, x1: number, y1: number, x2: number, y2: number): boolean {
  if (!r) return true
  const loX = x1 < x2 ? x1 : x2
  const hiX = x1 < x2 ? x2 : x1
  const loY = y1 < y2 ? y1 : y2
  const hiY = y1 < y2 ? y2 : y1
  return !(hiX < r.minX || loX > r.maxX || hiY < r.minY || loY > r.maxY)
}

interface Box2 {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/** 엔티티의 월드 바운딩 박스 (변환 M 적용 후) — 영역 판정·블록 bbox 캐시용 */
function entityWorldBBox(e: RawEntity, M: Mat2D): Box2 | null {
  const tp = (x: number, y: number) => ({ x: M.a * x + M.b * y + M.tx, y: M.c * x + M.d * y + M.ty })
  const k = Math.sqrt(Math.abs(M.a * M.d - M.b * M.c)) || 1
  switch (e.type) {
    case 'LINE': {
      if (!Number.isFinite(e.x) || !Number.isFinite(e.y) || !Number.isFinite(e.x2) || !Number.isFinite(e.y2)) return null
      const p1 = tp(e.x, e.y)
      const p2 = tp(e.x2, e.y2)
      return { minX: Math.min(p1.x, p2.x), minY: Math.min(p1.y, p2.y), maxX: Math.max(p1.x, p2.x), maxY: Math.max(p1.y, p2.y) }
    }
    case 'LWPOLYLINE':
    case 'POLYLINE':
    case 'SPLINE':
    case 'SOLID':
    case '3DFACE': {
      let minX = Infinity
      let minY = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      for (const p of e.pts) {
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue
        const q = tp(p.x, p.y)
        if (q.x < minX) minX = q.x
        if (q.x > maxX) maxX = q.x
        if (q.y < minY) minY = q.y
        if (q.y > maxY) maxY = q.y
      }
      if (!(minX <= maxX)) return null
      return { minX, minY, maxX, maxY }
    }
    case 'CIRCLE':
    case 'ARC': {
      if (!Number.isFinite(e.x) || !Number.isFinite(e.y) || !Number.isFinite(e.radius) || !(e.radius > 0)) return null
      const c = tp(e.x, e.y)
      const rr = e.radius * k
      return { minX: c.x - rr, minY: c.y - rr, maxX: c.x + rr, maxY: c.y + rr }
    }
    case 'ELLIPSE':
    case 'POINT': {
      if (!Number.isFinite(e.x) || !Number.isFinite(e.y)) return null
      const q = tp(e.x, e.y)
      return { minX: q.x, minY: q.y, maxX: q.x, maxY: q.y }
    }
    default:
      return null
  }
}

/** 엔티티의 월드 바운딩 박스가 스냅 수집 영역과 겹치는지 — 빌드 전 예산(topCount 등) 판정용 */
function entityIntersectsRegion(e: RawEntity, M: Mat2D, r: SnapRegion | null): boolean {
  if (!r) return true
  const b = entityWorldBBox(e, M)
  if (!b) return false
  return regionHasBox(r, b.minX, b.minY, b.maxX, b.maxY)
}
function pushSnap(acc: Accum, x: unknown, y: unknown, kind: number, layer: string) {
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return
  const id = lid(acc, layer)
  if (acc.layerOffById[id]) return // v2.11: OFF/동결 레이어는 빌드 단계에서 제외
  if (!regionHasPoint(acc.region, x, y)) return // v2.11: 뷰포트 영역 밖 제외
  acc.xs.push(x)
  acc.ys.push(y)
  acc.kinds.push(kind)
  acc.layerIds.push(id)
}

function pushSeg(acc: Accum, x1: number, y1: number, x2: number, y2: number, layer: string) {
  if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) return
  if (x1 === x2 && y1 === y2) return
  const id = lid(acc, layer)
  if (acc.layerOffById[id]) return
  if (!regionHasBox(acc.region, x1, y1, x2, y2)) return
  acc.segX1.push(x1)
  acc.segY1.push(y1)
  acc.segX2.push(x2)
  acc.segY2.push(y2)
  acc.segLayer.push(id)
}

function pushArc(acc: Accum, cx: number, cy: number, r: number, a0: number, a1: number, layer: string) {
  if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(r) || r <= 0) return
  if (!Number.isFinite(a0) || !Number.isFinite(a1)) return
  const id = lid(acc, layer)
  if (acc.layerOffById[id]) return
  if (!regionHasBox(acc.region, cx - r, cy - r, cx + r, cy + r)) return
  const TWO_PI = Math.PI * 2
  let s = ((a0 % TWO_PI) + TWO_PI) % TWO_PI
  let span = a1 - a0
  if (span < 0) span = ((span % TWO_PI) + TWO_PI) % TWO_PI
  if (span === 0) span = TWO_PI
  if (span > TWO_PI) span = TWO_PI
  acc.arcCx.push(cx)
  acc.arcCy.push(cy)
  acc.arcR.push(r)
  acc.arcA0.push(s)
  acc.arcA1.push(s + span)
  acc.arcLayer.push(id)
}

/** 엔티티 하나를 스냅 포인트·문자 목록으로 반영한다 (기존 buildIndices와 같은 규칙). */
function emitEntity(e: RawEntity, acc: Accum, wantSnap: boolean, wantText: boolean) {
  if (e.hidden) return
  const layer = e.layer || '0'
  const type = e.type
  if (wantSnap) {
    if (type === 'INSERT') {
      // 삽입점도 끝점 후보로 둔다 (dxf-viewer 가 그리는 점은 아님 — 기존 v2.8 동작 유지, OCS 만 반영)
      if (Number.isFinite(e.x) && Number.isFinite(e.y)) {
        const ocs = ocsMatrix(e.extX, e.extY, e.extZ, e.elev)
        const p = ocs ? applyMat(ocs, e.x, e.y) : { x: e.x, y: e.y }
        pushSnap(acc, p.x, p.y, K_END, layer)
      }
    } else if (isSnapGeometryType(type)) {
      // v2.11: 레이어 이름은 통계(offLayers)에 남기되 OFF/동결 레이어는 후보·예산에서 제외
      const layerId = lid(acc, layer)
      if (acc.layerOffById[layerId]) {
        // OFF·동결 레이어 — 스냅 후보에서 제외
      } else {
        const ocs = entityOcsMatrix(e)
        const M = ocs ?? IDENTITY
        if (!entityIntersectsRegion(e, M, acc.region)) {
          // v2.11: 현재 뷰포트 영역 밖 엔티티 — 수집하지 않고 예산(topCount)도 소비하지 않는다
        } else if (acc.topCount >= acc.limits.maxTopEntities) {
          acc.truncReasons.add('top-entities')
        } else {
          acc.topCount++
          // v2.9: dxf-viewer 와 같이 OCS(210/220/230) 엔티티는 월드로 변환해 넣는다
          // (ARC/CIRCLE/LWPOLYLINE/POLYLINE/SOLID). LINE·SPLINE·POINT·3DFACE·ELLIPSE 는 WCS.
          emitTransformed(e, M, layer, acc)
        }
      }
    }
  }
  if (wantText) {
    if (type === 'TEXT' || type === 'ATTRIB') {
      const t = cleanDxfText(e.text1)
      if (t) acc.texts.push({ text: t, x: Number.isFinite(e.x) ? e.x : 0, y: Number.isFinite(e.y) ? e.y : 0, layer, type, height: Number.isFinite(e.height) ? e.height : undefined })
    } else if (type === 'MTEXT') {
      const raw = e.textChunks3.join('') + e.text1
      const t = cleanMText(raw)
      if (t) acc.texts.push({ text: t, x: Number.isFinite(e.x) ? e.x : 0, y: Number.isFinite(e.y) ? e.y : 0, layer, type, height: Number.isFinite(e.height) ? e.height : undefined })
    } else if (type === 'DIMENSION') {
      const t = cleanDxfText(e.text1)
      if (t) {
        const px = Number.isFinite(e.x2) ? e.x2 : e.x
        const py = Number.isFinite(e.y2) ? e.y2 : e.y
        acc.texts.push({ text: t, x: Number.isFinite(px) ? px : 0, y: Number.isFinite(py) ? py : 0, layer, type })
      }
    }
  }
}

async function scanEntities(
  bytes: Uint8Array,
  encoding: string,
  wantSnap: boolean,
  wantText: boolean,
  opts: ScanOptions = {}
): Promise<Accum> {
  const data = toScannableBytes(bytes, encoding)
  const sc = new PairScanner(data, encoding)
  const acc = newAccum(opts.limits, opts.region ?? null)
  const yieldEvery = opts.yieldEvery ?? 20000
  let section = ''
  let expectSectionName = false
  let cur: RawEntity | null = null
  let count = 0
  // v2.7: TABLES 섹션의 LAYER 레코드(2 이름 · 62 색 · 70 플래그)에서 꺼짐(62<0)·동결(70&1) 레이어를 읽는다
  let inLayerRec = false
  let layerRecName = ''
  let layerRecColor = 0
  let layerRecFlags = 0
  const normLayerKey = (s: string) => s.trim().toUpperCase()
  const flushLayerRec = () => {
    if (!inLayerRec) return
    inLayerRec = false
    if (layerRecName) acc.layerOff.set(normLayerKey(layerRecName), layerRecColor < 0 || (layerRecFlags & 1) !== 0)
  }

  // v2.8: BLOCKS 섹션 정의와 ENTITIES 의 INSERT 확장 작업 목록
  const blockDefs = new Map<string, BlockDef>()
  // TS 는 클로저 안의 대입을 보지 못하므로 get/set 으로 좁힘을 피한다
  const blockState: { cur: BlockDef | null } = { cur: null }
  const getCurBlock = (): BlockDef | null => blockState.cur
  const setCurBlock = (b: BlockDef | null) => {
    blockState.cur = b
  }
  const expansions: ExpandSeed[] = []

  let lastPolyline: RawEntity | null = null
  const pushEntity = (e: RawEntity) => {
    if (section === 'BLOCKS') {
      const cb0 = getCurBlock()
      if (wantSnap && cb0) cb0.entities.push(e)
      return
    }
    emitEntity(e, acc, wantSnap, wantText)
    // v2.8: 숨긴 INSERT(60=1)는 제외 — 보이는 INSERT 만 블록 내부 기하를 펼친다
    if (wantSnap && e.type === 'INSERT' && !e.hidden) expansions.push({ e, layer: e.layer || '0' })
  }
  const finalize = () => {
    if (!cur) return
    const e = cur
    cur = null
    if (e.type === 'BLOCK') {
      if (section === 'BLOCKS') {
        setCurBlock({ key: e.blockName.trim().toUpperCase(), baseX: Number.isFinite(e.x) ? e.x : 0, baseY: Number.isFinite(e.y) ? e.y : 0, entities: [] })
      }
      return
    }
    if (e.type === 'VERTEX') {
      // POLYLINE 의 정점은 부모(POLYLINE)의 pts 로 합친다
      if (lastPolyline && Number.isFinite(e.x) && Number.isFinite(e.y)) {
        lastPolyline.pts.push({ x: e.x, y: e.y })
      }
      return
    }
    if (e.type === 'SEQEND') {
      if (lastPolyline) {
        const poly = lastPolyline
        lastPolyline = null
        pushEntity(poly)
      }
      return
    }
    if (lastPolyline) {
      const poly = lastPolyline
      lastPolyline = null
      pushEntity(poly)
    }
    if (e.type === 'POLYLINE') {
      lastPolyline = e
      return
    }
    pushEntity(e)
  }


  const total = data.length
  while (sc.next()) {
    const code = sc.code
    if (code === 0) {
      finalize()
      if (sc.eqAscii('SECTION')) {
        expectSectionName = true
        section = ''
        cur = null
        continue
      }
      if (sc.eqAscii('ENDSEC')) {
        flushLayerRec()
        if (lastPolyline) {
          const poly = lastPolyline
          lastPolyline = null
          pushEntity(poly)
        }
        const cbSec = getCurBlock()
        if (section === 'BLOCKS' && cbSec) {
          if (cbSec.key) blockDefs.set(cbSec.key, cbSec)
          setCurBlock(null)
        }
        section = ''
        continue
      }
      if (section === 'TABLES') {
        if (sc.eqAscii('LAYER')) {
          flushLayerRec()
          inLayerRec = true
          layerRecName = ''
          layerRecColor = 0
          layerRecFlags = 0
        } else {
          flushLayerRec()
        }
      }
      if (section === 'BLOCKS') {
        if (sc.eqAscii('ENDBLK')) {
          const cbEnd = getCurBlock()
          if (cbEnd) {
            if (cbEnd.key) blockDefs.set(cbEnd.key, cbEnd)
            setCurBlock(null)
          }
          continue
        }
        const type = sc.str().toUpperCase()
        cur = newRaw(type)
        count++
        if (count % yieldEvery === 0) {
          opts.onProgress?.(sc.pos / total)
          await new Promise((r) => setTimeout(r, 0))
          if (opts.isCancelled?.()) return acc
        }
        continue
      }
      if (section === 'ENTITIES') {
        const type = sc.str().toUpperCase()
        cur = newRaw(type)
        count++
        if (count % yieldEvery === 0) {
          opts.onProgress?.(sc.pos / total)
          await new Promise((r) => setTimeout(r, 0))
          if (opts.isCancelled?.()) return acc
        }
      }
      continue
    }
    if (expectSectionName && code === 2) {
      section = sc.str().trim().toUpperCase()
      expectSectionName = false
      continue
    }
    if (section === 'TABLES' && inLayerRec) {
      if (code === 2) layerRecName = sc.str()
      else if (code === 62) layerRecColor = sc.num()
      else if (code === 70) layerRecFlags = sc.num()
      continue
    }
    if ((section !== 'ENTITIES' && section !== 'BLOCKS') || !cur) continue

    switch (code) {
      case 8:
        cur.layer = sc.str()
        break
      case 60:
        cur.hidden = sc.num() !== 0
        break
      case 2:
        // v2.8: INSERT 참조 블록 이름 · BLOCK 정의 이름
        if (cur.type === 'INSERT' || cur.type === 'BLOCK') cur.blockName = sc.str()
        break
      case 41:
        if (cur.type === 'INSERT') cur.sx = sc.num()
        break
      case 42:
        if (cur.type === 'INSERT') cur.sy = sc.num()
        break
      case 44:
        if (cur.type === 'INSERT') cur.colSpacing = sc.num()
        break
      case 45:
        if (cur.type === 'INSERT') cur.rowSpacing = sc.num()
        break
      case 71:
        if (cur.type === 'INSERT') cur.rows = sc.num()
        break
      case 10: {
        const x = sc.num()
        cur.curX = x
        if (cur.type === 'SOLID' || cur.type === '3DFACE' || cur.type === 'SPLINE') {
          cur.pts.push({ x, y: NaN })
        } else if (cur.type !== 'LWPOLYLINE' && cur.type !== 'POLYLINE' && cur.type !== 'VERTEX') {
          if (!Number.isFinite(cur.x)) cur.x = x
        }
        break
      }
      case 20: {
        const y = sc.num()
        if (cur.type === 'LWPOLYLINE') {
          if (cur.curX !== null) {
            cur.pts.push({ x: cur.curX, y })
            cur.curX = null
          }
        } else if (cur.type === 'POLYLINE') {
          // v2.9: POLYLINE 헤더의 그룹 10/20 은 항상 (0,0) 인 자리표시값이다 (정점은 VERTEX 가 가진다).
          // 예전에는 이 (0,0) 이 첫 정점으로 들어가 원점까지 가짜 변·끝점이 생겼다.
          cur.curX = null
        } else if (cur.type === 'VERTEX') {
          cur.x = cur.curX ?? cur.x
          cur.y = y
        } else if (cur.type === 'SOLID' || cur.type === '3DFACE' || cur.type === 'SPLINE') {
          const last = cur.pts[cur.pts.length - 1]
          if (last && Number.isNaN(last.y)) last.y = y
        } else if (!Number.isFinite(cur.y)) {
          cur.y = y
        }
        break
      }
      case 11: {
        const v = sc.num()
        if (cur.type === 'LINE' || cur.type === 'DIMENSION') cur.x2 = v
        else if (cur.type === 'SPLINE') cur.pts.push({ x: v, y: NaN })
        break
      }
      case 21: {
        const v = sc.num()
        if (cur.type === 'LINE' || cur.type === 'DIMENSION') cur.y2 = v
        else if (cur.type === 'SPLINE') {
          const last = cur.pts[cur.pts.length - 1]
          if (last && Number.isNaN(last.y)) last.y = v
        }
        break
      }
      case 40:
        cur.height = sc.num()
        if (cur.type === 'CIRCLE' || cur.type === 'ARC') cur.radius = cur.height
        break
      case 30:
        // v2.9: OCS 고도(elevation) — CIRCLE/ARC 중심 Z · INSERT 삽입점 Z · POLYLINE 고도 · SOLID 첫 점 Z
        if (!Number.isFinite(cur.elev)) cur.elev = sc.num()
        break
      case 38:
        // v2.9: LWPOLYLINE 고도 (그룹 38)
        if (cur.type === 'LWPOLYLINE') cur.elev = sc.num()
        break
      case 210:
        // v2.9: OCS 돌출 방향(임의 축) — 210/220/230
        cur.extX = sc.num()
        break
      case 220:
        cur.extY = sc.num()
        break
      case 230:
        cur.extZ = sc.num()
        break
      case 50:
        cur.rot = sc.num()
        if (cur.type === 'ARC') {
          cur.startAngle = cur.rot
          cur.hasStart = true
        }
        break
      case 51:
        if (cur.type === 'ARC') {
          cur.endAngle = sc.num()
          cur.hasEnd = true
        }
        break
      case 70:
        cur.flags = sc.num()
        break
      case 1:
        cur.text1 = sc.str()
        break
      case 3:
        if (cur.type === 'MTEXT') cur.textChunks3.push(sc.str())
        break
      default:
        break
    }
  }
  finalize()
  if (lastPolyline) {
    const poly = lastPolyline
    lastPolyline = null
    pushEntity(poly)
  }
  if (wantSnap) acc.blockDefCount = blockDefs.size
  if (wantSnap && expansions.length > 0 && blockDefs.size > 0) {
    await expandBlocks(expansions, blockDefs, acc, opts)
  }
  opts.onProgress?.(1)
  return acc
}

/** 스냅 인덱스(끝점/교차점/중간점/중심)를 DXF 바이트에서 만든다. */
export async function buildSnapIndexFromDxf(bytes: Uint8Array, encoding: string, opts: ScanOptions = {}): Promise<SnapIndex> {
  if (opts.debugFail) throw new Error(opts.debugFail)
  const t0 = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now()
  const acc = await scanEntities(bytes, encoding, true, false, opts)
  const xs = acc.xs.finish()
  const ys = acc.ys.finish()
  const layerNames = acc.layerNames
  const layerOff = Uint8Array.from(layerNames.map((n) => (acc.layerOff.get(n.trim().toUpperCase()) ? 1 : 0)))
  // v2.7: 포인트·선분·원/호를 공간 분할 그리드로 묶는다 (포인터 주변 후보만 탐색)
  const grid = buildPointGrid(xs, ys)
  const segX1 = acc.segX1.finish()
  const segY1 = acc.segY1.finish()
  const segX2 = acc.segX2.finish()
  const segY2 = acc.segY2.finish()
  const segLayer = acc.segLayer.finish()
  const segN = segLayer.length
  const segBoxes = new Float64Array(segN * 4)
  for (let i = 0; i < segN; i++) {
    const x1 = segX1[i]
    const y1 = segY1[i]
    const x2 = segX2[i]
    const y2 = segY2[i]
    segBoxes[i * 4] = Math.min(x1, x2)
    segBoxes[i * 4 + 1] = Math.min(y1, y2)
    segBoxes[i * 4 + 2] = Math.max(x1, x2)
    segBoxes[i * 4 + 3] = Math.max(y1, y2)
  }
  const seg = buildBoxGrid(segBoxes, 48)
  const arcCx = acc.arcCx.finish()
  const arcCy = acc.arcCy.finish()
  const arcR = acc.arcR.finish()
  const arcA0 = acc.arcA0.finish()
  const arcA1 = acc.arcA1.finish()
  const arcLayer = acc.arcLayer.finish()
  const arcN = arcLayer.length
  const arcBoxes = new Float64Array(arcN * 4)
  for (let i = 0; i < arcN; i++) {
    const cx = arcCx[i]
    const cy = arcCy[i]
    const r = arcR[i]
    arcBoxes[i * 4] = cx - r
    arcBoxes[i * 4 + 1] = cy - r
    arcBoxes[i * 4 + 2] = cx + r
    arcBoxes[i * 4 + 3] = cy + r
  }
  const arc = buildBoxGrid(arcBoxes, 48)
  const t1 = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now()
  const stats: SnapStats = {
    topLevelEntities: acc.topCount,
    blockEntities: acc.blockCount,
    blockInstances: acc.blockInstanceCount,
    blockDefs: acc.blockDefCount,
    matchedInserts: acc.matchedInserts,
    unmatchedInserts: acc.unmatchedInserts,
    truncated: acc.truncReasons.size > 0,
    truncationReasons: Array.from(acc.truncReasons),
    limits: {
      maxTopEntities: acc.limits.maxTopEntities,
      maxBlockEntities: acc.limits.maxBlockEntities,
      maxBlockInstances: acc.limits.maxBlockInstances,
      maxBlockEntitiesPerInstance: acc.limits.maxBlockEntitiesPerInstance,
    },
    buildMs: Math.round((t1 - t0) * 10) / 10,
  }
  return {
    xs,
    ys,
    kinds: acc.kinds.finish(),
    layerIds: acc.layerIds.finish(),
    layerNames,
    layerOff,
    region: acc.region,
    truncated: stats.truncated,
    stats,
    grid,
    segX1,
    segY1,
    segX2,
    segY2,
    segLayer,
    segGrid: seg.grid,
    segBig: seg.big,
    arcCx,
    arcCy,
    arcR,
    arcA0,
    arcA1,
    arcLayer,
    arcGrid: arc.grid,
    arcBig: arc.big,
  }
}

/** 문자 검색 인덱스를 DXF 바이트에서 만든다. */
export async function buildTextIndexFromDxf(bytes: Uint8Array, encoding: string, opts: ScanOptions = {}): Promise<TextIndex> {
  const acc = await scanEntities(bytes, encoding, false, true, opts)
  return { items: acc.texts }
}
