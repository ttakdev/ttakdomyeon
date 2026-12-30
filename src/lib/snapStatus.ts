// 딱도면 v2.9/v2.10 — 스냅 인덱스 상태 1줄 표기 (v2.10부터 설정 창 전용)
//
// 실기에서 "캐시(v2.8) / 빌드 실패 / 0점 / 상한 초과 / 좌표 어긋남" 중 무엇인지
// 화면 한 줄만 보고 즉시 확정할 수 있게 버전과 상태·규모를 함께 보여 준다.
import type { SnapStatusInfo } from '../types'
import { APP_RELEASE } from '../config'

export const IDLE_SNAP_STATUS: SnapStatusInfo = {
  status: 'idle',
  progress: null,
  error: null,
  errorDetail: null,
  stats: null,
  points: null,
  segs: null,
  arcs: null,
}

/** 천 단위 쉼표 (142,300) — 로캘과 무관하게 같은 표기를 만든다 */
export function formatSnapCount(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '0'
  const s = String(Math.round(n))
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

export function formatSnapStatusLine(s: SnapStatusInfo): string {
  const v = APP_RELEASE
  switch (s.status) {
    case 'building': {
      const p = typeof s.progress === 'number' && Number.isFinite(s.progress) ? Math.round(Math.max(0, Math.min(1, s.progress)) * 100) : null
      return p === null ? `${v} · 스냅 생성 중...` : `${v} · 스냅 생성 중... ${p}%`
    }
    case 'ready':
      return `${v} · 스냅 준비됨 · 점 ${formatSnapCount(s.points)} · 선 ${formatSnapCount(s.segs)} · 원 ${formatSnapCount(s.arcs)}`
    case 'truncated':
      return `${v} · 스냅 상한 초과(일부 생략) · 점 ${formatSnapCount(s.points)} · 선 ${formatSnapCount(s.segs)} · 원 ${formatSnapCount(s.arcs)}`
    case 'error':
      return `${v} · 스냅 빌드 실패: ${s.error ?? '알 수 없는 오류'}`
    case 'idle':
    default:
      return `${v} · 스냅 대기`
  }
}

/** 상한 초과 사유 키 → 사람이 읽는 짧은 설명 (설정 창 상세용) */
export function describeTruncationReasons(reasons: string[]): string {
  const map: Record<string, string> = {
    'top-entities': '최상위 엔티티 상한',
    'block-entities': '블록 기하 상한',
    'block-instances': '블록 인스턴스 상한',
    'block-instance-limit': '인스턴스당 기하 상한',
  }
  return reasons.map((r) => map[r] ?? r).join(' · ')
}
