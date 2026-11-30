// 비밀번호 길이 규칙 하나(07-pitfalls 49)와 시연 계정 하나의 로그인 예외(03-decisions 13-76).
import { describe, expect, it } from 'vitest'
import { PASSWORD_MIN_LENGTH, isShortPassword, skipsLengthCheck } from './password'

describe('비밀번호 길이 — 12자', () => {
  it('11자는 짧고 12자는 짧지 않다', () => {
    expect(PASSWORD_MIN_LENGTH).toBe(12)
    expect(isShortPassword('a'.repeat(11))).toBe(true)
    expect(isShortPassword('a'.repeat(12))).toBe(false)
  })
})

describe('로그인 길이 검사를 건너뛰는 것은 시연 계정 이메일 하나', () => {
  const demo = 'demo@example.test'
  it('시연 모드의 시연 이메일과 같으면(대소문자 · 앞뒤 공백 무시) 건너뛴다', () => {
    expect(skipsLengthCheck(demo, demo)).toBe(true)
    expect(skipsLengthCheck(' Demo@Example.TEST ', demo)).toBe(true)
  })
  it('다른 이메일 · 이메일 없음 · 시연 모드가 아님(null)은 건너뛰지 않는다', () => {
    expect(skipsLengthCheck('other@example.test', demo)).toBe(false)
    expect(skipsLengthCheck(null, demo)).toBe(false)
    expect(skipsLengthCheck('', demo)).toBe(false)
    expect(skipsLengthCheck(demo, null)).toBe(false)
  })
})
