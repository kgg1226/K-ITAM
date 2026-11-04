import { describe, expect, it } from 'vitest'
import { inCidr, isAllowed } from './cidr'

describe('CIDR 판정', () => {
  it('단일 주소', () => {
    expect(inCidr('203.0.113.45', '203.0.113.45')).toBe(true)
    expect(inCidr('203.0.113.46', '203.0.113.45')).toBe(false)
  })

  it('대역', () => {
    expect(inCidr('203.0.113.45', '203.0.113.0/24')).toBe(true)
    expect(inCidr('203.0.114.45', '203.0.113.0/24')).toBe(false)
  })

  it('잘못된 입력은 거부한다', () => {
    expect(inCidr('999.0.0.1', '0.0.0.0/0')).toBe(false)
    expect(inCidr('203.0.113.45', '203.0.113.0/99')).toBe(false)
    expect(isAllowed(null, ['0.0.0.0/0'])).toBe(false)
  })

  it('목록 중 하나라도 맞으면 통과', () => {
    expect(isAllowed('10.0.0.5', ['203.0.113.0/24', '10.0.0.0/8'])).toBe(true)
  })
})
