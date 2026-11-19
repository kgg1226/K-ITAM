/**
 * 로그인 실패를 어느 문구로 보일지 — **403 은 응답 본문의 코드로 가른다. 상태 코드만 보지 않는다**
 * (screens.md 로그인, 리뷰 14 R-21).
 *
 * 403 을 내는 길이 셋이고 사용자가 할 일이 다르다. 2026-11-18 에 서버 설정 오류(오리진 불일치)를
 * IP 문구로 보여 주어 IP 제한을 의심하게 만들었다. 가를 수 없는 403 은 IP 탓으로 돌리지 않고
 * 일반 문구로 보인다(07-pitfalls 56 — 판정할 수 없는 것을 아는 것처럼 답하지 않는다).
 *
 * 429 는 화면이 남은 초를 따로 다룬다. 그 밖(401 등)은 없는 계정과 틀린 비밀번호를 같은 문구로 답한다.
 */

/** proxy 와 로그인 훅이 IP 이유로 막을 때 붙이는 코드. 이 코드만 "허용되지 않은 네트워크" 로 읽는다. */
export const IP_DENIED_CODE = 'IP_NOT_ALLOWED'

/** Better Auth 의 오리진 검사 — 접속한 주소가 `BETTER_AUTH_URL` 과 다르다. 사용자가 할 일이 없는 설정 문제다. */
const SERVER_CONFIG_CODES = new Set(['INVALID_ORIGIN'])

export type SignInErrorKind = 'denied' | 'serverConfig' | 'cannotSignIn' | 'wrongCredentials'

export function signInErrorKind(status: number, code: string | null | undefined): SignInErrorKind {
  if (status !== 403) return 'wrongCredentials'
  if (code === IP_DENIED_CODE) return 'denied'
  if (code && SERVER_CONFIG_CODES.has(code)) return 'serverConfig'
  return 'cannotSignIn'
}
