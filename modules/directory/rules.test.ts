import { describe, expect, it } from 'vitest'
import { canChangeStatus, canMarkLeft, isCia, isGrade, isUpgrade, retainUntilFrom } from './rules'

describe('등급', () => {
  it('1~3 만 등급이다', () => {
    expect(isGrade(1)).toBe(true)
    expect(isGrade(3)).toBe(true)
    expect(isGrade(0)).toBe(false)
    expect(isGrade(4)).toBe(false)
    expect(isGrade('2')).toBe(false)
  })

  it('세 축이 모두 등급이어야 CIA 다', () => {
    expect(isCia({ c: 1, i: 2, a: 3 })).toBe(true)
    expect(isCia({ c: 1, i: 2, a: 9 })).toBe(false)
  })

  it('합이 커지면 올라가는 방향이다', () => {
    expect(isUpgrade({ c: 1, i: 1, a: 1 }, { c: 3, i: 1, a: 1 })).toBe(true)
    expect(isUpgrade({ c: 3, i: 3, a: 3 }, { c: 1, i: 1, a: 1 })).toBe(false)
  })
})

describe('퇴사', () => {
  it('보유 자산이 있으면 퇴사로 바꿀 수 없다', () => {
    expect(canMarkLeft(0)).toBe(true)
    expect(canMarkLeft(1)).toBe(false)
  })

  it('퇴사에서 되돌아오는 길은 없다', () => {
    expect(canChangeStatus('ACTIVE', 'ON_LEAVE')).toBe(true)
    expect(canChangeStatus('ON_LEAVE', 'ACTIVE')).toBe(true)
    expect(canChangeStatus('LEFT', 'ACTIVE')).toBe(false)
    expect(canChangeStatus('ACTIVE', 'ACTIVE')).toBe(false)
  })

  it('파기 예정일은 퇴사일에 보유기간을 더한 날이다', () => {
    expect(retainUntilFrom(new Date('2026-03-31T00:00:00Z'), 12)).toBe('2027-03-31')
    // 1월 31일 + 1개월이 3월로 굴러가지 않는다
    expect(retainUntilFrom(new Date('2026-01-31T00:00:00Z'), 1)).toBe('2026-02-28')
  })
})
