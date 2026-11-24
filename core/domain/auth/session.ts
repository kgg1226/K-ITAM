// 세션 정책(07-permissions "세션 정책", 05-questions U6-4 (가), 단계 U-6a). 순수 값과 판정만 둔다 — 라이브러리 없이(절대 규칙 5).
//
// 넣는 곳은 둘이다. 유휴 30분은 lib/auth.ts 의 Better Auth `session` 이 맡고(쓰는 동안 5분에 한 번 민다), 로그인 뒤 8시간은
// proxy.ts 가 요청마다 `session.createdAt` 으로 판정한다 — Better Auth 의 만료는 쓰는 동안 계속 밀리므로 8시간을 지키지 못한다.

/** 유휴 타임아웃 — 이 시간 동안 요청이 없으면 세션이 끝난다. Better Auth `session.expiresIn`(초). */
export const SESSION_IDLE_SEC = 60 * 30

/** 활동을 기록하는 간격 — 이보다 자주 와도 만료를 밀지 않는다(DB 쓰기도 이 간격에 한 번). Better Auth `session.updateAge`(초). */
export const SESSION_TOUCH_SEC = 60 * 5

/** 로그인 뒤 세션이 살 수 있는 가장 긴 시간 — 쓰는 중이어도 연장하지 않는다. */
export const SESSION_MAX_MS = 8 * 60 * 60 * 1000

/** 로그인한 지(`createdAt`) 8시간이 지났는가. 지났으면 그 세션을 지우고 다시 로그인하게 한다. */
export const isSessionTooOld = (createdAt: Date, now: Date): boolean =>
  now.getTime() - createdAt.getTime() >= SESSION_MAX_MS

/** 화면에 보이는 세션 정책 — "세션 만료 8시간 · 유휴 30분 (고정)"(screens.md "IP 제한 설정"). 값에서 만든다. */
export const sessionPolicyText = (): string =>
  `세션 만료 ${SESSION_MAX_MS / 3_600_000}시간 · 유휴 ${SESSION_IDLE_SEC / 60}분 (고정)`
