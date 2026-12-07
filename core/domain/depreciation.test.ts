import { describe, expect, it } from 'vitest'
import {
  residualAt, disposalLoss, endedOnOf, inheritedLifeYears, lifeEndOf, lifeMonths, monthlyDepreciation, type DepreciationAsset,
} from './depreciation'

function months(from: string, n: number): string[] {
  const [y, m] = from.split('-').map(Number) as [number, number]
  return Array.from({ length: n }, (_, i) => {
    const k = y * 12 + m - 1 + i
    return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`
  })
}

const asset = (o: Partial<DepreciationAsset> = {}): DepreciationAsset => ({
  cost: 1_000_001n, acquiredOn: '2026-01-31', months: 48, endedOn: null, ...o,
})

describe('정액법 — 03-flows 13 "하드웨어 감가상각" 4 · 5', () => {
  it('원 단위 내림, 마지막 달에 나머지 — 1,000,001원 · 48개월의 누계 = 취득가', () => {
    const a = asset()
    const each = months('2026-01', 48).map((p) => monthlyDepreciation(a, p))
    expect(each[0]).toBe(20_833n)
    expect(each[46]).toBe(20_833n)
    expect(each[47]).toBe(1_000_001n - 20_833n * 47n)
    expect(each.reduce((s, v) => s + v, 0n)).toBe(1_000_001n)
    expect(residualAt(a, '2029-12')).toEqual({ accumulatedDepreciation: 1_000_001n, residualValue: 0n })
  })

  it('취득한 달부터 센다 — 말일 취득도 그달이 첫 달, 앞 달은 0', () => {
    const a = asset()
    expect(monthlyDepreciation(a, '2025-12')).toBe(0n)
    expect(monthlyDepreciation(a, '2026-01')).toBe(20_833n)
    expect(residualAt(a, '2026-01')).toEqual({ accumulatedDepreciation: 20_833n, residualValue: 1_000_001n - 20_833n })
  })

  it('내용연수가 끝나면 월 감가액 0 · 잔존가 0', () => {
    const a = asset()
    expect(monthlyDepreciation(a, '2030-01')).toBe(0n)
    expect(monthlyDepreciation(a, '2031-06')).toBe(0n)
    expect(residualAt(a, '2031-06')).toEqual({ accumulatedDepreciation: 1_000_001n, residualValue: 0n })
  })

  it('취득가 = 감가액 + 잔존가 — 어느 달이든', () => {
    const a = asset({ cost: 3_333_333n, months: 37 })
    for (const p of months('2025-11', 45)) {
      const v = residualAt(a, p)!
      expect(v.accumulatedDepreciation + v.residualValue).toBe(3_333_333n)
    }
  })
})

describe('내용연수 — 3', () => {
  it('자산의 eolUntil 이 분류 연수를 이긴다', () => {
    expect(lifeMonths('2026-03-10', '2029-03-10', 5)).toBe(36)
    expect(lifeMonths('2026-03-10', null, 5)).toBe(60)
  })

  it('eolUntil 의 날이 취득일의 날보다 앞이면 다 채운 달만', () => {
    expect(lifeMonths('2026-03-10', '2029-03-09', null)).toBe(35)
    expect(lifeMonths('2026-03-10', '2029-03-31', null)).toBe(36)
  })

  it('연수가 어디에도 없거나 만료일이 취득일보다 앞이면 null — 셈에서 빠짐', () => {
    expect(lifeMonths('2026-03-10', null, null)).toBeNull()
    expect(lifeMonths('2026-03-10', '2026-03-01', 4)).toBeNull()
    expect(lifeMonths('2026-03-10', '2026-03-31', 4)).toBeNull()
  })

  it('상위 분류의 연수를 물려받고 하위가 이긴다', () => {
    expect(inheritedLifeYears([4, null, null])).toBe(4)
    expect(inheritedLifeYears([4, 6, null])).toBe(6)
    expect(inheritedLifeYears([4, 6, 3])).toBe(3)
    expect(inheritedLifeYears([null, null])).toBeNull()
    expect(inheritedLifeYears([])).toBeNull()
  })

  it('등록 때 미리 채우는 만료일 = 취득일 + 연수(2월 29일은 평년에 28일)', () => {
    expect(lifeEndOf('2026-03-10', 4)).toBe('2030-03-10')
    expect(lifeEndOf('2028-02-29', 1)).toBe('2029-02-28')
    expect(lifeEndOf('2028-02-29', 4)).toBe('2032-02-29')
    expect(lifeEndOf('2026-03-10', null)).toBeNull()
    expect(lifeEndOf('', 4)).toBeNull()
  })
})

describe('처분 손실 — 6', () => {
  it('폐기한 달에 그때의 잔존가를 한 번 — 그 달부터 감가액 · 잔존가 합계에서 빠진다', () => {
    const a = asset({ cost: 4_800_000n, months: 48, acquiredOn: '2026-01-05', endedOn: '2027-01-20' })
    // 2026/01 ~ 2026/12 열두 달 상각(달마다 100,000) — 2027/01 에 남은 3,600,000 이 손실
    expect(disposalLoss(a)).toEqual({ period: '2027-01', krw: 3_600_000n })
    expect(monthlyDepreciation(a, '2026-12')).toBe(100_000n)
    expect(monthlyDepreciation(a, '2027-01')).toBe(0n)
    expect(monthlyDepreciation(a, '2027-02')).toBe(0n)
    expect(residualAt(a, '2026-12')).toEqual({ accumulatedDepreciation: 1_200_000n, residualValue: 3_600_000n })
    expect(residualAt(a, '2027-01')).toBeNull()
    expect(residualAt(a, '2028-06')).toBeNull()
  })

  it('처분하지 않았거나 다 상각한 뒤 처분하면 손실 없음', () => {
    expect(disposalLoss(asset())).toBeNull()
    expect(disposalLoss(asset({ endedOn: '2031-01-01' }))).toBeNull()
  })

  it('취득한 달에 처분하면 취득가 그대로', () => {
    expect(disposalLoss(asset({ endedOn: '2026-01-31' }))).toEqual({ period: '2026-01', krw: 1_000_001n })
  })

  it('분실 확정과 폐기가 다른 달이면 먼저 온 달', () => {
    expect(endedOnOf('2027-05-02', '2027-03-15')).toBe('2027-03-15')
    expect(endedOnOf('2027-02-02', '2027-03-15')).toBe('2027-02-02')
    expect(endedOnOf(null, '2027-03-15')).toBe('2027-03-15')
    expect(endedOnOf('2027-05-02', null)).toBe('2027-05-02')
    expect(endedOnOf(null, null)).toBeNull()
    const a = asset({ cost: 4_800_000n, acquiredOn: '2026-01-05', endedOn: endedOnOf('2027-05-02', '2027-03-15') })
    expect(disposalLoss(a)).toEqual({ period: '2027-03', krw: 4_800_000n - 1_400_000n })
  })
})
