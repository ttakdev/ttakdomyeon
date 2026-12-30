import type { TextHit, TextIndex } from '../types'

export { findNearestSnap, findAuxSnap, findAxisSnap, resolveMeasurePoint, measureMetrics, formatAngle, SNAP_RADIUS_PX, SNAP_STRENGTH_PX, AUX_SNAP_RADIUS_SCALE, SNAP_STRENGTH_STORAGE_KEY, parseSnapStrength, snapStrengthRadiusPx, ORTHO_TOLERANCE_DEG, ORTHO_PERP_PX } from './snap'
export type { SnapHit, SnapHitKind, OrthoSnapResult, MeasureMetrics, SnapStrength } from './snap'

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
// 스냅 · 문자 검색 (인덱스 생성은 dxfScan.ts — 필요할 때 지연 생성)
// 스냅 조회(끝점·교차점·중간점·중심)는 lib/snap.ts 로 옮겼다 (v2.7 공간 분할 그리드).
// ---------------------------------------------------------------------------

export function snapKindLabel(kind: string): string {
  switch (kind) {
    case 'end':
      return '끝점'
    case 'mid':
      return '중간점'
    case 'center':
      return '중심'
    case 'intersection':
      return '교차점'
    case 'perp':
      return '수직'
    case 'near':
      return '최근접'
    default:
      return '자유점'
  }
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

/** 부호 있는 증분 표기 (+5,000.0 mm / -1,234.5 mm) */
export function formatDelta(units: number, factor: number, unit: Unit): string {
  const mm = units * factor
  const sign = mm >= 0 ? '+' : '-'
  return `${sign}${formatDistance(Math.abs(mm), unit)}`
}
