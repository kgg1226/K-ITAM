// 비밀번호 규칙 하나(07-pitfalls 49 — "두 곳이 같은 규칙을 각자 들고 있으면 어긋난다").
// lib/auth.ts(로그인 · 비밀번호 변경) · prisma/seed.ts · 비밀번호 변경 화면이 모두 이 값을 읽는다. 정본 표는 07-permissions "로그인 · 비밀번호 규칙".

import { COMMON_PASSWORDS } from './common-passwords'

/**
 * 비밀번호를 **새로 정하거나 바꿀 때**의 최소 길이 — 15자(03-decisions 13-306, NIST SP 800-63B Rev.4 의 비밀번호만으로 인증할 때 최소값).
 * 비밀번호 변경 · 계정 만들기가 이 값을 본다.
 */
export const PASSWORD_MIN_LENGTH = 15

/**
 * **로그인 때** 길이 확인 — 12자. 15자 전에 12자 이상으로 정한 비밀번호는 다음 변경 때까지 그대로 들어온다(13-306 ①).
 * 이보다 짧으면 맞춰 보지도 않고 틀린 비밀번호와 같은 답을 준다(03-flows 1 "비밀번호 길이"). 시드도 이 값을 본다 — 시드 계정은 첫 로그인 때 바꾼다.
 */
export const LOGIN_MIN_LENGTH = 12

/** 새로 정하거나 바꿀 비밀번호로 받지 않는 길이 */
export const isShortPassword = (password: string) => password.length < PASSWORD_MIN_LENGTH

/** 로그인에서 맞춰 보지도 않는 길이 */
export const isShortForLogin = (password: string) => password.length < LOGIN_MIN_LENGTH

const COMMON = new Set(COMMON_PASSWORDS)

/**
 * 흔하거나 유출된 비밀번호인가(03-decisions 13-305) — 내장 목록과 **대소문자를 가리지 않고 통째로** 맞댄다.
 * 저장할 때만 본다(입력 중에는 판정하지 않는다). 목록에는 15자 이상만 있다 — 더 짧은 것은 길이 규칙이 먼저 거절한다.
 */
export const isCommonPassword = (password: string) => COMMON.has(password.toLowerCase())

/** 흔한 · 유출된 비밀번호를 거절할 때 서버가 돌려주는 코드 — 비밀번호 변경 화면이 이 코드로 문구를 고른다 */
export const COMMON_PASSWORD_CODE = 'COMMON_PASSWORD'

/**
 * 로그인에서 길이 검사를 건너뛰는가 — **검증 환경의 시연 계정 하나만**(03-decisions 13-76, 05-operations "검증 환경 — 예외 시연 계정").
 * `demoEmail` 은 시연 모드일 때의 시연 계정 이메일이고, 시연 모드가 아니면 `null` 이다(`core/infra/demo.ts`). 이메일은 대소문자를 가리지 않는다.
 */
export function skipsLengthCheck(email: string | null | undefined, demoEmail: string | null): boolean {
  if (!email || !demoEmail) return false
  return email.trim().toLowerCase() === demoEmail.trim().toLowerCase()
}
