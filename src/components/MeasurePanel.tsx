import type { LiveState, Measurement, MeasurePoint, SnapStatusInfo, Unit } from '../types'
import { drawingUnitToMm, formatAngle, formatDelta, formatDistance, measureMetrics } from '../lib/dwg'
import { IconTrash } from './Icons'

interface MeasurePanelProps {
  unit: Unit
  onUnit: (unit: Unit) => void
  insunits: number | null
  measurements: Measurement[]
  /** 첫 번째 점 (아직 두 번째 점을 찍지 않은 상태) */
  pending: MeasurePoint | null
  /** v2.7 실시간 측정 후보 (OSNAP·ORTHO 적용 결과) */
  live: LiveState | null
  /** 완료(✓)를 눌러 실시간 값을 닫은 상태 */
  readoutClosed: boolean
  measureMode: boolean
  /** 스냅 포인트 인덱스를 처음 만들고 있는 동안 진행률(0~1), 아니면 null */
  snapProgress?: number | null
  /** v2.9: 스냅 인덱스 빌드 상태 (idle/building/ready/truncated/error) */
  snapStatus?: SnapStatusInfo
  /** v2.9: `v2.9 · 스냅 준비됨 · 점 … · 선 … · 원 …` 1줄 상태 */
  snapStatusLine?: string
  onClear: () => void
  onCancel: () => void
  onDone: () => void
}

const UNITS: { key: Unit; label: string }[] = [
  { key: 'mm', label: 'mm' },
  { key: 'm', label: 'm' },
  { key: 'in', label: 'in' },
]

export function MeasurePanel({ unit, onUnit, insunits, measurements, pending, live, readoutClosed, measureMode, snapProgress = null, snapStatus, snapStatusLine, onClear, onCancel, onDone }: MeasurePanelProps) {
  const unitInfo = drawingUnitToMm(insunits)
  const rows = measurements.map((m) => {
    const dUnits = Math.hypot(m.b.x - m.a.x, m.b.y - m.a.y)
    return dUnits * unitInfo.factor
  })

  // 하단 실시간 값: 진행 중(pending + live) 값 → 방금 완료한 측정값(✓ 누르기 전까지)
  const livePair = pending && live ? { a: pending, b: live.b, orthoLocked: live.orthoLocked } : null
  const last = measurements.length > 0 ? measurements[measurements.length - 1] : null
  const shown = livePair ?? (!readoutClosed && last ? { a: last.a, b: last.b, orthoLocked: false } : null)
  const met = shown ? measureMetrics(shown.a, shown.b) : null
  const lengthText = met ? formatDistance(met.length * unitInfo.factor, unit) : '—'
  const angleText = met ? formatAngle(met.angle) : '—'
  const dxText = met ? formatDelta(met.dx, unitInfo.factor, unit) : '—'
  const dyText = met ? formatDelta(met.dy, unitInfo.factor, unit) : '—'

  return (
    <section className="measure-panel" aria-label="거리 측정" data-testid="measure-panel">
      <div className="measure-readout" data-testid="measure-readout" data-live={livePair ? '1' : '0'} data-ortho={shown?.orthoLocked ? '1' : '0'}>
        <div className="measure-readout-grid">
          <div className="measure-readout-row">
            <span className="measure-readout-label">길이</span>
            <b className="measure-readout-value" data-testid="measure-live-length">
              {lengthText}
            </b>
          </div>
          <div className="measure-readout-row">
            <span className="measure-readout-label">각도</span>
            <b className="measure-readout-value" data-testid="measure-live-angle">
              {angleText}
            </b>
          </div>
          <div className="measure-readout-row">
            <span className="measure-readout-label">X 증가</span>
            <b className="measure-readout-value" data-testid="measure-live-dx">
              {dxText}
            </b>
          </div>
          <div className="measure-readout-row">
            <span className="measure-readout-label">Y 증가</span>
            <b className="measure-readout-value" data-testid="measure-live-dy">
              {dyText}
            </b>
          </div>
        </div>
        <div className="measure-readout-actions">
          <button type="button" className="measure-act measure-act-cancel" onClick={onCancel} aria-label="측정 취소" title="취소 (진행 점 취소 · 방금 측정 삭제)" data-testid="measure-cancel">
            ×
          </button>
          <button type="button" className="measure-act measure-act-done" onClick={onDone} aria-label="측정 완료" title="완료 (측정 유지)" data-testid="measure-done">
            ✓
          </button>
        </div>
      </div>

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

      <div className="measure-hint">{pending ? '첫 점을 찍었어요 · 다음 점을 길게 눌러 미세 조정한 뒤 손을 떼세요' : '거리를 잴 두 점을 길게 눌러 정밀 포착하세요 · 점 가까이에서 끝점(□)·교차점(⊗)·중간점/중심(○)·수직(⊥)·최근접(◇)에 스냅돼요'}</div>
      {snapProgress !== null && (
        <div className="measure-hint measure-hint-snap" role="status" data-testid="snap-progress">
          스냅 포인트를 준비하는 중… {Math.round(Math.max(0, Math.min(1, snapProgress)) * 100)}%
        </div>
      )}
      {/* v2.9: 버전 + 스냅 인덱스 상태 1줄 — 캐시/빌드 실패/0점/상한 초과/좌표 어긋남을 화면만으로 판단 */}
      {snapStatusLine && (
        <div
          className={`measure-snap-status is-${snapStatus?.status ?? 'idle'}`}
          role="status"
          data-testid="snap-status-line"
          data-status={snapStatus?.status ?? 'idle'}
          title={snapStatus?.errorDetail ?? undefined}
        >
          {snapStatusLine}
        </div>
      )}
      {!measureMode && <div className="measure-hint measure-hint-warn">측정 모드가 꺼져 있어요 · 아래 ‘측정’ 버튼을 눌러 계속하세요</div>}
    </section>
  )
}
