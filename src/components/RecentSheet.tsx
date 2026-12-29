import type { SavedDrawingMeta, VaultStats } from '../lib/storage'
import { Sheet } from './Sheet'
import { VaultPanel } from './Vault'

interface RecentSheetProps {
  items: SavedDrawingMeta[]
  stats: VaultStats
  onOpen: (m: SavedDrawingMeta) => void
  onToggleFavorite: (m: SavedDrawingMeta) => void
  onDelete: (m: SavedDrawingMeta) => void
  onClearAll: () => void
  onClose: () => void
}

/** 도면 화면 위에서 여는 보관함 시트 — 다른 저장 도면으로 바로 전환 */
export function RecentSheet({ items, stats, onOpen, onToggleFavorite, onDelete, onClearAll, onClose }: RecentSheetProps) {
  return (
    <Sheet title="보관함" onClose={onClose} testId="vault-sheet">
      <VaultPanel
        variant="sheet"
        items={items}
        stats={stats}
        onOpen={onOpen}
        onToggleFavorite={onToggleFavorite}
        onDelete={onDelete}
        onClearAll={onClearAll}
      />
    </Sheet>
  )
}
