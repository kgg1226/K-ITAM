// 순수 함수만 둔다. Prisma·zod·next 를 import 하지 않는다.
import { kstToday } from '@/core/domain/day'

/** 로그 점검 메모의 길이 상한(02-data-model `log_review.memo`) */
export const LOG_REVIEW_MEMO_MAX = 500

export type LogReviewResult = 'OK' | 'ISSUE'

/**
 * 점검 대상 달 — **지난달**, 한국 날짜 기준(03-flows 25). 12월 어느 날 점검하면 11월분, 1월이면 지난해 12월분. `YYYY-MM`.
 */
export function reviewMonthOf(now: Date = new Date()): string {
  const [y, m] = kstToday(now).split('-').map(Number) as [number, number]
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
}

/** `YYYY-MM` 의 달 숫자 — 화면의 "n월분" */
export function monthNumber(month: string): number {
  return Number(month.slice(5, 7))
}

/** 메모 확인 — 정기 점검(03-flows 26)과 같은 규칙이라 core 의 것을 쓴다. 이상 있음이면 비울 수 없고, 500자까지 */
export { checkMemoError as reviewMemoError } from '@/core/domain/periodic-check'
