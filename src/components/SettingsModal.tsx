import { Modal } from './Modal'

interface SettingsModalProps {
  open: boolean
  onClose: () => void
  ortho: boolean
  onToggleOrtho: (on: boolean) => void
}

/** 딱도면 v2.7 설정 창 — 직교(ORTHO) 스냅 등 측정 설정 */
export function SettingsModal({ open, onClose, ortho, onToggleOrtho }: SettingsModalProps) {
  if (!open) return null
  return (
    <Modal title="설정" onClose={onClose} testId="settings-modal">
      <div className="info-body settings-body">
        <div className="info-section-title">측정</div>
        <div className="info-vault" data-testid="settings-measure">
          <div className="vault-setting-row">
            <div>
              <b>직교(ORTHO) 스냅</b>
              <span>두 번째 점을 수평·수직(0° / 90° / 180° / 270° ±5°)으로 자동 고정 · 축 위의 객체 스냅(교차 좌표 포함)을 우선 포착</span>
            </div>
            <label className="vault-switch">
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
          <p className="vault-warn" data-testid="settings-snap-note">
            객체 스냅(OSNAP): 끝점 □ · 교차점 ⊗ · 중간점/중심 ○ · 수직 ⊥ · 최근접 ◇ — 포인터 32px 안에서 자동 포착, 블록(INSERT) 내부 기하 포함 · OFF 레이어·숨김(60=1) 객체는 제외.
          </p>
        </div>
      </div>
    </Modal>
  )
}
