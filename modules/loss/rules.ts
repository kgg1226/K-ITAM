// 보안 사고의 순수 판단(03-flows 8, 03-decisions 13-286 · 리뷰 R-240). DB 를 모른다.
import { INCIDENT_KINDS, isIncidentKind } from '@/core/domain/asset/incident'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canReadLoss } from '@/core/domain/auth/policy'
import { isFeatureOn } from '@/core/domain/features'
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

// ── 보안 위반 조치(03-flows 46 · 26 "보안 위반 조치 검토 줄", 03-decisions 13-325 · 리뷰 R-277) ──────────────

export const VIOLATION_KINDS = ['ENDPOINT', 'CARRY_OVERDUE', 'LOAN_OVERDUE', 'PLEDGE_TRAINING'] as const
export type ViolationKind = (typeof VIOLATION_KINDS)[number]
export const VIOLATION_ACTIONS = ['NOTICE', 'EXPLAINED', 'HR_NOTIFIED', 'NOT_APPLICABLE'] as const
export type ViolationAction = (typeof VIOLATION_ACTIONS)[number]
export const VIOLATION_MEMO_MAX = 200
/** "최근 처리" 에 남기는 날 수(03-flows 46 "탭") */
export const VIOLATION_RECENT_DAYS = 90

/** 종류 선택 칸의 값 — 목록에 없는 값은 전체(null) */
export function violationKindOf(raw: string | string[] | undefined): ViolationKind | null {
  const v = Array.isArray(raw) ? raw[0] : raw
  return (VIOLATION_KINDS as readonly string[]).includes(v ?? '') ? (v as ViolationKind) : null
}

/** 설치처 설정값 `VIOLATION_ACTION_DAYS`(05-operations) — 1~90 의 정수, 아니면 기본 7 */
export function violationDaysOf(raw: string | undefined): number {
  const n = Number(raw)
  return raw !== undefined && raw.trim() !== '' && Number.isInteger(n) && n >= 1 && n <= 90 ? n : 7
}

/** 지금 위반인 대상 하나 — 수집 작업이 원장에서 모은다 */
export type DetectedViolation = { kind: ViolationKind; assetId: string | null; personId: string | null; detectedOn: string }

/** 열린 줄의 열쇠(02-data-model `openKey`) */
export const violationKey = (v: { kind: string; assetId: string | null; personId: string | null }) => `${v.kind}:${v.assetId ?? v.personId}`

/**
 * 수집 한 번의 차이 — 지금 위반인데 열린 줄이 없으면 만들고(`open`), 열린 줄인데 더는 위반이 아니면 닫는다(`close`, 줄 id).
 * `skip` 종류는 이번에 보지 않았으므로(PC 관리 프로그램 연동 없음) 열린 줄을 닫지 않는다
 */
export function violationDiff(
  detected: readonly DetectedViolation[], open: readonly { id: string; openKey: string; kind: string }[], skip: ReadonlySet<string> = new Set(),
): { open: DetectedViolation[]; close: string[] } {
  const have = new Set(open.map((o) => o.openKey))
  const now = new Set(detected.map(violationKey))
  return {
    open: detected.filter((d) => !have.has(violationKey(d))),
    close: open.filter((o) => !skip.has(o.kind) && !now.has(o.openKey)).map((o) => o.id),
  }
}

/** 탐지일부터 오늘(또는 해소일)까지 열린 날 수 */
export function openDays(detectedOn: string, until: string): number {
  const a = Date.parse(`${detectedOn}T00:00:00Z`)
  const b = Date.parse(`${until}T00:00:00Z`)
  return Math.round((b - a) / 86_400_000)
}

/** 조치 기록 검사 — 맞으면 null. 해당 없음은 메모 필수, 날짜는 탐지일과 같거나 뒤 · 오늘과 같거나 앞 */
export function violationActionProblem(
  v: { action: string; actionOn: string; memo: string }, detectedOn: string, today: string,
): 'action' | 'shape' | 'early' | 'future' | 'memo' | 'tooLong' | null {
  if (!(VIOLATION_ACTIONS as readonly string[]).includes(v.action)) return 'action'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.actionOn) || Number.isNaN(Date.parse(`${v.actionOn}T00:00:00Z`))) return 'shape'
  if (v.actionOn > today) return 'future'
  if (v.actionOn < detectedOn) return 'early'
  if (v.memo.trim().length > VIOLATION_MEMO_MAX) return 'tooLong'
  if (v.action === 'NOT_APPLICABLE' && v.memo.trim() === '') return 'memo'
  return null
}

export type ViolationReviewCounts = { violations: Record<ViolationKind, { detected: number; acted: number }> }

/**
 * 반기 검토 건수(03-flows 26 "세는 범위") — 탐지일이 그 반기 [from, to] 안이고, 해소일(없으면 오늘)까지 `days` 일 이상 열렸던 줄.
 * 조치 = 조치 구분이 있는 줄(해당 없음 포함)
 */
export function violationReviewCounts(
  rows: readonly { kind: string; detectedOn: string; resolvedOn: string | null; action: string | null }[],
  from: string, to: string, today: string, days: number,
): ViolationReviewCounts {
  const violations = Object.fromEntries(VIOLATION_KINDS.map((k) => [k, { detected: 0, acted: 0 }])) as ViolationReviewCounts['violations']
  for (const r of rows) {
    if (r.detectedOn < from || r.detectedOn > to) continue
    if (!(VIOLATION_KINDS as readonly string[]).includes(r.kind)) continue
    if (openDays(r.detectedOn, r.resolvedOn ?? today) < days) continue
    const c = violations[r.kind as ViolationKind]
    c.detected++
    if (r.action !== null) c.acted++
  }
  return { violations }
}

// ── 사고 대응 모의훈련(03-flows 8 "훈련 신고의 자리와 규칙" · 리뷰 R-289) ──

/** 자산에서 연 신고 화면의 "훈련" 체크 — 기능이 켜졌을 때(신고 조건은 실제와 같다) */
export function canDrillOnAsset(ctx: Ctx): boolean {
  return isFeatureOn(ctx.features, 'incident-drill')
}

/** 화면 쪽 훈련 기능 여부 · 훈련 신고 버튼 — 기능이 켜졌고 신고 목록을 볼 수 있을 때 */
export function canStartDrill(ctx: Ctx): boolean {
  return isFeatureOn(ctx.features, 'incident-drill') && canReadLoss(ctx)
}

