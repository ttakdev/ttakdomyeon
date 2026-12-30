// 딱도면 v1.0.0 — Android 앱 전용 「도면 폴더」 섹션
//
// - 도면 폴더 1회 허용(SAF ACTION_OPEN_DOCUMENT_TREE) → 폴더 안 .dwg/.dxf 를 자동으로 모아 보여 준다.
// - 파일 수정 날짜 + 용량 표시, 최신순 기본 정렬.
// - 오른쪽 ★ 즐겨찾기 → 별도 탭 없이 목록 맨 위 고정 (localStorage 로컬 저장 · 권한 0).
// - 휴지통(×) → SAF 허용 폴더 안 원본 파일 삭제. 반드시 확인 팝업을 거친다.
// - 웹(PWA)에서는 isNativeApp() 이 false 라 아무것도 그리지 않는다.
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  isNativeApp,
  nativeClearFolder,
  nativeDeleteDocument,
  nativeListFolder,
  nativePickFolder,
  nativeReadFile,
  type NativeFileInfo,
  type NativeFolderInfo,
} from '../lib/native'
import { formatBytes } from '../lib/storage'
import { IconClose, IconFolderOpen, IconStar, IconTrash } from './Icons'
import { Modal } from './Modal'

const FAVORITES_KEY = 'ttakdomyeon.folder.favorites'

function readFavorites(): string[] {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY)
    const arr = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

function writeFavorites(list: string[]): void {
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(list))
  } catch {
    /* 무시 */
  }
}

/** 수정한 날짜 표기 — YYYY.MM.DD HH:mm */
export function formatModified(ts: number): string {
  if (!ts || !Number.isFinite(ts) || ts <= 0) return '날짜 정보 없음'
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

function kindOf(name: string): 'dwg' | 'dxf' {
  return /\.dwg$/i.test(name) ? 'dwg' : 'dxf'
}

/** 즐겨찾기 먼저(맨 위 고정) → 그 안에서 수정한 날짜 최신순 → 이름순 */
export function sortFolderItems(items: NativeFileInfo[], favorites: string[]): NativeFileInfo[] {
  const favSet = new Set(favorites)
  return [...items].sort((a, b) => {
    const fa = favSet.has(a.uri) ? 1 : 0
    const fb = favSet.has(b.uri) ? 1 : 0
    if (fa !== fb) return fb - fa
    const dt = (b.lastModified || 0) - (a.lastModified || 0)
    if (dt !== 0) return dt
    return a.name.localeCompare(b.name)
  })
}

interface FolderPanelProps {
  /** 도면 열기 (App.openFile) — 열면 보관함(최근 도면)에도 자동 저장된다 */
  onOpenFile: (file: File) => void | Promise<void>
  onToast: (msg: string) => void
}

export function FolderPanel({ onOpenFile, onToast }: FolderPanelProps) {
  const native = isNativeApp()
  const [folder, setFolder] = useState<NativeFolderInfo>({ connected: false })
  const [items, setItems] = useState<NativeFileInfo[]>([])
  const [truncated, setTruncated] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [favorites, setFavorites] = useState<string[]>(() => readFavorites())
  const [pendingDelete, setPendingDelete] = useState<NativeFileInfo | null>(null)
  const [busyUri, setBusyUri] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    if (!native) return
    setLoading(true)
    setError(null)
    try {
      const res = await nativeListFolder()
      if (res.connected) {
        setFolder({ connected: true, uri: res.uri, name: res.name })
        setItems(res.items)
        setTruncated(res.truncated === true)
        if (res.error) setError(`폴더를 읽지 못했어요: ${res.error}`)
      } else {
        setFolder({ connected: false })
        setItems([])
        setTruncated(false)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '도면 폴더를 읽지 못했어요.')
      setItems([])
    } finally {
      setLoading(false)
    }
  }, [native])

  useEffect(() => {
    if (native) void refresh()
  }, [native, refresh])

  const sorted = useMemo(() => sortFolderItems(items, favorites), [items, favorites])

  const handlePick = async () => {
    try {
      const picked = await nativePickFolder()
      if (!picked) return
      await refresh()
      onToast('도면 폴더를 연결했어요. 폴더 안의 .dwg / .dxf 를 모아 보여요.')
    } catch {
      onToast('도면 폴더를 열지 못했어요.')
    }
  }

  const handleRefresh = async () => {
    await refresh()
    if (!error) onToast('도면 폴더를 새로 읽었어요.')
  }

  const handleClear = async () => {
    await nativeClearFolder()
    setFolder({ connected: false })
    setItems([])
    setTruncated(false)
    setError(null)
    onToast('도면 폴더 연결을 해제했어요. 원본 파일은 그대로 남아 있어요.')
  }

  const toggleFavorite = (uri: string) => {
    setFavorites((prev) => {
      const next = prev.includes(uri) ? prev.filter((u) => u !== uri) : [...prev, uri]
      writeFavorites(next)
      return next
    })
  }

  const handleOpen = async (info: NativeFileInfo) => {
    if (busyUri) return
    setBusyUri(info.uri)
    setError(null)
    try {
      const file = await nativeReadFile(info)
      await onOpenFile(file)
    } catch {
      onToast(`도면을 열지 못했어요: ${info.name}`)
    } finally {
      setBusyUri(null)
    }
  }

  const confirmDelete = async () => {
    const target = pendingDelete
    setPendingDelete(null)
    if (!target) return
    const res = await nativeDeleteDocument(target.uri)
    if (res.deleted) {
      setItems((prev) => prev.filter((x) => x.uri !== target.uri))
      setFavorites((prev) => {
        if (!prev.includes(target.uri)) return prev
        const next = prev.filter((u) => u !== target.uri)
        writeFavorites(next)
        return next
      })
      onToast(`${target.name} 원본 파일을 삭제했어요.`)
    } else {
      onToast(res.error ? `삭제하지 못했어요: ${res.error}` : `${target.name} 파일을 삭제하지 못했어요.`)
    }
  }

  if (!native) return null

  return (
    <div className="vault folder-panel" data-testid="folder-panel">
      <div className="vault-head">
        <div className="vault-title">
          <IconFolderOpen width={16} height={16} />
          <h2>도면 폴더</h2>
          <span className="vault-pill">Android 앱</span>
        </div>
        <div className="vault-head-actions">
          {folder.connected ? (
            <>
              <button type="button" className="vault-clear" onClick={() => void handleRefresh()} disabled={loading} data-testid="folder-refresh">
                새로고침
              </button>
              <button type="button" className="vault-clear" onClick={() => void handleClear()} data-testid="folder-clear">
                연결 해제
              </button>
            </>
          ) : (
            <button type="button" className="vault-clear" onClick={() => void handlePick()} data-testid="folder-pick">
              도면 폴더 선택
            </button>
          )}
        </div>
      </div>
      <p className="vault-note">
        폴더를 한 번 허용하면 그 안의 .dwg / .dxf 를 모아 보여줘요 · 수정한 날짜 최신순 · 오른쪽 ★ 는 맨 위 고정 · 전체 저장소 권한 없음
      </p>

      {!folder.connected ? (
        <p className="vault-empty" data-testid="folder-empty">
          아직 연결한 도면 폴더가 없어요. &lsquo;도면 폴더 선택&rsquo;으로 도면이 든 폴더를 한 번만 골라 주세요.
        </p>
      ) : (
        <>
          <div className="folder-current" data-testid="folder-current">
            <IconFolderOpen width={14} height={14} />
            <span className="folder-current-name" title={folder.name}>
              {folder.name}
            </span>
            <span className="folder-current-count" data-testid="folder-count">
              {items.length}개
            </span>
          </div>
          {error && (
            <p className="folder-error" data-testid="folder-error" role="alert">
              {error}
            </p>
          )}
          {loading && items.length === 0 && (
            <p className="vault-empty" data-testid="folder-loading">
              도면 폴더를 읽는 중…
            </p>
          )}
          {!loading && !error && items.length === 0 && (
            <p className="vault-empty" data-testid="folder-empty-list">
              이 폴더에는 .dwg / .dxf 파일이 없어요.
            </p>
          )}
          {sorted.length > 0 && (
            <ul className="vault-list" data-testid="folder-list">
              {sorted.map((m) => {
                const fav = favorites.includes(m.uri)
                const kind = kindOf(m.name)
                return (
                  <li
                    className={`vault-row folder-row${fav ? ' is-fav' : ''}`}
                    key={m.uri}
                    data-testid="folder-row"
                    data-uri={m.uri}
                    data-name={m.name}
                    data-favorite={fav ? '1' : '0'}
                  >
                    <button
                      type="button"
                      className="vault-main"
                      onClick={() => void handleOpen(m)}
                      disabled={busyUri === m.uri}
                      aria-label={`${m.name} 열기`}
                      data-testid="folder-open"
                    >
                      <span className="vault-name">{m.name}</span>
                      <span className="vault-meta">
                        <span className={`vault-badge kind-${kind}`}>{kind.toUpperCase()}</span>
                        <span data-testid="folder-modified">{formatModified(m.lastModified)}</span>
                        <span className="vault-dot" aria-hidden>
                          ·
                        </span>
                        <span data-testid="folder-size">{formatBytes(m.size)}</span>
                        {busyUri === m.uri && <span className="folder-busy">여는 중…</span>}
                      </span>
                    </button>
                    <button
                      type="button"
                      className={`vault-star${fav ? ' is-on' : ''}`}
                      onClick={() => toggleFavorite(m.uri)}
                      aria-pressed={fav}
                      aria-label={fav ? `${m.name} 즐겨찾기 해제` : `${m.name} 즐겨찾기 추가`}
                      title={fav ? '즐겨찾기 해제 (맨 위 고정)' : '즐겨찾기 (맨 위 고정)'}
                      data-testid="folder-star"
                    >
                      <IconStar width={17} height={17} filled={fav} />
                    </button>
                    <button
                      type="button"
                      className="vault-del"
                      onClick={() => setPendingDelete(m)}
                      aria-label={`${m.name} 원본 파일 삭제`}
                      title="원본 파일 삭제"
                      data-testid="folder-delete"
                    >
                      <IconClose width={15} height={15} />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          {truncated && (
            <p className="vault-warn" data-testid="folder-truncated">
              파일이 많아 앞쪽 500개까지만 보여줘요.
            </p>
          )}
          <p className="vault-warn">오른쪽 × 는 이 기기의 원본 파일을 지워요. 확인 창에서 한 번 더 묻습니다.</p>
        </>
      )}

      {pendingDelete && (
        <Modal title="원본 파일 삭제" onClose={() => setPendingDelete(null)} testId="folder-delete-modal" size="small" layer={130}>
          <div className="confirm-body">
            <p>
              <b>{pendingDelete.name}</b> 파일을 이 기기에서 삭제할까요?
            </p>
            <p className="confirm-sub">
              되돌릴 수 없어요. 도면 폴더{folder.name ? ` (${folder.name})` : ''} 안의 원본 파일입니다.
            </p>
            <div className="confirm-actions">
              <button type="button" className="btn" onClick={() => setPendingDelete(null)} data-testid="folder-delete-cancel">
                취소
              </button>
              <button type="button" className="btn btn-danger" onClick={() => void confirmDelete()} data-testid="folder-delete-confirm">
                <IconTrash width={15} height={15} />
                삭제
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
