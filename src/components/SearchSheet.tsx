import { useMemo, useState } from 'react'
import type { TextHit } from '../types'
import { searchTexts } from '../lib/dwg'
import { Sheet } from './Sheet'
import { IconSearch } from './Icons'

interface SearchSheetProps {
  items: TextHit[]
  /** 문자 인덱스를 처음 만들고 있는 중이면 true */
  loading?: boolean
  progress?: number
  onJump: (hit: TextHit) => void
  onClose: () => void
}

export function SearchSheet({ items, loading = false, progress = 0, onJump, onClose }: SearchSheetProps) {
  const [query, setQuery] = useState('')
  const results = useMemo(() => searchTexts({ items }, query, 150), [items, query])
  const total = items.length

  return (
    <Sheet title="문자 검색" onClose={onClose} testId="search-sheet">
      <div className="search-box">
        <IconSearch width={17} height={17} />
        <input
          type="search"
          inputMode="search"
          autoFocus
          placeholder="도면 속 문자 검색 (예: 배관, 밸브, DN)"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="도면 속 문자 검색"
          data-testid="search-input"
        />
      </div>
      {loading && total === 0 ? (
        <div className="search-loading" role="status" data-testid="search-loading">
          <div className="spinner" aria-hidden />
          <span>
            도면 문자 목록을 준비하는 중… <b>{Math.round(Math.max(0, Math.min(1, progress)) * 100)}%</b>
          </span>
        </div>
      ) : (
        <div className="search-summary">
          {query.trim() ? (
            <span>
              ‘{query.trim()}’ 검색 결과 <b>{results.length}</b>
              {results.length >= 150 ? '개 이상' : '개'}
            </span>
          ) : (
            <span>
              도면 문자 <b>{total}</b>개 · 글자를 입력하거나 목록에서 골라 보세요
            </span>
          )}
        </div>
      )}

      {loading && total === 0 ? null : total === 0 ? (
        <div className="sheet-empty">이 도면에서 찾을 수 있는 문자가 없어요.</div>
      ) : results.length === 0 ? (
        <div className="sheet-empty">검색 결과가 없어요. 다른 글자로 찾아보세요.</div>
      ) : (
        <ul className="search-list" data-testid="search-results">
          {results.map((hit, i) => (
            <li key={`${i}-${hit.x}-${hit.y}`}>
              <button type="button" className="search-row" onClick={() => onJump(hit)} data-testid="search-result">
                <span className="search-text">{hit.text.length > 64 ? `${hit.text.slice(0, 64)}…` : hit.text}</span>
                <span className="search-meta">
                  <span className="search-layer">{hit.layer}</span>
                  <span className="search-type">{hit.type}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  )
}
