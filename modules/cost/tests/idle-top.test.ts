import { describe, expect, it } from 'vitest'
import { idleTop } from '../rules'

/** 대시보드 재무 개요 미사용 시트 줄 — 금액 큰 순 셋 + "그 외 n개"(03-decisions 13-247, 리뷰 R-182) */
describe('idleTop', () => {
  it('한 달 값으로 견준다 — 연 결제는 12로 나눈다', () => {
    const rows = [
      { label: 'A', seats: 9, cycle: 'MONTHLY' as const, krw: '10000' },
      { label: 'B', seats: 1, cycle: 'ANNUAL' as const, krw: '240000' },
      { label: 'C', seats: 2, cycle: 'MONTHLY' as const, krw: '30000' },
      { label: 'D', seats: 5, cycle: 'ANNUAL' as const, krw: '60000' },
    ]
    expect(idleTop(rows).map((r) => r.label)).toEqual(['C', 'B', 'A'])
  })

  it('금액이 없으면(볼 수 없음 · 환율 없음) 빈 시트 수 순, 금액 있는 줄 뒤에', () => {
    const rows = [
      { label: 'A', seats: 1, cycle: 'MONTHLY' as const },
      { label: 'B', seats: 7, cycle: 'MONTHLY' as const, krw: null },
      { label: 'C', seats: 3, cycle: 'ANNUAL' as const, krw: '12' },
      { label: 'D', seats: 4, cycle: 'MONTHLY' as const },
    ]
    expect(idleTop(rows).map((r) => r.label)).toEqual(['C', 'B', 'D'])
  })

  it('셋 이하면 그대로 모두', () => {
    expect(idleTop([{ label: 'A', seats: 1, cycle: 'MONTHLY' as const, krw: '1' }])).toHaveLength(1)
  })
})
