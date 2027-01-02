import { describe, expect, it } from 'vitest'
import { REMOTE_ACCESS_SOURCES, isAbroad, isRemoteAccessSource, judgeAccess, parseAccessAt, readAccessHeader } from './rules'

describe('접속 위치 가져오기 — 머리 줄(03-flows 30 "가져오기", 리뷰 R-195)', () => {
  it('화면 말과 흔한 영문 이름을 받는다 — 대소문자 · 공백 · 밑줄 무시', () => {
    expect(readAccessHeader(['일시', '계정(이메일)', '출발지 IP', '기기 이름 또는 자산번호'])).toEqual({ at: { at: 0, email: 1, ip: 2, device: 3 }, missing: [], unknown: [] })
    expect(readAccessHeader(['User_Name', 'Source IP', 'Timestamp'])).toEqual({ at: { at: 2, email: 0, ip: 1 }, missing: [], unknown: [] })
    // 읽지 않는 열은 unknown(리뷰 R-415)
    expect(readAccessHeader(['일시', '계정', '출발지 IP', '국가', '브라우저']).unknown).toEqual(['국가', '브라우저'])
  })
  it('필수 셋 중 없는 열을 말한다 — 기기는 선택', () => {
    expect(readAccessHeader(['email', 'hostname']).missing).toEqual(['at', 'ip'])
  })
})

describe('일시 — 한국 시각 또는 시간대가 붙은 ISO', () => {
  it('YYYY-MM-DD HH:mm(:ss) 은 한국 시각', () => {
    expect(parseAccessAt('2026-12-01 09:30')?.toISOString()).toBe('2026-12-01T00:30:00.000Z')
    expect(parseAccessAt('2026/12/01 00:05:09')?.toISOString()).toBe('2026-11-30T15:05:09.000Z')
  })
  it('ISO 는 시간대대로, 초 아래는 버린다', () => {
    expect(parseAccessAt('2026-12-01T09:30:00.900+09:00')?.toISOString()).toBe('2026-12-01T00:30:00.000Z')
    expect(parseAccessAt('2026-12-01T00:30Z')?.toISOString()).toBe('2026-12-01T00:30:00.000Z')
  })
  it('없는 날 · 시각, 시간대 없는 ISO 꼴이 아닌 것은 null', () => {
    expect(parseAccessAt('2026-02-30 10:00')).toBeNull()
    expect(parseAccessAt('2026-12-01 24:00')).toBeNull()
    expect(parseAccessAt('12/01/2026 10:00')).toBeNull()
    expect(parseAccessAt('')).toBeNull()
  })
})

describe('판정 — 근무지와 다른 나라만 미확인(13-257 ④)', () => {
  const seoul = { country: 'KR', city: 'Seoul' }
  it('같은 나라면 정상, 다른 나라면 미확인', () => {
    expect(judgeAccess(seoul, { country: 'KR', city: 'Busan' }, false)).toBe('OK')
    expect(judgeAccess(seoul, { country: 'JP', city: 'Tokyo' }, false)).toBe('UNCONFIRMED')
  })
  it('도시 판정을 켜면 같은 나라라도 도시가 다르면 미확인 — 근무지에 도시가 있을 때만', () => {
    expect(judgeAccess(seoul, { country: 'KR', city: 'Busan' }, true)).toBe('UNCONFIRMED')
    expect(judgeAccess(seoul, { country: 'KR', city: 'seoul' }, true)).toBe('OK')
    expect(judgeAccess({ country: 'KR', city: null }, { country: 'KR', city: 'Busan' }, true)).toBe('OK')
    expect(judgeAccess(seoul, { country: 'KR', city: null }, true)).toBe('UNCONFIRMED')
  })
  it('근무지가 없거나 위치를 모르면 판정하지 않는다', () => {
    expect(judgeAccess(null, { country: 'JP', city: null }, false)).toBe('UNKNOWN')
    expect(judgeAccess(seoul, null, false)).toBe('UNKNOWN')
  })
  it('건수 줄의 해외 — 근무지 나라와 다르면, 근무지가 없으면 대한민국 기준', () => {
    expect(isAbroad({ country: 'JP' }, { country: 'JP' })).toBe(false)
    expect(isAbroad(null, { country: 'JP' })).toBe(true)
    expect(isAbroad(null, { country: 'KR' })).toBe(false)
    expect(isAbroad(null, null)).toBe(false)
  })
})

describe('원격 접속 기록의 출처(리뷰 R-235)', () => {
  it('VPN · 보안 접속 서비스 둘만 받는다 — 화면 선택 칸의 순서', () => {
    expect([...REMOTE_ACCESS_SOURCES]).toEqual(['VPN', 'SECURE_ACCESS'])
    expect(isRemoteAccessSource('VPN')).toBe(true)
    expect(isRemoteAccessSource('SECURE_ACCESS')).toBe(true)
    for (const v of ['', 'vpn', 'ZTNA', null, undefined, 1]) expect(isRemoteAccessSource(v)).toBe(false)
  })
})
