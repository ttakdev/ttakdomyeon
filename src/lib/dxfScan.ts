// 대형 DXF를 위한 경량 바이트 스캐너.
//
// 21MB 급 DWG는 DXF로 바꾸면 수백 MB가 되고, dxf-viewer가 이를 전부 JS 객체로 파싱한 결과(parsedDxf)를
// 메인 스레드로 복사하면 메모리·GC·대기 시간이 폭발한다. 그래서 뷰어에는 parsedDxf를 남기지 않고
// (retainParsedDxf: false) 원본 DXF 바이트만 들고 있다가,
//   - 측정(스냅) 인덱스는 '측정' 모드를 처음 켤 때
//   - 문자 검색 인덱스는 '검색' 시트를 처음 열 때
// 이 스캐너로 필요로 하는 엔티티(ENTITIES 섹션)만 한 번 훑어 만든다. 청크 단위로 양보(yield)해
// 진행률을 보여 주고 UI가 멈추지 않게 한다.
import type { SnapIndex, TextHit, TextIndex } from '../types'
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

interface ScanOptions {
  yieldEvery?: number
  onProgress?: (fraction: number) => void
  isCancelled?: () => boolean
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

const IDENTITY: Mat2D = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 }
/** 최대 중첩 깊이 (순환 참조·폭주 방어) */
const MAX_BLOCK_DEPTH = 8
/** 블록에서 펼쳐 내보낼 최대 기하 엔티티 수 (대형 21MB 도면 메모리·시간 상한) */
const MAX_BLOCK_ENTITIES = 600_000
/** MINSERT 배열 포함 전체 인스턴스 생성 상한 */
const MAX_BLOCK_INSTANCES = 200_000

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
 * ENTITIES 의 INSERT 목록을 BLOCKS 정의로 펼쳐 스냅 인덱스에 넣는다 (v2.8).
 * - Layer 0 상속: 블록 내부 엔티티가 레이어 0(또는 빈 값)이면 부모 INSERT 의 유효 레이어를 따른다
 * - OFF(62<0)·동결(70&1) 레이어, 60=1 숨김 엔티티/숨김 INSERT 는 제외
 * - 순환 참조는 스택 검사로, 깊이는 MAX_BLOCK_DEPTH(8)로 막고, 엔티티 수는 MAX_BLOCK_ENTITIES 로 상한
 */
async function expandBlocks(expansions: ExpandSeed[], blockDefs: Map<string, BlockDef>, acc: Accum, opts: ScanOptions): Promise<void> {
  const tasks: ExpandTask[] = []
  let instanceCount = 0
  const enqueueInsert = (e: RawEntity, parentM: Mat2D, parentLayer: string, stack: string[]) => {
    const key = e.blockName.trim().toUpperCase()
    if (!key || !blockDefs.has(key)) return
    if (stack.includes(key) || stack.length >= MAX_BLOCK_DEPTH) return
    const def = blockDefs.get(key) as BlockDef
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
    outer: for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        if (instanceCount >= MAX_BLOCK_INSTANCES) break outer
        // MINSERT 배열 간격은 INSERT 의 회전 축을 따라(스케일은 곱하지 않는다 — dxf-viewer 와 동일)
        const ox = c * cs
        const oy = r * rs
        const shiftX = ox * cos - oy * sin
        const shiftY = ox * sin + oy * cos
        const px = e.x + shiftX
        const py = e.y + shiftY
        if (!Number.isFinite(px) || !Number.isFinite(py)) continue
        const N = insertMatrix(def.baseX, def.baseY, sx, sy, cos, sin, px, py)
        tasks.push({ blockKey: key, M: compose(parentM, N), layer: insLayer, stack: nextStack })
        instanceCount++
      }
    }
  }

  for (const seed of expansions) enqueueInsert(seed.e, IDENTITY, seed.layer, [])
  let emitted = 0
  let work = 0
  let capped = false
  while (tasks.length > 0) {
    const task = tasks.pop() as ExpandTask
    if (task.stack.length > MAX_BLOCK_DEPTH) continue
    const def = blockDefs.get(task.blockKey)
    if (!def) continue
    for (const e of def.entities) {
      if (e.hidden) continue
      const norm = (e.layer || '').trim().toUpperCase()
      const layer = norm === '' || norm === '0' ? task.layer : e.layer
      if (acc.layerOff.get(layer.trim().toUpperCase())) continue
      if (e.type === 'INSERT') {
        enqueueInsert(e, task.M, layer, task.stack)
        continue
      }
      if (emitted >= MAX_BLOCK_ENTITIES) {
        capped = true
        break
      }
      emitTransformed(e, task.M, layer, acc)
      emitted++
      work++
      if ((work & 8191) === 0) {
        opts.onProgress?.(Math.min(0.995, 0.5 + 0.495 * (emitted / MAX_BLOCK_ENTITIES)))
        await new Promise((r) => setTimeout(r, 0))
        if (opts.isCancelled?.()) return
      }
    }
    if (capped) break
  }
}

interface Accum {
  xs: number[]
  ys: number[]
  kinds: number[]
  layerIds: number[]
  layerNames: string[]
  layerMap: Map<string, number>
  texts: TextHit[]
  // v2.7 교차점 스냅용 선분(LINE·POLYLINE 변)과 원/호
  segX1: number[]
  segY1: number[]
  segX2: number[]
  segY2: number[]
  segLayer: number[]
  arcCx: number[]
  arcCy: number[]
  arcR: number[]
  arcA0: number[]
  arcA1: number[]
  arcLayer: number[]
  /** DXF LAYER 표 — 정규화 이름(trim·대문자) → OFF/동결 여부 */
  layerOff: Map<string, boolean>
}

function newAccum(): Accum {
  return {
    xs: [],
    ys: [],
    kinds: [],
    layerIds: [],
    layerNames: [],
    layerMap: new Map(),
    texts: [],
    segX1: [],
    segY1: [],
    segX2: [],
    segY2: [],
    segLayer: [],
    arcCx: [],
    arcCy: [],
    arcR: [],
    arcA0: [],
    arcA1: [],
    arcLayer: [],
    layerOff: new Map(),
  }
}

function lid(acc: Accum, name: string): number {
  let i = acc.layerMap.get(name)
  if (i === undefined) {
    i = acc.layerNames.length
    acc.layerMap.set(name, i)
    acc.layerNames.push(name)
  }
  return i
}

function pushSnap(acc: Accum, x: unknown, y: unknown, kind: number, layer: string) {
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return
  acc.xs.push(x)
  acc.ys.push(y)
  acc.kinds.push(kind)
  acc.layerIds.push(lid(acc, layer))
}

function pushSeg(acc: Accum, x1: number, y1: number, x2: number, y2: number, layer: string) {
  if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) return
  if (x1 === x2 && y1 === y2) return
  acc.segX1.push(x1)
  acc.segY1.push(y1)
  acc.segX2.push(x2)
  acc.segY2.push(y2)
  acc.segLayer.push(lid(acc, layer))
}

function pushArc(acc: Accum, cx: number, cy: number, r: number, a0: number, a1: number, layer: string) {
  if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(r) || r <= 0) return
  if (!Number.isFinite(a0) || !Number.isFinite(a1)) return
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
  acc.arcLayer.push(lid(acc, layer))
}

/** 엔티티 하나를 스냅 포인트·문자 목록으로 반영한다 (기존 buildIndices와 같은 규칙). */
function emitEntity(e: RawEntity, acc: Accum, wantSnap: boolean, wantText: boolean) {
  if (e.hidden) return
  const layer = e.layer || '0'
  const type = e.type
  if (wantSnap) {
    switch (type) {
      case 'LINE': {
        if (Number.isFinite(e.x) && Number.isFinite(e.y) && Number.isFinite(e.x2) && Number.isFinite(e.y2)) {
          pushSnap(acc, e.x, e.y, K_END, layer)
          pushSnap(acc, e.x2, e.y2, K_END, layer)
          pushSnap(acc, (e.x + e.x2) / 2, (e.y + e.y2) / 2, K_MID, layer)
          pushSeg(acc, e.x, e.y, e.x2, e.y2, layer)
        }
        break
      }
      case 'LWPOLYLINE':
      case 'POLYLINE': {
        const v = e.pts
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
      case 'ARC': {
        if (!Number.isFinite(e.x) || !Number.isFinite(e.y) || !Number.isFinite(e.radius)) break
        const r = e.radius
        const a0 = e.hasStart ? (e.startAngle * Math.PI) / 180 : 0
        const a1 = e.hasEnd ? (e.endAngle * Math.PI) / 180 : 0
        pushSnap(acc, e.x, e.y, K_CENTER, layer)
        pushSnap(acc, e.x + r * Math.cos(a0), e.y + r * Math.sin(a0), K_END, layer)
        pushSnap(acc, e.x + r * Math.cos(a1), e.y + r * Math.sin(a1), K_END, layer)
        let mid = (a0 + a1) / 2
        if (a1 < a0) mid = (a0 + a1 + Math.PI * 2) / 2
        pushSnap(acc, e.x + r * Math.cos(mid), e.y + r * Math.sin(mid), K_MID, layer)
        pushArc(acc, e.x, e.y, r, e.hasStart ? a0 : 0, e.hasEnd ? a1 : a0, layer)
        break
      }
      case 'CIRCLE': {
        if (!Number.isFinite(e.x) || !Number.isFinite(e.y) || !Number.isFinite(e.radius)) break
        const r = e.radius
        pushSnap(acc, e.x, e.y, K_CENTER, layer)
        for (const a of [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2]) {
          pushSnap(acc, e.x + r * Math.cos(a), e.y + r * Math.sin(a), K_END, layer)
        }
        pushArc(acc, e.x, e.y, r, 0, Math.PI * 2, layer)
        break
      }
      case 'ELLIPSE': {
        if (Number.isFinite(e.x) && Number.isFinite(e.y)) pushSnap(acc, e.x, e.y, K_CENTER, layer)
        break
      }
      case 'SPLINE': {
        for (const p of e.pts) pushSnap(acc, p.x, p.y, K_END, layer)
        break
      }
      case 'POINT':
      case 'INSERT': {
        if (Number.isFinite(e.x) && Number.isFinite(e.y)) pushSnap(acc, e.x, e.y, K_END, layer)
        break
      }
      case 'SOLID':
      case '3DFACE': {
        for (const p of e.pts) pushSnap(acc, p.x, p.y, K_END, layer)
        break
      }
      default:
        break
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
  const acc = newAccum()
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
        if (cur.type === 'LWPOLYLINE' || cur.type === 'POLYLINE') {
          if (cur.curX !== null) {
            cur.pts.push({ x: cur.curX, y })
            cur.curX = null
          }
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
  if (wantSnap && expansions.length > 0 && blockDefs.size > 0) {
    await expandBlocks(expansions, blockDefs, acc, opts)
  }
  opts.onProgress?.(1)
  return acc
}

/** 스냅 인덱스(끝점/교차점/중간점/중심)를 DXF 바이트에서 만든다. */
export async function buildSnapIndexFromDxf(bytes: Uint8Array, encoding: string, opts: ScanOptions = {}): Promise<SnapIndex> {
  const acc = await scanEntities(bytes, encoding, true, false, opts)
  const xs = Float64Array.from(acc.xs)
  const ys = Float64Array.from(acc.ys)
  const layerNames = acc.layerNames
  const layerOff = Uint8Array.from(layerNames.map((n) => (acc.layerOff.get(n.trim().toUpperCase()) ? 1 : 0)))
  // v2.7: 포인트·선분·원/호를 공간 분할 그리드로 묶는다 (포인터 주변 후보만 탐색)
  const grid = buildPointGrid(xs, ys)
  const segN = acc.segLayer.length
  const segBoxes = new Float64Array(segN * 4)
  for (let i = 0; i < segN; i++) {
    const x1 = acc.segX1[i]
    const y1 = acc.segY1[i]
    const x2 = acc.segX2[i]
    const y2 = acc.segY2[i]
    segBoxes[i * 4] = Math.min(x1, x2)
    segBoxes[i * 4 + 1] = Math.min(y1, y2)
    segBoxes[i * 4 + 2] = Math.max(x1, x2)
    segBoxes[i * 4 + 3] = Math.max(y1, y2)
  }
  const seg = buildBoxGrid(segBoxes, 48)
  const arcN = acc.arcLayer.length
  const arcBoxes = new Float64Array(arcN * 4)
  for (let i = 0; i < arcN; i++) {
    const cx = acc.arcCx[i]
    const cy = acc.arcCy[i]
    const r = acc.arcR[i]
    arcBoxes[i * 4] = cx - r
    arcBoxes[i * 4 + 1] = cy - r
    arcBoxes[i * 4 + 2] = cx + r
    arcBoxes[i * 4 + 3] = cy + r
  }
  const arc = buildBoxGrid(arcBoxes, 48)
  return {
    xs,
    ys,
    kinds: Uint8Array.from(acc.kinds),
    layerIds: Int32Array.from(acc.layerIds),
    layerNames,
    layerOff,
    grid,
    segX1: Float64Array.from(acc.segX1),
    segY1: Float64Array.from(acc.segY1),
    segX2: Float64Array.from(acc.segX2),
    segY2: Float64Array.from(acc.segY2),
    segLayer: Int32Array.from(acc.segLayer),
    segGrid: seg.grid,
    segBig: seg.big,
    arcCx: Float64Array.from(acc.arcCx),
    arcCy: Float64Array.from(acc.arcCy),
    arcR: Float64Array.from(acc.arcR),
    arcA0: Float64Array.from(acc.arcA0),
    arcA1: Float64Array.from(acc.arcA1),
    arcLayer: Int32Array.from(acc.arcLayer),
    arcGrid: arc.grid,
    arcBig: arc.big,
  }
}

/** 문자 검색 인덱스를 DXF 바이트에서 만든다. */
export async function buildTextIndexFromDxf(bytes: Uint8Array, encoding: string, opts: ScanOptions = {}): Promise<TextIndex> {
  const acc = await scanEntities(bytes, encoding, false, true, opts)
  return { items: acc.texts }
}
