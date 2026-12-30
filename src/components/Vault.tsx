import type { SavedDrawingMeta, VaultStats } from '../lib/storage'
import { formatBytes } from '../lib/storage'
import { IconArchive, IconClose, IconStar } from './Icons'

export interface VaultHandlers {
  onOpen: (m: SavedDrawingMeta) => void
  onToggleFavorite: (m: SavedDrawingMeta) => void
  onDelete: (m: SavedDrawingMeta) => void
  onClearAll: () => void
}

interface VaultPanelProps extends VaultHandlers {
  items: SavedDrawingMeta[]
  stats: VaultStats
  /** section = 빈 화면 안 섹션 / sheet = 보관함 시트 안 */
  variant: 'section' | 'sheet'
}

/** 마지막으로 연 시각을 짧게 표기 */
export function formatWhen(ts: number, now = Date.now()): string {
  const diff = Math.max(0, now - ts)
  const min = Math.floor(diff / 60000)
  if (min < 1) return '방금 전'
  if (min < 60) return `${min}분 전`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr}시간 전`
  const d = new Date(ts)
  const n = new Date(now)
  if (d.getFullYear() === n.getFullYear()) return `${d.getMonth() + 1}월 ${d.getDate()}일`
  return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`
}

function VaultRow({
  m,
  now,
  onOpen,
  onToggleFavorite,
  onDelete,
}: {
  m: SavedDrawingMeta
  now: number
  onOpen: (m: SavedDrawingMeta) => void
  onToggleFavorite: (m: SavedDrawingMeta) => void
  onDelete: (m: SavedDrawingMeta) => void
}) {
  const hiddenCount = m.viewState?.hiddenLayers?.length ?? 0
  const hasCamera = !!m.viewState?.camera
  const when = formatWhen(m.lastOpenedAt, now)
  const fullDate = new Date(m.lastOpenedAt).toLocaleString('ko-KR')
  return (
    <li className="vault-row" data-testid="vault-row" data-file={m.fileName} data-id={m.id} data-favorite={m.favorite ? '1' : '0'}>
      <button type="button" className="vault-main" onClick={() => onOpen(m)} aria-label={`${m.fileName} 열기`} data-testid="vault-open">
        <span className="vault-name">{m.fileName}</span>
        <span className="vault-meta">
          <span className={`vault-badge kind-${m.kind}`}>{m.kind.toUpperCase()}</span>
          <span>{formatBytes(m.size)}</span>
          <span className="vault-dot" aria-hidden>
            ·
          </span>
          <span title={fullDate}>{when}</span>
          {(hiddenCount > 0 || hasCamera) && (
            <>
              <span className="vault-dot" aria-hidden>
                ·
              </span>
              <span className="vault-memory">{hiddenCount > 0 ? `레이어 ${hiddenCount}개 숨김` : '시점 기억'}</span>
            </>
          )}
        </span>
      </button>
      <button
        type="button"
        className={`vault-star${m.favorite ? ' is-on' : ''}`}
        onClick={() => onToggleFavorite(m)}
        aria-pressed={m.favorite}
        aria-label={m.favorite ? `${m.fileName} 즐겨찾기 해제` : `${m.fileName} 즐겨찾기 추가`}
        title={m.favorite ? '즐겨찾기 해제' : '즐겨찾기'}
        data-testid="vault-star"
      >
        <IconStar width={17} height={17} filled={m.favorite} />
      </button>
      <button
        type="button"
        className="vault-del"
        onClick={() => onDelete(m)}
        aria-label={`${m.fileName} 보관함에서 삭제`}
        title="삭제"
        data-testid="vault-delete"
      >
        <IconClose width={15} height={15} />
      </button>
    </li>
  )
}

export function VaultPanel({ items, stats, variant, onOpen, onToggleFavorite, onDelete, onClearAll }: VaultPanelProps) {
  const favorites = items.filter((m) => m.favorite)
  const recents = items.filter((m) => !m.favorite)
  const now = Date.now()
  const statsLabel = `${stats.count}개 · ${formatBytes(stats.totalBytes)}`
  const statsTitle = `최대 ${stats.maxCount}개 · 총 ${formatBytes(stats.maxTotalBytes)} (파일당 최대 ${formatBytes(stats.maxFileBytes)})`
  const clearBtn =
    stats.count > 0 ? (
      <button type="button" className="vault-clear" onClick={onClearAll} data-testid="vault-clear-all">
        전체 비우기
      </button>
    ) : null

  return (
    <div className={`vault${variant === 'sheet' ? ' is-sheet' : ''}`} data-testid="vault-section">
      {variant === 'section' ? (
        <div className="vault-head">
          <div className="vault-title">
            <IconArchive width={16} height={16} />
            <h2>보관함</h2>
            <span className="vault-pill">이 기기 전용</span>
          </div>
          <div className="vault-head-actions">
            <span className="vault-stats" data-testid="vault-stats" title={statsTitle}>
              {statsLabel}
            </span>
            {clearBtn}
          </div>
        </div>
      ) : (
        <div className="vault-sheet-bar">
          <span className="vault-stats" data-testid="vault-stats" title={statsTitle}>
            {statsLabel}
          </span>
          {clearBtn}
        </div>
      )}
      <p className="vault-note">이 기기 브라우저에만 저장돼요 · 서버 전송 0 · 브라우저 데이터 삭제 시 함께 지워짐</p>

      {items.length === 0 ? (
        <p className="vault-empty" data-testid="vault-empty">
          도면을 열면 여기 자동 저장돼요. 다음엔 파일 찾기 없이 바로 열 수 있어요.
        </p>
      ) : (
        <>
          {favorites.length > 0 && (
            <div className="vault-group" data-testid="vault-group-favorites">
              <div className="vault-group-label">즐겨찾기</div>
              <ul className="vault-list">
                {favorites.map((m) => (
                  <VaultRow key={m.id} m={m} now={now} onOpen={onOpen} onToggleFavorite={onToggleFavorite} onDelete={onDelete} />
                ))}
              </ul>
            </div>
          )}
          {recents.length > 0 && (
            <div className="vault-group" data-testid="vault-group-recent">
              <div className="vault-group-label">최근 연 파일</div>
              <ul className="vault-list">
                {recents.map((m) => (
                  <VaultRow key={m.id} m={m} now={now} onOpen={onOpen} onToggleFavorite={onToggleFavorite} onDelete={onDelete} />
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  )
}
