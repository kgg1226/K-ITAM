import { describe, expect, it } from 'vitest'
import { countedSeats, fromMinor, planCostAfter, planMonthlyCost, toMinor } from './plan-cost'

/** 플랜 단가로 세는 비용(03-decisions 13-74 · 13-121, 리뷰 R-38 완료 조건 1) */
describe('셀 좌석 — 상한이 있으면 max(상한, 사용), 없으면 사용(13-74)', () => {
  it('상한 10 · 8명이면 10석, 11명(초과)이면 11석', () => {
    expect(countedSeats(10, 8)).toBe(10)
    expect(countedSeats(10, 11)).toBe(11)
  })
  it('상한이 없으면 쓰는 좌석 — 8명 → 9명이면 바로 오름', () => {
    expect(countedSeats(null, 8)).toBe(8)
    expect(countedSeats(null, 9)).toBe(9)
  })
  it('상한 0 은 "좌석을 다 뺐다" — 쓰는 사람이 있으면 그 수', () => {
    expect(countedSeats(0, 0)).toBe(0)
    expect(countedSeats(0, 2)).toBe(2)
  })
})

describe('planMonthlyCost — 월 단가 × 셀 좌석', () => {
  it('단가가 없으면 null — 그 플랜은 계약으로 센다', () => {
    expect(planMonthlyCost({ seatCap: 10, seatsUsed: 3, unitPrice: null, unitPriceMonths: null })).toBeNull()
  })
  it('월 단가 30,000 · 상한 10 · 8명 → 10석 × 30,000 = 300,000', () => {
    const c = planMonthlyCost({ seatCap: 10, seatsUsed: 8, unitPrice: '30000', unitPriceMonths: 1 })!
    expect(c.seats).toBe(10)
    expect(c.unitMonthly).toBe('30000')
    expect(fromMinor(c.minor)).toBe('300000')
  })
  it('분기 단가 270,000 → 월 90,000, 연 단가 120 → 월 10, 2년 단가 2,400 → 월 100(13-66 단가 기준)', () => {
    expect(planMonthlyCost({ seatCap: null, seatsUsed: 2, unitPrice: '270000', unitPriceMonths: 3 })!.unitMonthly).toBe('90000')
    expect(planMonthlyCost({ seatCap: null, seatsUsed: 1, unitPrice: '120', unitPriceMonths: 12 })!.unitMonthly).toBe('10')
    expect(fromMinor(planMonthlyCost({ seatCap: null, seatsUsed: 3, unitPrice: '2400', unitPriceMonths: 24 })!.minor)).toBe('300')
  })
  it('외화 — 월 단가를 센트까지 내림한 뒤 좌석을 곱한다(화면의 "n석 × 월 x" 와 곱이 같다)', () => {
    // 연 50 달러 → 월 4.16(내림) × 3석 = 12.48
    const c = planMonthlyCost({ seatCap: null, seatsUsed: 3, unitPrice: '50', unitPriceMonths: 12 })!
    expect(c.unitMonthly).toBe('4.16')
    expect(c.minor).toBe(1248n)
  })
  it('무료(단가 0)는 0 — 단가가 있는 플랜이라 계약은 비교에만 간다', () => {
    const c = planMonthlyCost({ seatCap: 5, seatsUsed: 1, unitPrice: '0', unitPriceMonths: 1 })!
    expect(c.minor).toBe(0n)
  })
  it('읽을 수 없는 단가 · 기준이면 null', () => {
    expect(planMonthlyCost({ seatCap: 1, seatsUsed: 1, unitPrice: 'abc', unitPriceMonths: 1 })).toBeNull()
    expect(planMonthlyCost({ seatCap: 1, seatsUsed: 1, unitPrice: '100', unitPriceMonths: 5 })).toBeNull()
  })
})

describe('planCostAfter — 좌석 초과 경고 상자의 비용 줄(13-88)', () => {
  it('상한 2 · 2석 쓰는 중에 1명 더 → 3석', () => {
    const c = planCostAfter({ seatCap: 2, seatsUsed: 2, unitPrice: '10000', unitPriceMonths: 1 }, 1)!
    expect(c.seats).toBe(3)
    expect(fromMinor(c.minor)).toBe('30000')
  })
  it('단가 없는 플랜은 null — 그 문장이 사실이 아니다', () => {
    expect(planCostAfter({ seatCap: 2, seatsUsed: 2, unitPrice: null, unitPriceMonths: null }, 1)).toBeNull()
  })
})

describe('보조 단위 바꾸기', () => {
  it('toMinor · fromMinor 는 서로 되돌린다', () => {
    for (const t of ['0', '1', '4.16', '90000', '12.5']) expect(fromMinor(toMinor(t))).toBe(t === '12.5' ? '12.50' : t)
  })
})
