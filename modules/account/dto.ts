import type { IntegrationStatus } from '@/core/domain/integration'
// 화면과 주고받을 값의 모양. 서버는 여기 적힌 필드만 보낸다 — 절대 규칙 2.
// 정보 공개 범위(07-permissions, 단계 U-4)로 숨긴 칸은 undefined 로 뺀다 — 없는 것 · 0 과 숨긴 것을 가른다.
// 열쇠는 이 모듈의 visibility.ts 에 있다.
import type { PersonSubParts } from '@/modules/directory/reads'

export type SoftwareType = 'SAAS' | 'INTERNAL' | 'PACKAGE'
export type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'RELEASED'

/** 라이선스의 종류. "등급" 이라 부르지 않는다 — CIA 등급과 섞인다. */
export type PlanDto = {
  id: string
  version: number
  softwareId: string
  /** 플랜 이름 — `software.plan` 이 숨김이면 없다. */
  name?: string
  /** null 이면 좌석 상한이 없다. 화면은 막대를 그리지 않고 이용자 수만 적는다. 아래 넷은 `software.seats` 가 숨김이면 없다. */
  seatTotal?: number | null
  /** 플랜 단가 — `software.planPrice`(항목 `cost`, 기본 숨김)가 숨김이면 없다(05-questions U4-4). */
  unitPrice?: string | null
  /**
   * 단가 기준 — 그 단가가 몇 달 치인가(1 · 3 · 6 · 12 · 24 ~ 120, 03-decisions 13-66). 단가와 함께 오고 함께 빠진다.
   * 월 단가는 화면이 `core/domain/plan-price.ts` 의 `monthlyUnitPrice` 로 센다
   */
  unitPriceMonths?: number | null
  currency: string | null
  order: number
  /**
   * 기본 플랜인가(02-data-model `license_plan.isDefault`, 03-decisions 13-123, 리뷰 R-38) — 소프트웨어 등록 · 수정 칸이 이 플랜의 상한 · 단가를
   * 보이고, 플랜을 처음 더할 때 "기본 플랜의 계정을 옮길까요?" 를 묻는다
   */
  isDefault: boolean
  /** consumesSeat 가 켜진 활성 계정 수. 상한과 견주는 숫자다. */
  used?: number
  /**
   * 그 플랜을 쓰는 활성 계정 수. 좌석을 세지 않는 계정까지 포함한다.
   * 뷰어처럼 상한이 없는 플랜에서 화면이 보여줄 숫자가 이것이다 —
   * `used` 를 쓰면 뷰어가 늘 0 명으로 보인다.
   */
  members?: number
  /** 상한을 넘긴 수. 0 이면 넘지 않았다. 상한이 없으면 늘 0 이다. */
  over?: number
}

export type SoftwareDto = {
  id: string
  version: number
  name: string
  vendor: string | null
  type: SoftwareType
  note: string | null
  /** 전사 공통 — 모든 재직자의 기본 라이선스로 본다(02-data-model, 단계 U-8). 직무 기본 라이선스 목록에서 빠진다 */
  companyWide: boolean
  /** 플랜별 좌석. 상한이 없는 플랜도 들어온다. */
  plans: PlanDto[]
  /** 해제되지 않은 계정 수 (좌석 소비 여부와 무관). 관리 전용 계정까지 센다. `software.seats` 가 숨김이면 없다. */
  accountCount?: number
  /**
   * 관리 책임자(03-decisions U-9). `software.manager` 가 숨김이면 칸이 없고, 맡은 사람이 없으면 null.
   * 맡은 사람이 퇴사했으면 `left` — "관리 책임자 재지정 필요"(05-questions U5-7).
   */
  manager?: SoftwareManagerDto | null
  /** 이관을 기다리는 사람(03-decisions 8-3). 위와 같은 공개 범위를 따른다. `sub` 는 같은 이름일 때만(리뷰 R-57) */
  managerPending?: { name: string; sub?: PersonSubParts } | null
  /** 이 사람이 이 소프트웨어에 할 수 있는 것 — 판정은 서버가 한다(07-permissions). 화면은 이것으로 단추를 고른다 */
  can: { manage: boolean; assignManager: boolean; acceptManager: boolean; seePlanPrice: boolean }
  /**
   * 가장 늦은 보안 검토(03-flows 35, 13-285 · 리뷰 R-239) — 상세(`getSoftware`)만 싣는다. 기록이 없으면 null. 조건 내용 · 기록한 사람은 싣지 않는다.
   * 기록 권한은 `can.manage`(할당과 같은 사람)
   */
  review?: SoftwareReviewDto | null
}

/** 보안 검토 한 줄 — `day` 는 한국 날짜 `YYYY-MM-DD`, `hasFile` 이면 날짜가 다운로드 링크 */
export type SoftwareReviewDto = { id: string; day: string; result: 'APPROVED' | 'CONDITIONAL' | 'ON_HOLD'; hasFile: boolean }

/**
 * `id` 는 이름과 같은 판정으로 싣는다 — 이름이 가려지면 칸째 없다(rulebook 04-ui "연결 이동"). `sub` 는 같은 이름의 사람이 둘 이상일
 * 때만 "조직 · 직책"(screens "사람 이름 옆 보조 글", 리뷰 R-57) — 상세 머리는 "(조직)" 자리에, 소프트웨어 현황은 이름 옆에 그린다
 */
export type SoftwareManagerDto = { id: string; name: string; orgName: string | null; left: boolean; sub?: PersonSubParts }

/**
 * 퇴사 정리 상자의 "해제할 계정" · "맡은 것"(조각 `person.leave`, 03-decisions 13-161 · 리뷰 R-68) — 그리는 칸만.
 * - `accounts` — 사용자가 그 사람인 해제 전 계정(비활성 포함). `planName` 은 플랜 이름이 보일 때만(빈 글자면 기본 플랜 하나뿐 — 13-127).
 *   `canRelease` 는 그 소프트웨어의 계정을 해제할 수 있을 때(`software` 수정 또는 관리 책임자) — 아니면 단추 없이 줄만.
 * - `handovers` — 관리 책임자인 소프트웨어 · 책임자인 공용 계정. `pendingName` 은 이미 이관을 기다리는 사람.
 * - `handoverSkip` — "인수자 지정" 후보에서 뺄 사람(떠나는 사람)의 id. 지정할 수 있을 때(최고 관리자, 03-decisions 8-3)만 온다. 없으면 버튼이 없다.
 *   후보는 화면이 찾을 때 불러온다(검색형 사람 선택, 13-362 · 리뷰 R-280)
 */
export type LeaveAccountsDto = {
  /**
   * 해제할 계정. `planId` 는 화면에 그리지 않는다 — 줄의 월 비용을 셀 `cost`(층 2)가 `reads` 로 받아 그 플랜의 1석 월 단가를 찾는 열쇠다
   * (03-decisions 13-179 · 리뷰 R-94). `seatCounted` 도 화면에 그리지 않는다 — 그 계정이 셈에 드는 좌석(활성 · `consumesSeat`, 03-flows 13 좌석 집계와
   * 같은 기준)인지로, 아니면 `cost` 가 줄 금액을 붙이지 않는다(03-decisions 13-196 · 리뷰 137). 이 묶음은 `cost` 의 조각이 그린다
   */
  accounts: { id: string; version: number; softwareId: string; softwareName: string; planId: string | null; seatCounted: boolean; planName?: string | null; suspended: boolean; canRelease: boolean }[]
  handovers: { kind: 'software' | 'shared'; id: string; label: string; pendingName?: string }[]
  handoverSkip: string | null
}

export type AccountRequestKind = 'ASSIGN' | 'RELEASE'
export type AccountRequestStatus = 'PENDING' | 'DONE' | 'REJECTED' | 'CANCELLED'

/** 처리 대기 상자의 요청 한 줄(03-flows 21). 처리하는 사람(관리 책임자 · `software` 수정)만 받는다. */
export type PendingRequestDto = {
  id: string
  kind: AccountRequestKind
  /** 요청한 사람 — `software.holder` 가 이 사람에게 숨김이면 "—" */
  personName: string
  /** 요청한 사람의 id — 이름이 보일 때만(이름 링크, step-U U-12k) */
  personId?: string
  /** 요청한 사람의 "조직 · 직책" — 이름이 보이고 같은 이름의 사람이 둘 이상일 때만(리뷰 R-57) */
  personSub?: PersonSubParts
  planId: string | null
  planName: string | null
  /** 해제 요청이 가리키는 계정 */
  account: { planName: string | null; loginId: string | null } | null
  reason: string | null
  requestedAt: string
  /** 처리하는 사람 자신의 요청인가 — 처리 사유가 필수다(03-decisions 8-4) */
  self: boolean
  /** 직무 기본으로 시스템이 만든 요청인가 — "직무 기본 · 자동" 꼬리표(03-decisions 7-9) */
  source: 'SELF' | 'JOB_DEFAULT'
  /** 직무 기본 요청의 직무 이름 · 직무 지정일 — `person.job` 이 보일 때만(05-questions U8-3) */
  job?: { name: string | null; assignedOn: string | null }
}

/** 내 요청 — 상태와 처리 결과만. 관리 권한이 없는 사람에게는 상자 대신 이것이 보인다(screens.md). */
export type MyRequestDto = {
  id: string
  kind: AccountRequestKind
  status: AccountRequestStatus
  planName: string | null
  reason: string | null
  requestedAt: string
  handledAt: string | null
  handleNote: string | null
}

/** 소프트웨어 상세의 요청 묶음 하나 — 처리 대기 상자 · 내 요청 · 반납할 내 계정. */
export type RequestBoxDto = {
  canManage: boolean
  pending: PendingRequestDto[]
  /** 퇴사자의 활성 계정 — 요청 줄을 만들지 않고 상자에 함께 보인다(02-data-model, 03-flows 21) */
  reclaims: ReclaimRowDto[]
  mine: MyRequestDto[]
  /** 반납 요청에서 고를 내 계정(해제되지 않은 것) */
  myAccounts: { id: string; planName: string | null; loginId: string | null }[]
  /** 상자 아래 한 줄의 관리 책임자 이름 — 없거나 숨김이면 null */
  managerName: string | null
  /**
   * 그 이름의 "조직 · 직책" 글자 — 같은 이름의 사람이 둘 이상일 때만(리뷰 R-57). 문장 안이라 링크 없이 글자로 잇는다(`personSubText`).
   * 이름이 null 이면 없다
   */
  managerSubText?: string
}

export type AccountDto = {
  id: string
  version: number
  softwareId: string
  softwareName: string
  planId: string | null
  /** 플랜 이름 — `software.plan` 이 숨김이면 없다. */
  planName?: string | null
  personId: string | null
  personName: string | null
  /** 같은 이름의 사람이 둘 이상일 때만 이름 옆 "조직 · 직책"(03-decisions 13-135 · 리뷰 R-54) — 계정 관리 목록에서만 싣는다 */
  personSub?: PersonSubParts
  isAdmin: boolean
  consumesSeat: boolean
  isShared: boolean
  sharedAccountResponsibleId: string | null
  sharedAccountResponsibleName: string | null
  /** 공용 계정 책임자의 "조직 · 직책" — 같은 이름일 때만, 공용 계정 카드에서만 싣는다(`withResponsibleSub`, 리뷰 R-57) */
  responsibleSub?: PersonSubParts
  /**
   * 그 서비스에서의 계정 식별자. 남의 계정은 `software` 조회 권한자에게만 온다 — 07-permissions.
   * 공용 계정은 `shared.loginId` 를 따른다(책임자는 관리 책임자 칸 — 05-questions X-7).
   * 없는 것과 가려진 것을 구분할 수 있게 필드를 아예 뺀다.
   */
  loginId?: string | null
  status: AccountStatus
  /** 할당일 — 계정을 만든 날(`software_account.createdAt`, 한국 날짜 YYYY-MM-DD). 소프트웨어 상세 계정 표의 열(03-decisions 13-36) */
  assignedOn: string
  /**
   * 사용자의 이메일 · 직무 이름 — 소프트웨어 상세 계정 표만 싣는다(`listAccounts` 의 `withPerson`, 13-36). directory 가
   * `person.email` · `person.job` 공개 범위로 거른 값이라 숨김이면 필드째 없다. 직무가 없는 사람은 `personJob: null`.
   */
  personEmail?: string
  personJob?: string | null
  /**
   * 회수할 계정인가 — 회수 대기(`listReclaimPending`) · 필터 버튼 "확인 필요" 와 같은 기준(03-decisions 13-4).
   * `HOLDER_LEFT` 는 사용자가 퇴사(해제할 일), `RESPONSIBLE_LEFT` 는 공용 계정 책임자가 퇴사(책임자를 새로 정할 일). 해제됨은 늘 `null`.
   * 계정 목록의 상태 칸 "회수 필요" 와 행 끝 버튼이 쓴다(U-12d, S-6). 사람의 퇴사 여부가 드러나므로 모든 계정을 보는 사람
   * (`canReadAllAccounts` — 회수 대기 묶음과 같은 범위)에게만 싣고, 그 밖에는 늘 `null` 이다.
   */
  reclaim: 'HOLDER_LEFT' | 'RESPONSIBLE_LEFT' | 'SEAT_MISSING' | null
  /** 업무 도구 자동 반영으로 들어온 할당(03-flows 41 · 리뷰 R-293) — 회색 "자동" 태그. 직접 수정했거나 사람이 넣었으면 없다 */
  auto?: { provider: 'GOOGLE' | 'MICROSOFT'; syncedAt: string | null }
  /**
   * 공용 계정에만 — 이관을 기다리는 책임자와 서버가 판정한 것(03-decisions 8-3, 단계 U-5b). `record` 는 접근자 명단 기록
   * (`software` 수정 또는 그 계정의 관리 책임자), 나머지는 책임자 지정 · 이관 확인.
   */
  shared?: {
    /**
     * `sub` 는 위 `responsibleSub` 와 같다 — 같은 이름일 때만, 공용 계정 카드에서만(리뷰 R-57).
     * `byCreator` — 이 지정이 공용 계정을 **만들며** 고른 것인가(아니면 최고 관리자의 지정). 받는 사람 상자의 문장이 이것을
     * 따른다(리뷰 R-76 나). 지정 사유 원문은 싣지 않는다.
     */
    pending: { name: string; sub?: PersonSubParts; byCreator: boolean } | null
    can: { record: boolean; assignManager: boolean; acceptManager: boolean }
  }
}

/**
 * 퇴사자가 아직 들고 있는 계정. 비어야 정상인 목록이다.
 * 정지된 계정도 올라온다 — 정지는 원장 안의 표시일 뿐 SaaS 쪽 계정은 남아 있다.
 */
/**
 * 소프트웨어 상세의 계정 목록 한 쪽(03-decisions 13-64, 리뷰 R-37) — 플랜 칩 · 검색으로 거르고 20명씩 나눈다.
 * 칩의 건수(`counts`)는 검색 · 쪽과 관계없이 전체다.
 */
export type SoftwareAccountPageDto = {
  /** 지금 쪽의 계정 */
  rows: AccountDto[]
  /** 칩 · 검색으로 거른 건수 */
  total: number
  /** 받아들인 쪽 번호(1 부터) — 넘친 번호는 마지막 쪽 */
  page: number
  /** 받아들인 칩 — `all` · `shared` · `none` · 플랜 id. 모르는 값은 `all` */
  chip: string
  /** 받아들인 검색어(앞뒤 공백 뺌) */
  q: string
  counts: { all: number; shared: number; noPlan: number; byPlan: Record<string, number> }
  /** 칩 · 검색으로 거른 목록 **전체**(쪽과 관계없이)에서 고를 수 있는 계정 — 쪽을 넘는 선택과 직무로 고르기가 쓴다 */
  pool: AccountPickDto[]
}

/**
 * 계정 목록에서 **고를 수 있는 계정의 가벼운 목록** 한 줄(03-decisions 13-82, 리뷰 R-37) — 해제되지 않은 개인 계정만 든다
 * (공용 계정은 고르지 않는다). 소프트웨어 상세의 계정 목록이 20명씩 나뉘어, 다른 쪽에 있는 계정을 고르고 풀려면 이것이 있어야 한다.
 * **이름 · 로그인 아이디 · 이메일은 담지 않는다** — 고르고 푸는 데 필요한 값만이다(절대 규칙 2). 칸을 더하면 dto 테스트가 빨개진다.
 */
export type AccountPickDto = {
  id: string
  /** 직무로 고르기가 그 직무의 재직자(`JobRolePickDto.activePersonIds`)와 맞춰 본다 */
  personId: string
  /** 일괄 처리 막대의 플랜별 수 */
  planId: string | null
  /** 해제 요청에 함께 보낸다 — 지금 쪽에 없는 계정도 풀 수 있게(함정 22) */
  version: number
}

export type ReclaimRowDto = {
  accountId: string
  /** 목록에서 바로 해제를 누를 수 있게 함께 보낸다 — 함정 22. */
  version: number
  softwareName: string
  planName: string | null
  /** SaaS 쪽에서 무엇을 지울지 알려면 필요하다. 이 목록은 관리자만 본다. */
  loginId: string | null
  status: AccountStatus
  /** 이름과 같은 판정으로 싣는다 — 소프트웨어 상세의 회수 줄에서 이름이 가려지면 id 도 없다(rulebook 04-ui "연결 이동") */
  personId?: string
  personName: string
  /** 소프트웨어 상세 요청 상자의 회수 줄만 — 이름이 보이고 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) */
  personSub?: PersonSubParts
  /**
   * 할 일이 다르다. `HOLDER_LEFT` 는 계정을 지우고 해제하는 일,
   * `RESPONSIBLE_LEFT` 는 책임자를 새로 지정하는 일이다 — 03-flows 10.
   */
  /** `SEAT_MISSING` 은 업무 도구 자동 반영의 "연동에 없음"(03-flows 41) — 공급자 배정에 없는데 직접 넣었거나 수정한 할당 */
  reason: 'HOLDER_LEFT' | 'RESPONSIBLE_LEFT' | 'SEAT_MISSING'
}

/** 공용계정 접근 가능자 기록. 시점마다 쌓인다 — 현재 명단을 덮어쓰지 않는다. */
export type AccessRecordDto = {
  id: string
  accountId: string
  personId: string
  personName: string
  /** 같은 이름의 사람이 둘 이상일 때만 이름 옆 "조직 · 직책"(리뷰 R-57) */
  personSub?: PersonSubParts
  recordedAt: string
  recordedBy: string
}

/** 계정을 할당한 결과. 시트 상한을 넘게 되면 service 가 거절하므로 넘긴 수는 없다(13-223). */
export type AssignResultDto = {
  id: string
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

/** 직무 하나와 그 직무의 재직자. 직무로 고르면 이 사람들이 골라진다(03-flows 10 "여러 건을 한 번에"). */
export type JobRolePickDto = {
  jobRoleId: string
  name: string
  /** `ACTIVE` 인 사람만. 휴직자는 계정을 그대로 두는 사람이라 넣지 않는다. */
  activePersonIds: string[]
}

/** 직무로 선택이 칩으로 더할 그 직무의 재직자(13-367 ⑤) — 이름과 조직만 */
export type JobRolePeopleDto = { rows: { id: string; name: string; orgName: string | null; status: 'ACTIVE' }[] }

/**
 * 할당 묶음이 고를 수 있는 것. 소프트웨어 현황·상세와 계정 관리가 모두 이것 하나를 받는다.
 * 이메일은 담지 않는다 — 고르는 데 이름이면 된다(절대 규칙 2).
 */
export type AssignChoicesDto = {
  /*
   * 계정을 줄 수 있는 사람(퇴사자를 뺀 재직자와 휴직자)은 싣지 않는다 — 할당 칸이 검색형 여러 사람 칸으로 찾는다
   * (03-decisions 13-367 ⑤, `/api/directory/people?pick=assignable`). 직무로 선택은 `/api/account/job-role-people` 로 이름을 받는다.
   */
  /** 재직자가 한 명이라도 있는 직무. 이름 순. */
  jobRoles: JobRolePickDto[]
  /** 재직자 가운데 직무가 없어 직무로 고를 수 없는 사람 수. */
  activeWithoutJobRole: number
  /** 휴직자 수. 직무로 고르지 않는다 — 이름으로는 고를 수 있다. */
  onLeave: number
  /**
   * 시트 상한 줄의 [시트 추가] 를 보일지 — `software` 수정 권한(플랜을 고칠 수 있는 사람)에게만(03-decisions 13-223).
   * 관리 책임자 자격으로만 할당하는 사람에게는 `false` 다
   */
  canEditPlan: boolean
}

/**
 * 좌석 사용자 이름 — `software.holder` 를 공개하면 소프트웨어 상세에 보인다(05-questions U4-2 (나)).
 * **로그인 아이디 · 관리자 여부는 담지 않는다** — 누가 쓰는지만 보인다. 공용 계정은 사람이 아니라 넣지 않는다.
 */
export type SeatHolderDto = {
  planId: string | null
  /** `software.plan` 이 숨김이면 없다. */
  planName?: string | null
  /** 이름 링크(step-U U-12k). 이름이 숨김이면 목록째 비므로 id 도 없다 */
  personId: string
  personName: string
  /** 같은 이름의 사람이 둘 이상일 때만 이름 옆 "조직 · 직책"(리뷰 R-57) */
  personSub?: PersonSubParts
}

/**
 * 대시보드 비용의 좌석 나누기 재료(03-flows 13 "팀별 · 직무별 · 사용자별로 나누는 규칙", 05-questions U7-2, 단계 U-7).
 * 계산에 쓰는 사실만 담는다 — 사람은 id 뿐이고 이름 · 로그인 아이디가 없다. 화면에 그대로 가지 않고 `cost` 가 묶은 금액만 그린다.
 * 좌석 수 · 사용자 이름을 화면에 보일지는 이 모듈이 판정해 `show` 로 함께 낸다(07-permissions, 05-questions U4-4).
 */
export type SeatFactsDto = {
  software: {
    id: string
    name: string
    plans: { id: string; seatTotal: number | null }[]
    /** 좌석을 쓰는 ACTIVE 계정(`consumesSeat`). 공용 계정은 `shared` */
    seats: { planId: string; personId: string | null; shared: boolean }[]
  }[]
  show: { seats: boolean; holder: boolean }
}

/**
 * 대시보드 "최근 변경" 의 소프트웨어 할당 · 해제 한 줄(단계 U-7b). `asset-map` 이 자산 이력과 섞어 그린다. 숨김인 칸은
 * 담지 않는다 — `personName` 은 `software.holder`, `planName` 은 `software.plan` 이 보일 때만 있다.
 */
export type RecentSeatChangeDto = {
  id: string
  at: Date
  kind: 'ASSIGN' | 'RELEASE'
  softwareId: string | null
  softwareName: string
  planName?: string | null
  personName?: string | null
  /** 사용자 id — `personName` 과 같은 판정으로 싣는다(이름이 보일 때만). 같은 이름 판정에 쓴다(리뷰 R-57) — 화면에 보내지 않는다 */
  personId?: string | null
  shared: boolean
  /** 같은 수행자의 할당을 한 줄로 묶을 때만 쓴다 — 화면에 보내지 않는다 */
  actorId: string | null
}

// ── 직무 기본 라이선스 · 임직원 상세 (단계 U-8) ──────────────────

/** 직무 기본 라이선스 한 줄(job.detail). 플랜 이름은 `software.plan` 이 보일 때만 */
export type JobDefaultLineDto = { softwareId: string; softwareName: string; planId: string | null; planName?: string | null }

/** 직무 화면의 기본 라이선스 조각(screens.md "직무 및 보안 등급", 02-data-model job_default_plan) */
export type JobDefaultsDto = {
  jobRoleId: string
  jobName: string
  lines: JobDefaultLineDto[]
  /** `job_grade` 수정 — "기본 라이선스 수정" · "기본 라이선스 추가" */
  canEdit: boolean
  /** 고를 거리 — 편집할 수 있을 때만 채운다 */
  choices: JobDefaultChoiceDto[]
}

/**
 * 기본 라이선스 고를 거리 한 줄 — **등록된 소프트웨어 전부**(계약 · 비용과 상관없다, 03-decisions 13-59). 전사 공통도 들고
 * `companyWide` 로 알린다 — 화면은 그 줄을 끈 채 보인다(13-92). 직무 화면의 기본 라이선스 칸과 직무 추가 칸이 같은 것을 받는다.
 */
export type JobDefaultChoiceDto = { id: string; name: string; companyWide: boolean; plans: { id: string; name: string }[] }

/** 부여 근거 — 저장하지 않고 계산한다. 지금 직무의 기본 → 전사 공통 → 개별 부여(05-questions U8-1 (가)) */
export type GrantBasis = 'JOB' | 'COMPANY' | 'INDIVIDUAL'

export type PersonLicenseRowDto = {
  id: string
  version: number
  softwareId: string
  softwareName: string
  /** `software.plan` 이 보일 때만 */
  planName?: string | null
  /** 할당일(KST) — 계정을 만든 날 */
  assignedOn: string
  basis: GrantBasis
  /** 이 사람이 해제할 수 있는가 — `software` 수정 또는 그 소프트웨어의 관리 책임자 */
  canRelease: boolean
}

/** 임직원 상세의 라이선스 조각(screens.md "임직원 상세", 단계 U-8) */
export type PersonLicensesDto = {
  personId: string
  personName: string
  rows: PersonLicenseRowDto[]
  /** 직무 기본으로 자동 생긴 대기 요청 — "할당 요청 대기 (직무 기본)" */
  waiting: { id: string; softwareId: string; softwareName: string; planName?: string | null }[]
  /** 지금 직무. 이름은 `person.job` 이 보일 때만 — 숨김이면 부여 근거는 "직무 기본" 으로 적는다 */
  job: { id: string; name?: string } | null
  /** 그 직무에 기본 라이선스가 있는가 — 없으면 "기본 라이선스가 없습니다" */
  jobHasDefaults: boolean
  /** "기본 라이선스 수정" · "기본 라이선스 추가" — `job_grade` 수정 */
  canEditDefaults: boolean
  /** 라이선스 부여 묶음 — `software` 수정이고 재직일 때만. 그 직무의 기본이 미리 골라져 있다 */
  grant: null | {
    /** `used` · `seatTotal` 은 좌석이 보일 때만 — 할당하면 상한을 넘는 플랜에 시트 상한 줄 "{플랜} {사용}/{상한}" 을 세운다(03-decisions 13-223) */
    software: {
      id: string
      name: string
      plans: { id: string; name: string; free: number | null; used?: number; seatTotal?: number | null; isDefault: boolean }[]
    }[]
    /** 소프트웨어 id → 플랜 id(없으면 '') — 직무 기본 */
    defaults: Record<string, string>
    hasAccountIn: string[]
  }
}

/** 관리자 설정 › 라이선스의 직무 기본 라이선스 자동 요청(05-questions U8-2 (나)) */
export type JobDefaultRequestsDto = { on: boolean; from: string | null }

/**
 * 즉시 내보내기의 계정 한 줄(03-flows 15 "즉시 내보내기", 단계 U-12i). 사람은 id 로만 — 이름 · 조직은 evidence 가
 * directory 에서 읽고 가림도 그쪽이 한다. 화면으로 가지 않는다(파일로만).
 */
export type AccountExportRowDto = {
  software: string
  plan: string | null
  /** 사용자 — 공용 계정은 책임자 */
  personId: string | null
  isShared: boolean
  loginId: string | null
  isAdmin: boolean
  consumesSeat: boolean
  status: AccountStatus
  /** 'YYYY-MM-DD'(한국 날짜) */
  createdOn: string
}

/** 플랜 한 달의 셈 재료(13-121 · 13-125) — 상한 · 쓰는 좌석 · 단가 · 단가 기준 · 통화. 원화는 없다 */
export type PlanMonthBasisDto = {
  seatCap: number | null
  seatsUsed: number
  unitPrice: string | null
  unitPriceMonths: number | null
  currency: string | null
}

/** 플랜 하나의 비용 재료 — 지금 값과 기간 안의 달별 줄(`plan_seat_month`) */
export type PlanCostBasisDto = {
  planId: string
  softwareId: string
  softwareName: string
  planName: string
  isDefault: boolean
  /** 지금 값 — 이번 달 · 앞으로의 달에 쓴다(03-flows 13 "플랜 단가로 세는 비용") */
  live: PlanMonthBasisDto
  /** 지난 달 줄 — 그 달에 남긴 값(13-121). 줄이 없는 달은 계약으로 센다 */
  months: ReadonlyMap<string, PlanMonthBasisDto>
  /**
   * 화면에 플랜 이름(`software.plan`) · 셀 좌석(`software.seats`) · 단가(`software.planPrice`)를 보일지 — 이 모듈이 판정해 담는다(07-permissions,
   * `listSeatFacts` 의 `show` 와 같은 꼴). 비용(곱)을 보일지는 `cost.amount` 로 cost 가 정한다. 내보내기는 공개 범위 밖이라 쓰지 않는다
   */
  show: { name: boolean; seats: boolean; price: boolean }
}

// ── 업무 도구 시트 자동 반영(03-flows 41 · 리뷰 R-293) ──

/** 외부 연동 줄 하나 — 연결 정보 평문은 없다. `hint` 는 `····AB12` 꼴 */
export type SeatConnectionDto = {
  provider: 'GOOGLE' | 'MICROSOFT'
  label: string
  connection: { hint: string; savedAt: string; savedByName: string; missing: string[] } | null
  lastOk: { at: string; assigned: number; released: number } | null
  /** 실패가 이어진 날수(실패한 날은 1 부터) — 0 이면 실패 아님 */
  failDays: number
  /** 암호화 키가 있어 저장할 수 있는가 */
  canSeal: boolean
  /** "Microsoft" 줄의 갈래 "등록되지 않은 앱"(리뷰 R-316) — Microsoft 이고 기능이 켜졌을 때만 */
  unlisted: IntegrationStatus | null
}

/** 확인 필요의 업무 도구 줄 · "연결 안 된 라이선스 n개" */
export type SeatChecksDto = {
  rows: { provider: 'GOOGLE' | 'MICROSOFT'; providerLabel: string; email: string; skuKey: string; skuName: string; reason: 'NO_PERSON' | 'DUPLICATE'; firstSeenOn: string }[]
  unlinked: string[]
  /** 마지막 성공 수집일(한국 날짜) — "연동에 없음" 태그 title */
  lastSyncOn: string | null
}

/** 플랜 수정 "연동 라이선스" 선택 칸 */
export type SeatSkuChoiceDto = {
  current: string | null
  options: { provider: 'GOOGLE' | 'MICROSOFT'; skuKey: string; label: string; code: string; takenBy: string | null }[]
}

/** 소프트웨어 상세 머리 "자동" 태그(03-decisions 13-351 ②) — 연결된 공급자와 마지막 수집 성공 시각(ISO, 없으면 null) */
export type SoftwareSeatAutoDto = { provider: 'GOOGLE' | 'MICROSOFT'; syncedAt: string | null }

/** 원장에 없는 앱 한 줄(03-flows 47 · 리뷰 R-301) — 판정자 · 연결 정보 · 사용자 id 는 싣지 않는다 */
export type UnlistedAppRowDto = {
  provider: 'MICROSOFT'
  appKey: string
  name: string
  /** 관리자 전체 동의면 null — 화면 "전체" */
  users: number | null
  /** 한국 날짜 `YYYY-MM-DD` · 시각(ISO, 화면 title) */
  firstSeenDay: string
  firstSeenAt: string
  /** 등록 창 맨 위에 올릴 비슷한 이름의 소프트웨어(수정 권한일 때만, 최대 5) */
  similar: { id: string; name: string }[]
}

/** 소프트웨어 목록 위 "원장에 없는 앱" 구획 — 기능이 꺼졌거나 줄이 없으면 null */
export type UnlistedAppsDto = {
  rows: UnlistedAppRowDto[]
  excluded: UnlistedAppRowDto[]
  /** [소프트웨어로 등록] · [대상 아님] · [복원] — `software` 수정 */
  canEdit: boolean
  /** 등록 창의 기존 소프트웨어 선택 칸(이름순) — 수정 권한일 때만 */
  software: { id: string; name: string }[]
}
