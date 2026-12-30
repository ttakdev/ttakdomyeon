import { Modal } from './Modal'
import type { SnapStatusInfo } from '../types'
import { describeTruncationReasons } from '../lib/snapStatus'
import type { SnapStrength } from '../lib/snap'
import { UI_PALETTES, type UiPalette } from '../lib/theme'

interface SettingsModalProps {
  open: boolean
  onClose: () => void
  /** v2.13: UI 포인트 색상 팔레트 4종 (기본 슬레이트) */
  palette: UiPalette
  onChangePalette: (p: UiPalette) => void
  ortho: boolean
  onToggleOrtho: (on: boolean) => void
  /** v2.12: 스냅 자력(민감도) 3단계 — 약 6 / 보통 10(기본) / 강 18 CSS px (사용자 확정 "6 10 18 좋다") */
  snapStrength: SnapStrength
  snapRadiusPx: number
  onChangeSnapStrength: (s: SnapStrength) => void
  /** v2.12: 얇은 선 — 굵은 폴리라인을 헤어라인 중심선으로 (기본 ON) */
  thinLines: boolean
  onToggleThinLines: (on: boolean) => void
  /** v2.9: 스냅 인덱스 빌드 상태 (버전 + 상태 1줄 표시) */
  snapStatus?: SnapStatusInfo
  snapStatusLine?: string
}

const STRENGTH_OPTIONS: { value: SnapStrength; label: string; px: number }[] = [
  { value: 'low', label: '약', px: 6 },
  { value: 'normal', label: '보통', px: 10 },
  { value: 'high', label: '강', px: 18 },
]

/** 딱도면 v2.13 설정 창 — UI 포인트 색상 4종 · 직교(ORTHO)·스냅 자력(약/보통/강)·얇은 선 + 스냅 인덱스 진단 상태 */
export function SettingsModal({
  open,
  onClose,
  palette,
  onChangePalette,
  ortho,
  onToggleOrtho,
  snapStrength,
  snapRadiusPx,
  onChangeSnapStrength,
  thinLines,
  onToggleThinLines,
  snapStatus,
  snapStatusLine,
}: SettingsModalProps) {
  if (!open) return null
  const st = snapStatus
  return (
    <Modal title="설정" onClose={onClose} testId="settings-modal">
      <div className="info-body settings-body">
        <div className="info-section-title">화면 색상</div>
        <div className="info-vault" data-testid="settings-palette">
          <div className="vault-setting-row vault-setting-col" data-testid="palette-row">
            <div>
              <b>UI 포인트 색상</b>
              <span>버튼·배너·측정선의 포인트 색 — 밝은 하늘색 대신 눈이 편한 4가지 팔레트. 선택은 이 기기에만 저장돼요.</span>
            </div>
            <div className="palette-grid" role="radiogroup" aria-label="UI 포인트 색상" data-testid="palette-group">
              {UI_PALETTES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={palette === p.id}
                  className={`palette-option${palette === p.id ? ' is-active' : ''}`}
                  data-testid={`palette-${p.id}`}
                  onClick={() => onChangePalette(p.id)}
                  title={`${p.label} — 포인트 ${p.accent} · 배너 ${p.banner}`}
                >
                  <span className="palette-swatch" style={{ background: p.banner, borderColor: p.accent }} aria-hidden>
                    <span className="palette-swatch-dot" style={{ background: p.accent }} />
                    <span className="palette-swatch-sub" style={{ background: p.sub }} />
                  </span>
                  <span className="palette-label">{p.label}</span>
                  {palette === p.id && (
                    <span className="palette-check" aria-hidden>
                      ✓
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="info-section-title">측정</div>
        <div className="info-vault" data-testid="settings-measure">
          <div className="vault-setting-row">
            <div>
              <b>직교(ORTHO) 스냅</b>
              <span>두 번째 점을 수평·수직(0° / 90° / 180° / 270° ±5°)으로 자동 고정 · 축 위의 객체 스냅(교차 좌표 포함)을 우선 포착</span>
            </div>
            <label className="vault-switch" data-testid="ortho-switch">
              <input
                type="checkbox"
                checked={ortho}
                onChange={(e) => onToggleOrtho(e.target.checked)}
                aria-label="직교(ORTHO) 스냅"
                data-testid="ortho-toggle"
              />
              <span className="switch" aria-hidden>
                <span className="switch-knob" />
              </span>
            </label>
          </div>
          <div className="vault-setting-row vault-setting-col" data-testid="snap-strength-row">
            <div>
              <b>스냅 자력 (민감도)</b>
              <span>포인터 주변 객체 스냅(OSNAP) 반경 — 약 6px · 보통 10px(기본) · 강 18px. 보조 스냅(수직 ⊥ · 최근접 ◇)은 이 반경의 60%만 사용해 허공은 자유점으로 찍힙니다.</span>
            </div>
            <div className="segmented settings-snap-seg" role="radiogroup" aria-label="스냅 자력(민감도)" data-testid="snap-strength-group">
              {STRENGTH_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={snapStrength === opt.value}
                  className={snapStrength === opt.value ? 'is-active' : ''}
                  data-testid={`snap-strength-${opt.value}`}
                  onClick={() => onChangeSnapStrength(opt.value)}
                >
                  {opt.label} {opt.px}px
                </button>
              ))}
            </div>
          </div>
          <div className="vault-setting-row">
            <div>
              <b>얇은 선</b>
              <span>굵은 폴리라인(LWPOLYLINE·POLYLINE 폭)을 헤어라인 중심선으로 표시 — 빨간 구조물 등 굵은 선이 서로 뭉치지 않습니다. 끄면 도면에 지정된 폭(리본)대로 보입니다.</span>
            </div>
            <label className="vault-switch" data-testid="thin-lines-switch">
              <input
                type="checkbox"
                checked={thinLines}
                onChange={(e) => onToggleThinLines(e.target.checked)}
                aria-label="얇은 선"
                data-testid="thin-lines-toggle"
              />
              <span className="switch" aria-hidden>
                <span className="switch-knob" />
              </span>
            </label>
          </div>
          <p className="vault-warn" data-testid="settings-snap-note">
            객체 스냅(OSNAP): 끝점 □ · 교차점 ⊗ · 중간점/중심 ○ · 수직 ⊥ · 최근접 ◇ — 포인터 {snapRadiusPx}px 안에서 자동 포착, 보조 스냅(수직·최근접)은 그 60%. 블록(INSERT) 내부 기하(중첩·MINSERT·OCS 미러 포함) 포함 · OFF 레이어·숨김(60=1) 객체는 제외.
          </p>
        </div>
        <div className="info-section-title">스냅 인덱스 진단</div>
        <div className="info-vault" data-testid="settings-snap-info">
          {snapStatusLine && (
            <p className={`settings-snap-status is-${st?.status ?? 'idle'}`} data-testid="settings-snap-status" data-status={st?.status ?? 'idle'}>
              {snapStatusLine}
            </p>
          )}
          {st?.status === 'error' && st.errorDetail && (
            <p className="vault-warn settings-snap-detail" data-testid="settings-snap-error-detail">
              {st.errorDetail}
            </p>
          )}
          {st?.status === 'truncated' && st.stats && (
            <p className="vault-warn settings-snap-detail" data-testid="settings-snap-truncation">
              생략 사유: {describeTruncationReasons(st.stats.truncationReasons)} · 블록 정의 {st.stats.blockDefs} · 펼친 인스턴스 {st.stats.blockInstances} · 블록 기하 {st.stats.blockEntities} · 최상위 기하 {st.stats.topLevelEntities}
            </p>
          )}
          {st?.status === 'ready' && st.stats && (
            <p className="vault-warn settings-snap-detail" data-testid="settings-snap-detail">
              블록 정의 {st.stats.blockDefs} · 펼친 인스턴스 {st.stats.blockInstances} · 블록 기하 {st.stats.blockEntities} · 최상위 기하 {st.stats.topLevelEntities}
              {st.stats.unmatchedInserts > 0 ? ` · 블록 미매칭 ${st.stats.unmatchedInserts}` : ''}
              {` · ${Math.round(st.stats.buildMs)} ms`}
            </p>
          )}
        </div>
      </div>
    </Modal>
  )
}
