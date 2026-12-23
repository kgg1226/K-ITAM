import { describe, expect, it } from 'vitest'
import {
  CODE_ALPHABET, CODE_LENGTH, codeForDisplay, endedParam, isCodeShape, isPublicP256Jwk, normalizeCode, parseDeviceKeyHeader, thumbprintInput,
} from './multi-device'

describe('기기 등록 코드 꼴(13-348 ④)', () => {
  it('붙임표 · 빈칸은 무시하고 소문자는 대문자로 읽는다', () => {
    expect(normalizeCode(' abcd-efgh ')).toBe('ABCDEFGH')
  })
  it('8자 · 헷갈리는 글자(0 · O · 1 · I) 없는 글자만', () => {
    expect(CODE_ALPHABET).not.toMatch(/[01OI]/)
    expect(isCodeShape('ABCDEFGH')).toBe(true)
    expect(isCodeShape('ABCDEFG')).toBe(false)
    expect(isCodeShape('ABCDEFG0')).toBe(false)
    expect(isCodeShape('ABCDEFGI')).toBe(false)
    expect(CODE_LENGTH).toBe(8)
  })
  it('발급 창에는 넷씩 끊어 보인다', () => {
    expect(codeForDisplay('ABCDEFGH')).toBe('ABCD-EFGH')
  })
})

describe('기기 등록 키 머리', () => {
  const x = 'A'.repeat(43)
  it('공개키만 받는다 — 비밀 칸(d)이 있으면 거절', () => {
    expect(isPublicP256Jwk({ kty: 'EC', crv: 'P-256', x, y: x })).toBe(true)
    expect(isPublicP256Jwk({ kty: 'EC', crv: 'P-256', x, y: x, d: x })).toBe(false)
    expect(isPublicP256Jwk({ kty: 'EC', crv: 'P-384', x, y: x })).toBe(false)
    expect(isPublicP256Jwk({ kty: 'RSA', n: x, e: 'AQAB' })).toBe(false)
  })
  it('지문 입력은 RFC 7638 순서(crv · kty · x · y)', () => {
    expect(thumbprintInput({ kty: 'EC', crv: 'P-256', x: 'X', y: 'Y' })).toBe('{"crv":"P-256","kty":"EC","x":"X","y":"Y"}')
  })
  it('x-device-key 는 "키 id(43자).서명(base64url)" 꼴만', () => {
    const sig = 'B'.repeat(86)
    expect(parseDeviceKeyHeader(`${x}.${sig}`)).toEqual({ keyId: x, sig })
    expect(parseDeviceKeyHeader(`${x}${sig}`)).toBeNull()
    expect(parseDeviceKeyHeader(`${x}.${sig}=`)).toBeNull()
    expect(parseDeviceKeyHeader(null)).toBeNull()
  })
})

describe('끝난 세션의 까닭 → 로그인 화면 주소 값', () => {
  it('다른 곳에서 로그인 · 기기 해제만 band 가 있다', () => {
    expect(endedParam('SIGNED_IN_ELSEWHERE')).toBe('elsewhere')
    expect(endedParam('DEVICE_REVOKED')).toBe('revoked')
    expect(endedParam('ACCOUNT_LOCKED')).toBeNull()
    expect(endedParam(null)).toBeNull()
  })
})
