// 비밀번호 길이 규칙 하나(07-pitfalls 49 — "두 곳이 같은 규칙을 각자 들고 있으면 어긋난다").
// lib/auth.ts(로그인 · 비밀번호 변경) · prisma/seed.ts · 비밀번호 변경 화면이 모두 이 값을 읽는다.

/** 비밀번호 최소 길이. 지시값 12자 — NIST SP 800-63B Rev.4 는 15자 이상을 권장한다. */
export const PASSWORD_MIN_LENGTH = 12

/** 이 길이로는 로그인 · 변경 · 시드를 받지 않는다. */
export const isShortPassword = (password: string) => password.length < PASSWORD_MIN_LENGTH

/**
 * 로그인에서 길이 검사를 건너뛰는가 — **검증 환경의 시연 계정 하나만**(03-decisions 13-76, 05-operations "검증 환경 — 예외 시연 계정").
 * `demoEmail` 은 시연 모드일 때의 시연 계정 이메일이고, 시연 모드가 아니면 `null` 이다(`core/infra/demo.ts`). 이메일은 대소문자를 가리지 않는다.
 */
export function skipsLengthCheck(email: string | null | undefined, demoEmail: string | null): boolean {
  if (!email || !demoEmail) return false
  return email.trim().toLowerCase() === demoEmail.trim().toLowerCase()
}
