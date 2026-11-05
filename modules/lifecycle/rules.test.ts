import { describe, expect, it } from 'vitest'
import { actionsFor, daysUntil, isDateUrgent, isHeld } from './rules'

const today = new Date('2026-11-05T09:00:00Z')

describe('날짜', () => {
  it('남은 날을 센다', () => {
    expect(daysUntil('2026-11-10', today)).toBe(5)
    expect(daysUntil('2026-11-05', today)).toBe(0)
    expect(daysUntil('2026-11-01', today)).toBe(-4)
    expect(daysUntil(null, today)).toBeNull()
  })

  it('30일 이하와 지난 건만 급한 것으로 본다', () => {
    expect(isDateUrgent(31)).toBe(false)
    expect(isDateUrgent(30)).toBe(true)
    expect(isDateUrgent(-1)).toBe(true)
    expect(isDateUrgent(null)).toBe(false)
  })
})

describe('보유 판정', () => {
  it('폐기만 보유에서 빠진다', () => {
    expect(isHeld('IN_USE')).toBe(true)
    expect(isHeld('IN_STOCK')).toBe(true)
    expect(isHeld('DISPOSED')).toBe(false)
  })
})

describe('화면에 띄울 동작', () => {
  it('재고에서는 배정·수리·폐기', () => {
    expect(actionsFor('IN_STOCK', false)).toEqual(['ASSIGN', 'REPAIR_IN', 'DISPOSE'])
  })

  it('사용 중에서는 폐기가 없다', () => {
    expect(actionsFor('IN_USE', true)).not.toContain('DISPOSE')
  })

  it('수리 중 보유자가 없으면 돌려줄 곳이 없다', () => {
    expect(actionsFor('REPAIR', true)).toEqual(['REPAIR_OUT'])
    expect(actionsFor('REPAIR', false)).toEqual([])
  })

  it('폐기에서는 할 수 있는 것이 없다', () => {
    expect(actionsFor('DISPOSED', false)).toEqual([])
  })
})
