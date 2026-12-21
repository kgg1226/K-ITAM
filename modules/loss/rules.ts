// 보안 사고의 순수 판단(03-flows 8, 03-decisions 13-286 · 리뷰 R-240). DB 를 모른다.
import { INCIDENT_KINDS, isIncidentKind } from '@/core/domain/asset/incident'
import type { IncidentKind } from '@/core/domain/asset/types'

export { INCIDENT_KINDS, isIncidentKind }

/** "종류" 선택 칸의 값 — 전체(비움) 또는 종류 하나. 목록에 없는 값은 전체로 본다(screens 목록 필터 규칙). */
export function kindFilterOf(raw: string | string[] | undefined): IncidentKind | null {
  const v = Array.isArray(raw) ? raw[0] : raw
  return isIncidentKind(v) ? v : null
}

/**
 * 올해 종류별 신고 건수 — 0 인 종류는 뺀다(디자인 합의 2026-12-20). 순서는 종류 순서.
 * 모두 0 이면 빈 배열 — 화면은 "신고 없음" 을 그린다.
 */
export function kindCounts(kinds: readonly IncidentKind[]): { kind: IncidentKind; n: number }[] {
  const n = new Map<IncidentKind, number>()
  for (const k of kinds) n.set(k, (n.get(k) ?? 0) + 1)
  return INCIDENT_KINDS.filter((k) => (n.get(k) ?? 0) > 0).map((k) => ({ kind: k, n: n.get(k)! }))
}

/** 판정 버튼 — 분실은 "분실 확정 / 종결 — 분실 아님", 다른 종류는 "조치 완료 / 종결 — 사고 아님"(03-flows 8). */
export const isLossKind = (k: IncidentKind) => k === 'LOSS'
