// 계약 기간 — 시작일과 기간으로 종료일을 세고, 저장된 계약에서 기간을 되짚는다(03-flows 12 "계약 기간과 종료일",
// 03-decisions 13-56 · 13-67 · 13-96, 리뷰 R-39). 순수 함수만 — 외부 라이브러리를 쓰지 않는다.
//
// 기간은 저장하지 않는다(02-data-model `contract`). 화면은 시작일 · 종료일 · 계약 개월 수(`months`)로 기간을 되짚고, 그 판정은
// 종료일을 세는 함수 `termEndDay` 를 그대로 지난다 — 둘이 갈리면 저장한 계약을 다시 열 때 기간이 "직접" 으로 바뀐다.
import { DAY_RE, isRealDay, shiftDays } from './day'
import { PRICE_BASIS_MONTHS } from './plan-price'

/** 고를 수 있는 기간(개월 수) — 월간 1 · 분기 3 · 반기 6 · 연간 12 · 2년 ~ 10년 24 ~ 120. 플랜 단가 기준과 같은 표다(13-67) */
export const CONTRACT_TERM_MONTHS: readonly number[] = PRICE_BASIS_MONTHS

/** 지난 계약이 없을 때 새 계약의 기간 — 연간(05-questions §30) */
export const CONTRACT_TERM_DEFAULT = 12

/** 기간의 세 갈래 — 1개월 · 1년 · 기타(분기 · 반기 · 2년 ~ 10년). "직접" 은 기간이 없는 것(`null`)이다 */
export type ContractTermKind = 'MONTH' | 'YEAR' | 'OTHER'

export function contractTermKind(months: number): ContractTermKind {
  return months === 1 ? 'MONTH' : months === 12 ? 'YEAR' : 'OTHER'
}

/** "기타" 에서 고르는 개월 수 — 분기 · 반기 · 2년 ~ 10년 */
export const CONTRACT_TERM_OTHER: readonly number[] = CONTRACT_TERM_MONTHS.filter((m) => m !== 1 && m !== 12)

export function isContractTermMonths(months: number): boolean {
  return CONTRACT_TERM_MONTHS.includes(months)
}

const lastDayOfMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()
const pad = (n: number) => String(n).padStart(2, '0')

/**
 * **종료일** — (시작일 − 1일)에 `months` 개월을 더한 날. 그 날이 그 달 말일이면 더한 달의 말일이다 — **말일을 지킨다**(13-96).
 * 더한 달에 같은 날이 없으면 그 달 말일이다(1/30 + 1개월 → 2/28).
 *
 * | 시작일 | 기간 | 종료일 |
 * |---|---|---|
 * | 2026-12-01 | 연간 | 2027-11-30 |
 * | 2026-01-31 | 월간 | 2026-02-28 |
 * | 2026-03-01 | 월간 | 2026-03-31 |
 * | 2024-02-29 | 연간 | 2025-02-28 |
 *
 * 읽을 수 없는 시작일 · 1 보다 작거나 정수가 아닌 개월 수면 `null`.
 */
export function termEndDay(startDay: string, months: number): string | null {
  if (!DAY_RE.test(startDay) || !isRealDay(startDay) || !Number.isInteger(months) || months < 1) return null
  const before = shiftDays(startDay, -1)
  const [y, m, d] = before.split('-').map(Number) as [number, number, number]
  const wasLast = d === lastDayOfMonth(y, m)
  const index = y * 12 + (m - 1) + months
  const ty = Math.floor(index / 12)
  const tm = (index % 12) + 1
  const last = lastDayOfMonth(ty, tm)
  const day = wasLast ? last : Math.min(d, last)
  return `${ty}-${pad(tm)}-${pad(day)}`
}

/**
 * **되짚기** — 저장된 계약의 기간. 계약 개월 수가 고를 수 있는 기간이고, 종료일이 그 기간으로 센 날(`termEndDay`)과 같으면 그 개월 수,
 * 아니면 `null`("직접"). 종료일을 세는 함수를 그대로 지난다(13-96 조건 1).
 */
export function termOf(startDay: string, endDay: string, months: number): number | null {
  if (!isContractTermMonths(months)) return null
  return termEndDay(startDay, months) === endDay ? months : null
}
