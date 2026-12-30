import { createRoot } from 'react-dom/client'
import { App } from './App'
import { registerServiceWorker } from './lib/pwa'
import { PALETTE_STORAGE_KEY, parsePalette } from './lib/theme'
import './styles.css'

// 저장된 테마(검정/흰색 배경)를 첫 페인트 전에 반영
try {
  const saved = localStorage.getItem('ttakdomyeon.theme')
  if (saved === 'light' || saved === 'dark') document.documentElement.dataset.theme = saved
} catch {
  /* 저장소 접근 불가 시 기본 다크 */
}

// v2.13: 저장된 UI 포인트 색상 팔레트(기본 슬레이트)를 첫 페인트 전에 반영
try {
  document.documentElement.dataset.palette = parsePalette(localStorage.getItem(PALETTE_STORAGE_KEY))
} catch {
  document.documentElement.dataset.palette = 'slate'
}

createRoot(document.getElementById('root')!).render(<App />)
registerServiceWorker()
