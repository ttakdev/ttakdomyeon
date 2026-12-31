import { useEffect, useState } from 'react'
import type { LiveState, Measurement, MeasurePoint, Unit } from '../types'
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
  onClear: () => void
  onCancel: () => void
  onDone: () => void
}

const UNITS: { key: Unit; label: string }[] = [
  { key: 'mm', label: 'mm' },
  { key: 'm', label: 'm' },
  { key: 'in', label: 'in' },
]

/**
 * 딱도면 v2.10 측정 패널 — 슬림(2줄) 다이어트.
 * 기본 표시: (1줄) 길이 · 각도 · X 증가 · Y 증가 + × / ✓, (2줄) 단위(mm/m/in) + 기록 N건 토글 + 초기화.
 * v2.9의 2줄 안내문·스냅 진단 1줄은 패널에서 제거했다(진단은 설정 창으로 이동, 진행률만 슬림 막대).
 * 이전 측정 목록은 기본 접힘 — `기록 N건 ▾` 토글로 펼친다.
 */
export function MeasurePanel({ unit, onUnit, insunits, measurements, pending, live, readoutClosed, measureMode, snapProgress = null, onClear, onCancel, onDone }: MeasurePanelProps) {
  // v2.10: 이전 측정 목록은 기본 접힘
  const [historyOpen, setHistoryOpen] = useState(false)
  useEffect(() => {
    if (measurements.length === 0) setHistoryOpen(false)
  }, [measurements.length])

  const unitInfo = drawingUnitToMm(insunits)
  const rows = measurements.map((m) => {
    // v1.0.2: 원터치로 탭한 선분·호·원은 실제 길이(호 길이·원 둘레) 사용
    const dUnits = m.pick ? m.pick.length : Math.hypot(m.b.x - m.a.x, m.b.y - m.a.y)
    return dUnits * unitInfo.factor
  })

  // 하단 실시간 값: 진행 중(pending + live) 값 → 방금 완료한 측정값(✓ 누르기 전까지)
  const livePair = pending && live ? { a: pending, b: live.b, orthoLocked: live.orthoLocked, pick: null } : null
  const last = measurements.length > 0 ? measurements[measurements.length - 1] : null
  const shown = livePair ?? (!readoutClosed && last ? { a: last.a, b: last.b, orthoLocked: false, pick: last.pick ?? null } : null)
  const met = shown ? (shown.pick ? { length: shown.pick.length, angle: shown.pick.angle, dx: shown.pick.dx, dy: shown.pick.dy } : measureMetrics(shown.a, shown.b)) : null
  const pick = shown?.pick ?? null
  const lengthText = met ? formatDistance(met.length * unitInfo.factor, unit) : '—'
  const angleText = met ? formatAngle(met.angle) : '—'
  const dxText = met ? formatDelta(met.dx, unitInfo.factor, unit) : '—'
  const dyText = met ? formatDelta(met.dy, unitInfo.factor, unit) : '—'
  const snapPct = snapProgress === null ? null : Math.round(Math.max(0, Math.min(1, snapProgress)) * 100)
  const unitNote = `도면 단위 ${unitInfo.label}${unitInfo.assumed ? '(가정)' : ''}`

  return (
    <section className="measure-panel" aria-label="거리 측정" data-testid="measure-panel">
      {snapPct !== null && (
        <div
          className="measure-snap-progress"
          role="progressbar"
          aria-label={`스냅 포인트를 준비하는 중… ${snapPct}%`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={snapPct}
          data-testid="snap-progress"
        >
          <span style={{ width: `${snapPct}%` }} />
        </div>
      )}
      <div className="measure-readout" data-testid="measure-readout" data-live={livePair ? '1' : '0'} data-ortho={shown?.orthoLocked ? '1' : '0'} data-entity={pick && pick.kind !== 'segment' ? pick.kind : undefined}>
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

      {pick && pick.kind !== 'segment' && (
        <div className="measure-entity-note" data-testid="measure-entity-note">
          {pick.kind === 'circle'
            ? `원 · R ${formatDistance((pick.radius ?? 0) * unitInfo.factor, unit)} (Ø ${formatDistance((pick.diameter ?? (pick.radius ?? 0) * 2) * unitInfo.factor, unit)})`
            : `호 · R ${formatDistance((pick.radius ?? 0) * unitInfo.factor, unit)} · 중심각 ${(pick.sweepDeg ?? 0).toFixed(1)}°`}
        </div>
      )}

      <div className="measure-top">
        <div className="segmented" role="group" aria-label={`측정 단위 전환 · ${unitNote}`} title={unitNote}>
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
        {rows.length > 0 && (
          <button
            type="button"
            className="measure-history-toggle"
            aria-expanded={historyOpen}
            onClick={() => setHistoryOpen((v) => !v)}
            data-testid="measure-history-toggle"
          >
            기록 {rows.length}건 <span aria-hidden>{historyOpen ? '▴' : '▾'}</span>
          </button>
        )}
        <button type="button" className="measure-clear" onClick={onClear} disabled={measurements.length === 0 && !pending} data-testid="measure-clear">
          <IconTrash width={13} height={13} />
          초기화
        </button>
      </div>

      {historyOpen && rows.length > 0 && (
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

      {!measureMode && <div className="measure-hint measure-hint-warn">측정 모드가 꺼져 있어요 · 아래 ‘측정’ 버튼을 눌러 계속하세요</div>}
    </section>
  )
}
