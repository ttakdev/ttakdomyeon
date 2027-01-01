// 딱도면 v1.0.1 — Android 앱 홈 [전체 / 최근 연 파일] 로컬 기록
//
// - 도면 폴더(SAF) 안 파일: 폴더 목록(nativeListFolder)이 원본 — 여기에는 "연 시각"만 기록한다.
// - 파일 열기(ACTION_OPEN_DOCUMENT)로 연 단일 파일: takePersistableUriPermission 으로 받은 URI 링크만 기록한다
//   (파일 복사 0 · 용량 중복 0 · 권한은 SAF 로 사용자가 고른 파일에만 적용, 전체 저장소 권한 없음).
// - 즐겨찾기(★)는 URI 문자열 배열로 localStorage 에만 저장한다 (v1.0.0 FolderPanel 과 같은 키).

export type NativeItemSource = 'folder' | 'file'

export interface NativeHomeItem {
  /** SAF content URI — 항목의 고유 키 */
  uri: string
  name: string
  size: number
  lastModified: number
  /** folder = 도면 폴더에서 읽은 항목 / file = 파일 열기로 연 단일 파일 */
  source: NativeItemSource
  /** 마지막으로 연 시각 (ms) */
  openedAt?: number
  /** 단일 파일: 원본 삭제(쓰기) 권한까지 받았는지 */
  canWrite?: boolean
  /** v1.0.4: 외부 앱(카톡 등)에서 연 파일 — 앱 내부 캐시(opened/) 사본의 절대 경로 */
  cachePath?: string
}

const FAVORITES_KEY = 'ttakdomyeon.folder.favorites'
const RECENT_KEY = 'ttakdomyeon.recent.v101'
const MAX_RECENT = 40

export function readNativeFavorites(): string[] {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY)
    const arr = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function writeNativeFavorites(list: string[]): void {
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(list))
  } catch {
    /* 무시 */
  }
}

function normalizeRecent(raw: unknown): NativeHomeItem[] {
  if (!Array.isArray(raw)) return []
  const out: NativeHomeItem[] = []
  for (const v of raw) {
    if (!v || typeof v !== 'object') continue
    const o = v as Record<string, unknown>
    const uri = typeof o.uri === 'string' ? o.uri : ''
    const name = typeof o.name === 'string' ? o.name : ''
    if (!uri || !name) continue
    out.push({
      uri,
      name,
      size: typeof o.size === 'number' && Number.isFinite(o.size) ? o.size : 0,
      lastModified: typeof o.lastModified === 'number' && Number.isFinite(o.lastModified) ? o.lastModified : 0,
      source: o.source === 'folder' ? 'folder' : 'file',
      openedAt: typeof o.openedAt === 'number' && Number.isFinite(o.openedAt) ? o.openedAt : 0,
      canWrite: o.canWrite === true,
      cachePath: typeof o.cachePath === 'string' && o.cachePath ? o.cachePath : undefined,
    })
  }
  return out
}

export function readNativeRecent(): NativeHomeItem[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY)
    return raw ? normalizeRecent(JSON.parse(raw)) : []
  } catch {
    return []
  }
}

export function writeNativeRecent(list: NativeHomeItem[]): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, MAX_RECENT)))
  } catch {
    /* 무시 */
  }
}

/** 최근 목록 맨 앞으로 올린다 (같은 URI 는 하나로 합치고 새 메타로 갱신) */
export function recordNativeRecent(item: NativeHomeItem): NativeHomeItem[] {
  const prev = readNativeRecent().filter((x) => x.uri !== item.uri)
  const next = [{ ...item, openedAt: item.openedAt || Date.now() }, ...prev].slice(0, MAX_RECENT)
  writeNativeRecent(next)
  return next
}

export function removeNativeRecent(uri: string): NativeHomeItem[] {
  const next = readNativeRecent().filter((x) => x.uri !== uri)
  writeNativeRecent(next)
  return next
}

/** 수정한 날짜 표기 — YYYY.MM.DD HH:mm (title 용) */
export function formatModifiedFull(ts: number): string {
  if (!ts || !Number.isFinite(ts) || ts <= 0) return '날짜 정보 없음'
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** 목록 메타용 짧은 날짜 — 같은 해면 MM/DD, 아니면 YYYY.MM.DD (v5 시안: 12/30) */
export function formatShortDate(ts: number, now = new Date()): string {
  if (!ts || !Number.isFinite(ts) || ts <= 0) return '날짜 없음'
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, '0')
  if (d.getFullYear() === now.getFullYear()) return `${p(d.getMonth() + 1)}/${p(d.getDate())}`
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`
}
