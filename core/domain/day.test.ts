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
