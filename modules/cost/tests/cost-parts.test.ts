import { describe, expect, it } from 'vitest'
import { costParts } from '../rules'

/** 관리용 월간 비용 카드의 막대(리뷰 R-353) — 플랜 단가는 나머지가 아니라 플랜 행의 합이다 */
const rows = [
  { contractId: 'a', cycle: 'ANNUAL' as const, amountKrw: '1000' },
  { contractId: 'a', cycle: 'ANNUAL' as const, amountKrw: '1000' },
  { contractId: 'b', cycle: 'MONTHLY' as const, amountKrw: '500', countedKrw: '300' },
  { contractId: 'c', cycle: 'MONTHLY' as const, amountKrw: '700', covered: true },
  { contractId: 'p', cycle: 'MONTHLY' as const, amountKrw: '2000', plan: true },
]

describe('costParts', () => {
  it('주기마다 덮이지 않은 행의 합(countedKrw 우선) · 계약 수, 플랜 행은 따로', () => {
    const { byCycle, planKrw } = costParts(rows, [])
    expect(byCycle).toEqual([{ cycle: 'ANNUAL', krw: 2000n, n: 1 }, { cycle: 'MONTHLY', krw: 300n, n: 2 }])
    expect(planKrw).toBe(2000n)
  })
  it('플랜 행이 없으면 플랜 단가는 0 — 총액과 주기별 합의 차이를 떠안지 않는다', () => {
    expect(costParts(rows.filter((r) => !('plan' in r)), []).planKrw).toBe(0n)
  })
  it('월 결제를 고르지 않으면 플랜 단가는 빠진다', () => {
    const { byCycle, planKrw } = costParts(rows, ['ANNUAL'])
    expect(byCycle.map((c) => c.cycle)).toEqual(['ANNUAL'])
    expect(planKrw).toBe(0n)
  })
})
