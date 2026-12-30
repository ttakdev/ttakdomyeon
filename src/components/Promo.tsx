import { assetUrl, TTAKGONGSU_NAME, TTAKGONGSU_PACKAGE, TTAKGONGSU_SHORT } from '../config'
import { IconChevronRight, IconClose, IconExternal } from './Icons'
import { Modal } from './Modal'

const PROMO_ICON = assetUrl('promo/ttakgongsu-icon.png')
const PROMO_BANNER = assetUrl('promo/ttakgongsu-banner.png')

interface PromoClickProps {
  /** 딱공수 소개 팝업 열기 */
  onOpen: () => void
}

/** ① 초기 화면 하단 미니 배너 (도면 열기 전 빈 상태) */
export function PromoMiniBanner({ onOpen }: PromoClickProps) {
  return (
    <div className="promo-mini" data-testid="promo-empty-banner">
      <button type="button" className="promo-mini-main" onClick={onOpen} aria-label="딱공수 앱 소개 보기">
        <img className="promo-icon" src={PROMO_ICON} alt="" width={42} height={42} />
        <span className="promo-mini-text">
          <span className="promo-mini-title">{TTAKGONGSU_SHORT}</span>
          <span className="promo-mini-sub">쓰던 어플 공수 옮기기 · 1초 컷 공수 등록 · 예상 실수령액</span>
        </span>
        <span className="promo-mini-cta">
          보기
          <IconChevronRight width={14} height={14} />
        </span>
      </button>
    </div>
  )
}

interface PromoSlimBarProps extends PromoClickProps {
  onDismiss: () => void
  /** v1.0.1: Android 앱 뷰어 — 높이 48~52px 가독성 개선 바 */
  native?: boolean
}

/** ② 도면 열람 화면 하단 초슬림 1줄 바 (캔버스를 가리지 않게 레이아웃 흐름 안에 둔다) */
export function PromoSlimBar({ onOpen, onDismiss, native }: PromoSlimBarProps) {
  if (native) {
    return (
      <div className="promo-slim is-native" data-testid="promo-slim-bar">
        <button type="button" className="promo-slim-main" onClick={onOpen} aria-label="딱공수 앱 소개 보기">
          <img className="promo-icon-sm" src={PROMO_ICON} alt="" width={30} height={30} />
          <span className="promo-slim-text">
            <b>딱공수</b>
            <small>0.125 공수·실수령 계산기</small>
          </span>
          <span className="promo-slim-go">
            보기
            <IconChevronRight width={14} height={14} />
          </span>
        </button>
        <button type="button" className="promo-slim-close" onClick={onDismiss} aria-label="딱공수 배너 닫기" data-testid="promo-slim-close">
          <IconClose width={16} height={16} />
        </button>
      </div>
    )
  }
  return (
    <div className="promo-slim" data-testid="promo-slim-bar">
      <button type="button" className="promo-slim-main" onClick={onOpen} aria-label="딱공수 앱 소개 보기">
        <img className="promo-icon-sm" src={PROMO_ICON} alt="" width={18} height={18} />
        <span className="promo-slim-text">딱공수 · 공수·실수령 계산기</span>
        <span className="promo-slim-go">
          보기
          <IconChevronRight width={12} height={12} />
        </span>
      </button>
      <button type="button" className="promo-slim-close" onClick={onDismiss} aria-label="딱공수 배너 닫기" data-testid="promo-slim-close">
        <IconClose width={13} height={13} />
      </button>
    </div>
  )
}

interface PromoInfoCardProps {
  onOpen: () => void
}

/** ③ 정보 모달 안 딱공수 소개 카드 */
export function PromoInfoCard({ onOpen }: PromoInfoCardProps) {
  return (
    <div className="promo-card" data-testid="promo-info-card">
      <div className="promo-card-head">
        <img className="promo-icon" src={PROMO_ICON} alt="" width={46} height={46} />
        <div>
          <div className="promo-card-title">{TTAKGONGSU_NAME}</div>
          <div className="promo-card-sub">{TTAKGONGSU_PACKAGE}</div>
        </div>
      </div>
      <p className="promo-card-desc">
        쓰던 어플 공수 그대로 옮기기, 1초 컷 공수 등록, 예상 실수령액 미리 계산, 0.125 공수까지 오차 없이.
      </p>
      <div className="promo-chips">
        <span>공수 옮기기</span>
        <span>1초 컷 등록</span>
        <span>예상 실수령액</span>
        <span>0.125 공수</span>
      </div>
      <button type="button" className="btn btn-accent btn-block" onClick={onOpen}>
        딱공수 소개 보기
      </button>
      <div className="promo-card-note">Google Play 출시 준비 중</div>
    </div>
  )
}

interface TtakGongsuModalProps {
  open: boolean
  onClose: () => void
  onStoreClick: () => void
}

/** 딱공수 소개 팝업 (배너·슬림바·정보 카드에서 연결) */
export function TtakGongsuModal({ open, onClose, onStoreClick }: TtakGongsuModalProps) {
  if (!open) return null
  return (
    <Modal title="딱공수" onClose={onClose} testId="ttakgongsu-modal">
      <div className="ttak-modal">
        <img className="ttak-banner" src={PROMO_BANNER} alt="딱공수 — 공수·일당·실수령액, 달력에 딱." />
        <div className="ttak-modal-title">{TTAKGONGSU_NAME}</div>
        <p className="ttak-modal-tag">현장 공수·일당·실수령액을 달력에 딱.</p>
        <ul className="ttak-features">
          <li>쓰던 어플 공수 그대로 옮기기 — 캡처 한 장이면 기존 달력 기록이 한 번에 쏙</li>
          <li>1초 컷 공수 등록 — 앱 안 켜고 퇴근 알림에서 탭 한 번으로 끝</li>
          <li>예상 실수령액 미리 계산 — 내 실제 공제율을 반영해 다음 달 통장 금액 예측</li>
          <li>0.125 공수까지 오차 없이 — 조퇴·잔업 반의반 공수까지 정확하게 기록</li>
        </ul>
        <button type="button" className="btn btn-accent btn-block" onClick={onStoreClick} data-testid="ttak-store-btn">
          <IconExternal width={16} height={16} />
          Google Play에서 보기
        </button>
        <div className="promo-card-note">Google Play 출시 준비 중</div>
        <div className="ttak-modal-foot">딱도면과 같은 개발자가 만들었어요 · ttakdev</div>
      </div>
    </Modal>
  )
}

interface TtakStoreNoticeProps {
  open: boolean
  onClose: () => void
}

/** 스토어 URL이 아직 없을 때 가짜 링크 대신 정직하게 안내하는 작은 모달 */
export function TtakStoreNotice({ open, onClose }: TtakStoreNoticeProps) {
  if (!open) return null
  return (
    <Modal title="딱공수 스토어 안내" onClose={onClose} testId="ttak-store-notice" size="small" layer={120}>
      <div className="store-notice">
        <img className="promo-icon" src={PROMO_ICON} alt="" width={56} height={56} />
        <p className="store-notice-main">딱공수 — Google Play 출시 준비 중</p>
        <p className="store-notice-sub">출시 후 바로 열 수 있는 스토어 링크가 연결됩니다.</p>
        <button type="button" className="btn btn-accent btn-block" onClick={onClose} autoFocus>
          확인
        </button>
      </div>
    </Modal>
  )
}
