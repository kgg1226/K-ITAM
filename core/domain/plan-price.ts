// 플랜 단가와 단가 기준(03-flows 10 "플랜 단가와 단가 기준", 03-decisions 13-66, 리뷰 R-37). 순수 함수만 — 외부 라이브러리를 쓰지 않는다.
//
// 단가 기준은 **그 단가가 몇 달 치인가**다(`license_plan.unitPriceMonths`). 월 단가 = 단가 ÷ 개월 수.
// 플랜 추가 · 수정 칸의 "월로 환산" 과 소프트웨어 상세 플랜 요약 표의 "좌석당 월 단가" 가 이 파일의 함수 하나를 쓴다.
// 이 값으로 비용을 세는 것은 R-38 이다(03-decisions 13-74).

/**
 * 고를 수 있는 단가 기준(개월 수) — 월 1 · 분기 3 · 반기 6 · 연 12 · 2년 ~ 10년 24 ~ 120.
 * DB 의 CHECK `license_plan_unit_price_months_valid`(마이그레이션 `20261130090000_plan_unit_price_months`)와 같은 목록이다 —
 * 한쪽을 바꾸면 둘 다 바꾼다.
 */
export const PRICE_BASIS_MONTHS = [1, 3, 6, 12, 24, 36, 48, 60, 72, 84, 96, 108, 120] as const

/** 단가를 적고 기준을 고르지 않았을 때의 기준 — 월 */
export const PRICE_BASIS_DEFAULT = 1

/** 고를 수 있는 단가 기준인가 */
export function isPriceBasisMonths(months: number): boolean {
  return (PRICE_BASIS_MONTHS as readonly number[]).includes(months)
}

/** 칸의 세 갈래(13-66) — 월 · 연 · 기타(분기 · 반기 · 2년 ~ 10년 가운데 하나) */
export type PriceBasisKind = 'MONTH' | 'YEAR' | 'OTHER'

export function priceBasisKind(months: number): PriceBasisKind {
  return months === 1 ? 'MONTH' : months === 12 ? 'YEAR' : 'OTHER'
}

/** "기타" 에서 고르는 개월 수 — 분기 · 반기 · 2년 ~ 10년 */
export const PRICE_BASIS_OTHER: readonly number[] = PRICE_BASIS_MONTHS.filter((m) => m !== 1 && m !== 12)

const MONEY_RE = /^\d{1,12}(\.\d{1,2})?$/

/**
 * 월 단가 — 단가 ÷ 개월 수. **소수 둘째 자리(보조 단위)까지 내림한다** — 칸이 `Decimal(14,2)` 다.
 * 금액은 문자열로 받아 BigInt 로 센다(부동소수점으로 나누면 끝자리가 어긋난다). 읽을 수 없는 단가 · 고를 수 없는 기준이면 `null`.
 *
 * @param unitPrice 단가 — `"270000"` · `"12.50"` 꼴(0 이상, 소수 둘째 자리까지)
 * @returns `"90000"` · `"4.16"` 꼴 — 소수부가 0 이면 정수로 적는다
 */
export function monthlyUnitPrice(unitPrice: string, months: number): string | null {
  const text = unitPrice.trim()
  if (!MONEY_RE.test(text) || !isPriceBasisMonths(months)) return null
  const [int, frac = ''] = text.split('.')
  const minor = BigInt(int!) * 100n + BigInt(frac.padEnd(2, '0'))
  const per = minor / BigInt(months)
  const whole = per / 100n
  const rest = per % 100n
  return rest === 0n ? whole.toString() : `${whole}.${rest.toString().padStart(2, '0')}`
}
