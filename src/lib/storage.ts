// 딱도면 — 기기 내부 보관함 (IndexedDB 전용 · 서버 전송 0)
//
// - DB 이름: ttakdomyeon-local
//   - meta : 도면 메타 + 마지막 시점/레이어/배경(viewState)  — 작아서 목록 조회가 빠르다
//   - blob : 원본 파일 ArrayBuffer                            — 큼
// - 원본 파일은 이 기기 브라우저 안에만 저장되고 네트워크로 나가지 않는다.
//   브라우저의 사이트 데이터를 지우면 함께 삭제된다.
// - 상한: 파일당 150MB · 전체 500MB · 최대 10개 (즐겨찾기는 밀려나지 않음)

import type { Theme } from '../types'

export const VAULT_DB_NAME = 'ttakdomyeon-local'
export const VAULT_DB_VERSION = 1
export const VAULT_STORE_META = 'meta'
export const VAULT_STORE_BLOB = 'blob'
export const AUTO_SAVE_KEY = 'ttakdomyeon:autoSave'

export const VAULT_LIMITS = {
  /** 파일당 자동 저장 상한 */
  maxFileBytes: 150 * 1024 * 1024,
  /** 보관함 전체 합계 상한 */
  maxTotalBytes: 500 * 1024 * 1024,
  /** 보관함 최대 개수 (즐겨찾기는 개수 초과 시에도 보존) */
  maxCount: 10,
} as const

export interface CameraState {
  /** 뷰 중심 X (씬 좌표 = 도면 좌표 − GetOrigin()) */
  x: number
  /** 뷰 중심 Y (씬 좌표) */
  y: number
  /** 화면에 보이는 가로 폭 (도면 단위) */
  width: number
}

export interface SavedViewState {
  camera: CameraState | null
  /** 숨긴 레이어 이름 목록. null = 아직 저장된 적 없음(도면 기본 표시를 따름) */
  hiddenLayers: string[] | null
  theme: Theme | null
}

export interface SavedDrawingMeta {
  id: string
  fileName: string
  kind: 'dwg' | 'dxf'
  size: number
  /** 동일 파일 판별용 내용 지문 (SHA-256 앞 16바이트 hex) */
  hash: string
  addedAt: number
  lastOpenedAt: number
  favorite: boolean
  viewState: SavedViewState
}

export interface VaultStats {
  count: number
  totalBytes: number
  maxCount: number
  maxFileBytes: number
  maxTotalBytes: number
}

export type SaveStatus = 'saved' | 'updated' | 'disabled' | 'too-large' | 'favorites-full' | 'quota-full' | 'quota' | 'error'

export interface SaveResult {
  status: SaveStatus
  id?: string
  favorite?: boolean
  evicted?: number
}

export interface SaveDrawingInput {
  fileName: string
  kind: 'dwg' | 'dxf'
  buffer: ArrayBuffer
  hash: string
}

interface BlobRecord {
  id: string
  data: ArrayBuffer
}

// ---------------------------------------------------------------------------
// IndexedDB 헬퍼
// ---------------------------------------------------------------------------

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB를 쓸 수 없는 브라우저예요.'))
      return
    }
    let req: IDBOpenDBRequest
    try {
      req = indexedDB.open(VAULT_DB_NAME, VAULT_DB_VERSION)
    } catch (err) {
      reject(err)
      return
    }
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(VAULT_STORE_META)) db.createObjectStore(VAULT_STORE_META, { keyPath: 'id' })
      if (!db.objectStoreNames.contains(VAULT_STORE_BLOB)) db.createObjectStore(VAULT_STORE_BLOB, { keyPath: 'id' })
    }
    req.onsuccess = () => {
      const db = req.result
      db.onversionchange = () => {
        try {
          db.close()
        } catch {
          /* 무시 */
        }
        dbPromise = null
      }
      resolve(db)
    }
    req.onerror = () => reject(req.error ?? new Error('IndexedDB를 열지 못했어요.'))
    req.onblocked = () => reject(new Error('IndexedDB가 다른 탭에서 사용 중이에요.'))
  })
  dbPromise.catch(() => {
    dbPromise = null
  })
  return dbPromise
}

function reqP<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB 요청 실패'))
  })
}

function txP(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB 트랜잭션 실패'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB 트랜잭션 중단'))
  })
}

/** 쓰기 작업은 하나씩 순서대로 (뷰 상태 저장과 삭제가 서로 덮어쓰지 않도록) */
let writeQueue: Promise<unknown> = Promise.resolve()
function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(fn, fn)
  writeQueue = run.catch(() => undefined)
  return run
}

function newId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  } catch {
    /* 무시 */
  }
  return `d-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function normalizeMeta(raw: SavedDrawingMeta): SavedDrawingMeta {
  const vs = raw.viewState
  return {
    ...raw,
    favorite: raw.favorite === true,
    viewState: {
      camera: vs && vs.camera && typeof vs.camera.width === 'number' ? vs.camera : null,
      hiddenLayers: vs && Array.isArray(vs.hiddenLayers) ? vs.hiddenLayers : null,
      theme: vs && (vs.theme === 'light' || vs.theme === 'dark') ? vs.theme : null,
    },
  }
}

/** 즐겨찾기 먼저, 그 안에서 최근에 연 순서 */
function compareMeta(a: SavedDrawingMeta, b: SavedDrawingMeta): number {
  const fav = Number(b.favorite) - Number(a.favorite)
  if (fav !== 0) return fav
  return b.lastOpenedAt - a.lastOpenedAt || b.addedAt - a.addedAt
}

// ---------------------------------------------------------------------------
// 내용 지문 · 표기
// ---------------------------------------------------------------------------

/**
 * 파일 내용 지문 — SHA-256 앞 16바이트(32 hex). Web Crypto가 없으면 간단한 FNV-1a 지문으로 대체한다.
 * 어느 쪽이든 기기 안에서만 계산한다.
 */
export async function hashBuffer(buffer: ArrayBuffer): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const digest = await crypto.subtle.digest('SHA-256', buffer)
      const bytes = new Uint8Array(digest).slice(0, 16)
      let hex = ''
      for (const b of bytes) hex += b.toString(16).padStart(2, '0')
      return hex
    }
  } catch {
    /* 아래 지문으로 대체 */
  }
  const view = new Uint8Array(buffer)
  const len = view.length
  const step = Math.max(1, Math.floor(len / 65536))
  let h1 = 0x811c9dc5
  let h2 = 0xc2b2ae35
  for (let i = 0; i < len; i += step) {
    h1 ^= view[i]
    h1 = Math.imul(h1, 0x01000193)
    h2 = Math.imul(h2 ^ view[i], 0x85ebca6b)
  }
  const tail = (len >>> 0).toString(16).padStart(8, '0')
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}${tail}${len.toString(16)}`
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function computeStats(list: SavedDrawingMeta[]): VaultStats {
  return {
    count: list.length,
    totalBytes: list.reduce((sum, m) => sum + (Number.isFinite(m.size) ? m.size : 0), 0),
    maxCount: VAULT_LIMITS.maxCount,
    maxFileBytes: VAULT_LIMITS.maxFileBytes,
    maxTotalBytes: VAULT_LIMITS.maxTotalBytes,
  }
}

// ---------------------------------------------------------------------------
// 자동 저장 설정 (localStorage)
// ---------------------------------------------------------------------------

export function isAutoSaveEnabled(): boolean {
  try {
    return localStorage.getItem(AUTO_SAVE_KEY) !== '0'
  } catch {
    return true
  }
}

export function setAutoSaveEnabled(on: boolean): void {
  try {
    localStorage.setItem(AUTO_SAVE_KEY, on ? '1' : '0')
  } catch {
    /* 무시 */
  }
}

// ---------------------------------------------------------------------------
// 조회
// ---------------------------------------------------------------------------

export async function listDrawings(): Promise<SavedDrawingMeta[]> {
  const db = await openDb()
  const tx = db.transaction(VAULT_STORE_META, 'readonly')
  const all = await reqP(tx.objectStore(VAULT_STORE_META).getAll() as IDBRequest<SavedDrawingMeta[]>)
  return all.map(normalizeMeta).sort(compareMeta)
}

export async function getDrawingMeta(id: string): Promise<SavedDrawingMeta | null> {
  try {
    const db = await openDb()
    const tx = db.transaction(VAULT_STORE_META, 'readonly')
    const rec = await reqP(tx.objectStore(VAULT_STORE_META).get(id) as IDBRequest<SavedDrawingMeta | undefined>)
    return rec ? normalizeMeta(rec) : null
  } catch {
    return null
  }
}

/** 저장된 원본 파일 바이트를 읽는다 (매번 새 복사본 — DWG 워커에 넘겨도 보관함 원본은 그대로) */
export async function getDrawingBuffer(id: string): Promise<ArrayBuffer | null> {
  try {
    const db = await openDb()
    const tx = db.transaction(VAULT_STORE_BLOB, 'readonly')
    const rec = await reqP(tx.objectStore(VAULT_STORE_BLOB).get(id) as IDBRequest<BlobRecord | undefined>)
    if (!rec || !rec.data) return null
    const data = rec.data as unknown
    if (data instanceof ArrayBuffer) return data
    if (ArrayBuffer.isView(data)) {
      const view = data as ArrayBufferView
      return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer
    }
    return null
  } catch {
    return null
  }
}

export async function getStorageStats(): Promise<VaultStats> {
  try {
    return computeStats(await listDrawings())
  } catch {
    return computeStats([])
  }
}

// ---------------------------------------------------------------------------
// 쓰기
// ---------------------------------------------------------------------------

/**
 * 연 도면을 보관함에 자동 저장한다.
 * - 같은 파일명 + 크기 + 내용 지문이면 새 항목을 만들지 않고 lastOpenedAt만 갱신(즐겨찾기·시점·레이어 보존)
 * - 파일당 150MB 초과 → 'too-large' (저장하지 않음)
 * - 개수 10개 / 합계 500MB 초과 → 즐겨찾기 아닌 가장 오래된 항목부터 정리
 * - 즐겨찾기만으로 가득 차면 → 'favorites-full' / 'quota-full'
 * - 저장 공간 부족(QuotaExceededError) → 'quota'
 */
export function saveDrawing(input: SaveDrawingInput): Promise<SaveResult> {
  return enqueue(async () => {
    if (!isAutoSaveEnabled()) return { status: 'disabled' as const }
    const size = input.buffer && typeof input.buffer.byteLength === 'number' ? input.buffer.byteLength : 0
    if (size <= 0) return { status: 'error' as const }
    if (size > VAULT_LIMITS.maxFileBytes) return { status: 'too-large' as const }

    let db: IDBDatabase
    try {
      db = await openDb()
    } catch {
      return { status: 'error' as const }
    }

    try {
      const now = Date.now()
      const readTx = db.transaction(VAULT_STORE_META, 'readonly')
      const metas = (await reqP(readTx.objectStore(VAULT_STORE_META).getAll() as IDBRequest<SavedDrawingMeta[]>)).map(normalizeMeta)

      // 1) 같은 파일을 다시 연 경우 — 메타만 갱신
      const existing = metas.find((m) => m.fileName === input.fileName && m.size === size && m.hash === input.hash)
      if (existing) {
        const updated: SavedDrawingMeta = { ...existing, kind: input.kind, lastOpenedAt: now }
        const tx = db.transaction([VAULT_STORE_META, VAULT_STORE_BLOB], 'readwrite')
        tx.objectStore(VAULT_STORE_META).put(updated)
        // 원본 바이트가 빠졌다면(부분 실패 등) 되살린다
        const blobStore = tx.objectStore(VAULT_STORE_BLOB)
        const probe = await reqP(blobStore.getKey(existing.id) as IDBRequest<IDBValidKey | undefined>)
        if (probe === undefined) blobStore.put({ id: existing.id, data: input.buffer } satisfies BlobRecord)
        await txP(tx)
        return { status: 'updated', id: existing.id, favorite: existing.favorite }
      }

      // 2) 새 항목 — 개수/용량 상한을 맞추기 위해 즐겨찾기 아닌 오래된 항목부터 정리
      const id = newId()
      const record: SavedDrawingMeta = {
        id,
        fileName: input.fileName,
        kind: input.kind,
        size,
        hash: input.hash,
        addedAt: now,
        lastOpenedAt: now,
        favorite: false,
        viewState: { camera: null, hiddenLayers: null, theme: null },
      }
      let count = metas.length + 1
      let total = metas.reduce((sum, m) => sum + m.size, 0) + size
      const victims = metas
        .filter((m) => !m.favorite)
        .sort((a, b) => a.lastOpenedAt - b.lastOpenedAt || a.addedAt - b.addedAt)
      const evictions: SavedDrawingMeta[] = []
      while ((count > VAULT_LIMITS.maxCount || total > VAULT_LIMITS.maxTotalBytes) && victims.length > 0) {
        const victim = victims.shift()!
        evictions.push(victim)
        count -= 1
        total -= victim.size
      }
      if (count > VAULT_LIMITS.maxCount) return { status: 'favorites-full' as const }
      if (total > VAULT_LIMITS.maxTotalBytes) return { status: 'quota-full' as const }

      const tx = db.transaction([VAULT_STORE_META, VAULT_STORE_BLOB], 'readwrite')
      const metaStore = tx.objectStore(VAULT_STORE_META)
      const blobStore = tx.objectStore(VAULT_STORE_BLOB)
      metaStore.put(record)
      blobStore.put({ id, data: input.buffer } satisfies BlobRecord)
      for (const v of evictions) {
        metaStore.delete(v.id)
        blobStore.delete(v.id)
      }
      await txP(tx)
      return { status: 'saved', id, favorite: false, evicted: evictions.length }
    } catch (err) {
      const name = (err as { name?: string } | null)?.name ?? ''
      if (name === 'QuotaExceededError' || /quota/i.test(String(err))) return { status: 'quota' as const }
      return { status: 'error' as const }
    }
  })
}

/** 마지막으로 연 시각 갱신 */
export function touchDrawing(id: string): Promise<SavedDrawingMeta | null> {
  return enqueue(async () => {
    try {
      const db = await openDb()
      const readTx = db.transaction(VAULT_STORE_META, 'readonly')
      const cur = await reqP(readTx.objectStore(VAULT_STORE_META).get(id) as IDBRequest<SavedDrawingMeta | undefined>)
      if (!cur) return null
      const next: SavedDrawingMeta = { ...normalizeMeta(cur), lastOpenedAt: Date.now() }
      const tx = db.transaction(VAULT_STORE_META, 'readwrite')
      tx.objectStore(VAULT_STORE_META).put(next)
      await txP(tx)
      return next
    } catch {
      return null
    }
  })
}

/** 즐겨찾기 토글 — 바뀐 값을 돌려준다 */
export function toggleFavorite(id: string): Promise<boolean | null> {
  return enqueue(async () => {
    try {
      const db = await openDb()
      const readTx = db.transaction(VAULT_STORE_META, 'readonly')
      const cur = await reqP(readTx.objectStore(VAULT_STORE_META).get(id) as IDBRequest<SavedDrawingMeta | undefined>)
      if (!cur) return null
      const meta = normalizeMeta(cur)
      const next: SavedDrawingMeta = { ...meta, favorite: !meta.favorite }
      const tx = db.transaction(VAULT_STORE_META, 'readwrite')
      tx.objectStore(VAULT_STORE_META).put(next)
      await txP(tx)
      return next.favorite
    } catch {
      return null
    }
  })
}

/** 도면별 마지막 시점/레이어/배경 저장 — 원본 blob은 건드리지 않고 meta만 갱신 */
export function updateViewState(id: string, patch: Partial<SavedViewState>): Promise<SavedDrawingMeta | null> {
  return enqueue(async () => {
    try {
      const db = await openDb()
      const readTx = db.transaction(VAULT_STORE_META, 'readonly')
      const cur = await reqP(readTx.objectStore(VAULT_STORE_META).get(id) as IDBRequest<SavedDrawingMeta | undefined>)
      if (!cur) return null
      const meta = normalizeMeta(cur)
      const next: SavedDrawingMeta = { ...meta, viewState: { ...meta.viewState, ...patch } }
      const tx = db.transaction(VAULT_STORE_META, 'readwrite')
      tx.objectStore(VAULT_STORE_META).put(next)
      await txP(tx)
      return next
    } catch {
      return null
    }
  })
}

export function deleteDrawing(id: string): Promise<boolean> {
  return enqueue(async () => {
    try {
      const db = await openDb()
      const tx = db.transaction([VAULT_STORE_META, VAULT_STORE_BLOB], 'readwrite')
      tx.objectStore(VAULT_STORE_META).delete(id)
      tx.objectStore(VAULT_STORE_BLOB).delete(id)
      await txP(tx)
      return true
    } catch {
      return false
    }
  })
}

export function clearAllDrawings(): Promise<boolean> {
  return enqueue(async () => {
    try {
      const db = await openDb()
      const tx = db.transaction([VAULT_STORE_META, VAULT_STORE_BLOB], 'readwrite')
      tx.objectStore(VAULT_STORE_META).clear()
      tx.objectStore(VAULT_STORE_BLOB).clear()
      await txP(tx)
      return true
    } catch {
      return false
    }
  })
}
