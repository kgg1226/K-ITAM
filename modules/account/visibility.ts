// 이 모듈이 가진 정보의 공개 범위 선언(07-permissions "정보 공개 범위" 기본값 표, 단계 U-4).
// slot.ts 가 core 에 넘기고, core 가 최고 관리자 설정 › 정보 공개 범위에 모아 그린다. 판정은 policy.canSeeField 다.
import type { Ctx } from '@/core/domain/auth/ctx'
import { canSeeField } from '@/core/domain/auth/policy'
import type { FieldSpec } from '@/core/domain/auth/visibility'

export const fields = {
  seats: {
    key: 'software.seats', area: 'software', label: '전체 시트 · 미사용 시트', group: '소프트웨어', order: 1,
    defaults: { general: true, manager: true },
  },
  plan: {
    key: 'software.plan', area: 'software', label: '플랜 이름', group: '소프트웨어', order: 2,
    defaults: { general: true, manager: true },
  },
  manager: {
    key: 'software.manager', area: 'software', label: '관리 책임자 이름', group: '소프트웨어', order: 3,
    defaults: { general: true, manager: true },
  },
  holder: {
    key: 'software.holder', area: 'software', label: '라이선스 사용자 이름', group: '소프트웨어', order: 4,
    description: '공개하면 소프트웨어 상세에 시트 사용자 이름을 보입니다(로그인 아이디 없이)',
    defaults: { general: false, manager: true },
  },
  /** 금액이라 항목이 `cost` 다. 비용은 위 층(cost)의 정보라 이 모듈이 자기 열쇠로 선언한다(05-questions U4-4). */
  planPrice: {
    key: 'software.planPrice', area: 'cost', label: '시트당 단가', group: '소프트웨어', order: 5,
    defaults: { general: false, manager: false },
  },
  loginId: {
    key: 'shared.loginId', area: 'software', label: '로그인 아이디', group: '공용 계정', order: 1,
    defaults: { general: false, manager: true },
  },
  access: {
    key: 'shared.access', area: 'software', label: '접근 가능자 명단', group: '공용 계정', order: 2,
    defaults: { general: false, manager: true },
  },
} as const satisfies Record<string, FieldSpec>

/**
 * `cost.forecast` 의 **참조용 사본**(07-permissions "정보를 가진 모듈 밖에서 같은 정보를 보일 때", 리뷰 R-432). 소프트웨어 수정이 받는 "내년 예상
 * 인상률" 은 내년 예상 비용을 따른다. 그 선언은 `cost`(층 2)에 있어 이 모듈(층 1)이 import 할 수 없으므로 같은 열쇠 · 항목 · 기본값을 여기 둔다.
 * **`slot.ts` 로 넘기지 않는다.** `tests/arch/visibility.test.ts` 가 대조한다.
 */
export const forecastRef = {
  key: 'cost.forecast', area: 'cost', defaults: { general: false, manager: false }, readersOnly: true,
} as const satisfies Pick<FieldSpec, 'key' | 'area' | 'defaults' | 'readersOnly'>

/**
 * 관리 책임자로 거르기(`?managerId=`, step-U U-12k). 관리 책임자 이름(`software.manager`)이 보이지 않는 사람에게는 무시한다 —
 * 가린 칸의 거르기를 무시하는 U-4 규칙과 같다(rulebook 04-ui "연결 이동"). 그 사람이 본인이면 관리 책임자 열을 따른다.
 */
export function managerFilterOf(ctx: Ctx, managerId: string | undefined): string | undefined {
  if (!managerId) return undefined
  return canSeeField(ctx, fields.manager, { managerId }) ? managerId : undefined
}
