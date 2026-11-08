import { describe, expect, it } from 'vitest'
import { dayOf, kstDayOf, kstToday } from './day'

describe('dayOf · kstDayOf — 날짜 칸과 시각 칸을 가른다 (리뷰 01 R-8)', () => {
  it('dayOf 는 날짜 칸(UTC 자정 저장)을 그대로 자른다', () => {
    expect(dayOf(new Date('2026-11-07T00:00:00Z'))).toBe('2026-11-07')
    expect(dayOf(null)).toBeNull()
  })

  it('kstDayOf 는 시각 칸을 한국 날짜로 — 한국 01:00 은 UTC 로는 전날이다', () => {
    const at = new Date('2026-11-06T16:00:00Z') // 한국 2026-11-07 01:00
    expect(kstDayOf(at)).toBe('2026-11-07')
    expect(dayOf(at)).toBe('2026-11-06') // 이 차이가 R-8 이었다
  })

  it('kstDayOf 는 한국 하루의 끝까지 같은 날이다', () => {
    expect(kstDayOf(new Date('2026-11-06T15:00:00Z'))).toBe('2026-11-07') // 한국 00:00
    expect(kstDayOf(new Date('2026-11-07T14:59:59Z'))).toBe('2026-11-07') // 한국 23:59:59
    expect(kstDayOf(null)).toBeNull()
  })

  it('지금 시각의 kstDayOf 는 kstToday 와 같다', () => {
    const now = new Date()
    expect(kstDayOf(now)).toBe(kstToday(now))
  })
})

describe('달 — 월간 내보내기의 기간 (03-flows 15)', () => {
  it('이번 달은 한국 달력이다 — 한국 1일 08:00 은 UTC 로는 전달', async () => {
    const { kstPeriod } = await import('./day')
    expect(kstPeriod(new Date('2026-11-30T23:30:00Z'))).toBe('2026-12') // 한국 12-01 08:30
    expect(kstPeriod(new Date('2026-11-30T14:59:59Z'))).toBe('2026-11') // 한국 11-30 23:59
  })

  it('앞뒤 달은 연도를 넘긴다', async () => {
    const { shiftPeriod } = await import('./day')
    expect(shiftPeriod('2027-01', -1)).toBe('2026-12')
    expect(shiftPeriod('2026-12', 1)).toBe('2027-01')
    expect(shiftPeriod('2026-11', -12)).toBe('2025-11')
  })

  it('달의 시작은 한국 1일 00:00 — UTC 로는 전날 15:00', async () => {
    const { kstMonthStart } = await import('./day')
    expect(kstMonthStart('2026-11').toISOString()).toBe('2026-10-31T15:00:00.000Z')
  })

  it('이력 jsonb 의 날짜 글자를 날짜로', async () => {
    const { dayOfJson } = await import('./day')
    expect(dayOfJson('2027-03-31T00:00:00.000Z')).toBe('2027-03-31')
    expect(dayOfJson(null)).toBeNull()
    expect(dayOfJson('아님')).toBeNull()
    expect(dayOfJson(new Date('2027-03-31T00:00:00Z'))).toBe('2027-03-31')
  })
})
