import { describe, expect, it } from 'vitest'
import {
  allPublic, certDay, failShowCutoff, failTagOf, hostnameOf, isPublicIp, parentNames, rdapExpiration, rdapServerFor,
} from './domain-check'

describe('hostnameOf — 자산 이름이 도메인 꼴일 때만(03-flows 33 대상)', () => {
  it('소문자 · 끝 점을 정리한다', () => {
    expect(hostnameOf(' Example.COM. ')).toBe('example.com')
    expect(hostnameOf('shop.example.co.kr')).toBe('shop.example.co.kr')
    expect(hostnameOf('xn--9n2bp8q.example')).toBe('xn--9n2bp8q.example')
  })
  it('도메인 꼴이 아니면 null — IP · 한 칸 · 빈칸 · 공백 · 하이픈 끝', () => {
    for (const v of ['', null, 'localhost', '1.2.3.4', 'a b.example', '-a.example', 'a-.example', 'example..com', '도메인.example']) {
      expect(hostnameOf(v)).toBeNull()
    }
  })
})

describe('parentNames — 왼쪽부터 한 칸씩, 세 번까지', () => {
  it('하위 도메인', () => {
    expect(parentNames('a.b.c.example.com')).toEqual(['a.b.c.example.com', 'b.c.example.com', 'c.example.com'])
    expect(parentNames('www.example.com')).toEqual(['www.example.com', 'example.com'])
    expect(parentNames('example.com')).toEqual(['example.com'])
  })
})

describe('isPublicIp — 공인 주소에만 접속한다(SSRF 방지)', () => {
  it('IPv4 비공인 범위', () => {
    for (const ip of ['0.0.0.0', '10.1.2.3', '127.0.0.1', '100.64.0.1', '100.127.255.255', '169.254.169.254', '172.16.0.1', '172.31.255.255',
      '192.168.0.1', '192.0.2.10', '198.18.0.1', '198.51.100.7', '203.0.113.9', '224.0.0.1', '255.255.255.255']) {
      expect(isPublicIp(ip), ip).toBe(false)
    }
  })
  it('IPv4 공인', () => {
    for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '100.128.0.1', '93.184.216.34']) expect(isPublicIp(ip), ip).toBe(true)
  })
  it('IPv6 — 전역 유니캐스트만, 품은 IPv4 는 IPv4 로', () => {
    for (const ip of ['::1', '::', 'fe80::1', 'fc00::1', 'fd12:3456::1', 'ff02::1', '2001:db8::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1',
      '2002:0a00:0001::1', '2001:0:1::1', 'fe80::1%eth0', 'zz::1', '1:2:3']) {
      expect(isPublicIp(ip), ip).toBe(false)
    }
    for (const ip of ['2606:4700:4700::1111', '2a00:1450:4001:80b::200e', '::ffff:8.8.8.8', '2002:0808:0808::1']) {
      expect(isPublicIp(ip), ip).toBe(true)
    }
  })
  it('allPublic — 하나라도 비공인이면 접속하지 않는다', () => {
    expect(allPublic(['8.8.8.8', '1.1.1.1'])).toBe(true)
    expect(allPublic(['8.8.8.8', '10.0.0.1'])).toBe(false)
    expect(allPublic([])).toBe(false)
  })
})

describe('RDAP', () => {
  const bootstrap = {
    services: [
      [['com', 'net'], ['https://rdap.example.net/rdap/']],
      [['example'], ['http://plain.example/', 'https://rdap.example/v1']],
      [['co.example'], ['https://co.rdap.example/']],
    ],
  }
  it('부트스트랩에서 https 서버 — 가장 긴 접미사', () => {
    expect(rdapServerFor(bootstrap, 'www.sample.com')).toBe('https://rdap.example.net/rdap/')
    expect(rdapServerFor(bootstrap, 'a.example')).toBe('https://rdap.example/v1/')
    expect(rdapServerFor(bootstrap, 'a.co.example')).toBe('https://co.rdap.example/')
  })
  it('없으면 null(직접 입력), 형식이 틀리면 throw', () => {
    expect(rdapServerFor(bootstrap, 'a.test')).toBeNull()
    expect(() => rdapServerFor({}, 'a.com')).toThrow()
  })
  it('events 의 expiration → 한국 날짜', () => {
    expect(rdapExpiration({ events: [{ eventAction: 'registration', eventDate: '2020-01-01T00:00:00Z' },
      { eventAction: 'expiration', eventDate: '2027-03-01T20:00:00Z' }] })).toBe('2027-03-02')
    expect(rdapExpiration({ events: [] })).toBeNull()
    expect(rdapExpiration({ events: [{ eventAction: 'expiration', eventDate: 'x' }] })).toBeNull()
    expect(rdapExpiration(null)).toBeNull()
  })
})

describe('certDay', () => {
  it('valid_to → 한국 날짜', () => {
    expect(certDay('Mar  1 12:00:00 2027 GMT')).toBe('2027-03-01')
    expect(certDay('Mar  1 16:00:00 2027 GMT')).toBe('2027-03-02')
    expect(certDay('')).toBeNull()
    expect(certDay('nope')).toBeNull()
  })
})

describe('실패 태그 — 사흘 이상, 7일 넘으면 주황', () => {
  const now = new Date('2026-12-20T03:00:00Z') // 12:00 KST
  const kst = (d: string) => new Date(`${d}T09:00:00+09:00`)
  it('첫날 1일부터 센다', () => {
    expect(failTagOf(null, now)).toBeNull()
    expect(failTagOf(kst('2026-12-20'), now)).toBeNull()
    expect(failTagOf(kst('2026-12-19'), now)).toBeNull()
    expect(failTagOf(kst('2026-12-18'), now)).toEqual({ days: 3, warn: false })
    expect(failTagOf(kst('2026-12-14'), now)).toEqual({ days: 7, warn: false })
    expect(failTagOf(kst('2026-12-13'), now)).toEqual({ days: 8, warn: true })
  })
  it('거르기 경계와 태그가 같은 날에 갈린다', () => {
    const cut = failShowCutoff(now)
    expect(kst('2026-12-18') < cut).toBe(true)
    expect(new Date('2026-12-18T23:59:59+09:00') < cut).toBe(true)
    expect(new Date('2026-12-19T00:00:00+09:00') < cut).toBe(false)
  })
})
