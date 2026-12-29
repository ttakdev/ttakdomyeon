import type { Measurement, Unit } from '../types'
import { drawingUnitToMm, formatDistance } from '../lib/dwg'
import { IconTrash } from './Icons'

interface MeasurePanelProps {
  unit: Unit
  onUnit: (unit: Unit) => void
  insunits: number | null
  measurements: Measurement[]
  pending: boolean
  measureMode: boolean
  /** 스냅 포인트 인덱스를 처음 만들고 있는 동안 진행률(0~1), 아니면 null */
  snapProgress?: number | null
  onClear: () => void
}

const UNITS: { key: Unit; label: string }[] = [
  { key: 'mm', label: 'mm' },
  { key: 'm', label: 'm' },
  { key: 'in', label: 'in' },
]

export function MeasurePanel({ unit, onUnit, insunits, measurements, pending, measureMode, snapProgress = null, onClear }: MeasurePanelProps) {
  const unitInfo = drawingUnitToMm(insunits)
  const rows = measurements.map((m) => {
    const dUnits = Math.hypot(m.b.x - m.a.x, m.b.y - m.a.y)
    return dUnits * unitInfo.factor
  })

  return (
    <section className="measure-panel" aria-label="거리 측정" data-testid="measure-panel">
      <div className="measure-top">
        <span className="measure-title">측정 단위</span>
        <div className="segmented" role="group" aria-label="측정 단위 전환">
          {UNITS.map((u) => (
            <button
              key={u.key}
              type="button"
              className={unit === u.key ? 'is-active' : ''}
              onClick={() => onUnit(u.key)}
              aria-pressed={unit === u.key}
              data-testid={`unit-${u.key}`}
            >
              {u.label}
            </button>
          ))}
        </div>
        <span className="measure-unit-note">
          도면 단위 {unitInfo.label}
          {unitInfo.assumed ? '(가정)' : ''}
        </span>
        <button type="button" className="measure-clear" onClick={onClear} disabled={measurements.length === 0 && !pending} data-testid="measure-clear">
          <IconTrash width={14} height={14} />
          초기화
        </button>
      </div>

      {rows.length > 0 && (
        <ul className="measure-list" data-testid="measure-list">
          {rows.map((mm, i) => {
            const others = UNITS.filter((u) => u.key !== unit)
              .map((u) => formatDistance(mm, u.key))
              .join(' · ')
            return (
              <li key={i}>
                <span className="measure-idx">{i + 1}</span>
                <span className="measure-primary" data-testid="measure-value">
                  {formatDistance(mm, unit)}
                </span>
                <span className="measure-others">= {others}</span>
              </li>
            )
          })}
        </ul>
      )}

      <div className="measure-hint">{pending ? '첫 점을 찍었어요 · 두 번째 점을 탭하세요' : '거리를 잴 두 점을 탭하세요 · 점 가까이 탭하면 끝점·중점·중심에 스냅돼요'}</div>
      {snapProgress !== null && (
        <div className="measure-hint measure-hint-snap" role="status" data-testid="snap-progress">
          스냅 포인트를 준비하는 중… {Math.round(Math.max(0, Math.min(1, snapProgress)) * 100)}%
        </div>
      )}
      {!measureMode && <div className="measure-hint measure-hint-warn">측정 모드가 꺼져 있어요 · 아래 ‘측정’ 버튼을 눌러 계속하세요</div>}
    </section>
  )
}
