// 실사 화면이 주고받는 값. 시각은 한국 시각 문자열.

export type AuditStatus = 'PENDING' | 'CHECKED' | 'MISSING' | 'ESCALATED'

export type AuditItemDto = {
  id: string
  assetId: string
  assetNo: string
  name: string
  holderName: string | null
  status: AuditStatus
  checkedAt: string | null
  /** 유예 마감. 미확인(MISSING)일 때만. */
  graceUntil: string | null
  /** 유예 남은 날. 0 이하면 다음 03:00 작업에서 조사 대상이 된다. */
  graceDaysLeft: number | null
  escalatedAt: string | null
}

export type AuditRoundSummaryDto = {
  id: string
  name: string
  status: 'OPEN' | 'CLOSED'
  openedAt: string
  closedAt: string | null
  /** 마감에 함께 보내 그 사이 바뀐 회차를 닫지 않게 한다. */
  version: number
  total: number
  checked: number
  pending: number
  missing: number
  escalated: number
}

export type AuditRoundDto = AuditRoundSummaryDto & { items: AuditItemDto[] }
