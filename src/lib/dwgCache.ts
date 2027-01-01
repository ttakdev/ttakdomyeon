// v1.0.3(1-f): DWG → DXF 변환 결과 로컬 캐시.
//
// LibreDWG(WASM) 변환은 큰 DWG 에서 열기 시간의 큰 몫을 차지한다. 같은 파일(내용 해시 같음)을
// 다시 열 때는 변환을 건너뛰고 그때 만든 DXF 바이트를 그대로 쓴다. 저장은 이 기기의 IndexedDB
// 에만 하고(서버 전송 없음), 용량 상한과 LRU(마지막 사용 시각)로 오래된 항목을 정리한다.
// 캐시를 못 쓰는 환경(사생활 모드·용량 부족 등)에서는 조용히 기존 변환 경로로 돌아간다.
const DB_NAME = 'ttakdomyeon-dwg-cache'
const DB_VERSION = 1
const STORE = 'entries'

/** 캐시에 둘 수 있는 항목 수 상한 */
export const DWG_CACHE_MAX_ENTRIES = 4
/** 캐시 전체 용량 상한 (바이트) */
export const DWG_CACHE_MAX_BYTES = 120 * 1024 * 1024

interface DwgCacheEntry {
  hash: string
  dxf: ArrayBuffer
  size: number
  /** 마지막으로 쓴 시각(ms) — LRU 정리 기준 */
  t: number
  name?: string
}

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') {
        resolve(null)
        return
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: 'hash' })
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
      req.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => resolve()
    tx.onabort = () => resolve()
  })
}

function reqResult<T>(req: IDBRequest<T>): Promise<T | null> {
  return new Promise((resolve) => {
    req.onsuccess = () => resolve(req.result ?? null)
    req.onerror = () => resolve(null)
  })
}

/** 캐시에서 변환 결과를 꺼낸다. 없으면 null. */
export async function getDwgCache(hash: string): Promise<ArrayBuffer | null> {
  if (!hash) return null
  const db = await openDb()
  if (!db) return null
  try {
    const tx = db.transaction(STORE, 'readwrite')
    const store = tx.objectStore(STORE)
    const entry = (await reqResult(store.get(hash))) as DwgCacheEntry | null
    if (!entry || !entry.dxf || entry.dxf.byteLength === 0) {
      db.close()
      return null
    }
    /* LRU 갱신 */
    entry.t = Date.now()
    store.put(entry)
    await done(tx)
    db.close()
    return entry.dxf
  } catch {
    try {
      db.close()
    } catch {
      /* 무시 */
    }
    return null
  }
}

/** 변환 결과를 캐시에 저장하고, 상한을 넘으면 오래 쓴 순서로 정리한다. */
export async function putDwgCache(hash: string, dxf: ArrayBuffer, name = ''): Promise<boolean> {
  if (!hash || !dxf || dxf.byteLength === 0) return false
  if (dxf.byteLength > DWG_CACHE_MAX_BYTES) return false
  const db = await openDb()
  if (!db) return false
  try {
    const tx = db.transaction(STORE, 'readwrite')
    const store = tx.objectStore(STORE)
    const all = ((await reqResult(store.getAll())) as DwgCacheEntry[] | null) ?? []
    const now = Date.now()
    /* 최근에 쓴 것부터(내림차순) 남기고, 항목 수 상한·용량 상한을 넘는 나머지는 지운다 */
    const kept = all.filter((e) => e.hash !== hash).sort((a, b) => b.t - a.t)
    let total = dxf.byteLength
    let keptCount = 0
    for (const e of kept) {
      const fits = keptCount < DWG_CACHE_MAX_ENTRIES - 1 && total + e.size <= DWG_CACHE_MAX_BYTES
      if (fits) {
        keptCount++
        total += e.size
      } else {
        store.delete(e.hash)
      }
    }
    const entry: DwgCacheEntry = { hash, dxf, size: dxf.byteLength, t: now, name }
    store.put(entry)
    await done(tx)
    db.close()
    return true
  } catch {
    try {
      db.close()
    } catch {
      /* 무시 */
    }
    return false
  }
}

/** 캐시 현황 (진단·검증용) */
export async function dwgCacheStats(): Promise<{ entries: number; bytes: number }> {
  const db = await openDb()
  if (!db) return { entries: 0, bytes: 0 }
  try {
    const tx = db.transaction(STORE, 'readonly')
    const store = tx.objectStore(STORE)
    const all = ((await reqResult(store.getAll())) as DwgCacheEntry[] | null) ?? []
    db.close()
    return { entries: all.length, bytes: all.reduce((n, e) => n + (e.size ?? 0), 0) }
  } catch {
    try {
      db.close()
    } catch {
      /* 무시 */
    }
    return { entries: 0, bytes: 0 }
  }
}

/** 캐시 비우기 */
export async function clearDwgCache(): Promise<void> {
  const db = await openDb()
  if (!db) return
  try {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).clear()
    await done(tx)
    db.close()
  } catch {
    try {
      db.close()
    } catch {
      /* 무시 */
    }
  }
}
