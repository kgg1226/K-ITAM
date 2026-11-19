/**
 * 지금 위치 — 경로가 어느 사이드바 항목에 드는가(rulebook 04-ui "지금 위치").
 *
 * **경로의 앞이 가장 길게 맞는 메뉴**를 고르고, 그 메뉴의 `root`(탭이면 묶음의 상위)를 돌려준다.
 * 상세·등록·수정 화면(`/software/<id>`, `/assets/new`)은 그 목록의 항목이 된다.
 * 가장 긴 것을 고르는 까닭 — `/settings/changes` 의 앞은 `/settings`(일반 설정)와도 맞는다.
 *
 * 앞이 맞는다는 것은 **마디 단위**다. `/assets-old` 는 `/assets` 에 들지 않는다.
 * 대시보드(`/`)는 경로가 정확히 `/` 일 때만 든다 — 그러지 않으면 모든 경로가 대시보드에 든다.
 */
export type NavMatch = { href: string; root: string }

export function currentRoot(path: string, matches: readonly NavMatch[]): string | null {
  const p = path.length > 1 ? path.replace(/\/+$/, '') : path
  let best: NavMatch | null = null
  for (const m of matches) {
    const hit = m.href === '/' ? p === '/' : p === m.href || p.startsWith(`${m.href}/`)
    if (hit && (!best || m.href.length > best.href.length)) best = m
  }
  return best?.root ?? null
}

/** `/ko/software/1` → `/software/1`. 로캘 마디가 없으면 그대로. 로캘만 있으면 `/`. */
export function stripLocale(pathname: string): string {
  const m = /^\/[a-z]{2}(?=\/|$)/.exec(pathname)
  if (!m) return pathname
  return pathname.slice(m[0].length) || '/'
}
