import { describe, expect, it } from 'vitest'
import {
  CONTRACT_TERM_MONTHS, CONTRACT_TERM_OTHER, contractTermKind, isContractTermMonths, termEndDay, termOf,
} from './contract-term'
import { shiftDays } from './day'

/** 말일 시작 — 13-96 조건 1 의 표 */
const MONTH_ENDS = ['2026-01-31', '2026-01-30', '2026-02-28', '2024-02-29', '2026-04-30', '2026-12-31']

describe('종료일 — 말일을 지킨다(03-decisions 13-96, 리뷰 R-39)', () => {
  it('그림 U2 의 표 — 2026/12/01 시작', () => {
    expect(termEndDay('2026-12-01', 1)).toBe('2026-12-31')
    expect(termEndDay('2026-12-01', 12)).toBe('2027-11-30')
    expect(termEndDay('2026-12-01', 3)).toBe('2027-02-28')
    expect(termEndDay('2026-12-01', 6)).toBe('2027-05-31')
    expect(termEndDay('2026-12-01', 24)).toBe('2028-11-30')
    expect(termEndDay('2026-12-01', 36)).toBe('2029-11-30')
  })

  it('말일 시작 — 1/31 월간 2/28 · 3/1 월간 3/31 · 2024/2/29 연간 2025/2/28 · 1/30 월간 2/28', () => {
    expect(termEndDay('2026-01-31', 1)).toBe('2026-02-28')
    expect(termEndDay('2026-03-01', 1)).toBe('2026-03-31')
    expect(termEndDay('2024-02-29', 12)).toBe('2025-02-28')
    expect(termEndDay('2026-01-30', 1)).toBe('2026-02-28')
    expect(termEndDay('2024-01-31', 1)).toBe('2024-02-29')
    expect(termEndDay('2026-12-31', 1)).toBe('2027-01-30')
    expect(termEndDay('2026-01-01', 120)).toBe('2035-12-31')
  })

  it('읽을 수 없는 시작일 · 개월 수는 null', () => {
    expect(termEndDay('', 12)).toBeNull()
    expect(termEndDay('2026-02-30', 12)).toBeNull()
    expect(termEndDay('2026/12/01', 12)).toBeNull()
    expect(termEndDay('2026-12-01', 0)).toBeNull()
    expect(termEndDay('2026-12-01', 1.5)).toBeNull()
  })

  it('조건 1 — 모든 개월 수 × 말일 시작에서 "계산한 종료일 → 되짚기 → 같은 기간"', () => {
    for (const start of [...MONTH_ENDS, '2026-12-01', '2026-03-01', '2026-07-15']) {
      for (const months of CONTRACT_TERM_MONTHS) {
        const end = termEndDay(start, months)!
        expect(end >= start, `${start} + ${months}`).toBe(true)
        expect(termOf(start, end, months), `${start} + ${months} → ${end}`).toBe(months)
      }
    }
  })

  it('조건 3 — 1/31 월간의 다음 날에서 월간을 세 번 이으면 2/28 · 3/31 · 4/30, 빈 날이 없다', () => {
    const ends: string[] = []
    let start = '2026-01-31'
    for (let i = 0; i < 4; i++) {
      const end = termEndDay(start, 1)!
      ends.push(end)
      start = shiftDays(end, 1)
    }
    expect(ends).toEqual(['2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31'])
  })
})

describe('되짚기 — 저장하지 않은 기간을 날짜 · 개월 수로 고른다(02-data-model contract)', () => {
  it('종료일을 고쳤거나(유예) 개월 수가 목록 밖이면 직접(null)', () => {
    expect(termOf('2026-12-01', '2027-11-30', 12)).toBe(12)
    expect(termOf('2026-12-01', '2027-12-15', 12)).toBeNull()
    expect(termOf('2026-12-01', '2027-04-30', 5)).toBeNull()
    // 2026/1/31 월간을 예전 규칙(− 1일)으로 저장했다면 직접이다
    expect(termOf('2026-01-31', '2026-02-27', 1)).toBeNull()
  })

  it('세 갈래 · 기타 목록', () => {
    expect([contractTermKind(1), contractTermKind(12), contractTermKind(36)]).toEqual(['MONTH', 'YEAR', 'OTHER'])
    expect(CONTRACT_TERM_OTHER).toEqual([3, 6, 24, 36, 48, 60, 72, 84, 96, 108, 120])
    expect(isContractTermMonths(5)).toBe(false)
  })
})
