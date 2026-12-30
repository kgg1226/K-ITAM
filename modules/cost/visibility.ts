// 이 모듈이 가진 정보의 공개 범위 선언(07-permissions "정보 공개 범위" 기본값 표, 단계 U-4).
// 라벨의 "월 환산" — 07 · 시안의 "월 비용" 은 용어집의 쓰지 않는 말이라 화면에 보이는 숫자의 이름을 쓴다(06-glossary).
// 비용 정보는 모두 기본 숨김이다 — 잠그는 정보는 없고 최고 관리자가 정보마다 고른다(03-decisions 7-6, 05-questions X-1).
import type { Ctx } from '@/core/domain/auth/ctx'
import { canManageAccount, canManageAccountOf, canManageCost, canSeeCost, canSeeField } from '@/core/domain/auth/policy'
import type { FieldSpec } from '@/core/domain/auth/visibility'

export const fields = {
  amount: {
    key: 'cost.amount', area: 'cost', label: '계약 금액 · 월간 비용', group: '소프트웨어', order: 6,
    defaults: { general: false, manager: false },
  },
  purchase: {
    key: 'cost.purchase', area: 'cost', label: '구매가 · 취득일', group: '하드웨어 자산', order: 3,
    defaults: { general: false, manager: false },
  },
  dashSoftware: {
    key: 'cost.dashSoftware', area: 'cost', label: '소프트웨어 비용', group: '대시보드', order: 1,
    description: '대시보드 재무 개요의 갱신 예정 · 미사용 시트 줄과 이번 달에 셀 비용 표, 카드 줄의 소프트웨어 월간 비용 · 연 비용, 조직 화면의 비용 조각, 비용·계약 비교 탭의 소프트웨어 비용',
    defaults: { general: false, manager: false },
  },
  dashHardware: {
    key: 'cost.dashHardware', area: 'cost', label: '하드웨어 비용', group: '대시보드', order: 2,
    description: '대시보드 재무 개요의 하드웨어 감가액 · 잔존가 줄과 그 상세, 비용·계약 비교 탭의 구매가 · 임대비 · 교체 예상가 영역. 끄면 교체 예상가를 포함한 하드웨어 숫자를 그리지 않습니다',
    defaults: { general: false, manager: false },
  },
  replacement: {
    key: 'cost.replacement', area: 'cost', label: '교체 예상가', group: '대시보드', order: 3,
    description: '하드웨어 비용 영역 · 재무 개요 하드웨어 줄 · 하드웨어 상세의 교체 예상가',
    defaults: { general: false, manager: false },
  },
} as const satisfies Record<string, FieldSpec>

/**
 * 개별 구매가 · 취득일을 쓸 수 있는가 — 자산 상세 "구매 정보" 의 입력 칸과 **자산 등록 칸의 "취득일"** 이 같은 판정을 쓴다(07-permissions,
 * 03-decisions 13-198 · 리뷰 R-112): 그 자산의 구매가(`cost.purchase`)가 보이고 `cost` 수정 권한이 있다. 새 자산은 관리 책임자가 아직 없다(`null`).
 */
export function canWritePurchase(ctx: Ctx, managerId: string | null): boolean {
  return canSeeField(ctx, fields.purchase, { managerId }) && canManageCost(ctx)
}

/**
 * 소프트웨어 하나의 금액(`cost.amount`)이 보이는가 — 조회 공개이거나, 그 소프트웨어의 관리 책임자이면서 공개 범위의 관리 책임자 칸에서 켜짐(13-221).
 * 소프트웨어 상세 요약 줄의 "월간 비용" · "가장 이른 갱신" · "내년 예상 인상률" 세 칸과 인상률 쓰기가 이 판정 하나를 쓴다(03-decisions 13-227, 리뷰 R-128).
 */
export function canSeeSoftwareAmount(ctx: Ctx, managerId: string | null): boolean {
  return canSeeField(ctx, fields.amount, { managerId })
}

/**
 * 소프트웨어의 "내년 예상 인상률(%)" 을 쓸 수 있는가(screens "다른 화면에 더하는 칸", 03-decisions 13-189 · 13-221, 리뷰 R-101 · R-122).
 * - `any` — `software` 수정과 `cost` 조회(리뷰 R-101 그대로). 자동 값이 있어도 덮어쓴다.
 * - `noAuto` — 그 소프트웨어의 관리 책임자이고 금액(`cost.amount`)이 정보 공개 범위로 보인다. 자동 값(갱신 기록 · 회사 평균 · 소비자물가)이
 *   없을 때만 쓴다 — 자동 값은 계약에서 나오므로 판정은 service 가 쓰기와 같은 트랜잭션에서 한다.
 * - `null` — 쓰지 못한다.
 */
export function raiseWriteOf(ctx: Ctx, managerId: string | null): 'any' | 'noAuto' | null {
  if (canManageAccount(ctx) && canSeeCost(ctx)) return 'any'
  if (canManageAccountOf(ctx, { managerId }) && canSeeSoftwareAmount(ctx, managerId)) return 'noAuto'
  return null
}

/**
 * 대시보드 인포그래픽 카드 가운데 cost 가 그리는 것(03-decisions 13-226, 리뷰 R-126) — 예전 카드 줄과 재무 상세의 판정을 그대로 옮긴다.
 * 월간 비용은 예전 월 환산 카드처럼 `cost.dashSoftware` 만, 시트 사용 · 내년 예상 · 갱신 일정은 재무 상세처럼 `cost` 조회까지.
 */
export function dashInfoCardsOf(ctx: Ctx): ('month' | 'seats' | 'forecast' | 'renew')[] {
  if (!canSeeField(ctx, fields.dashSoftware)) return []
  return canSeeCost(ctx) ? ['month', 'seats', 'forecast', 'renew'] : ['month']
}

/**
 * 비용·계약 탭과 그 화면이 함께 쓰는 판정(screens/cost "비용·계약의 탭", 03-decisions 13-393 ② · 리뷰 R-336). 탭의 `can` 과 화면 · service 의
 * 404 가 같은 함수를 부른다 — 탭은 보이는데 열면 404 이거나, 탭은 없는데 주소로 열리는 일이 없게.
 * - 갱신 예정 · 미사용 시트 · 내년 예상(팀별 1인당 비용 포함): `cost` 조회와 `cost.dashSoftware`
 * - 감가상각: `cost` 조회와 `cost.dashHardware`
 * - 비교: `cost` 조회와 둘 중 하나
 */
export function canSeeFinanceSoftware(ctx: Ctx): boolean {
  return canSeeCost(ctx) && canSeeField(ctx, fields.dashSoftware)
}

export function canSeeFinanceHardware(ctx: Ctx): boolean {
  return canSeeCost(ctx) && canSeeField(ctx, fields.dashHardware)
}

export function canSeeCostCompare(ctx: Ctx): boolean {
  return canSeeFinanceSoftware(ctx) || canSeeFinanceHardware(ctx)
}
