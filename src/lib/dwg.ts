import type { SnapIndex, TextHit, TextIndex } from '../types'

let reqSeq = 0

export interface DwgConvertResult {
  dxf: Uint8Array
  convertMs: number
  errorCode: number
}

interface DwgWorkerReply {
  id: number
  ok: boolean
  dxf?: ArrayBuffer
  errorCode?: number
  code?: number
  error?: string
}

/**
 * DWG 바이트를 Web Worker 안의 GNU LibreDWG(WASM)로 DXF로 변환한다.
 * 파일 내용은 기기 밖으로 나가지 않는다.
 */
export function convertDwgToDxf(buffer: ArrayBuffer): Promise<DwgConvertResult> {
  return new Promise((resolve, reject) => {
    const id = ++reqSeq
    const worker = new Worker(new URL('../workers/dwg.worker.ts', import.meta.url), { type: 'module' })
    let settled = false
    const finish = (fn: () => void) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      worker.terminate()
      fn()
    }
    const timer = window.setTimeout(() => {
      finish(() => reject(new Error('DWG 변환 시간이 너무 오래 걸려요. 더 작은 도면으로 다시 시도해 주세요.')))
    }, 180_000)

    worker.onmessage = (ev: MessageEvent<DwgWorkerReply>) => {
      const msg = ev.data
      if (!msg || msg.id !== id) return
      if (msg.ok && msg.dxf) {
        const dxf = new Uint8Array(msg.dxf)
        finish(() => resolve({ dxf, convertMs: Math.round(performance.now() - t0), errorCode: msg.errorCode ?? 0 }))
      } else {
        finish(() => reject(new Error(msg.error || 'DWG 파일을 DXF로 바꾸지 못했어요.')))
      }
    }
    worker.onerror = (ev) => {
      finish(() => reject(new Error(ev.message || 'DWG 변환 워커를 시작하지 못했어요.')))
    }
    const t0 = performance.now()
    worker.postMessage({ id, buffer, baseUrl: document.baseURI }, [buffer])
  })
}

export function createDxfWorker(): Worker {
  return new Worker(new URL('../workers/dxf.worker.ts', import.meta.url), { type: 'module' })
}

// ---------------------------------------------------------------------------
// 텍스트 정리 · 스냅 인덱스 · 문자 검색 인덱스
// ---------------------------------------------------------------------------

const K_END = 0
const K_MID = 1
const K_CENTER = 2

export function snapKindLabel(kind: string): string {
  switch (kind) {
    case 'end':
      return '끝점'
    case 'mid':
      return '중점'
    case 'center':
      return '중심'
    default:
      return '자유점'
  }
}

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

/** TEXT 문자열 정리 (%%d 같은 특수문자, \U+XXXX 유니코드 이스케이프) */
export function cleanDxfText(raw: unknown): string {
  if (raw === null || raw === undefined) return ''
  return decodePercent(decodeEscapes(String(raw))).trim()
}

/** MTEXT 포맷 코드(\P, {\f...;}, \H...; 등)를 걷어내고 순수 텍스트만 남긴다 */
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

export interface BuiltIndices {
  snap: SnapIndex
  texts: TextIndex
}

/** 파싱된 DXF(dxf-viewer의 parsedDxf)에서 스냅 포인트와 문자 목록을 뽑는다 */
export function buildIndices(dxf: unknown): BuiltIndices {
  const xs: number[] = []
  const ys: number[] = []
  const kinds: number[] = []
  const layerIds: number[] = []
  const layerNames: string[] = []
  const layerMap = new Map<string, number>()
  const lid = (name: string): number => {
    let i = layerMap.get(name)
    if (i === undefined) {
      i = layerNames.length
      layerMap.set(name, i)
      layerNames.push(name)
    }
    return i
  }
  const push = (x: unknown, y: unknown, kind: number, layer: string) => {
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return
    xs.push(x)
    ys.push(y)
    kinds.push(kind)
    layerIds.push(lid(layer))
  }

  const texts: TextHit[] = []
  const root = dxf as { entities?: unknown[] } | null
  const entities = Array.isArray(root?.entities) ? (root!.entities as Record<string, unknown>[]) : []

  for (const e of entities) {
    if (!e || typeof e !== 'object' || e.hidden === true) continue
    const type = String(e.type ?? '')
    const layer = typeof e.layer === 'string' ? e.layer : '0'
    const v = e.vertices as { x: number; y: number }[] | undefined

    switch (type) {
      case 'LINE': {
        if (Array.isArray(v) && v.length >= 2 && v[0] && v[1]) {
          push(v[0].x, v[0].y, K_END, layer)
          push(v[1].x, v[1].y, K_END, layer)
          push((v[0].x + v[1].x) / 2, (v[0].y + v[1].y) / 2, K_MID, layer)
        }
        break
      }
      case 'LWPOLYLINE':
      case 'POLYLINE': {
        if (!Array.isArray(v)) break
        for (const p of v) if (p) push(p.x, p.y, K_END, layer)
        const closed = e.shape === true || e.closed === true
        const n = v.length
        const segs = closed ? n : n - 1
        for (let i = 0; i < segs; i++) {
          const a = v[i]
          const b = v[(i + 1) % n]
          if (a && b) push((a.x + b.x) / 2, (a.y + b.y) / 2, K_MID, layer)
        }
        break
      }
      case 'ARC': {
        const c = e.center as { x: number; y: number } | undefined
        if (!c) break
        const r = typeof e.radius === 'number' ? e.radius : 0
        const a0 = typeof e.startAngle === 'number' ? e.startAngle : 0
        const a1 = typeof e.endAngle === 'number' ? e.endAngle : 0
        push(c.x, c.y, K_CENTER, layer)
        push(c.x + r * Math.cos(a0), c.y + r * Math.sin(a0), K_END, layer)
        push(c.x + r * Math.cos(a1), c.y + r * Math.sin(a1), K_END, layer)
        let mid = (a0 + a1) / 2
        if (a1 < a0) mid = (a0 + a1 + Math.PI * 2) / 2
        push(c.x + r * Math.cos(mid), c.y + r * Math.sin(mid), K_MID, layer)
        break
      }
      case 'CIRCLE': {
        const c = e.center as { x: number; y: number } | undefined
        if (!c) break
        const r = typeof e.radius === 'number' ? e.radius : 0
        push(c.x, c.y, K_CENTER, layer)
        for (const a of [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2]) {
          push(c.x + r * Math.cos(a), c.y + r * Math.sin(a), K_END, layer)
        }
        break
      }
      case 'ELLIPSE': {
        const c = e.center as { x: number; y: number } | undefined
        if (c) push(c.x, c.y, K_CENTER, layer)
        break
      }
      case 'SPLINE': {
        const pts = (e.fitPoints ?? e.controlPoints) as { x: number; y: number }[] | undefined
        if (Array.isArray(pts)) for (const p of pts) if (p) push(p.x, p.y, K_END, layer)
        break
      }
      case 'POINT':
      case 'INSERT': {
        const p = e.position as { x: number; y: number } | undefined
        if (p) push(p.x, p.y, K_END, layer)
        break
      }
      case 'SOLID': {
        const pts = e.points as { x: number; y: number }[] | undefined
        if (Array.isArray(pts)) for (const p of pts) if (p) push(p.x, p.y, K_END, layer)
        break
      }
      case '3DFACE': {
        if (Array.isArray(v)) for (const p of v) if (p) push(p.x, p.y, K_END, layer)
        break
      }
      case 'TEXT':
      case 'ATTRIB': {
        const p = e.startPoint as { x: number; y: number } | undefined
        const t = cleanDxfText(e.text)
        if (t) texts.push({ text: t, x: p?.x ?? 0, y: p?.y ?? 0, layer, type, height: e.textHeight as number | undefined })
        break
      }
      case 'MTEXT': {
        const p = e.position as { x: number; y: number } | undefined
        const t = cleanMText(e.text)
        if (t) texts.push({ text: t, x: p?.x ?? 0, y: p?.y ?? 0, layer, type, height: e.height as number | undefined })
        break
      }
      case 'DIMENSION': {
        const t = cleanDxfText(e.text)
        const p = (e.middleOfText ?? e.anchorPoint) as { x: number; y: number } | undefined
        if (t) texts.push({ text: t, x: p?.x ?? 0, y: p?.y ?? 0, layer, type })
        break
      }
      default:
        break
    }
  }

  return {
    snap: {
      xs: Float64Array.from(xs),
      ys: Float64Array.from(ys),
      kinds: Uint8Array.from(kinds),
      layerIds: Int32Array.from(layerIds),
      layerNames,
    },
    texts: { items: texts },
  }
}

export interface SnapHit {
  x: number
  y: number
  kind: 'end' | 'mid' | 'center'
}

/** 도면 좌표 기준 tol 반경 안에서 가장 가까운 스냅 포인트를 찾는다 (숨긴 레이어 제외) */
export function findNearestSnap(
  snap: SnapIndex | null,
  hiddenLayers: Set<string>,
  x: number,
  y: number,
  tol: number
): SnapHit | null {
  if (!snap || snap.xs.length === 0 || tol <= 0) return null
  const { xs, ys, kinds, layerIds, layerNames } = snap
  let best = -1
  let bestD = tol * tol
  // 같은 거리면 끝점 > 중점 > 중심 순으로 우선
  let bestRank = 9
  for (let i = 0; i < xs.length; i++) {
    const dx = xs[i] - x
    if (dx > tol || dx < -tol) continue
    const dy = ys[i] - y
    if (dy > tol || dy < -tol) continue
    if (hiddenLayers.size > 0 && hiddenLayers.has(layerNames[layerIds[i]])) continue
    const d = dx * dx + dy * dy
    const rank = kinds[i]
    if (d < bestD - 1e-9 || (Math.abs(d - bestD) <= 1e-9 && rank < bestRank)) {
      bestD = d
      best = i
      bestRank = rank
    }
  }
  if (best < 0) return null
  return { x: xs[best], y: ys[best], kind: kinds[best] === K_END ? 'end' : kinds[best] === K_MID ? 'mid' : 'center' }
}

export function searchTexts(texts: TextIndex | null, query: string, limit = 120): TextHit[] {
  if (!texts) return []
  const q = query.trim().toLowerCase()
  if (!q) return texts.items.slice(0, limit)
  const out: TextHit[] = []
  for (const item of texts.items) {
    if (item.text.toLowerCase().includes(q)) {
      out.push(item)
      if (out.length >= limit) break
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// 단위 변환 · 표기
// ---------------------------------------------------------------------------

export type Unit = 'mm' | 'm' | 'in'

const INSUNITS_MM: Record<number, { factor: number; label: string }> = {
  1: { factor: 25.4, label: 'in' },
  2: { factor: 304.8, label: 'ft' },
  4: { factor: 1, label: 'mm' },
  5: { factor: 10, label: 'cm' },
  6: { factor: 1000, label: 'm' },
  14: { factor: 100, label: 'dm' },
}

/** 도면 단위 1개가 몇 mm인지. 알 수 없으면 mm로 가정 */
export function drawingUnitToMm(insunits: number | null): { factor: number; label: string; assumed: boolean } {
  if (insunits !== null && INSUNITS_MM[insunits]) {
    return { factor: INSUNITS_MM[insunits].factor, label: INSUNITS_MM[insunits].label, assumed: false }
  }
  return { factor: 1, label: 'mm', assumed: true }
}

export function formatDistance(mm: number, unit: Unit): string {
  if (unit === 'mm') {
    return `${mm.toLocaleString('ko-KR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mm`
  }
  if (unit === 'm') {
    return `${(mm / 1000).toLocaleString('ko-KR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} m`
  }
  return `${(mm / 25.4).toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} in`
}
