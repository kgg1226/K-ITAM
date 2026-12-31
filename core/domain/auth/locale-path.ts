// 주소의 첫 경로가 지원하는 언어인지 — 요청 입구 검사의 두 번째 확인(07-permissions-session "요청 입구 검사의 적용 범위", 03-decisions 13-420 · 리뷰 R-376).
// 순수 함수. 라이브러리를 쓰지 않는다(절대 규칙 5).

/** 화면이 지원하는 언어. `app/[locale]` 의 값은 이 목록 밖이면 404 다 */
export const LOCALES = ['ko'] as const
export type Locale = (typeof LOCALES)[number]

export function isLocale(v: string | undefined): v is Locale {
  return (LOCALES as readonly string[]).includes(v ?? '')
}

/**
 * 화면 주소인데 첫 경로가 지원하는 언어가 아니면 true — 그 요청은 404 로 응답하고 화면의 자료를 조회하지 않는다.
 * api(`/api/…`)와 첫 화면(`/`, 언어 화면으로 이동)은 언어가 없는 주소라 false.
 * `dev` 가 true 면 개발 서버의 도구 주소(`/__nextjs…`)도 false — 운영 빌드에는 없는 주소다.
 */
export function isUnknownLocalePath(pathname: string, { dev = false }: { dev?: boolean } = {}): boolean {
  if (pathname === '/' || pathname === '/api' || pathname.startsWith('/api/')) return false
  if (dev && pathname.startsWith('/__nextjs')) return false
  return !isLocale(pathname.split('/')[1])
}
