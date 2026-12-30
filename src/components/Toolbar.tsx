import type { Theme } from '../types'
import { IconContrast, IconFit, IconLayers, IconRuler, IconSearch, IconSplit } from './Icons'

interface ToolbarProps {
  theme: Theme
  measureMode: boolean
  /** v2.13: 2분할 보기 ON/OFF — 하단 탭 바 1탭 토글 */
  splitOn: boolean
  visibleCount: number
  layerCount: number
  onFit: () => void
  onToggleTheme: () => void
  onLayers: () => void
  onToggleSplit: () => void
  onToggleMeasure: () => void
  onSearch: () => void
}

export function Toolbar({
  theme,
  measureMode,
  splitOn,
  visibleCount,
  layerCount,
  onFit,
  onToggleTheme,
  onLayers,
  onToggleSplit,
  onToggleMeasure,
  onSearch,
}: ToolbarProps) {
  return (
    <nav className="toolbar" aria-label="뷰어 도구" data-testid="toolbar">
      <button type="button" className="tool-btn" onClick={onFit} data-testid="btn-fit">
        <IconFit />
        <span className="tool-label">맞춤</span>
        <span className="tool-sub">전체</span>
      </button>
      <button
        type="button"
        className="tool-btn"
        onClick={onToggleTheme}
        aria-label={`배경 전환 (현재 ${theme === 'dark' ? '검정' : '흰색'})`}
        data-testid="btn-theme"
      >
        <IconContrast />
        <span className="tool-label">배경</span>
        <span className="tool-sub" data-testid="theme-state">
          {theme === 'dark' ? '검정' : '흰색'}
        </span>
      </button>
      <button type="button" className="tool-btn" onClick={onLayers} data-testid="btn-layers">
        <IconLayers />
        <span className="tool-label">레이어</span>
        <span className="tool-sub">
          {visibleCount}/{layerCount}
        </span>
      </button>
      <button
        type="button"
        className={`tool-btn${splitOn ? ' is-active' : ''}`}
        onClick={onToggleSplit}
        aria-pressed={splitOn}
        aria-label="2분할 보기"
        title={splitOn ? '분할 끄기 — 단일 화면으로 복귀' : '2분할 보기 — 두 도면을 동시에'}
        data-testid="btn-split"
      >
        <IconSplit />
        <span className="tool-label">분할</span>
        <span className="tool-sub" data-testid="split-state">
          {splitOn ? '2분할' : '단일'}
        </span>
      </button>
      <button
        type="button"
        className={`tool-btn${measureMode ? ' is-active' : ''}`}
        onClick={onToggleMeasure}
        aria-pressed={measureMode}
        data-testid="btn-measure"
      >
        <IconRuler />
        <span className="tool-label">측정</span>
        <span className="tool-sub">{measureMode ? '켜짐' : '거리'}</span>
      </button>
      <button type="button" className="tool-btn" onClick={onSearch} data-testid="btn-search">
        <IconSearch />
        <span className="tool-label">검색</span>
        <span className="tool-sub">문자</span>
      </button>
    </nav>
  )
}
