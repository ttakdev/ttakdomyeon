// v1.0.3 레이어 스마트 정렬 — 별표(핀) 고정 · 클릭 학습 · 유채색/객체 수 우선 · 빈 레이어/DEFPOINTS 접기.
//
// 저장은 이 기기의 localStorage 에만 한다(서버 전송 없음).
//  - ttakdomyeon.layers.pins.v1     : 별표로 고정한 레이어 이름 배열 (고정한 순서 = 표시 순서)
//  - ttakdomyeon.layers.learned.v1  : 사용자가 실제로 누른(측정·선택·토글) 레이어의 횟수·마지막 시각
// 키는 레이어 이름 기준의 공용 키다 — 같은 현장 도면을 개정판으로 다시 열어도 같은 레이어 이름이면
// 학습·고정이 그대로 이어진다.
import type { LayerInfo } from '../types'

export const LAYER_PINS_KEY = 'ttakdomyeon.layers.pins.v1'
export const LAYER_LEARNED_KEY = 'ttakdomyeon.layers.learned.v1'
/** '자주 본' 그룹에 올리는 최대 개수 */
export const LEARNED_SHOW_LIMIT = 8
/** 학습 기록 상한 — 넘치면 점수가 낮은 이름부터 정리한다 */
export const LEARNED_KEEP_LIMIT = 300
/** 최근 사용 가산점이 사라지는 시간 상수(일) */
const LEARN_RECENCY_DAYS = 7

export interface LayerUse {
  /** 누른 횟수 */
  n: number
  /** 마지막으로 누른 시각(ms) */
  t: number
}
export type LayerLearned = Record<string, LayerUse>

function readJson(key: string): unknown {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as unknown) : null
  } catch {
    return null
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* 저장 공간 부족·사생활 모드 등 — 정렬은 메모리 상태로 계속 동작한다 */
  }
}

export function loadLayerPins(): string[] {
  const v = readJson(LAYER_PINS_KEY)
  if (!Array.isArray(v)) return []
  return v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
}

export function saveLayerPins(pins: string[]): void {
  writeJson(LAYER_PINS_KEY, pins)
}

export function loadLayerLearned(): LayerLearned {
  const v = readJson(LAYER_LEARNED_KEY)
  const out: LayerLearned = {}
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out
  for (const [name, use] of Object.entries(v as Record<string, unknown>)) {
    const u = (use ?? {}) as { n?: unknown; t?: unknown }
    const n = Number(u.n)
    const t = Number(u.t)
    if (name && Number.isFinite(n) && n > 0) out[name] = { n, t: Number.isFinite(t) ? t : 0 }
  }
  return out
}

export function saveLayerLearned(map: LayerLearned): void {
  writeJson(LAYER_LEARNED_KEY, map)
}

/** 학습 점수 = 누른 횟수 + 최근 사용 가산점(최근일수록 1 에 가깝고 7일마다 1/e). */
export function layerLearnScore(use: LayerUse | undefined, now = Date.now()): number {
  if (!use || use.n <= 0) return 0
  const ageDays = Math.max(0, now - use.t) / 86_400_000
  return use.n + Math.exp(-ageDays / LEARN_RECENCY_DAYS)
}

/** 사용자가 이 레이어를 실제로 눌렀음(측정·선택·토글)을 기록한다. 순수 함수 — 저장은 호출자가 한다. */
export function learnLayerUse(map: LayerLearned, name: string, now = Date.now()): LayerLearned {
  const key = name.trim()
  if (!key) return map
  const next: LayerLearned = { ...map, [key]: { n: (map[key]?.n ?? 0) + 1, t: now } }
  const names = Object.keys(next)
  if (names.length > LEARNED_KEEP_LIMIT) {
    names.sort((a, b) => layerLearnScore(next[b], now) - layerLearnScore(next[a], now))
    const trimmed: LayerLearned = {}
    for (const n of names.slice(0, LEARNED_KEEP_LIMIT)) trimmed[n] = next[n]
    return trimmed
  }
  return next
}

/** 핀·학습 기록을 모두 지운다 (초기화). */
export function clearLayerSmart(): void {
  try {
    localStorage.removeItem(LAYER_PINS_KEY)
    localStorage.removeItem(LAYER_LEARNED_KEY)
  } catch {
    /* 무시 */
  }
}

/** 채널 간 차이가 있으면 유채색 계열로 본다 (v2.6 IsAchromaticColor 와 같은 기준). */
export function isChromaticColor(color: number): boolean {
  const r = (color >> 16) & 0xff
  const g = (color >> 8) & 0xff
  const b = color & 0xff
  return Math.max(r, g, b) - Math.min(r, g, b) > 24
}

export function isDefpointsLayer(name: string): boolean {
  return name.trim().toUpperCase() === 'DEFPOINTS'
}

/** v1.0.3: 빈 레이어(객체 0개) — objectCount 가 없으면 빈 레이어로 보지 않는다. */
export function isEmptyLayer(l: LayerInfo): boolean {
  return (l.objectCount ?? 0) === 0
}

/** 2순위 정렬: 유채색 우선 → 객체(정점) 수 많은 순 → 이름 순. */
export function compareSmartLayer(a: LayerInfo, b: LayerInfo): number {
  const ca = isChromaticColor(a.color) ? 1 : 0
  const cb = isChromaticColor(b.color) ? 1 : 0
  if (ca !== cb) return cb - ca
  const va = a.vertexCount ?? 0
  const vb = b.vertexCount ?? 0
  if (va !== vb) return vb - va
  return a.name.localeCompare(b.name)
}

export interface LayerGroups {
  pinned: LayerInfo[]
  learned: LayerInfo[]
  on: LayerInfo[]
  off: LayerInfo[]
  folded: LayerInfo[]
}

function pinIndexMap(pins: string[]): Map<string, number> {
  const map = new Map<string, number>()
  pins.forEach((n, i) => {
    if (!map.has(n)) map.set(n, i)
  })
  return map
}

/** 목록을 그룹으로 나눈다: ★ 고정 → 자주 본 → 켜진 레이어 → 꺼진 레이어 → 접힘(빈 레이어·DEFPOINTS). */
export function groupLayers(layers: LayerInfo[], pins: string[], learned: LayerLearned, now = Date.now()): LayerGroups {
  const pinIndex = pinIndexMap(pins)
  const pinned = layers
    .filter((l) => pinIndex.has(l.name))
    .sort((a, b) => pinIndex.get(a.name)! - pinIndex.get(b.name)!)
  const rest = layers.filter((l) => !pinIndex.has(l.name))
  const foldCandidate = (l: LayerInfo) => isEmptyLayer(l) || isDefpointsLayer(l.name)
  const learnedList = rest
    .filter((l) => !foldCandidate(l) && (learned[l.name]?.n ?? 0) > 0)
    .sort(
      (a, b) =>
        layerLearnScore(learned[b.name], now) - layerLearnScore(learned[a.name], now) || compareSmartLayer(a, b)
    )
    .slice(0, LEARNED_SHOW_LIMIT)
  const learnedNames = new Set(learnedList.map((l) => l.name))
  const remainder = rest.filter((l) => !learnedNames.has(l.name))
  const folded = remainder.filter(foldCandidate).sort((a, b) => a.name.localeCompare(b.name))
  const active = remainder.filter((l) => !foldCandidate(l))
  const off = active.filter((l) => !l.visible).sort(compareSmartLayer)
  const on = active.filter((l) => l.visible).sort(compareSmartLayer)
  return { pinned, learned: learnedList, on, off, folded }
}

/** '꺼진 것만' 칩 — 꺼진 레이어(빈 레이어·DEFPOINTS 제외)를 스마트 순서로. */
export function offLayers(layers: LayerInfo[], pins: string[], learned: LayerLearned, now = Date.now()): LayerInfo[] {
  const pinIndex = pinIndexMap(pins)
  return layers
    .filter((l) => !l.visible && !isEmptyLayer(l) && !isDefpointsLayer(l.name))
    .sort((a, b) => {
      const pa = pinIndex.has(a.name)
      const pb = pinIndex.has(b.name)
      if (pa !== pb) return pa ? -1 : 1
      if (pa && pb) return pinIndex.get(a.name)! - pinIndex.get(b.name)!
      const sa = layerLearnScore(learned[a.name], now)
      const sb = layerLearnScore(learned[b.name], now)
      if (sa !== sb) return sb - sa
      return compareSmartLayer(a, b)
    })
}

/** 검색 결과 정렬: ★ 고정 → 자주 본 → 유채색·객체 수 순. */
export function sortSearchResults(
  layers: LayerInfo[],
  pins: string[],
  learned: LayerLearned,
  now = Date.now()
): LayerInfo[] {
  const pinIndex = pinIndexMap(pins)
  return [...layers].sort((a, b) => {
    const pa = pinIndex.has(a.name)
    const pb = pinIndex.has(b.name)
    if (pa !== pb) return pa ? -1 : 1
    if (pa && pb) return pinIndex.get(a.name)! - pinIndex.get(b.name)!
    const sa = layerLearnScore(learned[a.name], now)
    const sb = layerLearnScore(learned[b.name], now)
    if (sa !== sb) return sb - sa
    return compareSmartLayer(a, b)
  })
}
