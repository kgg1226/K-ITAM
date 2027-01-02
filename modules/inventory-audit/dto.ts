// 실사 화면이 주고받는 값. 시각은 한국 시각 문자열.
import type { PersonSubParts } from '@/modules/directory/reads'
import type { PageRange } from '@/core/domain/page-range'

export type AuditStatus = 'PENDING' | 'CHECKED' | 'MISSING' | 'ESCALATED'

/** 자동 확인의 공급자(docs/flows/inventory-audit "자동 확인", 13-469 · 리뷰 R-435) */
export type AuditAutoProvider = 'INTUNE' | 'JAMF'

export type AuditItemDto = {
  id: string
  assetId: string
  assetNo: string
  name: string
  holderName: string | null
  /** 사용자 이름 링크(step-U U-12k) — lifecycle 이 이름과 같은 판정으로 낼 때만 */
  holderId?: string | null
  /** 사용자의 "조직 · 직책" — 이름이 보이고 같은 이름의 사람이 둘 이상일 때만(리뷰 R-57) */
  holderSub?: PersonSubParts
  status: AuditStatus
  checkedAt: string | null
  /** 유예 마감. 미확인(MISSING)일 때만. */
  graceUntil: string | null
  /** 유예 남은 날. 0 이하면 다음 03:00 작업에서 조사 대상이 된다. */
  graceDaysLeft: number | null
  escalatedAt: string | null
  /** 조사 대상의 판정 결과 — 승격 뒤 첫 판정(분실 확정 · 종결). 판정 전이면 칸이 없다(13-428 · 리뷰 R-385) */
  verdict?: 'LOST' | 'CLOSED'
  /** 자동으로 확인한 항목의 근거 — 공급자와 확인 당시 마지막 접속 한국 날짜. 사람이 확인했으면 칸이 없다(리뷰 R-435) */
  auto?: { provider: AuditAutoProvider; seenOn: string }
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
  /** 회차를 시작한 뒤 폐기해 위 건수에서 뺀 확인 전 · 유예 중 항목 수(13-428 · 리뷰 R-385) — "n대 중 m대 확인" 의 title */
  excluded: number
  /** 회차를 시작한 뒤 분실로 확정해 위 건수에서 뺀 확인 전 · 유예 중 항목 수(13-461 · 리뷰 R-428) — 같은 title */
  excludedLost: number
  /** 자동으로 확인한 항목 수 — "n대 중 m대 확인(자동 k대)", 0 이면 괄호를 그리지 않는다(리뷰 R-435) */
  auto: number
}

export type AuditRoundDto = AuditRoundSummaryDto & { items: AuditItemDto[] }

/**
 * 회차와 그 항목 한 쪽(screens/inventory-audit "페이지 나눔", 리뷰 R-380). `shown` 은 필터에 맞는 항목 수 — 쪽 이동의 "n건 중" 이다.
 * 건수 칸(`total` · `checked` …)은 쪽 · 필터와 관계없이 회차 전체다.
 */
export type AuditPageDto = AuditRoundDto & { range: PageRange; shown: number }

/** 지난 회차 — 미확인 · 조사 대상 처음 50줄. `more` 면 "전체 n대 보기" 링크를 둔다 */
export type AuditPastDto = AuditRoundDto & { more: boolean }

/**
 * 즉시 내보내기의 실사 결과 — 가장 최근 회차와 그 항목(03-flows 15 "즉시 내보내기", 단계 U-12i). 자산 · 사람은 id 로만 —
 * 자산번호 · 이름 · 사용자는 evidence 가 lifecycle 에서, 확인한 사람의 이름은 core 에서 읽는다. 화면으로 가지 않는다(파일로만).
 */
export type AuditExportDto = {
  round: { name: string; status: 'OPEN' | 'CLOSED'; openedOn: string; closedOn: string | null }
  items: {
    assetId: string
    status: AuditStatus
    /** 확인한 로그인 계정 id — 자동으로 확인했으면 비어 있다 */
    checkedBy: string | null
    /** 자동으로 확인한 공급자 — 확인자 칸 "자동(Intune)"(리뷰 R-435) */
    autoProvider: AuditAutoProvider | null
    /** KST 'YYYY-MM-DD HH:mm' */
    checkedAt: string | null
    /** 'YYYY-MM-DD'(한국 날짜) */
    graceUntil: string | null
  }[]
}

/** 내보내기 화면의 대상 줄 "자산 실사 결과 — 최근 회차" */
export type AuditExportBriefDto = { name: string; items: number }

/**
 * "자산번호로 확인" 의 결과 한 줄(03-flows 9, 13-180). 대상이 아니면 자산번호 · 이름을 싣지 않는다 — 없는 번호와 폐기 · 회차 밖을
 * 가르지 않아 번호가 있는지 떠보는 길이 되지 않게 한다.
 */
export type AuditCheckByNoDto =
  /** `checkedAt` — KST 'YYYY-MM-DD HH:mm' */
  | { result: 'CHECKED'; assetNo: string; name: string; checkedAt: string }
  | { result: 'ALREADY'; assetNo: string; name: string }
  | { result: 'NOT_TARGET' }
