import { describe, expect, it } from 'vitest'
import { ipKey, isPrivateIp } from './addr'

describe('IP 를 수로(접속 위치 기록, 리뷰 R-195)', () => {
  it('IPv4 — 네 칸, 255 넘으면 · 앞자리 0 이면 아니다', () => {
    expect(ipKey('203.0.113.7')).toEqual({ v: 4, n: 3405803783n, text: '203.0.113.7' })
    expect(ipKey(' 0.0.0.1 ')?.n).toBe(1n)
    expect(ipKey('256.0.0.1')).toBeNull()
    expect(ipKey('10.01.0.1')).toBeNull()
    expect(ipKey('10.0.0')).toBeNull()
    expect(ipKey('example.com')).toBeNull()
  })

  it('IPv6 — 줄임(::) · 끝의 IPv4 꼴 · 잘못된 꼴', () => {
    expect(ipKey('2001:db8::1')).toEqual({ v: 6, n: (0x20010db8n << 96n) + 1n, text: '2001:db8:0:0:0:0:0:1' })
    expect(ipKey('::1')?.n).toBe(1n)
    expect(ipKey('2001:db8::ffff:1:2')?.v).toBe(6)
    expect(ipKey('64:ff9b::192.0.2.33')?.n).toBe((0x64ff9bn << 96n) + 0xc0000221n)
    expect(ipKey('2001:db8::1::2')).toBeNull()
    expect(ipKey('2001:db8:1:2:3:4:5:6:7')).toBeNull()
    expect(ipKey('2001:db8:zz::1')).toBeNull()
  })

  it('IPv4 대응 IPv6(::ffff:a.b.c.d)은 IPv4 로 본다 — 같은 범위 표로 찾게', () => {
    expect(ipKey('::ffff:198.51.100.20')).toEqual({ v: 4, n: ipKey('198.51.100.20')!.n, text: '198.51.100.20' })
  })

  it('사설 · 되돌이 · 연결 국한은 위치를 판정하지 않는다', () => {
    for (const ip of ['10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.0.10', '127.0.0.1', '169.254.1.1', '100.64.0.1', '::1', 'fd00::1', 'fe80::1']) {
      expect(isPrivateIp(ipKey(ip)!), ip).toBe(true)
    }
    for (const ip of ['172.32.0.1', '203.0.113.7', '198.51.100.1', '2001:db8::1']) {
      expect(isPrivateIp(ipKey(ip)!), ip).toBe(false)
    }
  })
})
