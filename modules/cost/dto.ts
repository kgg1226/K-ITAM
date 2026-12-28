// 화면과 주고받을 값의 모양. 비용은 조회 자체가 ADMIN 이상이므로
// 금액 칸을 따로 거르지 않는다 — 이 모듈의 dto 를 받는 사람은 이미 비용 권한이 있다.

import type { PageRange } from '@/core/domain/page-range'

export type ContractCycle = 'ANNUAL' | 'MONTHLY' | 'ONETIME'

/** 계약이 덮는 대상. 자산이거나 소프트웨어, 하나만. */
export type TargetDto = {
  kind: 'ASSET' | 'SOFTWARE'
  /**
   * 자산 또는 소프트웨어의 id. **계약과 대상을 잇는 조인 행의 id 가 아니다.**
   * 조인 행 id 는 화면이 쓸 일이 없어 내보내지 않는다 — 둘을 함께 두었더니
   * 폼이 조인 행 id 를 `softwareIds` 로 되돌려 보내 모든 계약 수정이 막혔다.
   */
  targetId: string
  /** 이름은 그 모듈의 reads 로 읽는다. 지워졌으면 빈 문자열. */
  name: string
  /** 소프트웨어의 한 플랜만 덮는 계약이면 그 플랜(03-flows 13 "플랜별 갱신일"). 소프트웨어 전체거나 자산이면 null. */
  planId: string | null
  planName: string | null
  /** 화면과 내보내기에 적는 말 — 플랜 계약이면 `소프트웨어 · 플랜`, 아니면 이름. 한 곳에서 만든다. */
  label: string
}

/** 플랜 하나의 갱신일 — 그 플랜의 계약, 없으면 소프트웨어 전체의 계약을 따른다(03-flows 13 "플랜별 갱신일"). */
export type PlanRenewalDto = {
  planId: string
  planName: string
  /** 없으면 null — 플랜 계약도 소프트웨어 계약도 없다. */
  renewOn: string | null
  renewDays: number | null
  /** 어느 계약에서 왔나. `PLAN` 그 플랜만 덮는 계약 · `SOFTWARE` 소프트웨어 전체의 계약. */
  from: 'PLAN' | 'SOFTWARE' | null
}

/** 플랜 요약 표의 빈 좌석 줄(13-182 · 13-184) — `cost.amount` 가 있을 때만 실린다 */
export type IdlePlanSeatsDto = {
  seats: number
  cycle: 'MONTHLY' | 'ANNUAL'
  /** 연 결제면 그 계약의 갱신일(한국 날짜) — 월 결제 · 계약 없음은 null */
  renewOn: string | null
  /** 월 결제는 한 달 몫, 연 결제는 1년 몫(원) — 환율이 없으면 null */
  krw: string | null
}

export type ContractRowDto = {
  id: string
  version: number
  name: string
  vendor: string | null
  cycle: ContractCycle
  amount: string
  currency: string
  /** 고시 환율을 자동으로 가져오는지. 끄면 사람이 적은 환율을 쓴다. */
  fxAuto: boolean
  /** 외화 계약의 기준 환율. 원화 계약은 null. */
  fxRate: string | null
  fxSource: string | null
  startDate: string
  endDate: string
  /** 계약 개월 수 — 월 환산을 나누는 달 수(03-decisions 13-1) */
  months: number
  renewDate: string | null
  autoRenew: boolean
  terminatedAt: string | null
  archivedAt: string | null
  targets: TargetDto[]
  /** 결제 건수. 0 이 아니면 지울 수 없다. */
  paymentCount: number
  /** 갱신일까지 남은 날. 지난 건은 음수. 해지·보관된 계약 · 일회성 · 갱신한 계약(뒤 계약이 있음, 03-decisions 13-170)은 null. */
  renewDays: number | null
  /** 이 계약이 이어 받은 앞 계약 — 갱신 사슬(03-decisions 13-166, 리뷰 R-72). 없거나 앞 계약을 지웠으면 null */
  previousId: string | null
  /** 연동 계정(AWS 계정 ID 12자리) — 클라우드 사용료가 달별 금액에 자동으로 들어온다(03-flows 38 · 13-344 · 리뷰 R-288). 없으면 null */
  cloudAccountId: string | null
  /** 이 계약을 이어 받은 뒤 계약이 있는가 — 있으면 갱신을 처리한 것이다(03-decisions 13-169 ②). 갱신 목록 · "갱신" 단추에서 빠진다 */
  renewed: boolean
  /**
   * 보안 조항(03-flows 44, 리뷰 R-275) — 기능 `vendor-security` 가 꺼졌거나 일회 구매면 null(칸 · 태그를 그리지 않는다).
   * `record` 가 null 이면 "기록 없음"
   */
  security: { record: ContractSecurityDto | null } | null
}

/** 보안 조항 확인 기록 한 줄(02-data-model `contract_security`) — `inherited` 면 갱신 사슬의 앞 계약 기록을 이어받아 보인 것 */
export type ContractSecurityDto = {
  id: string
  /** 기록이 달린 계약 — 이어받았으면 앞 계약. 다운로드 주소에 쓴다 */
  contractId: string
  checkedOn: string
  result: 'INCLUDED' | 'GENERAL' | 'NONE' | 'NOT_NEEDED'
  memo: string | null
  filename: string | null
  inherited: boolean
}

/**
 * 갱신 등록 화면 `/contracts/new?renewFrom=<id>` 에 채울 값(screens 계약 "갱신 · 연도별 비용", 리뷰 R-72) — 대상 · 이름 · 거래처 · 주기 ·
 * 금액 · 통화 · 자동 갱신, 기간은 앞 계약 종료일 다음 날부터 같은 길이. **앞 계약의 다른 칸(환율 · 결제 · 해지 · 메모 등)은 싣지 않는다.**
 */
/** 환율 태그 미리 보기(리뷰 R-305) — 기준일 · 찾은 고시일 · 값, 자동 적용으로 저장할 수 없으면 그 이유 */
export type FxPreviewDto = { baseDay: string; on: string | null; rate: string | null; blocked: string | null }

export type RenewDraftDto = {
  previous: { id: string; name: string; startDate: string; endDate: string; amount: string; currency: string }
  name: string
  vendor: string | null
  cycle: ContractCycle
  amount: string
  currency: string
  autoRenew: boolean
  startDate: string
  endDate: string
  months: number
  /** 앞 계약의 (종료일 − 갱신일) 간격만큼 새 종료일 앞 — 앞 계약 갱신일이 비면 null(03-decisions 13-174 ②). 환율은 잇지 않는다 */
  renewDate: string | null
  softwareIds: string[]
  planBySoftware: Record<string, string>
  /** 자산 대상 — 이름은 그 사람이 볼 수 있는 것만(가린 자산은 빈 이름, 계약 수정 화면과 같다) */
  assets: { id: string; name: string }[]
}

/** 수정 화면 "이전 계약" 고르기 칸의 선택지 — 같은 대상의 계약(자기 자신 · 뒤 계약 제외, 리뷰 R-72) */
export type PreviousChoiceDto = { id: string; name: string; startDate: string; endDate: string }

/**
 * 계약 상세 "연도별 비용" 한 줄 — 사슬의 계약 하나(screens 계약 "갱신 · 연도별 비용", 리뷰 R-72). 오래된 것이 위.
 * 금액은 원화(외화는 그 계약의 `fxRate`), 전년 대비는 바로 앞 줄과 견준 %(앞 줄 없으면 null).
 */
export type ContractYearDto = {
  id: string
  name: string
  /** 시작 연도 */
  year: number
  startDate: string
  endDate: string
  /** 계약 금액을 원화로 — 주기 한 번 치(월간은 한 달, 연간은 한 해). 화면은 주기 꼬리를 붙인다(13-174 ⑤) */
  amountKrw: string
  cycle: ContractCycle
  /** 주기가 같은 바로 앞 줄과 견준 증감률. 앞 줄이 없거나 주기가 다르면 null */
  changePct: number | null
}

export type PaymentDto = {
  id: string
  contractId: string
  paidAt: string
  amountForeign: string | null
  currency: string | null
  fxRate: string | null
  fxSource: string | null
  /** 원화 확정 금액. 환불은 음수로 적힌다. */
  amountKrw: string
  note: string | null
}

export type AccrualDto = {
  id: string
  contractId: string
  contractName: string
  /** 일회성은 화면에서 색과 필터로 갈라 본다 — 매달 나가는 돈이 아니다. */
  cycle: ContractCycle
  period: string
  amountKrw: string
  paymentId: string | null
  note: string | null
  /**
   * 규칙이 만든 금액이 아닌 이유. 화면이 색과 라벨로 가른다.
   * `AFTER_TERMINATION` 해지 뒤인데 결제가 붙어 0 으로 만들지 않은 달,
   * `OUTSIDE_PERIOD` 기간이 바뀌어 계약 기간 밖에 남은 달.
   */
  offRule: 'NONE' | 'AFTER_TERMINATION' | 'OUTSIDE_PERIOD'
  /** 단가 플랜에 덮여 비용에서 빠지는 달인가(13-122, 리뷰 R-38) — 행은 그대로, 합계 · 순위가 세지 않는다. 모든 대상 몫이 덮였을 때 */
  covered?: boolean
  /** 일부 대상 몫만 덮였을 때 남은 몫(13-128) — 합계 · 순위는 `amountKrw` 대신 이 값을 센다 */
  countedKrw?: string
  /** 플랜 단가 줄인가(13-124) — 계약 id 자리에 `plan:<플랜 id>`, 그 소프트웨어 id 를 함께(이름이 소프트웨어 상세로 간다) */
  plan?: boolean
  softwareId?: string
  /** 클라우드 사용료 자동 수집이 넣은 달이면 그 시각(13-342 · 리뷰 R-288) — 회색 "자동" 태그 · title. 사람이 고치면 사라진다 */
  autoAt?: string
}

/** 한 달의 두 숫자. 이름을 붙여 보내 "월 비용" 이라는 모호한 말을 쓰지 않게 한다. */
export type MonthCostDto = {
  period: string
  /** 그 달에 실제로 나간 돈 (payment). 환불이 있으면 줄어든다. */
  paidKrw: string
  /** 그 달로 환산한 관리용 숫자 (cost_accrual). */
  accruedKrw: string
  /** 환산액 중 일회성 계약 몫. 매달 나가는 돈과 섞이지 않게 따로 센다. */
  onetimeKrw: string
}

export type CostSummaryDto = {
  from: string
  to: string
  months: MonthCostDto[]
  /** 기간 합계. 두 숫자가 다른 질문에 답하므로 둘 다 보낸다 — 03-flows 13. */
  totalPaidKrw: string
  totalAccruedKrw: string
  totalOnetimeKrw: string
}

/** 해지 결과. 몇 달이 0 이 됐고 몇 달이 결제 때문에 남았는지. */
export type TerminateResultDto = {
  zeroed: number
  /** 해지일 다음 달인데 결제가 붙어 0 으로 만들지 않은 달 수. */
  keptPaid: number
}

/** 갱신이 다가온 계약. 만료 알림과 현황 화면이 쓴다. */
export type RenewalDto = {
  contractId: string
  name: string
  vendor: string | null
  /** 갱신 기준일. 없으면 종료일을 쓴다. */
  on: string
  days: number
  /** 갱신일이 이미 지났다. 놓친 계약을 목록 맨 위에 드러낸다. */
  overdue: boolean
  autoRenew: boolean
  targets: TargetDto[]
}

/**
 * 소프트웨어 상세 요약 줄의 "월간 비용" · "가장 이른 갱신" 두 칸(03-decisions 13-227 · 리뷰 R-128). 금액이 보이지 않으면 dto 자체가 없다(null).
 * 계약 · 단가 플랜이 없으면 monthlyKrw 가 null(화면 "—").
 */
export type SoftwareSummaryCostDto = {
  monthlyKrw: string | null
  renewOn: string | null
  renewDays: number | null
}

/** 대상 하나의 월 비용. 소프트웨어 현황의 열이 쓴다. */
export type TargetCostDto = {
  targetId: string
  /** 되풀이되는 월 환산 몫. */
  monthlyKrw: string
  /** 일회성 몫. 같은 달에 들어 있어도 따로 센다. */
  onetimeKrw: string
  /** 가장 이른 갱신일과 남은 날. 없으면 null. */
  renewOn: string | null
  renewDays: number | null
  /**
   * 가장 최근 해지일. 월 비용이 0 인 이유를 화면이 적을 수 있게 함께 보낸다 —
   * 해지했는지 계약이 없는지 숫자만으로는 구분되지 않는다.
   */
  terminatedOn: string | null
}

/** 한 달의 계약·비용 한 줄 — 월간 내보내기의 넷째 파일(03-flows 15). 금액은 원 단위 글자. */
export type MonthlyCostDto = {
  kind: 'CONTRACT'
  contract: ContractRowDto
  /** 그달 월 환산(원). 그달 월 환산이 없고 결제만 있으면 null. 단가 플랜에 덮인 달도 null(보정 사유 "단가로 셈", 13-122) */
  accrualKrw: string | null
  accrualNote: string | null
  /** 그달 결제 합(원) */
  paidKrw: string
} | {
  /** 플랜 단가 줄(13-124, 리뷰 R-38) — 계약이 아니라 단가 플랜 하나의 그달 비용 */
  kind: 'PLAN'
  /** "소프트웨어 · 플랜" */
  label: string
  /** 그달 월 단가 × 셀 좌석(원). 환율이 없으면 null */
  accrualKrw: string | null
  /** "좌석 n석 × 월 x" (· "환율 없음") */
  accrualNote: string | null
}

// ── 대시보드 비용 · 구매 정보 · 조직 비용 (03-flows 13, screens.md "대시보드", 단계 U-7) ─────────────────
// 금액은 원 단위 글자다. 사람 · 계정의 id 는 보내지 않는다 — 화면은 이름과 묶은 금액만 그린다.

/** 원형 그래프 · 목록의 한 줄. `tone` 이 null 이면 회색(그 외 · 공통 계약 · 미사용 · 재고 · 퇴사자) */
export type CostLineDto = {
  label: string
  /** 이름 옆 보조 정보 — "사용량 기준" · 외화 금액 · "11명 · 1인당 평균 ₩135,000". 시트는 `seat` 이 따로 싣는다 */
  note: string | null
  /** 보조 정보를 경고색으로 */
  warn: boolean
  amountKrw: string
  /** 합계에 대한 비율(%), 소수 첫째 자리 */
  percent: number
  /** 범주색 번호 1 ~ 6. null 이면 회색 */
  tone: number | null
  /** "모두 보기" 같은 이동 — 없으면 null */
  href: string | null
  /**
   * 바로 앞 줄(사용 조직)에 든 공용 몫(03-flows 13 · R-273) — 들여 쓴 한 줄, 점 없음. 앞 줄 금액에 이미 들었으므로
   * 원형 그래프 · 합계에 다시 넣지 않는다
   */
  sub?: true
  /** 소프트웨어 줄이면 그 소프트웨어 — 이름이 소프트웨어 상세로 가는 링크(step-U U-12k). 묶음 · 팀 · 사람 줄은 없다 */
  softwareId?: string
  /**
   * 소프트웨어 줄의 시트(03-decisions 13-193 ①) — 상한 있는 플랜의 쓰는 시트 합 · 보유 합 · 넘긴 시트 합 · 남은 시트 합(플랜마다 센 합이라
   * 한 플랜의 초과가 다른 플랜의 미사용을 지우지 않는다). 화면은 "사용 n시트" 와 막대, 넘을 때만 "n시트 초과" · 남을 때만 "미사용 n시트" 를 그리고
   * 상한 숫자는 적지 않는다. "사용 n시트" 는 계정 관리로 가는 링크. `software.seats` 가 숨김이거나 상한 있는 플랜이 없으면(사용량 기준) 필드째 없다
   */
  seat?: { used: number; total: number; over: number; idle: number }
  /** 소프트웨어 카드 팀별 표의 "조직 없음" 줄 — 인원 · 1인당 칸(13-204). 다른 줄은 없다 */
  people?: number
  perHeadKrw?: string | null
}

/**
 * 소프트웨어 비용 카드 팀별 표의 한 팀(03-decisions 13-204, 리뷰 R-114). 화면이 열 제목으로 정렬하고 정렬한 순서의 앞 여섯 ·
 * "그 외" 를 정하므로 모든 팀을 보낸다. 인원 · 1인당은 팀별 1인당 화면과 같은 셈(`headcount` · `perHead`).
 */
export type TeamCostRowDto = {
  orgId: string
  label: string
  /** 지금 재직 인원(퇴사 제외) */
  people: number
  /** 금액 ÷ 인원(원 단위 내림) — 인원이 0 이면 null */
  perHeadKrw: string | null
  amountKrw: string
}

export type CostTabDto = {
  key: 'software' | 'team' | 'job' | 'user' | 'class'
  /** 원형 그래프 가운데 — "소프트웨어 24 건" · "팀 4 개 + 공통 계약" */
  center: { label: string; count: number; unit: string }
  lines: CostLineDto[]
  /** 소프트웨어 카드의 팀별만(13-204) — 모든 팀. 이때 `lines` 는 끝의 회색 줄(조직 없음 · 퇴사자 · 미사용 · 공통 계약)뿐이다 */
  teams?: TeamCostRowDto[]
}

/** 사용자별 탭의 한 사람(금액 순위) */
export type CostPersonDto = { rank: number; name: string; note: string; amountKrw: string; ratio: string | null }

export type SoftwareCardDto = {
  /** 'YYYY-MM' — 머리의 "2026/11 기준"(화면이 `showDate` 로 적는다) */
  period: string
  totalKrw: string
  /** 이번 달 − 지난달 */
  diffKrw: string
  /** 연 비용 라벨의 날짜 "2026/11/01~2027/10/31" 과 그 합 */
  yearLabel: string
  yearKrw: string
  unusedKrw: string
  unusedSeats: number
  /** 일회성 계약의 소프트웨어 몫 — 월 환산에서 뺐다(U7-3 (ㄱ)). 0 이면 화면이 적지 않는다 */
  oneTimeKrw: string
  /** 그 몫을 낸 일회성 계약의 수(시안 Ex01 "(1건)") */
  oneTimeCount: number
  tabs: CostTabDto[]
  /** 사용자별 탭(`software.holder` 가 보일 때만) */
  users: { averageKrw: string | null; people: CostPersonDto[] } | null
  /** 외화 문구의 통화마다 최근 고시(U7-4 (가)). 외화 계약이 없으면 빈 배열 */
  fx: { currency: string; date: string; rate: string }[]
  /**
   * 'YYYY-MM-DD' — 이번 달 몫이 0 이고 이번 달에 걸친 계약이 없을 때, 연 비용 기간 안에서 가장 이른 계약 시작일(03-decisions 13-77).
   * 빈 칸 문구 "가장 이른 계약은 yyyy/mm/dd 에 시작합니다" 에 쓴다. 그 밖에는 `null`
   */
  nextStartDay: string | null
  /**
   * "이번 달에 셀 비용" 표(03-decisions 13-105) — 앞 열 줄과 나머지 수, 모든 줄의 합(= `totalKrw`). 계약 금액을 보이므로
   * `cost.amount` 가 보일 때만 담고 아니면 `null`. 걸친 계약이 없으면 `rows` 가 빈 배열이다.
   */
  thisMonth: { rows: MonthShareDto[]; more: number; sumKrw: string } | null
}

/** "이번 달에 셀 비용" 표의 한 줄 */
export type MonthShareDto = {
  /** 계약 줄은 계약 id, 플랜 단가 줄(13-124)은 `null` */
  contractId: string | null
  /** 계약 줄은 그 계약의 소프트웨어 이름들(" · " 로 이음, 이름을 모르면 계약 이름), 플랜 단가 줄은 "소프트웨어 · 플랜" */
  label: string
  /** 계약 기간 — 플랜 단가 줄은 `null`(화면 "단가 기준") */
  startDay: string | null
  endDay: string | null
  /** 계약 금액 — 플랜 단가 줄은 `null`(화면에 "좌석 n석 × 월 x") */
  amountKrw: string | null
  /** 계약 개월 수. 월간 계약 · 플랜 단가 줄은 `null` */
  months: number | null
  /** 이달 분 — 단가 플랜에 덮인 계약은 `null`(화면 "—" · 비고 "단가로 셈"), 환율이 없는 플랜 단가 줄도 `null`(비고 "환율 없음") */
  shareKrw: string | null
  /** 플랜 단가 줄(13-124)인가 */
  kind: 'CONTRACT' | 'PLAN'
  /** 비고 — "단가로 셈" · "좌석 n석 × 월 x" · "환율 없음" */
  note: string | null
}

/**
 * 대시보드 카드 줄의 "소프트웨어 월 환산" · "소프트웨어 연 비용"(03-decisions 13-102). 소프트웨어 비용 카드와 같은 읽기라
 * `monthKrw` 는 그 카드의 합 · "이번 달에 셀 비용" 표의 합과 같다.
 */
export type SoftwareFiguresDto = {
  /** 'YYYY-MM' */
  period: string
  monthKrw: string
  /** 연 비용 기간 "2026/12/01~2027/11/30" */
  yearLabel: string
  yearKrw: string
  /** 연 비용 기간에 소프트웨어 몫이 있는 계약 수(일회성 제외) */
  yearContracts: number
}

/**
 * 즉시 내보내기 "비용" 한 줄(03-decisions 13-108, 03-flows 15) — 기간 안 어느 달에든 걸친 계약 하나. 금액은 원화다.
 * 일회성 계약은 `monthlyKrw` · `periodKrw` 가 null(파일에서 빈 칸)이다.
 */
export type CostExportRowDto = {
  /** 계약 줄 · 플랜 단가 줄(13-124) */
  kind: 'CONTRACT' | 'PLAN'
  /** 플랜 단가 줄은 `null` */
  contractId: string | null
  /** 계약 이름 — 플랜 단가 줄은 "단가 기준" */
  name: string
  /** 대상 이름들(소프트웨어 이름 · 자산) — ", " 로 이음. 플랜 단가 줄은 "소프트웨어 · 플랜" */
  targets: string
  /** 계약 기간 · 금액 · 계약 개월 수 — 플랜 단가 줄은 `null` */
  startDay: string | null
  endDay: string | null
  amountKrw: string | null
  months: number | null
  /** 비고 — "단가로 셈"(덮인 계약) · "좌석 n석 × 월 x"(플랜 단가 줄) · "환율 없음" */
  note: string | null
  /** 금액 ÷ 계약 개월 수(월간은 금액). 플랜 단가 줄은 기간 마지막 달의 월 단가 × 셀 좌석, 덮인 계약은 `null` */
  monthlyKrw: string | null
  /** 기간 안 달의 월 환산 합 — 소프트웨어 몫 + 자산 몫(`sharesAt`, 손 보정 포함) */
  periodKrw: string | null
  oneTime: boolean
  /** 계약 통화(13-165 · 13-242) — 플랜 단가 줄은 그 플랜 단가의 통화 */
  currency: string
  /** 계약 금액(계약 통화, 소수 둘째 자리까지의 글자) — 플랜 단가 줄은 `null` */
  amountOriginal: string | null
  /** 기간 안의 달마다 그 달의 월간 비용(원화, `CostExportDto.months` 와 같은 순서). 걸치지 않은 달 · 일회성 · 단가로만 센 계약은 `null` */
  byMonth: (string | null)[]
}

/** 즉시 내보내기 "비용" — 기간 안의 달(`yyyy-mm`, 오래된 순)과 계약마다 한 줄(03-decisions 13-108 · 13-165) */
export type CostExportDto = { months: string[]; rows: CostExportRowDto[] }

/** 소프트웨어 · 플랜의 갱신일(03-flows 13 "플랜별 갱신일") — 즉시 내보내기 "소프트웨어" 의 갱신일 칸 */
export type SoftwareRenewalsDto = {
  /** 플랜 id → 그 플랜의 갱신일(플랜 계약, 없으면 소프트웨어 전체 계약) */
  byPlan: Map<string, string | null>
  /** 소프트웨어 id → 살아 있는 계약 가운데 가장 이른 갱신일(플랜이 없는 소프트웨어의 줄) */
  bySoftware: Map<string, string | null>
}

export type HardwareCardDto = {
  period: string
  heldCount: number
  heldKrw: string
  noPriceCount: number
  /** 구매가가 있는 대수 — 0 이면 원 그래프 대신 "구매가가 적힌 자산이 없습니다 …"(03-decisions 13-152 ③, 리뷰 R-63 사) */
  pricedCount: number
  leaseKrw: string
  /** 교체 예정 — `cost.replacement` 가 숨김이면 null */
  replacement: { label: string; count: number; amountKrw: string; overdue: number } | null
  tabs: CostTabDto[]
}

/** 자산 상세의 "구매 정보"(screens.md "자산 상세", 03-decisions 7-3) */
export type AssetPurchaseInfoDto = {
  assetId: string
  version: number
  /** 어느 값을 썼나 — 계약 연동 · 개별 입력 · 없음 */
  source: 'CONTRACT' | 'MANUAL' | 'NONE'
  amountKrw: string | null
  day: string | null
  /** 계약 연동이면 계약 이름 · 나눈 대수 */
  contracts: { id: string; name: string; assets: number }[]
  /** 개별 입력 칸에 채울 값 — 계약 연동이면 보내지 않는다(숨김) */
  manual: { price: string | null; day: string | null } | null
  canEdit: boolean
}

/** 조직 화면의 조직별 소프트웨어 월 환산 — 하위 조직 포함(U7-1 (ㄱ)) */
export type OrgCostDto = { id: string; name: string; depth: number; people: number; amountKrw: string }

/**
 * 새 계약 폼의 기간 기본값 한 줄(03-flows 12 "계약 기간과 종료일", 리뷰 R-39) — 대상(`소프트웨어 id:플랜 id`, 플랜이 없으면 `소프트웨어 id:`)의
 * 지난 계약에서 되짚은 기간(개월 수). 그 계약이 "직접" 이었으면 `null`.
 */
export type LastContractTermDto = { key: string; term: number | null }

/**
 * 퇴사 정리 상자의 "해제할 계정"(03-decisions 13-161 · 13-179, 리뷰 R-68 · R-94). 줄은 account 의 판정 그대로이고 cost 가 월 비용만 붙인다.
 * **`cost.amount` 를 볼 수 없는 사람에게는 `monthlyKrw` · `totalKrw` 칸 자체가 없다**(절대 규칙 2 — 화면에서 숨기는 것이 아니다).
 * 볼 수 있어도 무료 · 단가 없음 · 환율 없음인 줄은 `monthlyKrw` 가 없고, 금액이 붙은 줄이 없으면 `totalKrw` 도 없다
 */
export type LeaveAccountCostsDto = {
  accounts: {
    id: string
    version: number
    softwareId: string
    softwareName: string
    planName?: string | null
    suspended: boolean
    canRelease: boolean
    /** 그 플랜의 1석 월 단가(원화, 정수 글) */
    monthlyKrw?: string
  }[]
  /**
   * 금액이 붙은 줄의 합을 두 줄로(03-flows 3 "퇴사 정리 합계 나누기", 03-decisions 13-216, 리뷰 R-118) — 해제하면 줄어드는 비용 · 해제해도 나가는
   * 비용(산 시트 안쪽). 0 인 줄은 칸이 없다. 둘의 합은 줄 금액의 합과 같다
   */
  reduceKrw?: string
  keepKrw?: string
}

/**
 * 대시보드 재무 개요(screens "대시보드" 재무 개요, 03-flows 13 "재무 개요와 상세", 03-decisions 13-185, 리뷰 R-98). `cost` 조회 권한이
 * 있을 때만 읽는다. 줄은 그 줄의 공개 설정(갱신 예정 · 미사용 좌석 — `cost.dashSoftware`)이 숨김이면 `null`, 금액 칸은 `cost.amount` 가
 * 숨김이면 **칸 자체가 없다**(절대 규칙 2). 아직 셀 수 없는 줄(감가액 · 잔존가 · 내년 예상 — R-99 · R-101)은 칸이 없다.
 */
export type FinanceOverviewDto = {
  /** 이번 달 'YYYY-MM' */
  period: string
  /**
   * 전체 월간 비용 추이 — 지난 12개월(이번 달 포함). 달마다 소프트웨어 월간 비용 + 하드웨어 감가상각(`cost.dashHardware` 가 보일 때만 —
   * 아니면 소프트웨어만, `parts.hardware` 가 null). `parts` 는 이번 달 구성 막대(리뷰 R-99).
   * 점마다 쌓인 막대의 세 칸(13-211) — 소프트웨어 월 결제 · 연 결제 월분(`cost.dashSoftware` 가 숨김이면 null) · 하드웨어 감가상각(숨김이면 null).
   * 보이는 칸의 합 = `krw`.
   */
  trend: {
    points: { period: string; krw: string; pct: number | null; monthly: string | null; annual: string | null; hardware: string | null }[]
    monthPct: number | null
    parts: { software: string | null; hardware: string | null }
  } | null
  /** 소프트웨어 라이선스 갱신 예정 금액 — 앞으로 12개월 */
  renewals: {
    count: number
    totalKrw?: string
    /** 소프트웨어별 막대 — 금액 순 앞 넷 + "그 외 n건" */
    bars?: { label: string; krw: string; rest: boolean }[]
    /** 가장 가까운 갱신 */
    next: { on: string; name: string; krw?: string } | null
  } | null
  /** 소프트웨어 미사용 좌석 비용(누계) — 단가 플랜의 지난 12개월 */
  idle: {
    plans: number
    totalKrw?: string
    /** 이번 달 — 빈 좌석이 있는 플랜의 쓰는 좌석 · 빈 좌석 */
    usedSeats: number
    idleSeats: number
    /** 결제 주기 나눔(13-182) — 빈 좌석 많은 순 */
    rows: { label: string; seats: number; cycle: 'MONTHLY' | 'ANNUAL'; renewOn: string | null; krw?: string | null }[]
  } | null
  /**
   * 하드웨어 자산 감가액 · 잔존가(리뷰 R-99) — `cost.dashHardware` 가 보일 때만. 금액은 `cost.amount`, 교체 예상가는 `cost.replacement` 도
   * 보일 때만 싣는다. `count` 는 셈에 든 지금 가진 자산, `excluded` 는 셈에서 빠진 대수.
   */
  hardware: {
    count: number
    excluded: number
    costKrw?: string
    accumulatedKrw?: string
    residualKrw?: string
    /** 대분류별 잔존가 막대 — 금액 순 앞 셋 + "그 외" */
    bars?: { label: string; krw: string; rest: boolean }[]
    replacement?: { thisYearKrw: string; nextYearKrw: string }
  } | null
  /**
   * 내년 소프트웨어 라이선스 예상 비용(리뷰 R-101, 03-decisions 13-189) — `cost.dashSoftware` 가 보일 때만. 금액은 `cost.amount` 가 보일 때만.
   * `pct` 는 올해 대비(합계끼리), `top` 은 가장 많이 오르는 소프트웨어와 상승분. 올해 금액이 있는 소프트웨어가 없으면 `count` 0.
   */
  forecast: {
    count: number
    pct: number | null
    thisYearKrw?: string
    nextYearKrw?: string
    top?: { name: string; upKrw: string } | null
  } | null
}

/** 교체 예상가 한 칸(올해 · 내년) — 평균가로 센 대수를 함께 */
export type ReplacementCellDto = { krw?: string; count: number; averaged: number }

/**
 * 하드웨어 자산 감가액 · 잔존가와 교체 예상가 상세(`/finance/hardware`, screens "재무 상세", 리뷰 R-99). `cost` 조회와 `cost.dashHardware` 가
 * 있어야 한다(없으면 404). 금액은 `cost.amount`, 교체 예상가 칸은 `cost.replacement` 가 보일 때만 싣는다(절대 규칙 2).
 * 줄은 분류 — 전체면 대분류마다, 대분류를 고르면 그 아래 말단 분류마다.
 */
export type HardwareFinanceDto = {
  period: string
  thisYear: string
  nextYear: string
  /** 거르기의 대분류 — 자산이 하나라도 있는 것만 */
  categories: { id: string; name: string }[]
  /** 고른 대분류(없으면 전체) */
  category: string | null
  rows: {
    key: string
    label: string
    /** 내용연수(년) — 줄 안 자산의 분류 연수가 다르면 "3 ~ 5" */
    years: string | null
    count: number
    costKrw?: string
    accumulatedKrw?: string
    residualKrw?: string
    thisYear?: ReplacementCellDto
    nextYear?: ReplacementCellDto
    /** 자산 목록으로 갈 때 거를 말단 분류 */
    classIds: string[]
  }[]
  totals: { count: number; costKrw?: string; accumulatedKrw?: string; residualKrw?: string }
  replacement: { thisYearKrw?: string; nextYearKrw?: string; thisYearCount: number; nextYearCount: number } | null
  loss: { count: number; krw?: string }
  excluded: number
  /**
   * "계산 제외 n대" 를 펼친 한 쪽(50건) — 자산 이름 · 빠진 것(구매가 없음 · 취득일 없음 · 내용연수 없음)(03-decisions 13-199 ②). 숫자를 센
   * 함수(`bookTotals`)가 같이 만든다 — 모든 쪽의 줄 수 합 = `excluded`. 순서는 빠진 항목이 적은 순, 같으면 이름 순(13-363 ⑤).
   * 펼치지 않았으면 비어 있다(13-363 ② — 처음에는 숫자만 보낸다). 자산 조회 범위 그대로다(자산 조회 권한이 없으면 화면이 404)
   */
  excludedRows: { id: string; name: string; missing: ('price' | 'day' | 'life')[] }[]
  /** 펼친 쪽의 범위(13-363 ③). 펼치지 않았으면 null */
  excludedRange: PageRange | null
}

/**
 * 소프트웨어 라이선스 갱신 예정 금액 상세(`/finance/renewals`, screens "재무 상세", 03-flows 13 표 "갱신 예정 금액", 리뷰 R-100). `cost` 조회와
 * `cost.dashSoftware` 가 있어야 한다(없으면 404). 금액은 `cost.amount` 가 보일 때만 싣는다(절대 규칙 2) — 없으면 꺾은선도 없다.
 */
export type RenewalsFinanceDto = {
  /** 앞으로 몇 개월(12 · 6) */
  range: 12 | 6
  /** 구분 — 전체 · 원화 계약 · 외화 계약 */
  currency: 'all' | 'krw' | 'fx'
  totalKrw?: string
  /** 가장 큰 달 — 그달 금액과 그달 가장 큰 소프트웨어 */
  peak: { period: string; name: string; krw?: string } | null
  /** 이번 달부터 기간 끝 달까지 — 그달 금액 · 누계 · 그달 갱신하는 소프트웨어 이름(금액 큰 순) */
  months: { period: string; krw?: string; cumulative?: string; names: string[] }[]
  rows: {
    contractId: string
    on: string
    softwareId: string | null
    name: string
    plan: string | null
    /** 사용 팀 — 둘까지는 이름, 셋부터 "n개 팀"(좌석 쓰는 사람의 직속 조직) */
    teams: string | null
    /** 좌석 쓰는 계정 수 — `software.seats` 가 보일 때만 */
    seats?: number
    krw?: string
    /** 외화 계약이면 그 통화 — 꼬리표 "예상 · USD 최근 환율" */
    currency: string | null
  }[]
}

/**
 * 소프트웨어 미사용 좌석 비용 상세(`/finance/idle-seats`, screens "재무 상세", 03-flows 13 표 "미사용 좌석 비용(누계)", 리뷰 R-100). `cost` 조회와
 * `cost.dashSoftware` 가 있어야 한다. 셀 좌석(`software.seats`)이 숨김인 플랜은 넣지 않는다. 금액은 `cost.amount` 가 보일 때만.
 */
export type IdleSeatsFinanceDto = {
  /** 최근 몇 개월(12 · 6 · 3) */
  months: 12 | 6 | 3
  /** 기록이 고른 기간보다 짧으면 기록이 있는 달 수 — "기록 시작 후 n개월분" */
  recorded: number | null
  totalKrw?: string
  /** 이번 달 미사용 좌석 합 */
  idleSeats: number
  /** 달마다 미사용 좌석 비용 — 쌓인 막대의 두 칸(13-211): 플랜을 덮는 계약이 월 결제인 몫 · 연 결제 월분(합 = `krw`) */
  /** `recorded` 가 false 면 미사용 기록이 시작되기 전 달 — 막대 · 금액 없이 "기록 없음"(13-233 ①, 머리 "기록 시작 후 n개월분" 과 같은 기준) */
  trend: { period: string; krw: string; monthly: string; annual: string; recorded: boolean }[] | null
  /**
   * 그래프 아래 — 이번 달 미사용 비용과 플랜별 줄(03-decisions 13-207). 금액이 보일 때만. 줄은 지금 미사용 좌석이 있는 플랜 전부(합치지 않음),
   * 이번 달 금액 큰 순. 금액은 아래 표 · 그래프와 같은 셈(미사용 좌석 × 이번 달 1석 단가, 환율이 없으면 null). `cleanup` 은 이어진 달 3개월 이상.
   */
  now?: {
    krw: string
    rows: { softwareId: string; planId: string; label: string; idle: number; krw: string | null; cleanup: boolean }[]
  }
  plans: {
    softwareId: string
    planId: string
    label: string
    teams: string | null
    /** 이번 달 — 사용 · 미사용 · 상한 */
    used: number
    idle: number
    cap: number | null
    /** 이어진 달 — 미사용이 이번 달까지 끊기지 않은 달 수 */
    streak: number
    /** 이번 달 1석 월 단가(원화, 환율이 없으면 null) */
    seatKrw?: string | null
    /** 고른 기간 누계 */
    krw?: string
  }[]
}

/**
 * 팀별 1인당 소프트웨어 월간 비용 상세(`/finance/team-cost`, screens "재무 상세", 03-flows 13 표 "팀별 1인당 월 비용", 리뷰 R-100). `cost` 조회와
 * `cost.dashSoftware` 가 있어야 한다. 금액은 `cost.amount` 가 보일 때만. 팀은 사람 몫이 있거나 지금 재직 인원이 있는 직속 조직.
 */
export type TeamCostFinanceDto = {
  months: 3 | 6 | 12
  /** 고른 팀(없으면 전체) */
  team: string | null
  teams: { id: string; name: string }[]
  periods: string[]
  rows: {
    orgId: string
    name: string
    /** 지금 재직 인원(퇴사 제외) */
    people: number
    /** 달마다 1인당(원 단위 내림) — 인원이 0 이면 null */
    perHead?: (string | null)[]
    /** 이번 달 팀 몫 합 */
    totalKrw?: string
    /** 이번 달 팀 몫의 두 칸(13-211) — 월 결제 · 연 결제 월분(합 = `totalKrw`) */
    monthlyKrw?: string
    annualKrw?: string
    /** 이번 달 1인당의 전월 대비 % — 금액과 같은 판정 */
    pct?: number | null
  }[]
}

/** 예상 인상률의 근거(03-flows 13, 03-decisions 13-189) — 관리자 값 · 이 소프트웨어 갱신 기록 · 회사 평균 · 소비자물가 · 없음 */
export type RaiseSourceDto = 'ADMIN' | 'CHAIN' | 'COMPANY' | 'CPI' | 'NONE'

/**
 * 내년 소프트웨어 라이선스 예상 비용 상세(`/finance/forecast`, screens "재무 상세", 03-flows 13 표 "내년 예상 비용", 리뷰 R-101). `cost` 조회와
 * `cost.dashSoftware` 가 있어야 한다. 금액은 `cost.amount` 가 보일 때만. 줄은 이번 달 월간 비용이 있는 소프트웨어 — 내년 예상이 큰 순.
 */
export type ForecastFinanceDto = {
  /** 내년(기준 연도) */
  year: number
  /** 가장 최근 소비자물가 — 기준 달 "소비자물가 YYYY/MM". 받은 적이 없으면 null */
  cpi: { period: string; rate: number } | null
  rows: {
    softwareId: string
    name: string
    /** 이번 달 몫이 있는 플랜 이름(" · " 로 잇는다). 없으면 null */
    plan: string | null
    /** 예상 인상률(%, 소수 한 자리) */
    pct: number
    source: RaiseSourceDto
    /** 줄을 누르면 가는 곳 — 이 소프트웨어 가장 최근 계약의 연도별 비용. 계약이 없으면(단가 플랜만) null */
    contractId: string | null
    /** 올해 금액 = 이번 달 월간 비용 × 12 */
    thisYearKrw?: string
    nextYearKrw?: string
  }[]
  thisYearKrw?: string
  nextYearKrw?: string
  /** 합계끼리의 올해 대비 % — 금액과 같은 판정 */
  pct?: number | null
}

/**
 * 소프트웨어 상세 · 수정의 "내년 예상 인상률(%)" 칸(screens "다른 화면에 더하는 칸", 리뷰 R-101) — `cost.amount` 가 보일 때만.
 * `admin` 은 관리자가 적은 값(없으면 null), `auto` 는 관리자 값을 비웠을 때 쓰는 값과 근거("자동 — 근거 이름 n%").
 */
export type SoftwareRaiseDto = {
  admin: number | null
  auto: { pct: number; source: RaiseSourceDto }
  /** 이 사람이 지금 이 칸을 쓸 수 있는가 — 관리 책임자는 자동 값이 없을 때만(03-decisions 13-221 · 리뷰 R-122). 거짓이면 "자동 — 근거 이름 n%" 를 읽기만 */
  editable: boolean
  /**
   * 소프트웨어 상세 요약 줄 "내년 예상 인상률" 칸에 "입력" 버튼을 두는가(03-decisions 13-225 · 리뷰 R-125) — 입력할 수 있는 관리 책임자
   * (`raiseWriteOf` 가 `noAuto` 이고 자동 값이 없음)에게만. 비용 수정 권한자(`any`)는 거짓 — 지금처럼 "소프트웨어 수정" 칸에서 입력한다
   */
  summaryInput: boolean
}

/** 구매 정보 가져오기 미리보기(03-flows 14-2, 리뷰 R-192) — 건수 줄 · 오류 줄 · 판정 지문. 저장하지 않는다 */
export type PurchaseImportPreviewDto = {
  counts: { updated: number; unchanged: number; contract: number; error: number }
  errors: { rowNo: number; reasons: string[] }[]
  fingerprint: string
}

/** 적용 결과 — 판정이 미리보기와 달라졌으면 적용하지 않고 새 미리보기를 돌려준다 */
export type PurchaseImportApplyDto =
  | { applied: true; counts: PurchaseImportPreviewDto['counts'] }
  | { applied: false; preview: PurchaseImportPreviewDto }

/**
 * 계약 상세의 클라우드 자동 반영 상태(03-flows 38 · 13-342 · 리뷰 R-288) — 연동 계정이 걸린 월 단위 계약만.
 * 머리 태그 "자동 반영 · AWS …9012"(title 마지막 수집, 실패면 주황), 이번 달 추정 금액(청구 통화 그대로 — 합계 · 내보내기에 넣지 않음)
 */
export type ContractCloudDto = {
  accountTail: string
  lastOkAt: string | null
  failed: boolean
  /** 수집 실패면 확정분을 읽지 못한 달(지난달) — 달별 표의 그 칸에 주황 "수집 실패" */
  failedPeriod: string | null
  estimate: { period: string; amount: string; currency: string } | null
}

/** 계약 등록 · 수정 "연동 계정" 선택 칸의 값 — 다른 계약에 걸린 계정은 그 계약 이름과 함께(비활성 · 이유는 title). 수정 화면은 `takenId` 가 자기면 고를 수 있다 */
export type CloudAccountOptionDto = { accountId: string; alias: string | null; takenBy: string | null; takenId: string | null }
export type CloudAccountOptionsDto = { options: CloudAccountOptionDto[]; suggest: { contractId: string; accountId: string } | null }
