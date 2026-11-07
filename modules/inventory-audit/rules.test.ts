import { describe, expect, it } from 'vitest'
import { graceUntilOf } from './rules'

describe('실사 유예 — 마감 + 1개월 (03-flows 9)', () => {
  it('달력의 한 달이다', () => {
    expect(graceUntilOf(new Date('2026-11-07T05:00:00Z')).toISOString()).toBe('2026-12-07T05:00:00.000Z')
    expect(graceUntilOf(new Date('2026-12-15T00:00:00Z')).toISOString()).toBe('2027-01-15T00:00:00.000Z')
  })

  it('말일에 마감하면 다음 달 말일로 맞춘다 — 3월로 넘어가지 않는다', () => {
    expect(graceUntilOf(new Date('2027-01-31T09:00:00Z')).toISOString()).toBe('2027-02-28T09:00:00.000Z')
    expect(graceUntilOf(new Date('2028-01-31T09:00:00Z')).toISOString()).toBe('2028-02-29T09:00:00.000Z')
  })
})
