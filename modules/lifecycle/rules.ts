// 순수 함수만 둔다. 상태 전이 자체는 core/domain/asset/rules.ts 가 정본이다.
import { DAY_RE, daysBetween, kstToday } from '@/core/domain/day'
import type { IncidentStatus, OpStatus } from './dto'

// D-day 는 core/domain/day.ts 가 정본이다. 이 모듈의 화면이 쓰던 이름을 그대로 둔다.
export { dayClass, dayText } from '@/core/domain/day'

/** 오늘 기준 남은 날. 지난 건은 음수. 오늘은 한국 시각으로 센다. */
export function daysUntil(dateText: string | null, now: Date = new Date()): number | null {
  if (!dateText || !DAY_RE.test(dateText)) return null
  return daysBetween(kstToday(now), dateText)
}

/** 폐기된 자산은 보유로 세지 않는다. 사람의 보유 자산 수와 같은 기준이다. */
export function isHeld(status: OpStatus): boolean {
  return status !== 'DISPOSED'
}

export type AssetAction = 'ASSIGN' | 'RETURN' | 'WIPE_DONE' | 'REPAIR_IN' | 'REPAIR_OUT' | 'DISPOSE'

/**
 * 전이표에서 화면 버튼으로 쓸 동작만 뽑는다 — docs/design/03-flows.md 의 운영 상태 전이표.
 *
 * `REPAIR` 에서는 사용자가 없어도 버튼을 준다. 사용자 없는 수리 건에서 빈 배열을 돌려주면
 * 재고 자산을 수리 입고한 뒤 화면에서 꺼낼 길이 없어진다 — 전이표에는 `REPAIR → WIPE_REQUIRED`
 * 이 있으므로 막다른 길이 아니다. 어디로 보낼지는 화면이 고른다.
 *
 * 사고 상태는 운영 상태와 독립이지만 배정만은 막는다 — 분실 신고된 자산을 새로 배정하지 않는다.
 * core/domain/asset/rules.ts 의 canAssign 과 같은 기준이며, 그쪽이 정본이다.
 */
export function actionsFor(
  status: OpStatus,
  _hasHolder: boolean,
  incidentStatus: IncidentStatus = 'NONE',
): readonly AssetAction[] {
  const assignable = incidentStatus === 'NONE'
  switch (status) {
    case 'IN_STOCK':
      return assignable ? ['ASSIGN', 'REPAIR_IN', 'DISPOSE'] : ['REPAIR_IN', 'DISPOSE']
    case 'IN_USE':
      return ['RETURN', 'REPAIR_IN']
    case 'WIPE_REQUIRED':
      return ['WIPE_DONE', 'REPAIR_IN', 'DISPOSE']
    case 'REPAIR':
      return ['REPAIR_OUT']
    case 'DISPOSED':
      return []
  }
}
