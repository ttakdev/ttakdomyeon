import { useState } from 'react'
import { Modal } from './Modal'
import type { SnapStatusInfo } from '../types'
import { describeTruncationReasons } from '../lib/snapStatus'
import { SNAP_RADIUS_PX } from '../lib/snap'
import { UI_PALETTES, paletteDef, type UiPalette } from '../lib/theme'
import { APP_VERSION, FIELD_TIP_HANDLE, FIELD_TIP_NAME, FIELD_TIP_URL, PRIVACY_URL } from '../config'
import { IconChevronRight, IconExternal, IconLock } from './Icons'
import { PromoInfoCard } from './Promo'

interface SettingsModalProps {
  open: boolean
  onClose: () => void
  /** v2.13: UI 포인트 색상 팔레트 4종 (기본 슬레이트) */
  palette: UiPalette
  onChangePalette: (p: UiPalette) => void
  ortho: boolean
  onToggleOrtho: (on: boolean) => void
  /** v2.9: 스냅 인덱스 빌드 상태 (버전 + 상태 1줄 표시) — 웹 설정 창 전용 */
  snapStatus?: SnapStatusInfo
  snapStatusLine?: string
  /** v1.0.2 UI: 설정 창의 딱공수 소개 카드 「딱공수 소개 보기」 → 딱공수 소개 팝업 열기 */
  onTtakOpen: () => void
  /** v1.0.1: Android 앱 전용 슬림 설정 (색상 접기·진단 박스 제거·버전 정보 1줄) */
  native?: boolean
}

/**
 * v1.0.2 UI (요청 1659 정정): 정보(i) 화면에 있던 3개 섹션만 설정 창에도 같이 넣는다.
 * 함께 쓰면 좋은 앱(딱공수 소개 카드) · 현장꿀팁연구소 유튜브 링크 · 개인정보처리방침 버튼 —
 * 정보 화면과 똑같은 컴포넌트(PromoInfoCard)와 마크업·링크를 그대로 재사용한다.
 * 버전·라이선스·작동 방식·오픈소스 라이선스 고지는 넣지 않는다(정보(i) 화면에만 유지).
 */
function SettingsInfoSections({ onTtakOpen }: { onTtakOpen: () => void }) {
  return (
    <div className="settings-info-sections" data-testid="settings-info-sections">
      <div className="info-section-title">함께 쓰면 좋은 앱</div>
      <PromoInfoCard onOpen={onTtakOpen} />
      <a
        className="btn btn-ghost btn-block info-fieldtip-link"
        href={FIELD_TIP_URL}
        target="_blank"
        rel="noreferrer noopener"
        data-testid="info-fieldtip-link"
      >
        <IconExternal width={15} height={15} />
        {FIELD_TIP_NAME} 유튜브 · {FIELD_TIP_HANDLE}
      </a>
      <a
        className="btn btn-ghost btn-block info-fieldtip-link"
        href={PRIVACY_URL}
        target="_blank"
        rel="noreferrer noopener"
        data-testid="info-privacy-link"
      >
        <IconLock width={15} height={15} />
        개인정보처리방침
      </a>
    </div>
  )
}

/** Native 전용 슬림 설정 — 색상은 접어 두고 탭하면 4개 팔레트 펼침, 스냅 진단 없음 */
function NativeSettingsBody({
  palette,
  onChangePalette,
  ortho,
  onToggleOrtho,
  onTtakOpen,
}: Pick<SettingsModalProps, 'palette' | 'onChangePalette' | 'ortho' | 'onToggleOrtho' | 'onTtakOpen'>) {
  const [paletteOpen, setPaletteOpen] = useState(false)
  const current = paletteDef(palette)
  return (
    <div className="info-body settings-body is-native" data-testid="settings-native">
      <div className="ns-card" data-testid="settings-palette">
        <button
          type="button"
          className="ns-row ns-row-btn"
          onClick={() => setPaletteOpen((o) => !o)}
          aria-expanded={paletteOpen}
          aria-label="UI 포인트 색상 선택"
          data-testid="palette-row"
        >
          <span className="ns-row-label">UI 포인트 색상</span>
          <span className="ns-value">
            <span className="ns-chip" style={{ background: current.accent }} aria-hidden />
            <span className="ns-value-text" data-testid="palette-current">
              {current.label}
            </span>
            <IconChevronRight width={16} height={16} className={`ns-chevron${paletteOpen ? ' is-open' : ''}`} />
          </span>
        </button>
        {paletteOpen && (
          <div className="palette-grid is-native" role="radiogroup" aria-label="UI 포인트 색상" data-testid="palette-group">
            {UI_PALETTES.map((p) => (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={palette === p.id}
                className={`palette-option is-native${palette === p.id ? ' is-active' : ''}`}
                data-testid={`palette-${p.id}`}
                onClick={() => onChangePalette(p.id)}
                title={`${p.label} — 포인트 ${p.accent}`}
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
        )}
      </div>

      <div className="ns-card" data-testid="settings-measure">
        <div className="ns-row">
          <div className="ns-row-text">
            <b>직교(ORTHO) 스냅</b>
            <span>두 번째 점을 수평·수직(90°)으로 고정</span>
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
      </div>

      <SettingsInfoSections onTtakOpen={onTtakOpen} />

      <div className="ns-version" data-testid="settings-version">
        <span>버전 정보</span>
        <b>v{APP_VERSION}</b>
      </div>
    </div>
  )
}

/** 딱도면 v2.15 설정 창 — UI 포인트 색상 4종 · 직교(ORTHO) + 스냅 인덱스 진단 상태 (v2.14: 얇은 선 토글 제거 · v2.15: 스냅 자력 약/보통/강 선택 UI 제거 → 6px 고정) */
export function SettingsModal({
  open,
  onClose,
  palette,
  onChangePalette,
  ortho,
  onToggleOrtho,
  snapStatus,
  snapStatusLine,
  onTtakOpen,
  native,
}: SettingsModalProps) {
  if (!open) return null
  if (native) {
    return (
      <Modal title="설정" onClose={onClose} testId="settings-modal">
        <NativeSettingsBody
          palette={palette}
          onChangePalette={onChangePalette}
          ortho={ortho}
          onToggleOrtho={onToggleOrtho}
          onTtakOpen={onTtakOpen}
        />
      </Modal>
    )
  }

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
          <p className="vault-warn" data-testid="settings-snap-note">
            객체 스냅(OSNAP): 끝점 □ · 교차점 ⊗ · 중간점/중심 ○ · 수직 ⊥ · 최근접 ◇ — 포인터 {SNAP_RADIUS_PX}px 안에서 자동 포착, 보조 스냅(수직·최근접)은 그 60%. 블록(INSERT) 내부 기하(중첩·MINSERT·OCS 미러 포함) 포함 · OFF 레이어·숨김(60=1) 객체는 제외.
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
        <SettingsInfoSections onTtakOpen={onTtakOpen} />
      </div>
    </Modal>
  )
}
