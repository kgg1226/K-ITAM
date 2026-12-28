// 비밀번호 규칙 하나(07-pitfalls 49) — 새로 정할 때 설정값(기본 15, 8 ~ 64) · 로그인 8자(13-306 · 13-338), 흔한 · 유출된 비밀번호 거절(13-305),
// 시연 계정 하나의 로그인 예외(03-decisions 13-76).
import { describe, expect, it } from 'vitest'
import {
  LOGIN_MIN_LENGTH, PASSWORD_MIN_CEIL, PASSWORD_MIN_DEFAULT, PASSWORD_MIN_FLOOR, isPasswordMinAllowed, isShortForLogin,
  isShortPassword, skipsLengthCheck,
} from './password'
import { isCommonPassword } from './password-list'
import { COMMON_PASSWORDS, COMMON_PASSWORD_COUNT } from './common-passwords'

describe('비밀번호 길이 — 새로 정할 때 설정값(기본 15, 8 ~ 64), 로그인 8자 (13-338)', () => {
  it('기본값 15 · 하한 8 · 상한 64', () => {
    expect(PASSWORD_MIN_DEFAULT).toBe(15)
    expect(PASSWORD_MIN_FLOOR).toBe(8)
    expect(PASSWORD_MIN_CEIL).toBe(64)
  })
  it('설정으로 받는 값: 7 · 65 는 거절, 8 · 64 는 받음, 정수가 아니면 거절', () => {
    expect(isPasswordMinAllowed(7)).toBe(false)
    expect(isPasswordMinAllowed(8)).toBe(true)
    expect(isPasswordMinAllowed(64)).toBe(true)
    expect(isPasswordMinAllowed(65)).toBe(false)
    expect(isPasswordMinAllowed(15.5)).toBe(false)
    expect(isPasswordMinAllowed('15')).toBe(false)
    expect(isPasswordMinAllowed(Number.NaN)).toBe(false)
  })
  it('새로 정할 때는 그때의 설정값으로 본다 — 15 이면 14자는 짧고, 8 로 낮추면 8자도 받는다', () => {
    expect(isShortPassword('a'.repeat(14), 15)).toBe(true)
    expect(isShortPassword('a'.repeat(15), 15)).toBe(false)
    expect(isShortPassword('a'.repeat(7), 8)).toBe(true)
    expect(isShortPassword('a'.repeat(8), 8)).toBe(false)
    expect(isShortPassword('a'.repeat(63), 64)).toBe(true)
  })
  it('로그인: 7자는 짧고 8자는 짧지 않다 — 설정을 올려도 기존 비밀번호는 다음 변경까지 그대로 들어온다', () => {
    expect(LOGIN_MIN_LENGTH).toBe(8)
    expect(isShortForLogin('a'.repeat(7))).toBe(true)
    expect(isShortForLogin('a'.repeat(8))).toBe(false)
    expect(isShortForLogin('a'.repeat(12))).toBe(false)
  })
})

describe('흔한 · 유출된 비밀번호 — 내장 목록', () => {
  it('목록의 건수가 머리 주석 · 상수와 같고, 모두 8자 이상 · 소문자 · 겹침 없음 · 이메일 꼴 없음', () => {
    expect(COMMON_PASSWORDS).toHaveLength(COMMON_PASSWORD_COUNT)
    expect(COMMON_PASSWORD_COUNT).toBe(46441)
    expect(new Set(COMMON_PASSWORDS).size).toBe(COMMON_PASSWORDS.length)
    for (const p of COMMON_PASSWORDS) {
      expect(p.length, p).toBeGreaterThanOrEqual(PASSWORD_MIN_FLOOR)
      expect(p, p).toBe(p.toLowerCase())
      expect(p.includes('@'), p).toBe(false)
    }
  })
  it('목록에 있는 비밀번호는 대소문자와 상관없이 거절한다', () => {
    expect(isCommonPassword('1q2w3e4r5t6y7u8i9o0p')).toBe(true)
    expect(isCommonPassword('1Q2W3E4R5T6Y7U8I9O0P')).toBe(true)
    expect(isCommonPassword('123456789987654321')).toBe(true)
  })
  it('8 ~ 14자 흔한 비밀번호도 목록에 있다 — 설정을 낮춰도 짧은 흔한 비밀번호를 거절한다(13-338 ⑤)', () => {
    expect(isCommonPassword('password')).toBe(true)
    expect(isCommonPassword('PASSWORD')).toBe(true)
    expect(isCommonPassword('12345678')).toBe(true)
    expect(isCommonPassword('qwertyuiop')).toBe(true)
  })
  it('목록에 없으면 거절하지 않는다 — 통째로만 맞댄다(앞뒤에 글자를 붙이면 다른 비밀번호)', () => {
    expect(isCommonPassword('bluekettle-river-2026')).toBe(false)
    expect(isCommonPassword('1q2w3e4r5t6y7u8i9o0p!')).toBe(false)
  })
})

describe('로그인 길이 검사를 건너뛰는 것은 시연 계정 이메일 하나', () => {
  const demo = 'demo@example.com'
  it('시연 모드의 시연 이메일과 같으면(대소문자 · 앞뒤 공백 무시) 건너뛴다', () => {
    expect(skipsLengthCheck(demo, demo)).toBe(true)
    expect(skipsLengthCheck(' Demo@Example.COM ', demo)).toBe(true)
  })
  it('다른 이메일 · 이메일 없음 · 시연 모드가 아님(null)은 건너뛰지 않는다', () => {
    expect(skipsLengthCheck('other@example.com', demo)).toBe(false)
    expect(skipsLengthCheck(null, demo)).toBe(false)
    expect(skipsLengthCheck('', demo)).toBe(false)
    expect(skipsLengthCheck(demo, null)).toBe(false)
  })
})
