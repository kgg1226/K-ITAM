// 보안 사고 화면이 주고받는 값. 시각은 한국 시각 문자열.
import type { PersonSubParts } from '@/modules/directory/reads'
import type { IncidentKind } from '@/core/domain/asset/types'

export type IncidentRowDto = {
  assetId: string
  assetNo: string
  name: string
  holderName: string | null
  /** 사용자 이름 링크(step-U U-12k) — lifecycle 이 이름과 같은 판정으로 낼 때만 */
  holderId?: string | null
  /** 사용자의 "조직 · 직책" — 판정을 기다리는 표에서, 이름이 보이고 같은 이름의 사람이 둘 이상일 때만(리뷰 R-57) */
  holderSub?: PersonSubParts
  incidentStatus: 'SUSPECT_LOST' | 'INVESTIGATING' | 'LOST'
  /** 사고 종류(03-flows 8, 리뷰 R-240) */
  kind: IncidentKind
  auditUnchecked: boolean
  /** 기밀성 등급 3 이면 체크리스트의 개인정보·기밀 확인을 먼저 한다. */
  highConfidentiality: boolean
  /** 판정에 함께 보내 그 사이 바뀐 자산을 판정하지 않게 한다. */
  version: number
  /** 이 상태가 된 이유 — 신고 사유나 실사 승격. */
  reportedAt: string | null
  reportNote: string | null
}

export type IncidentEventRowDto = {
  id: string
  at: string
  assetId: string
  assetNo: string
  type: 'LOST_REPORT' | 'AUDIT_ESCALATE' | 'LOST_CONFIRM' | 'LOST_DISMISS'
  /** 그 사고의 종류 — 칸이 없던 때의 기록은 분실 */
  kind: IncidentKind
  note: string | null
  actor: string | null
  /** 수행자의 "조직 · 직책" — 이어진 임직원이 같은 이름일 때만(리뷰 R-57) */
  actorSub?: PersonSubParts
}

export type ReportTargetDto = {
  assetId: string
  assetNo: string
  name: string
  holderName: string | null
  /** 사용자 이름 링크 — 이름과 같은 판정으로 */
  holderId?: string | null
}

/** 탭 머리 아래 값 줄 — 올해 종류별 신고 건수, 0 인 종류는 빠져 있다(screens "보안 사고") */
export type IncidentYearDto = {
  year: string
  counts: { kind: IncidentKind; n: number }[]
}
