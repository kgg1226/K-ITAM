import { describe, expect, it } from 'vitest'
import { exactIpv4, inCidr, isAllowed, normalizeCidr } from './cidr'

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

describe('IP 필터의 한 주소 — exactIpv4(03-decisions 13-163 · 리뷰 R-69)', () => {
  it('점 넷 · 칸마다 0 ~ 255 인 주소는 그대로 받는다', () => {
    for (const ip of ['198.51.100.7', '0.0.0.0', '255.255.255.255', '10.0.0.1']) expect(exactIpv4(ip)).toBe(ip)
  })

  it('대역 표기는 받지 않는다 — 한 주소만', () => {
    expect(exactIpv4('198.51.100.0/24')).toBeNull()
    expect(exactIpv4('198.51.100.7/32')).toBeNull()
  })

  it('잘못된 값은 받지 않는다 — 범위 밖 · 칸 수 · 앞 0 · 빈칸 · 빈 글자 · IPv6 · 글자', () => {
    for (const bad of [
      '256.1.1.1', '1.2.3', '1.2.3.4.5', '010.1.1.1', '1.2.3.04', ' 1.2.3.4', '1.2.3.4 ', '', '...', '1..2.3',
      '::1', '2001:db8::1', 'abc', '1.2.3.x', '1.2.3.4\n', '１.2.3.4',
    ]) expect(exactIpv4(bad), bad).toBeNull()
  })
})
