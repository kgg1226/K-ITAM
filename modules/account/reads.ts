// 다른 모듈에 공개하는 읽기 전용 창구. 쓰기는 공개하지 않는다.
// 층 2 의 cost 가 소프트웨어 현황·상세·계약 화면을 그릴 때 여기 있는 것만 부른다.
import type { Ctx } from '@/core/domain/auth/ctx'

// 공개 함수가 돌려주는 타입도 여기서 내보낸다. 상대 모듈은 dto.ts 를 직접 보지 않는다.
export type {
  AccountDto, AccountExportRowDto, AccountPickDto, AccountStatus, AssignChoicesDto, JobRolePickDto, LeaveAccountsDto, MyRequestDto, PendingRequestDto, PlanDto,
  ReclaimRowDto, RecentSeatChangeDto, RequestBoxDto, SeatFactsDto, SeatHolderDto, SoftwareAccountPageDto, SoftwareDto, SoftwareManagerDto, SoftwareType,
} from './dto'

import {
  countAccountsForExport, countReclaimPending, countSoftwareForExport, getAssignChoices, getLeaveAccounts, getRequestBox, getSoftware, listAccounts, listAccountsForExport, listManagedShared, listManagedSoftware,
  listPlanBriefs, listPlanCostBasis, listReclaimPending, listRecentSeatChanges, listSeatFacts, listSeatHolders, listSoftware, listSoftwareAccountPage, listSoftwareNames, listSoftwareRaises,
} from './service'
import { canSeeField } from '@/core/domain/auth/policy'
import { fields, managerFilterOf } from './visibility'

/** 소프트웨어 목록. 플랜별 좌석까지 들어 있다. 계약 대상 고르기와 현황 화면이 쓴다. */
export { listSoftware }

/** 관리 책임자 거르기가 이 사람에게 걸리는가 — 현황 화면이 결과 문장에 쓴다(목록과 같은 판정) */
export { managerFilterOf }

/**
 * 플랜 단가(`software.planPrice`)가 이 사람에게 보이는가 — 소프트웨어 목록의 등록 칸이 기본 플랜의 단가 칸을 그릴지 정한다
 * (03-decisions 13-123, 리뷰 R-38). 소프트웨어가 하나도 없어도 판정해야 해서 `SoftwareDto.can` 과 따로 연다.
 */
export function canSeePlanPrice(ctx: Ctx): boolean {
  return canSeeField(ctx, fields.planPrice)
}

/** 소프트웨어 한 건. 계약 목록이 대상 이름을 보여줄 때 쓴다. */
export { getSoftware }

/** 계정 목록. 소프트웨어 상세의 계정 블록이 쓴다. */
export { listAccounts }

/** 소프트웨어 상세의 계정 목록 한 쪽 — 플랜 칩 · 검색 · 20명씩(03-decisions 13-64, 리뷰 R-37). 칩 값과 한 쪽 건수도 함께 연다 */
export { listSoftwareAccountPage }
export { CHIP_ALL, CHIP_NO_PLAN, CHIP_SHARED, SOFTWARE_ACCOUNT_PAGE_SIZE } from './rules'
export { REVIEW_FILTERS, reviewFilterOf, type ReviewFilter } from './rules'
export { softwareSeatSkuOf } from './rules'

/** 좌석 사용자 이름 — `software.holder` 를 공개했을 때 소프트웨어 상세가 쓴다. 이 모듈이 걸러서 낸다(05-questions U4-4). */
export { listSeatHolders }

/** 퇴사자가 아직 들고 있는 계정. 만료 알림이 날마다 함께 센다. */
export { listReclaimPending, countReclaimPending }

/**
 * 여러 소프트웨어의 이름을 한 번에. 계약 목록이 대상 이름을 채울 때 쓴다.
 * 건마다 getSoftware 를 부르면 계약 50건에 질의가 150번 돈다.
 */
export { listSoftwareNames }

/**
 * 소프트웨어마다 관리자가 적은 내년 예상 인상률(03-decisions 13-189, 리뷰 R-101) — 적은 것만. 재무 "내년 예상" 과 소프트웨어 상세 · 수정의
 * "내년 예상 인상률(%)" 칸을 그리는 cost 가 읽는다. 금액 칸이라 `cost.amount` 판정은 cost 가 한다.
 */
export { listSoftwareRaises }

/**
 * 할당 묶음이 고를 사람과 직무별 재직자. 소프트웨어 현황·상세가 할당 묶음(`ui.ts`)에 넘긴다 —
 * `cost` 가 `directory` 를 따로 읽어 묶지 않는다. 할당은 `account` 한 곳이다(03-flows 10).
 */
export { getAssignChoices }

/** 여러 플랜의 이름과 소프트웨어. 한 플랜만 덮는 계약의 대상 이름과 짝 검사에 cost 가 쓴다. */
export { listPlanBriefs }

// 플랜별 좌석만 따로 세던 countSeats 는 지웠다. SoftwareDto.plans 가 같은 값을
// 이미 담고 있어 아무도 부르지 않았고, members 가 늘어난 뒤에도 갱신되지 않았다.

/**
 * 소프트웨어 상세의 요청 묶음 — 처리 대기 상자(관리 책임자 · `software` 수정) · 내 요청 · 반납할 내 계정(03-flows 21, 단계 U-5).
 * 처리하는 사람이 아니면 상자 칸이 비어서 온다.
 */
export { getRequestBox }

/** 사람들이 관리 책임자로 맡은 소프트웨어 — `slot.ts` 의 `managedBy` 가 core 에 넘긴다(04-architecture). */
export { listManagedSoftware }

/** 사람들이 책임자로 맡은 공용 계정 — `slot.ts` 의 `managedBy` 가 함께 넘긴다(단계 U-5b). */
export { listManagedShared }

/**
 * 대시보드 비용의 좌석 나누기 재료 — 소프트웨어 · 플랜 상한 · 좌석을 쓰는 계정(사람 id 만). `cost` 가 사람 몫 · 미사용 ·
 * 공통 계약을 계산한다(03-flows 13). 좌석 수 · 사용자 이름을 보일지는 `show` 에 이 모듈이 판정해 담는다.
 */
export { listSeatFacts }

/**
 * 플랜 단가로 세는 비용의 재료(03-flows 13 "플랜 단가로 세는 비용", 03-decisions 13-121 · 13-125, 리뷰 R-38) — 단가 플랜의 지금 값과
 * 기간 안의 달별 좌석 · 단가(`plan_seat_month`). 원화는 없다 — `cost` 가 그 달 1일 기준 환율로 바꾼다.
 */
export { listPlanCostBasis }

/**
 * 퇴사 정리 상자의 해제할 계정 · 맡은 것(03-decisions 13-161 · 13-179, 리뷰 R-68 · R-94). "해제할 계정" 묶음은 줄마다 그 플랜의 월 비용을 붙여
 * `cost`(층 2)의 조각이 그린다 — account 가 cost 를 부르면 층이 거꾸로다(절대 규칙 3). 판정은 이 모듈의 것 그대로다
 */
export { getLeaveAccounts }
export type { PlanCostBasisDto, PlanMonthBasisDto } from './dto'

/**
 * 대시보드 "최근 변경" 의 소프트웨어 할당 · 해제 — 최근 순, 사용자 · 플랜 이름은 이 모듈이 공개 범위로 거른 값(단계 U-7b).
 * `asset-map` 이 자산 이력과 섞는다(04-architecture).
 */
export { listRecentSeatChanges }

/**
 * 즉시 내보내기의 계정 목록과 건수(03-flows 15 "즉시 내보내기", 단계 U-12i) — evidence 가 쓴다. 해제됨을 뺀 전부,
 * 계정 전체를 보는 권한(`software` 조회)이 있어야 한다. 공개 범위로 거르지 않는다(내보내기는 공개 범위 밖).
 */
export { listAccountsForExport, countAccountsForExport }

/** 즉시 내보내기의 "소프트웨어 n건"(evidence, 03-decisions 13-109) */
export { countSoftwareForExport }

// 플랜 수정 "연동 라이선스" 선택 칸의 값(03-flows 41 · 13-349 ④ · 리뷰 R-293) — 소프트웨어 상세(cost)가 플랜 수정 칸을 열 때 읽는다.
// 기능이 꺼졌거나 연결 정보가 없으면 null(칸 없음)
export { findSoftwareSeatAuto, listSeatSkuChoices } from './service'
export type { SeatSkuChoiceDto, SoftwareSeatAutoDto } from './dto'
// 외부 연동 카드의 업무 도구 줄 — 최고 관리자 · 기능이 켜졌을 때만 줄이 있다(아니면 빈 목록)
export { listSeatConnections } from './service'

/** 소프트웨어 목록 위 "원장에 없는 앱" 구획(03-flows 47 · 리뷰 R-301) — 기능이 꺼졌거나 판정 안 한 줄 · 대상 아님 줄이 모두 없으면 null */
export { listUnlistedApps } from './service'
export type { UnlistedAppsDto } from './dto'
