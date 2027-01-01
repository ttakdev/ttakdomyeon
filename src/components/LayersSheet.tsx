import { useEffect, useMemo, useRef, useState } from 'react'
import type { LayerInfo } from '../types'
import { Sheet } from './Sheet'
import { IconChevronDown, IconSearch, IconStar } from './Icons'
import {
  groupLayers,
  offLayers,
  sortSearchResults,
  type LayerLearned,
} from '../lib/layerSmart'

interface LayersSheetProps {
  layers: LayerInfo[]
  onToggle: (name: string, show: boolean) => void
  onAll: (show: boolean) => void
  /** 검색 결과 등 일부 레이어만 한 번에 켜고 끈다 */
  onBulkToggle: (names: string[], show: boolean) => void
  /** v1.0.3: 별표(핀) 고정 레이어 이름 — 고정한 순서대로 상단에 선다 */
  pins: string[]
  /** v1.0.3: 클릭(측정·선택·토글)으로 학습한 레이어 사용 기록 */
  learned: LayerLearned
  /** v1.0.3: 별표(핀) 켜기/끄기 */
  onTogglePin: (name: string) => void
  /** v1.0.3: 핀·학습 기록 초기화 */
  onResetSmart: () => void
  /** v1.0.3: 초기화가 일어난 횟수 — 바뀌면 '자주 본' 스냅샷을 지워 초기화를 화면에 바로 반영한다 */
  resetTick: number
  onClose: () => void
}

function hex(color: number): string {
  return `#${(color & 0xffffff).toString(16).padStart(6, '0')}`
}

interface LayerRowProps {
  layer: LayerInfo
  pinned: boolean
  onToggle: (name: string, show: boolean) => void
  onTogglePin: (name: string) => void
}

function LayerRow({ layer: l, pinned, onToggle, onTogglePin }: LayerRowProps) {
  return (
    <div className="layer-item">
      <label className="layer-row" data-testid={`layer-row-${l.name}`}>
        <span className="swatch" style={{ background: hex(l.color) }} aria-hidden />
        <span className="layer-names">
          <span className="layer-display">{l.displayName || l.name}</span>
          {l.displayName && l.displayName !== l.name && <span className="layer-raw">{l.name}</span>}
        </span>
        <input
          type="checkbox"
          checked={l.visible}
          onChange={(e) => onToggle(l.name, e.target.checked)}
          data-testid={`layer-toggle-${l.name}`}
        />
        <span className="switch" aria-hidden>
          <span className="switch-knob" />
        </span>
      </label>
      {/* 별표(핀) 버튼은 label 밖에 둔다 — label 안의 버튼은 label 클릭 시 함께 눌려 토글이 깨진다 */}
      <button
        type="button"
        className={`layer-pin${pinned ? ' is-on' : ''}`}
        aria-label={pinned ? `${l.name} 고정 해제` : `${l.name} 고정`}
        aria-pressed={pinned}
        title={pinned ? '별표 고정 해제' : '별표로 위에 고정'}
        onClick={() => onTogglePin(l.name)}
        data-testid={`layer-pin-${l.name}`}
      >
        <IconStar width={15} height={15} filled={pinned} />
      </button>
    </div>
  )
}

export function LayersSheet({
  layers,
  onToggle,
  onAll,
  onBulkToggle,
  pins,
  learned,
  onTogglePin,
  onResetSmart,
  resetTick,
  onClose,
}: LayersSheetProps) {
  const [query, setQuery] = useState('')
  /** v1.0.3: '꺼진 것만' 칩 — 필요할 때만 켠다 (기본 꺼짐) */
  const [onlyOff, setOnlyOff] = useState(false)
  /** v1.0.3: 빈 레이어 · DEFPOINTS 접힘 섹션 펼침 여부 (기본 접힘) */
  const [showFolded, setShowFolded] = useState(false)
  /* 학습 순서는 시트를 연 순간 기준으로 고정한다 — 토글할 때마다 목록이 튀지 않게. 별표(핀)는 즉시 반영. */
  const [learnedAtOpen, setLearnedAtOpen] = useState(learned)
  const [openedAt] = useState(() => Date.now())
  /* 초기화(resetTick 증가) 때만 스냅샷을 새로 맞춘다 — 토글·탭으로 learned 가 바뀌어도 목록은 튀지 않는다 */
  const resetTickRef = useRef(resetTick)
  useEffect(() => {
    if (resetTickRef.current !== resetTick) {
      resetTickRef.current = resetTick
      setLearnedAtOpen(learned)
    }
  }, [resetTick, learned])

  const q = query.trim().toLowerCase()

  const pinSet = useMemo(() => new Set(pins), [pins])
  const groups = useMemo(
    () => groupLayers(layers, pins, learnedAtOpen, openedAt),
    [layers, pins, learnedAtOpen, openedAt]
  )
  const offList = useMemo(() => offLayers(layers, pins, learnedAtOpen, openedAt), [layers, pins, learnedAtOpen, openedAt])

  /* 검색 중에는 모든 레이어(접힘 섹션 포함)에서 찾는다 — 지금까지처럼. */
  const searchList = useMemo(() => {
    if (!q) return null
    const found = layers.filter(
      (l) => l.name.toLowerCase().includes(q) || (l.displayName || '').toLowerCase().includes(q)
    )
    const scoped = onlyOff ? found.filter((l) => !l.visible) : found
    return sortSearchResults(scoped, pins, learnedAtOpen, openedAt)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layers, q, onlyOff, pins, learnedAtOpen, openedAt])

  const visible = layers.filter((l) => l.visible).length
  const shownInResult = searchList ? searchList.filter((l) => l.visible).length : offList.length
  const resultNames = useMemo(() => (searchList ?? []).map((l) => l.name), [searchList])
  const hasSmart = pins.length > 0 || Object.keys(learned).length > 0

  const row = (l: LayerInfo) => (
    <li key={l.name}>
      <LayerRow layer={l} pinned={pinSet.has(l.name)} onToggle={onToggle} onTogglePin={onTogglePin} />
    </li>
  )

  const renderGroup = (id: string, title: string, items: LayerInfo[]) =>
    items.length > 0 ? (
      <section className="layer-group" data-group={id} data-testid={`layer-group-${id}`}>
        <h3 className="layer-group-title">
          {title}
          <span className="layer-group-count">{items.length}</span>
        </h3>
        <ul className="layer-list">{items.map(row)}</ul>
      </section>
    ) : null

  return (
    <Sheet
      title="레이어"
      onClose={onClose}
      testId="layers-sheet"
      footer={
        <div className="layer-foot-wrap">
          <div className="layer-foot">
            <button type="button" className="btn btn-ghost" onClick={() => onAll(true)} data-testid="layers-all-on">
              전체 켜기
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => onAll(false)} data-testid="layers-all-off">
              전체 끄기
            </button>
          </div>
          {hasSmart && (
            <button
              type="button"
              className="layer-reset-link"
              onClick={onResetSmart}
              data-testid="layer-smart-reset"
              title="별표 고정과 자주 본 학습 기록을 지웁니다"
            >
              고정·자주 본 초기화
            </button>
          )}
        </div>
      }
    >
      <div className="layer-summary">
        <span>
          <b>{visible}</b> / {layers.length} 레이어 표시 중
        </span>
        <span className="layer-summary-hint">켜고 끄면 도면에 바로 반영돼요</span>
      </div>
      {layers.length > 0 && (
        <div className="layer-search">
          <div className="search-box layer-search-box">
            <IconSearch width={16} height={16} />
            <input
              type="search"
              inputMode="search"
              placeholder={`레이어 이름 검색 (${layers.length}개)`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="레이어 이름 검색"
              data-testid="layer-search-input"
            />
          </div>
          <div className="layer-chips">
            <button
              type="button"
              className={`layer-chip${onlyOff ? ' is-active' : ''}`}
              aria-pressed={onlyOff}
              onClick={() => setOnlyOff((v) => !v)}
              title="꺼진 레이어만 모아 봅니다"
              data-testid="layer-filter-off"
            >
              꺼진 것만 <b>{offList.length}</b>
            </button>
          </div>
          {q && (
            <div className="layer-search-actions">
              <span className="layer-search-count" data-testid="layer-search-count">
                검색 결과 <b>{searchList?.length ?? 0}</b>개 · {shownInResult}개 표시 중
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onBulkToggle(resultNames, true)}
                disabled={(searchList?.length ?? 0) === 0}
                data-testid="layer-search-on"
              >
                결과만 켜기
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onBulkToggle(resultNames, false)}
                disabled={(searchList?.length ?? 0) === 0}
                data-testid="layer-search-off"
              >
                결과만 끄기
              </button>
            </div>
          )}
        </div>
      )}
      {layers.length === 0 ? (
        <div className="sheet-empty">이 도면에는 레이어가 없어요.</div>
      ) : q ? (
        (searchList?.length ?? 0) === 0 ? (
          <div className="sheet-empty" data-testid="layer-search-empty">
            ‘{query.trim()}’와 맞는 레이어가 없어요. 다른 이름으로 찾아보세요.
          </div>
        ) : (
          <ul className="layer-list" data-testid="layer-list-search">
            {searchList!.map(row)}
          </ul>
        )
      ) : onlyOff ? (
        offList.length === 0 ? (
          <div className="sheet-empty" data-testid="layer-off-empty">
            꺼진 레이어가 없어요.
          </div>
        ) : (
          <section className="layer-group" data-group="only-off" data-testid="layer-group-only-off">
            <h3 className="layer-group-title">
              꺼진 레이어
              <span className="layer-group-count">{offList.length}</span>
            </h3>
            <ul className="layer-list">{offList.map(row)}</ul>
          </section>
        )
      ) : (
        <div className="layer-groups" data-testid="layer-groups">
          {renderGroup('pinned', '고정', groups.pinned)}
          {renderGroup('learned', '자주 본', groups.learned)}
          {renderGroup('on', '켜진 레이어', groups.on)}
          {renderGroup('off', '꺼진 레이어', groups.off)}
          {groups.folded.length > 0 && (
            <section className="layer-group layer-group-folded" data-group="folded" data-testid="layer-group-folded">
              <button
                type="button"
                className="layer-fold-toggle"
                aria-expanded={showFolded}
                onClick={() => setShowFolded((v) => !v)}
                data-testid="layer-folded-toggle"
              >
                <span className={`layer-fold-chevron${showFolded ? ' is-open' : ''}`} aria-hidden>
                  <IconChevronDown width={14} height={14} />
                </span>
                빈 레이어 · DEFPOINTS
                <span className="layer-group-count">{groups.folded.length}</span>
              </button>
              {showFolded && (
                <ul className="layer-list" data-testid="layer-list-folded">
                  {groups.folded.map(row)}
                </ul>
              )}
            </section>
          )}
        </div>
      )}
    </Sheet>
  )
}
