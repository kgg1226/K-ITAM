// 플랜 단가로 세는 비용(03-flows 13 "플랜 단가로 세는 비용", 03-decisions 13-74 · 13-121 ~ 13-126, 리뷰 R-38). 순수 함수만 — 외부 라이브러리를 쓰지 않는다.
//
// 단가가 있는 플랜의 한 달 비용 = 월 단가(13-66, `plan-price.ts`) × 셀 좌석. 셀 좌석은 상한이 있으면 `max(상한, 사용)`, 없으면 사용(13-74 —
// 좌석 초과면 실제 수). 대시보드 · 소프트웨어 목록 · 소프트웨어 상세 · 비용 화면 · 내보내기 · 좌석 초과 경고 상자가 모두 이 파일을 쓴다.
// 원화로 바꾸는 것은 여기서 하지 않는다 — 환율은 cost 가 그 달 1일 기준으로 찾아 계약과 같은 함수로 바꾼다(13-125).

import { monthlyUnitPrice } from './plan-price'

/** 셀 좌석 — 상한이 있으면 `max(상한, 사용)`, 없으면 사용. 음수는 0 으로 본다 */
export function countedSeats(seatCap: number | null, seatsUsed: number): number {
  const used = Math.max(0, seatsUsed)
  return seatCap === null ? used : Math.max(Math.max(0, seatCap), used)
}

/** 플랜 한 달의 셈에 드는 값 — 그 달의 상한 · 쓰는 좌석 · 단가 · 단가 기준 */
export type PlanCostBasis = {
  seatCap: number | null
  seatsUsed: number
  /** 단가 — `"270000"` · `"12.50"` 꼴. 비면 단가 없는 플랜(비용은 계약으로 센다) */
  unitPrice: string | null
  unitPriceMonths: number | null
}

export type PlanMonthlyCost = {
  /** 셀 좌석 */
  seats: number
  /** 좌석당 월 단가 — 플랜의 통화, `"90000"` · `"4.16"` 꼴 */
  unitMonthly: string
  /** 한 달 비용 = 월 단가 × 셀 좌석 — 플랜의 통화, 보조 단위(100분의 1) 정수 */
  minor: bigint
}

/**
 * 플랜 단가로 센 한 달 비용(06-glossary `planMonthlyCost`). 단가가 없거나 읽을 수 없으면 `null` — 그 플랜은 계약으로 센다.
 * 월 단가를 먼저 보조 단위까지 내림하고(13-66) 좌석을 곱한다 — 화면의 "좌석 n석 × 월 ₩x" 와 곱이 원 단위까지 같다.
 */
export function planMonthlyCost(b: PlanCostBasis): PlanMonthlyCost | null {
  if (b.unitPrice === null || b.unitPriceMonths === null) return null
  const unitMonthly = monthlyUnitPrice(b.unitPrice, b.unitPriceMonths)
  if (unitMonthly === null) return null
  const seats = countedSeats(b.seatCap, b.seatsUsed)
  return { seats, unitMonthly, minor: toMinor(unitMonthly) * BigInt(seats) }
}

/** `"90000"` · `"4.16"` → 보조 단위 정수(9000000 · 416) */
export function toMinor(text: string): bigint {
  const [int, frac = ''] = text.split('.')
  return BigInt(int!) * 100n + BigInt(frac.padEnd(2, '0').slice(0, 2))
}

/** 보조 단위 정수 → `"90000"` · `"4.16"` 꼴(소수부가 0 이면 정수로) */
export function fromMinor(minor: bigint): string {
  const whole = minor / 100n
  const rest = minor % 100n
  return rest === 0n ? whole.toString() : `${whole}.${rest.toString().padStart(2, '0')}`
}

/**
 * 좌석을 더 쓰게 될 때의 한 달 비용 — 좌석 초과 경고 상자의 "그래도 할당하면 비용도 n석(월 x)으로 셉니다"(13-88).
 * 단가 없는 플랜은 `null` — 비용이 계약이라 그 문장이 사실이 아니다.
 */
export function planCostAfter(b: PlanCostBasis, adding: number): PlanMonthlyCost | null {
  return planMonthlyCost({ ...b, seatsUsed: b.seatsUsed + Math.max(0, adding) })
}
