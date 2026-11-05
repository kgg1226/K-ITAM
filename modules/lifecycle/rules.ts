// 순수 함수만 둔다. 상태 전이 자체는 core/domain/asset/rules.ts 가 정본이다.
import type { OpStatus } from './dto'

/** 오늘 기준 남은 날. 지난 건은 음수. */
export function daysUntil(dateText: string | null, today = new Date()): number | null {
  if (!dateText) return null
  const target = Date.parse(`${dateText}T00:00:00Z`)
  if (Number.isNaN(target)) return null
  const base = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())
  return Math.round((target - base) / 86_400_000)
}

/**
 * 날짜 꼬리표에 색을 줄지. design-system.md 의 D-day 규칙 —
 * 30일 이하와 지난 건만 색을 쓰고 나머지는 회색이다.
 */
export function isDateUrgent(days: number | null): boolean {
  return days !== null && days <= 30
}

/** 폐기된 자산은 보유로 세지 않는다. 사람의 보유 자산 수와 같은 기준이다. */
export function isHeld(status: OpStatus): boolean {
  return status !== 'DISPOSED'
}

/** 전이표에서 화면 버튼으로 쓸 동작만 뽑는다. */
export function actionsFor(status: OpStatus, hasHolder: boolean) {
  switch (status) {
    case 'IN_STOCK':
      return ['ASSIGN', 'REPAIR_IN', 'DISPOSE'] as const
    case 'IN_USE':
      return ['RETURN', 'REPAIR_IN'] as const
    case 'WIPE_PENDING':
      return ['WIPE_DONE', 'REPAIR_IN', 'DISPOSE'] as const
    case 'REPAIR':
      return hasHolder ? (['REPAIR_OUT'] as const) : ([] as const)
    case 'DISPOSED':
      return [] as const
  }
}
