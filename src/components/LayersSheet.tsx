import type { LayerInfo } from '../types'
import { Sheet } from './Sheet'

interface LayersSheetProps {
  layers: LayerInfo[]
  onToggle: (name: string, show: boolean) => void
  onAll: (show: boolean) => void
  onClose: () => void
}

function hex(color: number): string {
  return `#${(color & 0xffffff).toString(16).padStart(6, '0')}`
}

export function LayersSheet({ layers, onToggle, onAll, onClose }: LayersSheetProps) {
  const visible = layers.filter((l) => l.visible).length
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
      {layers.length === 0 ? (
        <div className="sheet-empty">이 도면에는 레이어가 없어요.</div>
      ) : (
        <ul className="layer-list">
          {layers.map((l) => (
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
