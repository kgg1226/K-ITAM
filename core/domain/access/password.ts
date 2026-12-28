// 비밀번호 규칙 하나(07-pitfalls 49 — "두 곳이 같은 규칙을 각자 들고 있으면 어긋난다").
// lib/auth.ts(로그인 · 비밀번호 변경) · prisma/seed.ts · 비밀번호 변경 화면 · 접속 보안 탭이 모두 이 값을 읽는다. 정본 표는 07-permissions "로그인 · 비밀번호 규칙".
// 흔한 · 유출된 비밀번호 목록은 `password-list.ts` 에 따로 둔다 — 이 파일은 비밀번호 변경 화면(브라우저)도 읽으므로 큰 목록을 끌고 오지 않는다.

/**
 * 비밀번호를 **새로 정하거나 바꿀 때**의 최소 길이 기본값 — 15자(03-decisions 13-306 · 13-338). 설치처 관리자가 접속 보안 탭에서
 * {@link PASSWORD_MIN_FLOOR} ~ {@link PASSWORD_MIN_CEIL} 사이로 바꾼다(`app_setting.passwordMinLength`). 15 는 NIST SP 800-63B-4 의
 * 비밀번호만으로 인증할 때 최소값이다 — K-ITAM 로그인은 비밀번호만 쓰므로 15 미만은 그 기준보다 짧다(07-permissions).
 */
export const PASSWORD_MIN_DEFAULT = 15

/** 설정 하한 — 8자(13-338 ③, NIST SP 800-63B-4 의 다중 인증 한 요소일 때 최소값). 8자 미만은 어느 경우에도 받지 않는다 */
export const PASSWORD_MIN_FLOOR = 8

/** 설정 상한 — 64자(13-338 ①) */
export const PASSWORD_MIN_CEIL = 64

/**
 * **로그인 때** 길이 확인 — 설정 하한과 같은 8자(13-338 ④). 설정을 낮춘 뒤 정한 비밀번호도 로그인되어야 하므로 설정값이 아니라 하한을 본다.
 * 이보다 짧으면 맞춰 보지도 않고 틀린 비밀번호와 같은 답을 준다(03-flows 1 "비밀번호 길이").
 */
export const LOGIN_MIN_LENGTH = PASSWORD_MIN_FLOOR

/** 최소 길이 설정으로 받을 수 있는 값인가 — 정수이고 8 ~ 64 */
export const isPasswordMinAllowed = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= PASSWORD_MIN_FLOOR && n <= PASSWORD_MIN_CEIL

/** 새로 정하거나 바꿀 비밀번호로 받지 않는 길이 — `min` 은 그때의 설정값 */
export const isShortPassword = (password: string, min: number) => password.length < min

/** 로그인에서 맞춰 보지도 않는 길이 */
export const isShortForLogin = (password: string) => password.length < LOGIN_MIN_LENGTH

/** 흔한 · 유출된 비밀번호를 거절할 때 서버가 돌려주는 코드 — 비밀번호 변경 화면이 이 코드로 문구를 고른다 */
export const COMMON_PASSWORD_CODE = 'COMMON_PASSWORD'

/** 설정값보다 짧은 새 비밀번호를 거절할 때 서버가 돌려주는 코드 — 화면을 거치지 않은 요청도 서버가 막는다 */
export const SHORT_PASSWORD_CODE = 'PASSWORD_TOO_SHORT'

/**
 * 로그인에서 길이 검사를 건너뛰는가 — **검증 환경의 시연 계정 하나만**(03-decisions 13-76, 05-operations "검증 환경 — 예외 시연 계정").
 * `demoEmail` 은 시연 모드일 때의 시연 계정 이메일이고, 시연 모드가 아니면 `null` 이다(`core/infra/demo.ts`). 이메일은 대소문자를 가리지 않는다.
 */
export function skipsLengthCheck(email: string | null | undefined, demoEmail: string | null): boolean {
  if (!email || !demoEmail) return false
  return email.trim().toLowerCase() === demoEmail.trim().toLowerCase()
}
