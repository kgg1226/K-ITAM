import { describe, expect, it } from 'vitest'
import { isLossKind, kindCounts, kindFilterOf } from './rules'

describe('보안 사고 값 줄 — R-240', () => {
  it('0 인 종류는 빼고 종류 순서로 센다', () => {
    expect(kindCounts(['OTHER', 'LOSS', 'MALWARE', 'LOSS'])).toEqual([
      { kind: 'LOSS', n: 2 },
      { kind: 'MALWARE', n: 1 },
      { kind: 'OTHER', n: 1 },
    ])
  })

  it('신고가 없으면 빈 배열', () => {
    expect(kindCounts([])).toEqual([])
  })
})

describe('종류 선택 칸', () => {
  it('목록에 있는 값만 받는다', () => {
    expect(kindFilterOf('LEAK')).toBe('LEAK')
    expect(kindFilterOf(['CARRY', 'LOSS'])).toBe('CARRY')
    expect(kindFilterOf('xyz')).toBeNull()
    expect(kindFilterOf(undefined)).toBeNull()
  })

  it('분실만 분실 판정 버튼을 쓴다', () => {
    expect(isLossKind('LOSS')).toBe(true)
    expect(isLossKind('MALWARE')).toBe(false)
  })
})
