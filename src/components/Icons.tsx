import type { SVGProps } from 'react'

type P = SVGProps<SVGSVGElement>
const base = (p: P) => ({
  width: 20,
  height: 20,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  ...p,
})

export function LogoMark(p: P) {
  return (
    <svg width={22} height={22} viewBox="0 0 32 32" fill="none" aria-hidden {...p}>
      <rect x="1.5" y="1.5" width="29" height="29" rx="7" fill="var(--logo-bg, #0b3a52)" stroke="var(--logo-line, #38bdf8)" strokeWidth="1.6" />
      <path d="M5 25.5h22M5 9h22M9 5v22M24 5v22" stroke="var(--logo-grid, #1d5f80)" strokeWidth="0.9" opacity="0.55" />
      <path d="M7 21.5h5.5v-8h7v5h5.5" stroke="var(--logo-ink, #7dd3fc)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="12.5" cy="13.5" r="1.5" fill="#fbbf24" />
      <circle cx="19.5" cy="18.5" r="1.5" fill="#fbbf24" />
    </svg>
  )
}

export function IconFolderOpen(p: P) {
  return (
    <svg {...base(p)}>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1" />
      <path d="M3 9h18l-2.2 9.2A2 2 0 0 1 16.9 20H5.4a2 2 0 0 1-2-1.6L3 9z" />
    </svg>
  )
}

export function IconLayers(p: P) {
  return (
    <svg {...base(p)}>
      <path d="M12 3 3 8l9 5 9-5-9-5z" />
      <path d="m3 12 9 5 9-5" />
      <path d="m3 16 9 5 9-5" />
    </svg>
  )
}

export function IconRuler(p: P) {
  return (
    <svg {...base(p)}>
      <path d="M3 16.5 16.5 3 21 7.5 7.5 21 3 16.5z" />
      <path d="m7 13 2 2M10 10l2 2M13 7l2 2" />
    </svg>
  )
}

export function IconSearch(p: P) {
  return (
    <svg {...base(p)}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  )
}

export function IconFit(p: P) {
  return (
    <svg {...base(p)}>
      <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
      <rect x="8.5" y="8.5" width="7" height="7" rx="1" />
    </svg>
  )
}

export function IconSplit(p: P) {
  return (
    <svg {...base(p)}>
      <rect x="3.5" y="4" width="17" height="16" rx="2.2" />
      <path d="M12 4v16" />
      <path d="M6.5 8h2.5M6.5 11h2.5M15 13h2.5M15 16h2.5" />
    </svg>
  )
}

export function IconContrast(p: P) {
  return (
    <svg {...base(p)}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none" />
    </svg>
  )
}

export function IconSettings(p: P) {
  return (
    <svg {...base(p)}>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.09a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  )
}

export function IconInfo(p: P) {
  return (
    <svg {...base(p)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5.5" />
      <circle cx="12" cy="7.8" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  )
}

export function IconClose(p: P) {
  return (
    <svg {...base(p)}>
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  )
}

export function IconChevronRight(p: P) {
  return (
    <svg {...base(p)}>
      <path d="m9 5 7 7-7 7" />
    </svg>
  )
}

export function IconTrash(p: P) {
  return (
    <svg {...base(p)}>
      <path d="M4 7h16M9 7V4.5h6V7M6.5 7l.8 12a2 2 0 0 0 2 1.8h5.4a2 2 0 0 0 2-1.8L17.5 7" />
    </svg>
  )
}

export function IconLock(p: P) {
  return (
    <svg {...base(p)}>
      <rect x="4.5" y="10.5" width="15" height="9.5" rx="2" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
    </svg>
  )
}

export function IconExternal(p: P) {
  return (
    <svg {...base(p)}>
      <path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
    </svg>
  )
}

export function IconSpark(p: P) {
  return (
    <svg {...base(p)}>
      <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6.3 6.3l2.5 2.5M15.2 15.2l2.5 2.5M17.7 6.3l-2.5 2.5M8.8 15.2l-2.5 2.5" />
    </svg>
  )
}

export function IconStar({ filled, ...p }: P & { filled?: boolean }) {
  return (
    <svg {...base(p)} fill={filled ? 'currentColor' : 'none'}>
      <path d="m12 3.6 2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8L12 3.6z" />
    </svg>
  )
}

export function IconArrowLeft(p: P) {
  return (
    <svg {...base(p)}>
      <path d="M19 12H5" />
      <path d="m11 6-6 6 6 6" />
    </svg>
  )
}

export function IconMoreVertical(p: P) {
  return (
    <svg {...base(p)}>
      <circle cx="12" cy="5.5" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="12" cy="18.5" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  )
}

export function IconChevronDown(p: P) {
  return (
    <svg {...base(p)}>
      <path d="m5 9 7 7 7-7" />
    </svg>
  )
}

/** v1.0.1: 폴더 + 톱니 — 「폴더 설정」 버튼 */
export function IconFolderGear(p: P) {
  return (
    <svg {...base(p)}>
      <path d="M3 7a2 2 0 0 1 2-2h3.4l2 2H19a2 2 0 0 1 2 2v1.2" />
      <path d="M3 8.6h17.2l-1.7 9.3a2 2 0 0 1-2 1.6H5.3a2 2 0 0 1-2-1.7L3 8.6z" />
      <circle cx="17.6" cy="17.4" r="2.1" fill="var(--nh-bg, #0b1220)" />
      <path d="M17.6 14.6v1M17.6 19.2v1M14.8 17.4h1M19.4 17.4h1M15.6 15.4l.7.7M19 18.7l.7.7M19.6 15.4l-.7.7M16.2 18.7l-.7.7" strokeWidth={1.4} />
    </svg>
  )
}

export function IconArchive(p: P) {
  return (
    <svg {...base(p)}>
      <rect x="3" y="4" width="18" height="4.5" rx="1.2" />
      <path d="M5 8.5V19a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19V8.5" />
      <path d="M9.5 12.5h5" />
    </svg>
  )
}
