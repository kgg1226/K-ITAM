// 로그인 속도 값. **정본은 docs/design/03-flows.md 1절 "로그인 속도" 의 표다**(R-9, 2026-11-07).
// tests/arch/rate-limit.test.ts 가 이 값과 그 표를 맞춰 본다 — 한쪽만 고치면 빨개진다.
//
// 모두 IP 당이다. 라이브러리 기본값에 기대지 않고 경로마다 명시한다(07-pitfalls 53).

/** `window` 는 초. Better Auth 의 `rateLimit` 규칙 모양 그대로다. */
export type Limit = { window: number; max: number }

/** 로그인. 비밀번호를 한 번 틀리면 10초를 기다린다 — 화면이 남은 초를 보여 준다. */
export const SIGN_IN_LIMIT: Limit = { window: 10, max: 1 }

/**
 * 회사 계정으로 로그인 시작(03-flows 32). 공급자로 보내는 주소를 만들 뿐이라 비밀번호 대입 통로가 아니다 — 두 번 눌러도 막히지 않게
 * 이메일 로그인보다 넉넉히 둔다. 라이브러리의 `/sign-in` 기본값(10초 3회)에 기대지 않고 명시한다.
 */
export const COMPANY_SIGN_IN_LIMIT: Limit = { window: 10, max: 3 }

/** 비밀번호 변경. 현재 비밀번호를 받으므로 세션을 훔친 사람의 대입 통로가 될 수 있다. */
export const CHANGE_PASSWORD_LIMIT: Limit = { window: 10, max: 3 }

/** 그 밖의 인증 api(세션 조회·로그아웃 등). 정상 사용을 막지 않는 선. */
export const AUTH_DEFAULT_LIMIT: Limit = { window: 10, max: 20 }

/**
 * 위협으로 보는 버스트 — 같은 IP 에서 1초 안에 로그인 요청이 이 수 **이상**이면 그 IP 를 막는다.
 * proxy 가 Better Auth 앞에서 세므로 위의 속도 제한과 모순이 아니다(03-flows 1).
 */
export const BURST_LIMIT = 3
export const BURST_WINDOW_MS = 1_000

/** 1초 안 건수가 버스트인가. "3회 이상" 이다 — "초과" 로 읽으면 한 번 늦게 막는다. */
export const isBurst = (count: number) => count >= BURST_LIMIT
