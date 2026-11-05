// 순수 함수만 둔다. 상태 전이 자체는 core/domain/asset/rules.ts 가 정본이다.
import { DAY_RE, daysBetween, kstToday } from '@/core/domain/day'
import type { IncidentStatus, OpStatus } from './dto'

/** 오늘 기준 남은 날. 지난 건은 음수. 오늘은 한국 시각으로 센다. */
export function daysUntil(dateText: string | null, now: Date = new Date()): number | null {
  if (!dateText || !DAY_RE.test(dateText)) return null
  return daysBetween(kstToday(now), dateText)
}

/**
 * D-day 색 등급 — docs/design-system.md 의 D-day 표.
 * 60일 초과 d0(ink3) / 31~60 d1(ink2) / 16~30 d2(gold) / 15일 이하·지남 d3(coral).
 * 두 단계로 뭉개면 "다음 달"과 "이번 주"가 같은 색이 되어 급한 건이 묻힌다.
 */
export function dayClass(days: number | null): '' | 'd0' | 'd1' | 'd2' | 'd3' {
  if (days === null) return ''
  if (days <= 15) return 'd3'
  if (days <= 30) return 'd2'
  if (days <= 60) return 'd1'
  return 'd0'
}

/**
 * 만료일 아래에 작게 붙이는 글자. `D-12` `D+3` 처럼 쓴다.
 * 1년 넘게 지난 건은 날수가 의미 없으므로 화면이 넘긴 말(`longPast`)로 바꿔 쓴다.
 */
export function dayText(days: number | null, longPast = ''): string {
  if (days === null) return ''
  if (days >= 0) return `D-${days}`
  if (-days > 365 && longPast) return longPast
  return `D+${-days}`
}

/** 폐기된 자산은 보유로 세지 않는다. 사람의 보유 자산 수와 같은 기준이다. */
export function isHeld(status: OpStatus): boolean {
  return status !== 'DISPOSED'
}

export type AssetAction = 'ASSIGN' | 'RETURN' | 'WIPE_DONE' | 'REPAIR_IN' | 'REPAIR_OUT' | 'DISPOSE'

/**
 * 전이표에서 화면 버튼으로 쓸 동작만 뽑는다 — docs/design/03-flows.md 의 운영 상태 전이표.
 *
 * `REPAIR` 에서는 보유자가 없어도 버튼을 준다. 보유자 없는 수리 건에서 빈 배열을 돌려주면
 * 재고 자산을 수리 입고한 뒤 화면에서 꺼낼 길이 없어진다 — 전이표에는 `REPAIR → WIPE_PENDING`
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
    case 'WIPE_PENDING':
      return ['WIPE_DONE', 'REPAIR_IN', 'DISPOSE']
    case 'REPAIR':
      return ['REPAIR_OUT']
    case 'DISPOSED':
      return []
  }
}
