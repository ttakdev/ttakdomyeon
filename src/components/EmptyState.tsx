import type { ReactNode } from 'react'
import type { SavedDrawingMeta, VaultStats } from '../lib/storage'
import { IconFolderOpen, IconLock, IconRuler } from './Icons'
import { PromoMiniBanner } from './Promo'
import { VaultPanel } from './Vault'

interface EmptyStateProps {
  onOpenFile: () => void
  onSample: () => void
  onTtakOpen: () => void
  busy?: boolean
  vaultItems: SavedDrawingMeta[]
  vaultStats: VaultStats
  onOpenVault: (m: SavedDrawingMeta) => void
  onToggleFavorite: (m: SavedDrawingMeta) => void
  onDeleteVaultItem: (m: SavedDrawingMeta) => void
  onClearVault: () => void
  /** v1.0.0: Android 앱 전용 도면 폴더 섹션 (웹에서는 null) */
  folderPanel?: ReactNode
}

export function EmptyState({
  onOpenFile,
  onSample,
  onTtakOpen,
  busy,
  vaultItems,
  vaultStats,
  onOpenVault,
  onToggleFavorite,
  onDeleteVaultItem,
  onClearVault,
  folderPanel,
}: EmptyStateProps) {
  return (
    <section className="empty-state" data-testid="empty-state">
      <div className="empty-scroll">
        <div className="hero">
          <div className="hero-eyebrow">DWG · DXF 뷰어</div>
          <h1 className="hero-title">
            도면 파일,
            <br />
            폰에서 바로 열자
          </h1>
          <p className="hero-sub">
            앱 설치·로그인 없이 브라우저에서 열고, <b>도면은 기기 밖으로 나가지 않아요.</b>
          </p>

          <div className="hero-actions">
            <button type="button" className="cta cta-primary" onClick={onOpenFile} disabled={busy} data-testid="empty-open">
              <IconFolderOpen width={22} height={22} />
              <span className="cta-text">
                <b>파일 열기</b>
                <small>DWG · DXF</small>
              </span>
            </button>
            <button type="button" className="cta cta-secondary" onClick={onSample} disabled={busy} data-testid="empty-sample">
              <IconRuler width={20} height={20} />
              <span className="cta-text">
                <b>샘플 도면</b>
                <small>배관 평면 바로 보기</small>
              </span>
            </button>
          </div>

          <div className="hero-drop">PC에서는 도면 파일을 화면에 끌어다 놓아도 열려요</div>

          <ul className="feature-chips" aria-label="주요 기능">
            <li>레이어 ON/OFF</li>
            <li>2점 측정 · mm / m / in</li>
            <li>문자 검색</li>
            <li>배경 검정 / 흰색</li>
            <li>한글 EUC-KR</li>
            <li>오프라인 PWA</li>
          </ul>

          <div className="privacy-line">
            <IconLock width={15} height={15} />
            <span>도면은 외부 서버로 전송되지 않고 기기 안에서만 열립니다.</span>
          </div>

          {folderPanel}

          <VaultPanel
            variant="section"
            items={vaultItems}
            stats={vaultStats}
            onOpen={onOpenVault}
            onToggleFavorite={onToggleFavorite}
            onDelete={onDeleteVaultItem}
            onClearAll={onClearVault}
          />
        </div>
      </div>
      <PromoMiniBanner onOpen={onTtakOpen} />
    </section>
  )
}
