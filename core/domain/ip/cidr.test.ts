import { describe, expect, it } from 'vitest'
import { inCidr, isAllowed, normalizeCidr } from './cidr'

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

describe('허용 목록에 넣을 모양 — normalizeCidr', () => {
  it('단일 주소에는 /32 를 붙인다', () => {
    expect(normalizeCidr(' 203.0.113.45 ')).toBe('203.0.113.45/32')
  })

  it('대역은 네트워크 주소로 내린다 — 같은 대역을 두 모양으로 받지 않는다', () => {
    expect(normalizeCidr('10.1.2.3/24')).toBe('10.1.2.0/24')
    expect(normalizeCidr('10.1.2.0/24')).toBe('10.1.2.0/24')
  })

  it('/8 보다 넓은 대역은 받지 않는다 — 켜져 있어도 아무것도 막지 않게 된다', () => {
    expect(normalizeCidr('0.0.0.0/0')).toBeNull()
    expect(normalizeCidr('10.0.0.0/7')).toBeNull()
    expect(normalizeCidr('10.0.0.0/8')).toBe('10.0.0.0/8')
  })

  it('IPv4 가 아니면 받지 않는다', () => {
    expect(normalizeCidr('2001:db8::1')).toBeNull()
    expect(normalizeCidr('256.0.0.1')).toBeNull()
    expect(normalizeCidr('10.0.0.1/33')).toBeNull()
    expect(normalizeCidr('사무실')).toBeNull()
  })
})
