// 플랜 단가 기준과 월 단가(03-flows 10 "플랜 단가와 단가 기준", 03-decisions 13-66, 리뷰 R-37).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  PRICE_BASIS_DEFAULT, PRICE_BASIS_MONTHS, PRICE_BASIS_OTHER, isPriceBasisMonths, monthlyUnitPrice, priceBasisKind,
} from './plan-price'

describe('단가 기준 — 월 1 · 분기 3 · 반기 6 · 연 12 · 2년 ~ 10년', () => {
  it('고를 수 있는 개월 수는 열셋이고 기본은 월이다', () => {
    expect([...PRICE_BASIS_MONTHS]).toEqual([1, 3, 6, 12, 24, 36, 48, 60, 72, 84, 96, 108, 120])
    expect(PRICE_BASIS_DEFAULT).toBe(1)
    expect(isPriceBasisMonths(3)).toBe(true)
    for (const bad of [0, 2, 13, 18, 132, -1, 1.5]) expect(isPriceBasisMonths(bad)).toBe(false)
  })
  it('칸의 세 갈래 — 월 · 연 · 기타(분기 · 반기 · 2년 ~ 10년)', () => {
    expect(priceBasisKind(1)).toBe('MONTH')
    expect(priceBasisKind(12)).toBe('YEAR')
    expect(PRICE_BASIS_OTHER).toEqual([3, 6, 24, 36, 48, 60, 72, 84, 96, 108, 120])
    for (const m of PRICE_BASIS_OTHER) expect(priceBasisKind(m)).toBe('OTHER')
  })
  it('DB 의 CHECK 목록과 같다 — 한쪽만 바꾸면 빨개진다', () => {
    const sql = readFileSync('prisma/migrations/20261130090000_plan_unit_price_months/migration.sql', 'utf8')
    const m = /"unit_price_months" IN \(([^)]+)\)/.exec(sql)
    expect(m?.[1]!.split(',').map((x) => Number(x.trim()))).toEqual([...PRICE_BASIS_MONTHS])
  })
})

describe('월 단가 = 단가 ÷ 개월 수 — 소수 둘째 자리까지 내림', () => {
  it('기준 그림 U1 — 분기 ₩270,000 은 월 ₩90,000', () => {
    expect(monthlyUnitPrice('270000', 3)).toBe('90000')
  })
  it('월은 그대로 · 연은 ÷ 12 · 2년은 ÷ 24', () => {
    expect(monthlyUnitPrice('20000', 1)).toBe('20000')
    expect(monthlyUnitPrice('240000', 12)).toBe('20000')
    expect(monthlyUnitPrice('480000', 24)).toBe('20000')
  })
  it('나누어떨어지지 않으면 보조 단위까지 내림한다 — 올리지 않는다', () => {
    expect(monthlyUnitPrice('100000', 3)).toBe('33333.33')
    expect(monthlyUnitPrice('100', 12)).toBe('8.33')
    expect(monthlyUnitPrice('0.05', 6)).toBe('0')
    expect(monthlyUnitPrice('12.50', 3)).toBe('4.16')
  })
  it('큰 금액도 끝자리가 어긋나지 않는다(BigInt)', () => {
    expect(monthlyUnitPrice('999999999999.99', 1)).toBe('999999999999.99')
    expect(monthlyUnitPrice('999999999999.99', 3)).toBe('333333333333.33')
  })
  it('0 은 0 — 무료 플랜', () => {
    expect(monthlyUnitPrice('0', 12)).toBe('0')
  })
  it('읽을 수 없는 단가 · 고를 수 없는 기준은 null', () => {
    for (const bad of ['', 'abc', '-1', '1.234', '1e3']) expect(monthlyUnitPrice(bad, 1)).toBeNull()
    expect(monthlyUnitPrice('1000', 2)).toBeNull()
    expect(monthlyUnitPrice('1000', 0)).toBeNull()
  })
})
