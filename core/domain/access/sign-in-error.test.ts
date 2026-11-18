import { describe, expect, it } from 'vitest'
import { IP_DENIED_CODE, signInErrorKind } from './sign-in-error'

describe('로그인 실패 문구 — 403 은 코드로 가른다(R-21)', () => {
  it('IP 이유로 막은 것만 "허용되지 않은 네트워크" 다', () => {
    expect(signInErrorKind(403, IP_DENIED_CODE)).toBe('denied')
  })

  it('오리진 불일치는 서버 설정 문제다 — IP 를 말하지 않는다', () => {
    expect(signInErrorKind(403, 'INVALID_ORIGIN')).toBe('serverConfig')
  })

  it('가를 수 없는 403 은 일반 문구 — 코드가 없거나 모르는 코드', () => {
    expect(signInErrorKind(403, undefined)).toBe('cannotSignIn')
    expect(signInErrorKind(403, null)).toBe('cannotSignIn')
    expect(signInErrorKind(403, 'MISSING_OR_NULL_ORIGIN')).toBe('cannotSignIn')
    expect(signInErrorKind(403, 'FORBIDDEN')).toBe('cannotSignIn')
  })

  it('403 이 아니면 계정·비밀번호 문구 하나 — 없는 계정과 틀린 비밀번호를 가르지 않는다', () => {
    expect(signInErrorKind(401, 'INVALID_EMAIL_OR_PASSWORD')).toBe('wrongCredentials')
    expect(signInErrorKind(400, IP_DENIED_CODE)).toBe('wrongCredentials')
  })
})
