import { APP_NAME } from '../config'
import { IconFolderOpen, IconInfo, IconRuler, IconSettings, LogoMark } from './Icons'

interface HeaderProps {
  onOpenFile: () => void
  onSample: () => void
  onInfo: () => void
  onSettings: () => void
  busy?: boolean
}

export function Header({ onOpenFile, onSample, onInfo, onSettings, busy }: HeaderProps) {
  return (
    <header className="app-header" data-testid="app-header">
      <div className="brand">
        <LogoMark className="brand-mark" />
        <span className="brand-name">{APP_NAME}</span>
        <span className="badge-free" title="도면은 기기 안에서만 열리고, 광고가 없어요">
          <span className="badge-dot" aria-hidden />
          광고 없음 · 오프라인
        </span>
      </div>
      <div className="header-actions">
        <button type="button" className="hbtn hbtn-primary" onClick={onOpenFile} disabled={busy} data-testid="header-open">
          <IconFolderOpen width={15} height={15} />
          <span>파일 열기</span>
        </button>
        <button type="button" className="hbtn" onClick={onSample} disabled={busy} data-testid="header-sample">
          <IconRuler width={15} height={15} />
          <span>샘플 도면</span>
        </button>
        <button type="button" className="hbtn hbtn-icon" onClick={onSettings} aria-label="설정" data-testid="header-settings">
          <IconSettings width={20} height={20} />
        </button>
        <button type="button" className="hbtn hbtn-icon" onClick={onInfo} aria-label="정보" data-testid="header-info">
          <IconInfo width={20} height={20} />
        </button>
      </div>
    </header>
  )
}
