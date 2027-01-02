import { describe, expect, it } from 'vitest'
import { auditAtOf, graceUntilOf } from './rules'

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

describe('정렬 기준 시각 — 주소 값 (screens/inventory-audit "자동 확인", 리뷰 R-435)', () => {
  const now = new Date('2027-01-03T01:00:00.000Z')
  it('지금 이전의 ISO 시각은 그대로 쓴다', () => {
    expect(auditAtOf('2027-01-02T23:59:59.000Z', now).toISOString()).toBe('2027-01-02T23:59:59.000Z')
    expect(auditAtOf('2027-01-02T23:59:59Z', now).toISOString()).toBe('2027-01-02T23:59:59.000Z')
  })
  it('없거나 시각 형식이 아니거나 미래이면 지금', () => {
    for (const raw of [undefined, '', 'abc', '1735689600000', '2027-01-02', '2027-13-45T99:99:99Z', '2027-01-04T00:00:00.000Z']) {
      expect(auditAtOf(raw, now)).toBe(now)
    }
  })
})
