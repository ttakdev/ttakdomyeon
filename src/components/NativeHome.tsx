// 딱도면 v1.0.1 — Android 네이티브 앱 전용 프로 앱형 홈 (v5 시안)
//
// - 웹(PWA)에서는 App 이 이 컴포넌트를 렌더링하지 않는다 (isNativeApp() === true 일 때만).
// - 상단 앱바(공식 아이콘 + 딱도면 · 검색/설정/정보) · 탭(전체 | 최근 연 파일) · 슬림 2버튼(파일 열기 | 폴더 설정)
//   · 도면 목록(도면 목록 (N) · 최신순/이름순/크기순) · 맨 아래 딱공수 배너.
// - ★ 즐겨찾기는 양쪽 탭 모두 항상 맨 위 고정 (#111A2C 틴트 + 「일반」 구분선, 즐겨찾기 0개면 구분선 없음).
// - 파일 열기: ACTION_OPEN_DOCUMENT + takePersistableUriPermission → 복사 없이 URI 만 [최근 연 파일]에 기록.
// - 폴더 설정: 누를 때마다 짧은 안내 시트 후 ACTION_OPEN_DOCUMENT_TREE(Download 힌트).
//   (v1.0.2 UI 1706: 예전에는 localStorage 1회성 플래그로 안내를 한 번만 보여 줬는데, 이제는 매번 보여 준다.)
// - 🗑 휴지통: 「기기 원본 파일도 함께 삭제됩니다. 계속할까요?」 확인 팝업 필수 → SAF 삭제, 권한 불가 시 「목록에서만 제거」.
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { assetUrl } from '../config'
import { formatBytes } from '../lib/storage'
import {
  nativeDeleteDocument,
  nativeListFolder,
  nativePickFile,
  nativePickFolder,
  nativeReadFile,
  type NativeFileInfo,
  type NativeFolderInfo,
} from '../lib/native'
import {
  formatModifiedFull,
  formatShortDate,
  readNativeFavorites,
  readNativeRecent,
  recordNativeRecent,
  removeNativeRecent,
  writeNativeFavorites,
  writeNativeRecent,
  type NativeHomeItem,
} from '../lib/nativeRecent'
import { IconChevronDown, IconClose, IconFolderGear, IconFolderOpen, IconInfo, IconSearch, IconSettings, IconStar, IconTrash } from './Icons'
import { Modal } from './Modal'
import { PromoMiniBanner } from './Promo'

const APP_ICON = assetUrl('icons/icon-192.png')
const GUIDE_SEEN_KEY = 'ttakdomyeon.folderGuideSeen'

/** v1.0.1 — 폴더 설정 최초 1회성 안내 (현장 카톡 사용자 맞춤 문구) */
export const FOLDER_GUIDE_TEXT =
  'Download 맨 위 폴더는 Android 보안상 선택이 막힐 수 있어요. Download 안의 하위 폴더(예: KakaoTalk 또는 도면 전용 폴더)를 선택해 주세요 · 전체 저장소 권한 없음'

type TabKey = 'all' | 'recent'
type SortKey = 'recent' | 'name' | 'size'

const SORT_LABEL: Record<SortKey, string> = { recent: '최신순', name: '이름순', size: '크기순' }

function kindOf(name: string): 'dwg' | 'dxf' {
  return /\.dwg$/i.test(name) ? 'dwg' : 'dxf'
}

function isDrawingName(name: string): boolean {
  return /\.(dwg|dxf)$/i.test(name)
}

// v1.0.2 UI(1706): 폴더 설정 안내를 1회만 보여 주던 게이트를 제거 — 안내는 누를 때마다 항상 표시한다.
//   (옛 localStorage 플래그는 더 이상 읽지 않는다. 기존 사용자 기기에 '1' 이 남아 있어도 안내는 계속 나온다.)
function markGuideSeen(): void {
  try {
    localStorage.setItem(GUIDE_SEEN_KEY, '1')
  } catch {
    /* 무시 */
  }
}

/** 즐겨찾기 먼저(맨 위 고정) — 그룹 안 정렬은 선택한 정렬 기준을 따른다 */
export function sortHomeItems(items: NativeHomeItem[], sort: SortKey, tab: TabKey): NativeHomeItem[] {
  const arr = [...items]
  const byName = (a: NativeHomeItem, b: NativeHomeItem) => a.name.localeCompare(b.name, 'ko')
  if (sort === 'name') arr.sort((a, b) => byName(a, b))
  else if (sort === 'size') arr.sort((a, b) => b.size - a.size || byName(a, b))
  else if (tab === 'recent') arr.sort((a, b) => (b.openedAt || 0) - (a.openedAt || 0) || byName(a, b))
  else arr.sort((a, b) => (b.lastModified || 0) - (a.lastModified || 0) || byName(a, b))
  return arr
}

interface NativeHomeProps {
  onOpenFile: (file: File) => void | Promise<void>
  onSample: () => void
  onInfo: () => void
  onSettings: () => void
  onTtakOpen: () => void
  onToast: (msg: string) => void
  /** 브리지에 pickFile 이 없을 때(구버전) 숨은 input[type=file] 로 폴백 */
  onFallbackPickFile: () => void
}

export function NativeHome({ onOpenFile, onSample, onInfo, onSettings, onTtakOpen, onToast, onFallbackPickFile }: NativeHomeProps) {
  const [tab, setTab] = useState<TabKey>('all')
  const [sort, setSort] = useState<SortKey>('recent')
  const [searchOpen, setSearchOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [folder, setFolder] = useState<NativeFolderInfo>({ connected: false })
  const [folderItems, setFolderItems] = useState<NativeHomeItem[]>([])
  const [recent, setRecent] = useState<NativeHomeItem[]>(() => readNativeRecent())
  const [favorites, setFavorites] = useState<string[]>(() => readNativeFavorites())
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [truncated, setTruncated] = useState(false)
  const [busyUri, setBusyUri] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<NativeHomeItem | null>(null)
  const [removeOnly, setRemoveOnly] = useState<{ item: NativeHomeItem; reason: string } | null>(null)
  const [showGuide, setShowGuide] = useState(false)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const refresh = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await nativeListFolder()
      if (!mountedRef.current) return
      if (res.connected) {
        setFolder({ connected: true, uri: res.uri, name: res.name })
        setFolderItems(res.items.map((x) => ({ ...x, source: 'folder' as const })))
        setTruncated(res.truncated === true)
        if (res.error) setError(`폴더를 읽지 못했어요: ${res.error}`)
        // 최근 목록의 폴더 항목 메타를 최신으로 맞추고, 사라진 파일은 최근 목록에서 뺀다
        const map = new Map(res.items.map((i) => [i.uri, i]))
        const prev = readNativeRecent()
        let changed = false
        const next: NativeHomeItem[] = []
        for (const r of prev) {
          if (r.source === 'file') {
            next.push(r)
            continue
          }
          const m = map.get(r.uri)
          if (!m) {
            changed = true
            continue
          }
          if (m.name !== r.name || m.size !== r.size || m.lastModified !== r.lastModified) {
            changed = true
            next.push({ ...r, name: m.name, size: m.size, lastModified: m.lastModified })
          } else next.push(r)
        }
        if (changed || next.length !== prev.length) {
          writeNativeRecent(next)
          setRecent(next)
        }
      } else {
        setFolder({ connected: false })
        setFolderItems([])
        setTruncated(false)
        const prev = readNativeRecent()
        const next = prev.filter((r) => r.source === 'file')
        if (next.length !== prev.length) {
          writeNativeRecent(next)
          setRecent(next)
        }
      }
    } catch (err) {
      if (mountedRef.current) setError(err instanceof Error ? err.message : '도면 폴더를 읽지 못했어요.')
    } finally {
      if (mountedRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  /** 전체 = 도면 폴더 항목 + 파일 열기로 연 단일 파일(URI 링크). 같은 URI 는 한 번만. */
  const allItems = useMemo<NativeHomeItem[]>(() => {
    const seen = new Set<string>()
    const out: NativeHomeItem[] = []
    for (const f of folderItems) {
      seen.add(f.uri)
      out.push(f)
    }
    for (const r of recent) {
      if (r.source === 'file' && !seen.has(r.uri)) {
        seen.add(r.uri)
        out.push(r)
      }
    }
    return out
  }, [folderItems, recent])

  /** 최근 연 파일 = 최근 목록 중 지금도 접근 가능한 항목 (폴더가 끊기면 단일 파일만) */
  const recentItems = useMemo<NativeHomeItem[]>(() => {
    const folderByUri = new Map(folderItems.map((f) => [f.uri, f]))
    const out: NativeHomeItem[] = []
    for (const r of recent) {
      if (r.source === 'file') {
        out.push(r)
      } else if (folder.connected) {
        const f = folderByUri.get(r.uri)
        if (f) out.push({ ...f, openedAt: r.openedAt })
      }
    }
    return out
  }, [recent, folderItems, folder.connected])

  const search = query.trim().toLowerCase()
  const filtered = useMemo(() => {
    const base = tab === 'all' ? allItems : recentItems
    const q = search ? base.filter((x) => x.name.toLowerCase().includes(search)) : base
    return sortHomeItems(q, sort, tab)
  }, [tab, allItems, recentItems, search, sort])

  const favSet = useMemo(() => new Set(favorites), [favorites])
  const favItems = filtered.filter((x) => favSet.has(x.uri))
  const normalItems = filtered.filter((x) => !favSet.has(x.uri))

  const toggleFavorite = (uri: string) => {
    setFavorites((prev) => {
      const next = prev.includes(uri) ? prev.filter((u) => u !== uri) : [...prev, uri]
      writeNativeFavorites(next)
      return next
    })
  }

  const markOpened = (item: NativeHomeItem): NativeHomeItem[] => {
    const next = recordNativeRecent({ ...item, openedAt: Date.now() })
    setRecent(next)
    return next
  }

  const openItem = async (item: NativeHomeItem) => {
    if (busyUri) return
    setBusyUri(item.uri)
    try {
      // v1.0.4: 외부 앱(카톡 등)에서 연 파일은 내부 캐시 사본(cachePath)으로 다시 연다 — 임시 URI 가 만료돼도 열린다
      const file = await nativeReadFile({ uri: item.uri, path: item.cachePath, name: item.name, size: item.size, lastModified: item.lastModified })
      markOpened(item)
      await onOpenFile(file)
    } catch {
      onToast(item.cachePath ? `캐시가 정리되어 열 수 없어요: ${item.name} · 카톡에서 다시 열어 주세요` : `도면을 열지 못했어요: ${item.name}`)
    } finally {
      if (mountedRef.current) setBusyUri(null)
    }
  }

  const handlePickFile = async () => {
    if (picking || busyUri) return
    setPicking(true)
    try {
      const res = await nativePickFile()
      if (!res) {
        // 브리지 미지원 → 숨은 파일 입력(시스템 선택기)으로 폴백
        onFallbackPickFile()
        return
      }
      if (res.cancelled || !res.file) return
      const f: NativeFileInfo = res.file
      if (!isDrawingName(f.name)) {
        onToast(`DWG 또는 DXF 파일만 열 수 있어요. 선택한 파일: ${f.name}`)
        return
      }
      await openItem({ uri: f.uri, name: f.name, size: f.size, lastModified: f.lastModified, source: 'file', canWrite: res.canWrite })
    } finally {
      if (mountedRef.current) setPicking(false)
    }
  }

  const doPickFolder = async () => {
    try {
      const picked = await nativePickFolder()
      if (!picked) return
      await refresh()
      onToast('도면 폴더를 연결했어요. 폴더 안의 .dwg / .dxf 를 모아 보여요.')
    } catch {
      onToast('도면 폴더를 열지 못했어요.')
    }
  }

  const handleFolderSetup = async () => {
    if (picking) return
    // v1.0.2 UI(1706): 폴더 설정 안내는 1회성이 아니라 누를 때마다 계속 보여 준다
    setShowGuide(true)
  }

  const confirmGuide = async () => {
    markGuideSeen()
    setShowGuide(false)
    setPicking(true)
    try {
      await doPickFolder()
    } finally {
      if (mountedRef.current) setPicking(false)
    }
  }

  const removeEverywhere = (uri: string) => {
    setFolderItems((prev) => prev.filter((x) => x.uri !== uri))
    setRecent(removeNativeRecent(uri))
    setFavorites((prev) => {
      if (!prev.includes(uri)) return prev
      const next = prev.filter((u) => u !== uri)
      writeNativeFavorites(next)
      return next
    })
  }

  const confirmDelete = async () => {
    const target = pendingDelete
    setPendingDelete(null)
    if (!target) return
    const res = await nativeDeleteDocument(target.uri)
    if (res.deleted) {
      removeEverywhere(target.uri)
      onToast(`${target.name} 원본 파일을 삭제했어요.`)
    } else {
      setRemoveOnly({ item: target, reason: res.error || '' })
    }
  }

  const confirmRemoveOnly = () => {
    const target = removeOnly?.item
    setRemoveOnly(null)
    if (!target) return
    removeEverywhere(target.uri)
    onToast(`${target.name}을(를) 목록에서만 제거했어요. 원본 파일은 그대로예요.`)
  }

  const closeSearch = () => {
    setSearchOpen(false)
    setQuery('')
  }

  const onSearchChange = (e: ChangeEvent<HTMLInputElement>) => setQuery(e.target.value)

  const emptyTitle = search ? '검색 결과가 없어요' : tab === 'recent' ? '최근 연 파일이 없어요' : '도면이 없어요'
  const emptySub = search
    ? '다른 파일명으로 검색해 보세요.'
    : tab === 'recent'
      ? '파일을 열면 여기에 모여요.'
      : '「폴더 설정」으로 도면 폴더를 연결하거나 「파일 열기」로 도면을 여세요.'

  return (
    <section className="native-home" data-testid="native-home">
      {/* 상단 앱바 — 슬림 1줄 */}
      <header className="nh-appbar" data-testid="native-appbar">
        <div className="nh-brand">
          <img className="nh-brand-icon" src={APP_ICON} alt="" width={40} height={40} data-testid="native-brand-icon" />
          <span className="nh-brand-name">딱도면</span>
        </div>
        <div className="nh-appbar-actions">
          <button
            type="button"
            className={`nh-topbtn${searchOpen ? ' is-active' : ''}`}
            onClick={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
            aria-label="검색"
            aria-pressed={searchOpen}
            data-testid="native-search-toggle"
          >
            <IconSearch width={22} height={22} />
          </button>
          <button type="button" className="nh-topbtn" onClick={onSettings} aria-label="설정" data-testid="native-settings">
            <IconSettings width={22} height={22} />
          </button>
          <button type="button" className="nh-topbtn" onClick={onInfo} aria-label="정보" data-testid="native-info">
            <IconInfo width={22} height={22} />
          </button>
        </div>
      </header>

      {searchOpen && (
        <div className="nh-search-row" data-testid="native-search-row">
          <IconSearch width={17} height={17} />
          <input
            type="search"
            className="nh-search-input"
            value={query}
            onChange={onSearchChange}
            placeholder="파일명 검색"
            aria-label="파일명 검색"
            autoFocus
            data-testid="native-search-input"
          />
          {query && (
            <button type="button" className="nh-search-clear" onClick={() => setQuery('')} aria-label="검색어 지우기" data-testid="native-search-clear">
              <IconClose width={15} height={15} />
            </button>
          )}
          <button type="button" className="nh-search-close" onClick={closeSearch} data-testid="native-search-close">
            취소
          </button>
        </div>
      )}

      {/* 상단 탭 2개 — 밑줄 스타일 */}
      <div className="nh-tabs" role="tablist" aria-label="도면 목록 구분">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'all'}
          className={`nh-tab${tab === 'all' ? ' is-active' : ''}`}
          onClick={() => setTab('all')}
          data-testid="native-tab-all"
        >
          전체
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'recent'}
          className={`nh-tab${tab === 'recent' ? ' is-active' : ''}`}
          onClick={() => setTab('recent')}
          data-testid="native-tab-recent"
        >
          최근 연 파일
        </button>
      </div>

      {/* 슬림 2버튼 액션 바 */}
      <div className="nh-actions">
        <button type="button" className="nh-btn nh-btn-open" onClick={() => void handlePickFile()} disabled={picking || !!busyUri} data-testid="native-open-file">
          <IconFolderOpen width={19} height={19} />
          <span>파일 열기</span>
        </button>
        <button type="button" className="nh-btn nh-btn-folder" onClick={() => void handleFolderSetup()} disabled={picking} data-testid="native-folder-setup">
          <IconFolderGear width={19} height={19} />
          <span>폴더 설정</span>
        </button>
      </div>

      {/* v1.0.4: 도면 폴더가 아직 미연결이면 — 과하지 않게 1탭 「도면 폴더 연결하기」 안내 (기존 폴더 설정 안내·Download 힌트 재사용) */}
      {!folder.connected && (
        <div className="nh-connect" data-testid="native-folder-connect-banner">
          <span className="nh-connect-text">폴더를 한 번 연결하면 도면을 한꺼번에 모아 봐요</span>
          <button type="button" className="nh-connect-btn" onClick={() => void handleFolderSetup()} disabled={picking} data-testid="native-folder-connect">
            도면 폴더 연결하기
          </button>
        </div>
      )}

      {/* 도면 목록 헤더 */}
      <div className="nh-listhead">
        <span className="nh-listcount" data-testid="native-count">
          도면 목록 ({filtered.length})
        </span>
        <label className="nh-sort">
          <select
            className="nh-sort-select"
            value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}
            aria-label={`정렬 (현재 ${SORT_LABEL[sort]})`}
            data-testid="native-sort"
          >
            <option value="recent">최신순</option>
            <option value="name">이름순</option>
            <option value="size">크기순</option>
          </select>
          <IconChevronDown width={13} height={13} />
        </label>
      </div>

      <div className="nh-list-scroll" data-testid="native-list">
        {error && (
          <div className="nh-error" role="alert" data-testid="native-error">
            <span>{error}</span>
            <button type="button" onClick={() => void refresh()} data-testid="native-error-retry">
              다시 시도
            </button>
          </div>
        )}

        {loading && filtered.length === 0 && (
          <p className="nh-loading" data-testid="native-loading">
            도면을 불러오는 중…
          </p>
        )}

        {!loading && filtered.length === 0 && (
          <div className="nh-empty" data-testid="native-empty">
            <p className="nh-empty-title">{emptyTitle}</p>
            <p className="nh-empty-sub">{emptySub}</p>
            {!search && (
              <button type="button" className="nh-sample-link" onClick={onSample} data-testid="native-sample-link">
                샘플 도면 보기
              </button>
            )}
          </div>
        )}

        {favItems.length > 0 && (
          <ul className="nh-list" data-testid="native-list-favorites">
            {favItems.map((item) => (
              <HomeRow
                key={item.uri}
                item={item}
                fav
                busy={busyUri === item.uri}
                onOpen={() => void openItem(item)}
                onStar={() => toggleFavorite(item.uri)}
                onDelete={() => setPendingDelete(item)}
              />
            ))}
          </ul>
        )}

        {favItems.length > 0 && normalItems.length > 0 && (
          <div className="nh-divider" data-testid="native-divider-normal">
            <span>일반</span>
            <i aria-hidden />
          </div>
        )}
        {favItems.length > 0 && normalItems.length === 0 && <div className="nh-list-end" aria-hidden />}

        {normalItems.length > 0 && (
          <ul className="nh-list" data-testid="native-list-normal">
            {normalItems.map((item) => (
              <HomeRow
                key={item.uri}
                item={item}
                fav={false}
                busy={busyUri === item.uri}
                onOpen={() => void openItem(item)}
                onStar={() => toggleFavorite(item.uri)}
                onDelete={() => setPendingDelete(item)}
              />
            ))}
          </ul>
        )}

        {truncated && (
          <p className="nh-note" data-testid="native-truncated">
            파일이 많아 앞쪽 500개까지만 보여줘요.
          </p>
        )}
      </div>

      {/* 맨 아래 고정 배너 — 딱공수 */}
      <PromoMiniBanner onOpen={onTtakOpen} />

      {/* 최초 1회성 폴더 안내 */}
      {showGuide && (
        <Modal title="도면 폴더 설정" onClose={() => setShowGuide(false)} testId="native-folder-guide" size="small" layer={130}>
          <div className="confirm-body nh-guide-body">
            <p className="nh-guide-text" data-testid="native-folder-guide-text">
              {FOLDER_GUIDE_TEXT}
            </p>
            <div className="confirm-actions">
              <button type="button" className="btn" onClick={() => setShowGuide(false)} data-testid="native-folder-guide-cancel">
                취소
              </button>
              <button type="button" className="btn btn-accent" onClick={() => void confirmGuide()} data-testid="native-folder-guide-confirm">
                폴더 선택하기
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* 원본 삭제 확인 팝업 */}
      {pendingDelete && (
        <Modal title="원본 파일 삭제" onClose={() => setPendingDelete(null)} testId="native-delete-modal" size="small" layer={130}>
          <div className="confirm-body">
            <p>
              <b>{pendingDelete.name}</b>
            </p>
            <p data-testid="native-delete-message">기기 원본 파일도 함께 삭제됩니다. 계속할까요?</p>
            <p className="confirm-sub">되돌릴 수 없어요.</p>
            <div className="confirm-actions">
              <button type="button" className="btn" onClick={() => setPendingDelete(null)} data-testid="native-delete-cancel">
                취소
              </button>
              <button type="button" className="btn btn-danger" onClick={() => void confirmDelete()} data-testid="native-delete-confirm">
                <IconTrash width={15} height={15} />
                삭제
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* 원본을 지울 권한이 없을 때 — 목록에서만 제거 분기 */}
      {removeOnly && (
        <Modal title="목록에서만 제거" onClose={() => setRemoveOnly(null)} testId="native-removeonly-modal" size="small" layer={130}>
          <div className="confirm-body">
            <p>
              <b>{removeOnly.item.name}</b>
            </p>
            <p>기기 원본 파일을 지우지 못했어요.{removeOnly.reason ? ` (${removeOnly.reason})` : ''} 목록에서만 제거할까요?</p>
            <p className="confirm-sub">원본 파일은 기기에 그대로 남아 있어요.</p>
            <div className="confirm-actions">
              <button type="button" className="btn" onClick={() => setRemoveOnly(null)} data-testid="native-removeonly-cancel">
                취소
              </button>
              <button type="button" className="btn btn-danger" onClick={confirmRemoveOnly} data-testid="native-removeonly-confirm">
                목록에서만 제거
              </button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  )
}

function HomeRow({
  item,
  fav,
  busy,
  onOpen,
  onStar,
  onDelete,
}: {
  item: NativeHomeItem
  fav: boolean
  busy: boolean
  onOpen: () => void
  onStar: () => void
  onDelete: () => void
}) {
  const kind = kindOf(item.name)
  const meta = `${formatShortDate(item.lastModified)} · ${formatBytes(item.size)} · ${kind.toUpperCase()}`
  return (
    <li className={`nh-row${fav ? ' is-fav' : ''}`} data-testid="native-row" data-uri={item.uri} data-name={item.name} data-favorite={fav ? '1' : '0'} data-source={item.source}>
      <button type="button" className="nh-row-main" onClick={onOpen} disabled={busy} aria-label={`${item.name} 열기`} data-testid="native-open">
        <span className={`nh-file kind-${kind}`} aria-hidden>
          <span className="nh-file-fold" />
          <span className="nh-file-badge">{kind.toUpperCase()}</span>
        </span>
        <span className="nh-row-text">
          <span className="nh-row-name">{item.name}</span>
          <span className="nh-row-meta" data-testid="native-meta" title={formatModifiedFull(item.lastModified)}>
            {busy ? '여는 중… · ' : ''}
            {meta}
          </span>
        </span>
      </button>
      <button
        type="button"
        className={`nh-rowbtn nh-star${fav ? ' is-on' : ''}`}
        onClick={onStar}
        aria-pressed={fav}
        aria-label={fav ? `${item.name} 즐겨찾기 해제` : `${item.name} 즐겨찾기 추가`}
        title={fav ? '즐겨찾기 해제 (맨 위 고정)' : '즐겨찾기 (맨 위 고정)'}
        data-testid="native-star"
      >
        <IconStar width={23} height={23} filled={fav} />
      </button>
      <button type="button" className="nh-rowbtn nh-del" onClick={onDelete} aria-label={`${item.name} 원본 파일 삭제`} title="원본 파일 삭제" data-testid="native-delete">
        <IconTrash width={21} height={21} />
      </button>
    </li>
  )
}
