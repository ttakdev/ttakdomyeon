import { createRoot } from 'react-dom/client'
import { App } from './App'
import { registerServiceWorker } from './lib/pwa'
import './styles.css'

// 저장된 테마(검정/흰색 배경)를 첫 페인트 전에 반영
try {
  const saved = localStorage.getItem('ttakdomyeon.theme')
  if (saved === 'light' || saved === 'dark') document.documentElement.dataset.theme = saved
} catch {
  /* 저장소 접근 불가 시 기본 다크 */
}

createRoot(document.getElementById('root')!).render(<App />)
registerServiceWorker()
