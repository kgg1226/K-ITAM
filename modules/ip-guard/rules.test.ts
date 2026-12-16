import { describe, expect, it } from 'vitest'
import { monthNumber, reviewMemoError, reviewMonthOf } from './rules'

describe('로그 점검 — 대상 달(03-flows 25, 리뷰 R-177)', () => {
  it('지난달분 — 한국 날짜 기준', () => {
    expect(reviewMonthOf(new Date('2026-12-05T01:00:00Z'))).toBe('2026-11')
    expect(reviewMonthOf(new Date('2026-03-31T10:00:00Z'))).toBe('2026-02')
  })

  it('1월이면 지난해 12월분', () => {
    expect(reviewMonthOf(new Date('2027-01-10T00:00:00Z'))).toBe('2026-12')
  })

  it('UTC 로는 전날이어도 한국 날짜로 센다 — 2월 1일 00:30(KST) 는 1월분', () => {
    // 2027-01-31T15:30Z = 2027-02-01 00:30 KST
    expect(reviewMonthOf(new Date('2027-01-31T15:30:00Z'))).toBe('2027-01')
    // 2026-12-31T14:59Z = 2026-12-31 23:59 KST → 11월분
    expect(reviewMonthOf(new Date('2026-12-31T14:59:00Z'))).toBe('2026-11')
  })

  it('달 숫자', () => {
    expect(monthNumber('2026-11')).toBe(11)
    expect(monthNumber('2027-01')).toBe(1)
  })

  it('메모 — 이상 있음이면 필수, 이상 없음이면 비워도 됨, 500자까지', () => {
    expect(reviewMemoError('ISSUE', '  ')).toBe('required')
    expect(reviewMemoError('ISSUE', '새벽 시도 확인 · 차단 유지')).toBeNull()
    expect(reviewMemoError('OK', '')).toBeNull()
    expect(reviewMemoError('OK', 'a'.repeat(501))).toBe('tooLong')
    expect(reviewMemoError('ISSUE', 'a'.repeat(500))).toBeNull()
  })
})
