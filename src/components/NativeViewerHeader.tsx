// 딱도면 v1.0.1 — Android 네이티브 앱 도면 뷰어 상단 바 (슬림)
//   ← 뒤로(홈 목록) · 현재 도면 파일명(말줄임) · ★ 즐겨찾기 토글 · ⋮ 메뉴(다른 파일 열기 · 설정 · 정보)
//   웹(PWA)에서는 기존 Header 가 그대로 쓰인다.
import { useEffect, useRef, useState } from 'react'
import { IconArrowLeft, IconMoreVertical, IconStar } from './Icons'

interface NativeViewerHeaderProps {
  fileName: string
  /** null 이면 즐겨찾기 토글 숨김(보관함 저장 전) */
  favorite: boolean | null
  onBack: () => void
  onToggleFavorite: () => void
  onOpenFile: () => void
  onSettings: () => void
  onInfo: () => void
}

export function NativeViewerHeader({ fileName, favorite, onBack, onToggleFavorite, onOpenFile, onSettings, onInfo }: NativeViewerHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const rootRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!menuOpen) return
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  return (
    <header className="nv-header" data-testid="native-viewer-header" ref={rootRef}>
      <button type="button" className="nv-icon-btn" onClick={onBack} aria-label="뒤로 (홈 목록)" title="홈 목록" data-testid="native-back">
        <IconArrowLeft width={22} height={22} />
      </button>
      <div className="nv-title" title={fileName} data-testid="native-filename">
        {fileName}
      </div>
      <div className="nv-actions">
        {favorite !== null && (
          <button
            type="button"
            className={`nv-icon-btn nv-star${favorite ? ' is-on' : ''}`}
            onClick={onToggleFavorite}
            aria-pressed={favorite}
            aria-label={favorite ? '현재 도면 즐겨찾기 해제' : '현재 도면 즐겨찾기 추가'}
            title={favorite ? '즐겨찾기 해제' : '즐겨찾기 추가'}
            data-testid="native-viewer-star"
          >
            <IconStar width={22} height={22} filled={favorite} />
          </button>
        )}
        <button
          type="button"
          className={`nv-icon-btn${menuOpen ? ' is-active' : ''}`}
          onClick={() => setMenuOpen((v) => !v)}
          aria-label="더보기 메뉴"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          data-testid="native-viewer-menu"
        >
          <IconMoreVertical width={22} height={22} />
        </button>
      </div>
      {menuOpen && (
        <div className="nv-menu" role="menu" aria-label="더보기" data-testid="native-viewer-menu-list">
          <button
            type="button"
            role="menuitem"
            className="nv-menu-item"
            onClick={() => {
              setMenuOpen(false)
              onOpenFile()
            }}
            data-testid="nv-menu-open"
          >
            다른 파일 열기
          </button>
          <button
            type="button"
            role="menuitem"
            className="nv-menu-item"
            onClick={() => {
              setMenuOpen(false)
              onSettings()
            }}
            data-testid="nv-menu-settings"
          >
            설정
          </button>
          <button
            type="button"
            role="menuitem"
            className="nv-menu-item"
            onClick={() => {
              setMenuOpen(false)
              onInfo()
            }}
            data-testid="nv-menu-info"
          >
            정보
          </button>
        </div>
      )}
    </header>
  )
}
