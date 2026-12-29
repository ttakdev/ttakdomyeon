import { useMemo, useState } from 'react'
import type { LayerInfo } from '../types'
import { Sheet } from './Sheet'
import { IconSearch } from './Icons'

interface LayersSheetProps {
  layers: LayerInfo[]
  onToggle: (name: string, show: boolean) => void
  onAll: (show: boolean) => void
  /** 검색 결과 등 일부 레이어만 한 번에 켜고 끈다 */
  onBulkToggle: (names: string[], show: boolean) => void
  onClose: () => void
}

function hex(color: number): string {
  return `#${(color & 0xffffff).toString(16).padStart(6, '0')}`
}

export function LayersSheet({ layers, onToggle, onAll, onBulkToggle, onClose }: LayersSheetProps) {
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const filtered = useMemo(() => {
    if (!q) return layers
    return layers.filter((l) => l.name.toLowerCase().includes(q) || (l.displayName || '').toLowerCase().includes(q))
  }, [layers, q])
  const visible = layers.filter((l) => l.visible).length
  const shownInResult = filtered.filter((l) => l.visible).length
  const resultNames = useMemo(() => filtered.map((l) => l.name), [filtered])

  return (
    <Sheet
      title="레이어"
      onClose={onClose}
      testId="layers-sheet"
      footer={
        <div className="layer-foot">
          <button type="button" className="btn btn-ghost" onClick={() => onAll(true)} data-testid="layers-all-on">
            전체 켜기
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => onAll(false)} data-testid="layers-all-off">
            전체 끄기
          </button>
        </div>
      }
    >
      <div className="layer-summary">
        <span>
          <b>{visible}</b> / {layers.length} 레이어 표시 중
        </span>
        <span className="layer-summary-hint">켜고 끄면 도면에 바로 반영돼요</span>
      </div>
      {layers.length > 0 && (
        <div className="layer-search">
          <div className="search-box layer-search-box">
            <IconSearch width={16} height={16} />
            <input
              type="search"
              inputMode="search"
              placeholder={`레이어 이름 검색 (${layers.length}개)`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="레이어 이름 검색"
              data-testid="layer-search-input"
            />
          </div>
          {q && (
            <div className="layer-search-actions">
              <span className="layer-search-count" data-testid="layer-search-count">
                검색 결과 <b>{filtered.length}</b>개 · {shownInResult}개 표시 중
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onBulkToggle(resultNames, true)}
                disabled={filtered.length === 0}
                data-testid="layer-search-on"
              >
                결과만 켜기
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onBulkToggle(resultNames, false)}
                disabled={filtered.length === 0}
                data-testid="layer-search-off"
              >
                결과만 끄기
              </button>
            </div>
          )}
        </div>
      )}
      {layers.length === 0 ? (
        <div className="sheet-empty">이 도면에는 레이어가 없어요.</div>
      ) : filtered.length === 0 ? (
        <div className="sheet-empty" data-testid="layer-search-empty">
          ‘{query.trim()}’와 맞는 레이어가 없어요. 다른 이름으로 찾아보세요.
        </div>
      ) : (
        <ul className="layer-list">
          {filtered.map((l) => (
            <li key={l.name}>
              <label className="layer-row" data-testid={`layer-row-${l.name}`}>
                <span className="swatch" style={{ background: hex(l.color) }} aria-hidden />
                <span className="layer-names">
                  <span className="layer-display">{l.displayName || l.name}</span>
                  {l.displayName && l.displayName !== l.name && <span className="layer-raw">{l.name}</span>}
                </span>
                <input
                  type="checkbox"
                  checked={l.visible}
                  onChange={(e) => onToggle(l.name, e.target.checked)}
                  data-testid={`layer-toggle-${l.name}`}
                />
                <span className="switch" aria-hidden>
                  <span className="switch-knob" />
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  )
}
