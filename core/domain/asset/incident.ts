// 사고 상태 전이. 순수 함수이며 DB 를 모른다.
// 전이표는 docs/design/03-flows.md 8 "사고 상태 전이표" 가 정본이다. 운영 상태와 따로 돈다.
import { Conflict } from '@/core/domain/errors'
import type { Asset, IncidentStatus } from './types'

/** 동작 → 이벤트 이름. 03-flows 6 의 asset_event.type 목록에서 고른다. */
export type IncidentAction = 'REPORT' | 'ESCALATE' | 'CONFIRM' | 'DISMISS'

export const INCIDENT_EVENT: Record<IncidentAction, string> = {
  REPORT: 'LOST_REPORT',
  ESCALATE: 'AUDIT_ESCALATE',
  CONFIRM: 'LOST_CONFIRM',
  DISMISS: 'LOST_DISMISS',
}

/** 현재 → 동작 → 다음. 표에 없는 칸은 거부한다. */
const TABLE: Record<IncidentStatus, Partial<Record<IncidentAction, IncidentStatus>>> = {
  NONE: { REPORT: 'SUSPECT_LOST', ESCALATE: 'INVESTIGATING' },
  SUSPECT_LOST: { CONFIRM: 'LOST', DISMISS: 'NONE' },
  INVESTIGATING: { CONFIRM: 'LOST', DISMISS: 'NONE' },
  // 되찾음. 길이 없으면 새 자산으로 다시 등록해 이력이 끊긴다.
  LOST: { DISMISS: 'NONE' },
}

export function nextIncident(from: IncidentStatus, action: IncidentAction): IncidentStatus | null {
  return TABLE[from][action] ?? null
}

/** 판정을 기다리는 상태 — 분실 처리 화면의 위쪽 목록이다. */
export const isAwaitingJudgement = (s: IncidentStatus) => s === 'SUSPECT_LOST' || s === 'INVESTIGATING'

const LABEL: Record<IncidentStatus, string> = {
  NONE: '없음', SUSPECT_LOST: '분실 의심', INVESTIGATING: '조사 중', LOST: '분실',
}

/**
 * 사고 상태를 옮긴다. 신고는 폐기된 자산에 하지 않는다. 판정(확정·종결)을 마치면 **실사 미확인
 * 표시도 내린다** — 실사가 물은 "이 기기가 있는가" 에 답이 났다(03-flows 8).
 */
export function applyIncident(asset: Asset, action: IncidentAction): Asset {
  if (action === 'REPORT' && asset.opStatus === 'DISPOSED') {
    throw new Conflict('폐기된 자산은 분실 신고하지 않습니다.')
  }
  const to = nextIncident(asset.incidentStatus, action)
  if (!to) {
    throw new Conflict(`사고 상태가 ${LABEL[asset.incidentStatus]} 인 자산에는 할 수 없는 처리입니다.`)
  }
  const judged = action === 'CONFIRM' || action === 'DISMISS'
  return { ...asset, incidentStatus: to, auditUnchecked: judged ? false : asset.auditUnchecked }
}
