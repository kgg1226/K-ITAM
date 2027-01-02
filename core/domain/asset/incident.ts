// 사고 상태 전이. 순수 함수이며 DB 를 모른다.
// 전이표는 docs/design/03-flows.md 8 "사고 상태 전이표" 가 정본이다. 운영 상태와 따로 돈다.
import { Conflict } from '@/core/domain/errors'
import type { Asset, IncidentKind, IncidentStatus } from './types'

/** 동작 → 이벤트 이름. 03-flows 6 의 asset_event.type 목록에서 고른다. */
/** `TO_DRILL` — 판정 전 실제 신고를 모의훈련으로 바꾼다(03-flows 8 "훈련 ↔ 실제 변경의 처리", 13-368 ⑤) */
export type IncidentAction = 'REPORT' | 'ESCALATE' | 'CONFIRM' | 'DISMISS' | 'TO_DRILL'

export const INCIDENT_EVENT: Record<IncidentAction, string> = {
  REPORT: 'LOST_REPORT',
  ESCALATE: 'AUDIT_ESCALATE',
  CONFIRM: 'LOST_CONFIRM',
  DISMISS: 'LOST_DISMISS',
  TO_DRILL: 'LOST_TO_DRILL',
}

/** 현재 → 동작 → 다음. 표에 없는 칸은 거부한다. */
const TABLE: Record<IncidentStatus, Partial<Record<IncidentAction, IncidentStatus>>> = {
  NONE: { REPORT: 'SUSPECT_LOST', ESCALATE: 'INVESTIGATING' },
  // 훈련으로 변경은 사람이 올린 신고(분실 의심)만 — 실사 승격(조사 중)은 신고가 아니다
  SUSPECT_LOST: { CONFIRM: 'LOST', DISMISS: 'NONE', TO_DRILL: 'NONE' },
  INVESTIGATING: { CONFIRM: 'LOST', DISMISS: 'NONE' },
  // 되찾음. 길이 없으면 새 자산으로 다시 등록해 이력이 끊긴다.
  LOST: { DISMISS: 'NONE' },
}

export function nextIncident(from: IncidentStatus, action: IncidentAction): IncidentStatus | null {
  return TABLE[from][action] ?? null
}

/** 사고 종류(03-flows 8, 03-decisions 13-286). 화면의 순서이기도 하다. */
export const INCIDENT_KINDS: readonly IncidentKind[] = ['LOSS', 'MALWARE', 'LEAK', 'CARRY', 'OTHER']

export const isIncidentKind = (v: unknown): v is IncidentKind =>
  typeof v === 'string' && (INCIDENT_KINDS as readonly string[]).includes(v)

/**
 * 이력에 남은 종류. 칸이 없던 때(13-286 이전)의 사고는 분실이다(02-data-model `asset.incidentKind`).
 * 이력의 전 · 후 스냅숏 하나를 받는다 — 신고 · 승격이면 후, 판정이면 전.
 */
export function incidentKindOf(snapshot: unknown): IncidentKind {
  const v = snapshot && typeof snapshot === 'object' ? (snapshot as { incidentKind?: unknown }).incidentKind : undefined
  return isIncidentKind(v) ? v : 'LOSS'
}

/** 판정을 기다리는 상태 — 보안 사고 화면의 위쪽 목록이다. */
export const isAwaitingJudgement = (s: IncidentStatus) => s === 'SUSPECT_LOST' || s === 'INVESTIGATING'

const LABEL: Record<IncidentStatus, string> = {
  NONE: '없음', SUSPECT_LOST: '분실 의심', INVESTIGATING: '조사 중', LOST: '분실',
}

/**
 * 사고 상태를 옮긴다. 신고는 폐기된 자산에 하지 않는다. 판정(확정·종결)을 마치면 **실사 미확인
 * 표시도 내린다** — 실사가 물은 "이 기기가 있는가" 에 답이 났다(03-flows 8).
 */
/**
 * `holderLeft` — 되찾음(`LOST` → `NONE`) 때 사용자가 이미 퇴사했는가. 분실 자산은 퇴사를 막지 않으므로(13-461) 되찾은 기기가 퇴사자의
 * 사용 중 · 수리 중 자산으로 남지 않도록 회수 접수와 같이 초기화 필요로 변경하고 대여 정보를 비운다(03-flows loss "분실로 확정한 자산").
 */
export function applyIncident(asset: Asset, action: IncidentAction, kind: IncidentKind = 'LOSS', holderLeft = false): Asset {
  if (action === 'REPORT' && asset.opStatus === 'DISPOSED') {
    throw new Conflict('폐기된 자산은 사고 신고하지 않습니다.')
  }
  let to = nextIncident(asset.incidentStatus, action)
  if (!to) {
    throw new Conflict(`사고 상태가 ${LABEL[asset.incidentStatus]} 인 자산에는 할 수 없는 처리입니다.`)
  }
  // 분실 외 종류의 확정은 "조치 완료" — 분실(LOST)로 가지 않고 없음으로 돌아간다(03-flows 8, 리뷰 R-240).
  // LOST 는 라이프사이클 끝 · 교체 예상가 제외 · 반출 막기에 쓰이므로 분실만 간다.
  if (action === 'CONFIRM' && to === 'LOST' && (asset.incidentKind ?? 'LOSS') !== 'LOSS') to = 'NONE'
  const judged = action === 'CONFIRM' || action === 'DISMISS'
  // 종류 — 신고는 고른 것, 실사 승격은 분실, 판정 뒤 없음이면 비운다
  const incidentKind: IncidentKind | null =
    to === 'NONE' ? null : action === 'REPORT' ? kind : action === 'ESCALATE' ? 'LOSS' : (asset.incidentKind ?? 'LOSS')
  const next: Asset = { ...asset, incidentStatus: to, incidentKind, auditUnchecked: judged ? false : asset.auditUnchecked }
  if (asset.incidentStatus === 'LOST' && action === 'DISMISS' && holderLeft
    && (asset.opStatus === 'IN_USE' || asset.opStatus === 'REPAIR')) {
    return { ...next, opStatus: 'WIPE_REQUIRED', repairAfterReturn: false, loanApproverId: null, loanReason: null, loanDueAt: null }
  }
  return next
}
