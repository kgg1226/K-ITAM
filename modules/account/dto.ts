// 화면과 주고받을 값의 모양. 서버는 여기 적힌 필드만 보낸다 — 절대 규칙 2.
// 금액 칸은 canSeeCost 가 거른다. 없는 것과 0 을 구분할 수 있게 undefined 로 뺀다.

export type SoftwareType = 'SAAS' | 'INTERNAL' | 'PACKAGE'
export type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'RELEASED'

/** 라이선스의 종류. "등급" 이라 부르지 않는다 — CIA 등급과 섞인다. */
export type PlanDto = {
  id: string
  version: number
  softwareId: string
  name: string
  /** null 이면 좌석 상한이 없다. 화면은 막대를 그리지 않고 이용자 수만 적는다. */
  seatTotal: number | null
  /** 금액이므로 비용 권한이 없으면 아예 오지 않는다. */
  unitPrice?: string | null
  currency: string | null
  order: number
  /** consumesSeat 가 켜진 활성 계정 수. 상한과 견주는 숫자다. */
  used: number
  /**
   * 그 플랜을 쓰는 활성 계정 수. 좌석을 세지 않는 계정까지 포함한다.
   * 뷰어처럼 상한이 없는 플랜에서 화면이 보여줄 숫자가 이것이다 —
   * `used` 를 쓰면 뷰어가 늘 0 명으로 보인다.
   */
  members: number
  /** 상한을 넘긴 수. 0 이면 넘지 않았다. 상한이 없으면 늘 0 이다. */
  over: number
}

export type SoftwareDto = {
  id: string
  version: number
  name: string
  vendor: string | null
  type: SoftwareType
  note: string | null
  /** 플랜별 좌석. 상한이 없는 플랜도 들어온다. */
  plans: PlanDto[]
  /** 해제되지 않은 계정 수 (좌석 소비 여부와 무관). 관리 전용 계정까지 센다. */
  accountCount: number
}

export type AccountDto = {
  id: string
  version: number
  softwareId: string
  softwareName: string
  planId: string | null
  planName: string | null
  personId: string | null
  personName: string | null
  isAdmin: boolean
  consumesSeat: boolean
  isShared: boolean
  sharedAccountResponsibleId: string | null
  sharedAccountResponsibleName: string | null
  /**
   * 그 서비스에서의 계정 식별자. 남의 계정은 관리자에게만 온다 — 07-permissions.
   * 없는 것과 가려진 것을 구분할 수 있게 필드를 아예 뺀다.
   */
  loginId?: string | null
  status: AccountStatus
}

/**
 * 퇴사자가 아직 들고 있는 계정. 비어야 정상인 목록이다.
 * 정지된 계정도 올라온다 — 정지는 원장 안의 표시일 뿐 SaaS 쪽 계정은 남아 있다.
 */
export type ReclaimRowDto = {
  accountId: string
  /** 목록에서 바로 해제를 누를 수 있게 함께 보낸다 — 함정 22. */
  version: number
  softwareName: string
  planName: string | null
  /** SaaS 쪽에서 무엇을 지울지 알려면 필요하다. 이 목록은 관리자만 본다. */
  loginId: string | null
  status: AccountStatus
  personId: string
  personName: string
  /**
   * 할 일이 다르다. `HOLDER_LEFT` 는 계정을 지우고 해제하는 일,
   * `RESPONSIBLE_LEFT` 는 책임자를 새로 지정하는 일이다 — 03-flows 10.
   */
  reason: 'HOLDER_LEFT' | 'RESPONSIBLE_LEFT'
}

/** 공용계정 접근 가능자 기록. 시점마다 쌓인다 — 현재 명단을 덮어쓰지 않는다. */
export type AccessRecordDto = {
  id: string
  accountId: string
  personId: string
  personName: string
  recordedAt: string
  recordedBy: string
}

/** 계정을 할당한 결과. 좌석을 넘겼으면 막지 않고 알려준다. */
export type AssignResultDto = {
  id: string
  /** 상한을 넘겼으면 넘긴 수. 0 이면 넘지 않았다. */
  over: number
}

/** 플랜 하나의 좌석. cost 가 현황 화면의 막대를 그릴 때 쓴다. */
export type SeatCountDto = {
  planId: string
  name: string
  /** null 이면 상한이 없다. 막대를 그리지 않고 이용자 수만 적는다. */
  seatTotal: number | null
  used: number
  over: number
}
