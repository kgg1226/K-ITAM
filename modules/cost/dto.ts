// 화면과 주고받을 값의 모양. 비용은 조회 자체가 ADMIN 이상이므로
// 금액 칸을 따로 거르지 않는다 — 이 모듈의 dto 를 받는 사람은 이미 비용 권한이 있다.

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
  renewDate: string | null
  autoRenew: boolean
  terminatedAt: string | null
  archivedAt: string | null
  targets: TargetDto[]
  /** 결제 건수. 0 이 아니면 지울 수 없다. */
  paymentCount: number
  /** 갱신일까지 남은 날. 지난 건은 음수. 해지·보관된 계약은 null. */
  renewDays: number | null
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
  contract: ContractRowDto
  /** 그달 월 환산(원). 그달 월 환산이 없고 결제만 있으면 null */
  accrualKrw: string | null
  accrualNote: string | null
  /** 그달 결제 합(원) */
  paidKrw: string
}
