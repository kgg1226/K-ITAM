// 알림을 누르면 갈 곳(02-data-model notification_log.href, 03-decisions 13-29). 순수 함수 — 외부 라이브러리 없음(절대 규칙 5).

/** 주소 길이 상한. 화면 경로와 id 몇 개면 충분하다 — 긴 글(본문 · 개인정보)을 담는 길을 막는다. */
export const APP_PATH_MAX = 200

/**
 * **앱 안 경로인가.** 알림을 만들 때(`notify`)와 알림함이 링크로 그릴 때 **두 번** 본다.
 * - `/` 로 시작하고 `//` 로 시작하지 않는다 — 다른 도메인(`//evil.example`)으로 나가지 못한다
 * - 경로 · 쿼리에 쓰는 글자만 — 영문 · 숫자 · `- . _ ~ / ? = & %`. `:`(scheme) · `@`(이메일) · `\` · 빈칸 · 한글이 없다
 * - `..` 이 없다 — 경로를 거슬러 오르지 않는다
 * - 언어 앞머리(`/ko`)는 적지 않는다 — 화면이 붙인다
 */
export function isAppPath(href: unknown): href is string {
  if (typeof href !== 'string') return false
  if (href.length < 1 || href.length > APP_PATH_MAX) return false
  if (!href.startsWith('/') || href.startsWith('//')) return false
  if (href.includes('..')) return false
  if (/^\/(ko|en)(\/|$|\?)/.test(href)) return false
  return /^\/[A-Za-z0-9\-._~/?=&%]*$/.test(href)
}

/** 화면에서 누를 주소 — 앱 안 경로일 때만 `/{locale}` 을 붙여 돌려주고, 아니면 null(그 알림은 펼쳐 읽는다). */
export function inboxHref(locale: string, href: string | null | undefined): string | null {
  return isAppPath(href) ? `/${locale}${href}` : null
}
