// 딱도면 v1.0.0 — Capacitor Android 네이티브 브리지 (로컬 플러그인 TtakFileBridge)
//
// - 웹(PWA)에서는 아무것도 하지 않는다(isNativeApp() === false).
// - Android 앱에서는 MainActivity 가 등록한 Java 플러그인 `TtakFileBridge` 를 부른다.
//   · 파일 관리자/카톡에서 .dwg/.dxf 를 탭 → ACTION_VIEW content:// 수신 (fileOpened 이벤트)
//   · 도면 폴더 1회 허용 (ACTION_OPEN_DOCUMENT_TREE + takePersistableUriPermission) → 폴더 안 .dwg/.dxf 목록
//   · SAF 허용 폴더 안 원본 파일 삭제 (확인은 UI 에서)
// - 권한은 SAF 로 사용자가 고른 폴더에만 적용된다 — MANAGE_EXTERNAL_STORAGE(전체 저장소) 권한 없음.
// - 실제 파일 바이트는 Capacitor.convertFileSrc(content://…) 로 로컬 서버를 거쳐 읽는다(기기 밖 전송 0).
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'

export interface NativeFileInfo {
  /** SAF/content URI (content://…) — Android 에서는 항상 있음 */
  uri: string
  /** 앱 내부 캐시(opened/)에 복사해 둔 절대 경로 — v1.0.4: 외부 앱에서 연 도면도 여기로 스트리밍 복사된다 */
  path?: string
  name: string
  size: number
  lastModified: number
  /** v1.0.4: 외부 앱(카톡 등)에서 연 파일을 앱 내부 캐시로 복사해 둔 경우 true */
  cached?: boolean
  /** v1.0.4: 들어온 경로 — view(ACTION_VIEW) · send(ACTION_SEND) · picker */
  via?: string
}

/** v1.0.4: 외부 앱에서 연 파일이 도면(.dwg/.dxf)이 아니거나 열 수 없을 때 — 크래시 없이 안내만 한다 */
export interface NativeOpenRejected {
  name?: string
  message?: string
}

/** v1.0.4: 외부 앱에서 연 대용량 도면을 내부 캐시로 스트리밍 복사하는 동안의 진행률 */
export interface NativeOpenProgress {
  name?: string
  /** 0~100 · 크기를 모르면 -1 */
  percent?: number
  bytes?: number
}

export interface NativeFolderInfo {
  connected: boolean
  uri?: string
  name?: string
}

export interface NativeFolderList extends NativeFolderInfo {
  items: NativeFileInfo[]
  truncated?: boolean
  error?: string
}

export interface NativeDeleteResult {
  deleted: boolean
  error?: string
}

/** v1.0.1: 단일 파일 선택(ACTION_OPEN_DOCUMENT) 결과 */
export interface NativePickedFile {
  picked: boolean
  uri?: string
  path?: string
  name?: string
  size?: number
  lastModified?: number
  canWrite?: boolean
}

/** v1.0.1: pickFile 결과 — null 이면 브리지 미지원(파일 입력 폴백) */
export interface NativePickFileResult {
  /** 취소했으면 null, 골랐으면 파일 정보 */
  file: NativeFileInfo | null
  /** 원본 삭제(쓰기) 권한을 함께 받았으면 true */
  canWrite: boolean
  cancelled: boolean
}

/** Java 플러그인(TtakFileBridgePlugin)과 1:1 대응하는 메서드 */
interface TtakFileBridgeApi {
  pickFolder(): Promise<NativeFolderInfo>
  /** v1.0.1: 단일 도면 파일 선택 — 브리지가 없으면 미지원으로 처리 */
  pickFile?(): Promise<NativePickedFile>
  getFolder(): Promise<NativeFolderInfo>
  listFolder(): Promise<NativeFolderList>
  clearFolder(): Promise<{ ok: boolean }>
  deleteDocument(options: { uri: string }): Promise<NativeDeleteResult>
  /** v1.0.1: 홈에서 「종료」 확인 후 앱 종료 */
  exitApp?(): Promise<{ ok: boolean }>
  addListener(eventName: string, listener: (data: unknown) => void): Promise<PluginListenerHandle> | PluginListenerHandle
  convertFileSrc?(path: string): string
}

const NativeBridge = registerPlugin<TtakFileBridgeApi>('TtakFileBridge')

/** 검증(e2e) 전용 목 — window.__ttakNativeMock 이 있으면 그 객체를 브리지로 쓴다 */
function getMock(): TtakFileBridgeApi | null {
  if (typeof window === 'undefined') return null
  const mock = (window as unknown as { __ttakNativeMock?: TtakFileBridgeApi }).__ttakNativeMock
  return mock ?? null
}

/** Capacitor Android 앱(또는 검증용 목)에서 실행 중인지 */
export function isNativeApp(): boolean {
  if (getMock()) return true
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'
  } catch {
    return false
  }
}

function bridge(): TtakFileBridgeApi | null {
  const mock = getMock()
  if (mock) return mock
  return isNativeApp() ? NativeBridge : null
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0
}

function normalizeInfo(raw: unknown): NativeFileInfo | null {
  if (!raw || typeof raw !== 'object') return null
  const outer = raw as Record<string, unknown>
  // Capacitor 리스너는 이벤트 데이터를 그대로 넘기지만, { data: {...} } 로 오는 경우도 받아 준다.
  const src = outer.data && typeof outer.data === 'object' ? (outer.data as Record<string, unknown>) : outer
  const uri = typeof src.uri === 'string' ? src.uri : ''
  const path = typeof src.path === 'string' ? src.path : ''
  if (!uri && !path) return null
  return {
    uri,
    path,
    name: typeof src.name === 'string' && src.name ? src.name : 'drawing',
    size: num(src.size),
    lastModified: num(src.lastModified),
    cached: src.cached === true,
    via: typeof src.via === 'string' ? src.via : '',
  }
}

function normalizeFolder(res: NativeFolderInfo | null | undefined): NativeFolderInfo {
  if (!res || !res.connected || typeof res.uri !== 'string' || !res.uri) return { connected: false }
  return { connected: true, uri: res.uri, name: typeof res.name === 'string' && res.name ? res.name : '선택한 폴더' }
}

/** 저장된 도면 폴더(없으면 connected=false) */
export async function nativeGetFolder(): Promise<NativeFolderInfo> {
  const b = bridge()
  if (!b) return { connected: false }
  try {
    return normalizeFolder(await b.getFolder())
  } catch {
    return { connected: false }
  }
}

/** 도면 폴더 1회 선택 (ACTION_OPEN_DOCUMENT_TREE) — 취소하면 null */
export async function nativePickFolder(): Promise<NativeFolderInfo | null> {
  const b = bridge()
  if (!b) return null
  try {
    const res = normalizeFolder(await b.pickFolder())
    return res.connected ? res : null
  } catch {
    return null
  }
}

/**
 * v1.0.1: 단일 파일 선택 (ACTION_OPEN_DOCUMENT + takePersistableUriPermission)
 * - 파일을 복사하지 않고 URI 링크만으로 [최근 연 파일]에 기록할 수 있게 한다.
 * - 브리지에 pickFile 이 없거나 미지원이면 null → 호출한 쪽에서 파일 입력(input[type=file])으로 폴백.
 */
export async function nativePickFile(): Promise<NativePickFileResult | null> {
  const b = bridge()
  if (!b || typeof b.pickFile !== 'function') return null
  try {
    const res = await b.pickFile()
    if (!res || res.picked !== true) return { file: null, canWrite: false, cancelled: true }
    const info = normalizeInfo(res)
    if (!info) return { file: null, canWrite: false, cancelled: true }
    return { file: info, canWrite: res.canWrite === true, cancelled: false }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err ?? '')
    if (/not implemented|unimplemented/i.test(msg)) return null
    return { file: null, canWrite: false, cancelled: true }
  }
}

/** 허용한 도면 폴더 안의 .dwg/.dxf 목록 (하위 폴더 포함) */
export async function nativeListFolder(): Promise<NativeFolderList> {
  const b = bridge()
  if (!b) return { connected: false, items: [] }
  try {
    const res = await b.listFolder()
    const folder = normalizeFolder(res)
    if (!folder.connected) return { connected: false, items: [] }
    const items = Array.isArray(res.items) ? res.items.map(normalizeInfo).filter((x): x is NativeFileInfo => !!x) : []
    const err = typeof (res as { error?: unknown }).error === 'string' ? (res as { error: string }).error : undefined
    return { ...folder, items, truncated: res.truncated === true, error: err }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err ?? '')
    return { connected: true, items: [], error: message }
  }
}

/** 도면 폴더 연결 해제 (저장된 권한 해제) */
export async function nativeClearFolder(): Promise<boolean> {
  const b = bridge()
  if (!b) return false
  try {
    const res = await b.clearFolder()
    return res?.ok !== false
  } catch {
    return false
  }
}

/** SAF 허용 폴더 안 원본 파일 삭제 — 호출 전 UI 확인 팝업 필수 */
export async function nativeDeleteDocument(uri: string): Promise<NativeDeleteResult> {
  const b = bridge()
  if (!b) return { deleted: false, error: '앱에서만 사용할 수 있어요.' }
  try {
    const res = await b.deleteDocument({ uri })
    return { deleted: res?.deleted === true, error: res?.error }
  } catch (err) {
    return { deleted: false, error: err instanceof Error ? err.message : '삭제하지 못했어요.' }
  }
}

/** v1.0.1: 앱 종료 (홈에서 「뒤로 가기 → 종료」 확인 후에만 호출) — 브리지 없으면 false */
export async function nativeExitApp(): Promise<boolean> {
  const b = bridge()
  if (!b || typeof b.exitApp !== 'function') return false
  try {
    const res = await b.exitApp()
    return res?.ok !== false
  } catch {
    return false
  }
}

/** content:// (또는 캐시 경로) → WebView 로컬 서버 URL */
export function nativeFileUrl(info: Pick<NativeFileInfo, 'uri' | 'path'>): string {
  const mock = getMock()
  const raw = info.path ? info.path : info.uri
  if (mock) return mock.convertFileSrc ? mock.convertFileSrc(raw) : raw
  try {
    return Capacitor.convertFileSrc(raw)
  } catch {
    return raw
  }
}

/** 네이티브 파일(폴더/전달받은 파일)을 읽어 브라우저 File 로 만든다 — 기기 안에서만 처리 */
export async function nativeReadFile(info: NativeFileInfo): Promise<File> {
  const url = nativeFileUrl(info)
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const buffer = await res.arrayBuffer()
  const name = info.name || 'drawing.dxf'
  return new File([buffer], name, {
    type: /\.dwg$/i.test(name) ? 'application/acad' : 'application/dxf',
    lastModified: info.lastModified || Date.now(),
  })
}

/** ACTION_VIEW(.dwg/.dxf 탭) · ACTION_SEND(공유) 로 앱에 전달된 파일 수신 — 콜드 스타트분은 플러그인이 보관했다가 전달한다 */
export async function nativeOnFileOpened(cb: (file: NativeFileInfo) => void): Promise<() => void> {
  const b = bridge()
  if (!b) return () => undefined
  try {
    const handle = await b.addListener('fileOpened', (data) => {
      const info = normalizeInfo(data)
      if (info) cb(info)
    })
    return () => {
      try {
        void handle?.remove?.()
      } catch {
        /* 무시 */
      }
    }
  } catch {
    return () => undefined
  }
}

/** v1.0.4: 외부 앱에서 연 파일이 도면이 아니거나 열 수 없을 때 안내 문구 수신(크래시 없음) */
export async function nativeOnFileOpenRejected(cb: (rej: NativeOpenRejected) => void): Promise<() => void> {
  const b = bridge()
  if (!b) return () => undefined
  try {
    const handle = await b.addListener('fileOpenRejected', (data) => {
      if (!data || typeof data !== 'object') return
      const outer = data as Record<string, unknown>
      const src = outer.data && typeof outer.data === 'object' ? (outer.data as Record<string, unknown>) : outer
      cb({
        name: typeof src.name === 'string' ? src.name : '',
        message: typeof src.message === 'string' ? src.message : '',
      })
    })
    return () => {
      try {
        void handle?.remove?.()
      } catch {
        /* 무시 */
      }
    }
  } catch {
    return () => undefined
  }
}

/** v1.0.4: 외부 앱에서 연 대용량 도면의 내부 캐시 복사 진행률 */
export async function nativeOnFileOpenProgress(cb: (p: NativeOpenProgress) => void): Promise<() => void> {
  const b = bridge()
  if (!b) return () => undefined
  try {
    const handle = await b.addListener('fileOpenProgress', (data) => {
      if (!data || typeof data !== 'object') return
      const outer = data as Record<string, unknown>
      const src = outer.data && typeof outer.data === 'object' ? (outer.data as Record<string, unknown>) : outer
      cb({
        name: typeof src.name === 'string' ? src.name : '',
        percent: typeof src.percent === 'number' && Number.isFinite(src.percent) ? src.percent : -1,
        bytes: num(src.bytes),
      })
    })
    return () => {
      try {
        void handle?.remove?.()
      } catch {
        /* 무시 */
      }
    }
  } catch {
    return () => undefined
  }
}
