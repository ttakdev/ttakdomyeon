// 딱도면 v2.13 — UI 포인트 색상 팔레트 4종 (기본 슬레이트)
// 기존 밝은 하늘색(시안)은 검은 CAD 배경 위에서 눈이 아프다는 현장 의견에 따라
// CSS 변수(--accent 등) 기반의 4가지 팔레트를 제공하고 localStorage 에 저장한다.

export type UiPalette = 'slate' | 'amber' | 'orange' | 'blue'

export const PALETTE_STORAGE_KEY = 'ttakdomyeon.palette'

export interface PaletteDef {
  id: UiPalette
  label: string
  /** 포인트 색 (--accent) */
  accent: string
  /** 배너 배경 (--banner-bg) */
  banner: string
  /** 보조 색 (--accent-sub) */
  sub: string
}

export const UI_PALETTES: PaletteDef[] = [
  { id: 'slate', label: '슬레이트', accent: '#D6DEE8', banner: '#222936', sub: '#F1F5F9' },
  { id: 'amber', label: '엠버 골드', accent: '#E5A93B', banner: '#2B2214', sub: '#FDE68A' },
  { id: 'orange', label: '안전 주황', accent: '#E07A38', banner: '#2B1B12', sub: '#FED7AA' },
  { id: 'blue', label: '차분한 블루', accent: '#5589B8', banner: '#172536', sub: '#DBEAFE' },
]

export const DEFAULT_PALETTE: UiPalette = 'slate'

export function parsePalette(value: string | null | undefined): UiPalette {
  if (value === 'slate' || value === 'amber' || value === 'orange' || value === 'blue') return value
  return DEFAULT_PALETTE
}

export function paletteDef(id: UiPalette): PaletteDef {
  return UI_PALETTES.find((p) => p.id === id) ?? UI_PALETTES[0]
}
