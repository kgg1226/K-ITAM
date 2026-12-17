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
export type NavMatch = {
  href: string
  /** 이 화면이 표시할 사이드바 항목. 탭이면 묶음의 상위. */
  root: string
  /** 상단의 지금 위치 — 묶음 머리 › 메뉴 › 탭. 비우면 경로를 그리지 않는다. */
  trail?: readonly string[]
}

/** 경로의 앞이 가장 길게 맞는 화면. 없으면 null. */
export function currentMatch<M extends NavMatch>(path: string, matches: readonly M[]): M | null {
  const p = path.length > 1 ? path.replace(/\/+$/, '') : path
  let best: M | null = null
  for (const m of matches) {
    const hit = m.href === '/' ? p === '/' : p === m.href || p.startsWith(`${m.href}/`)
    if (hit && (!best || m.href.length > best.href.length)) best = m
  }
  return best
}

export function currentRoot(path: string, matches: readonly NavMatch[]): string | null {
  return currentMatch(path, matches)?.root ?? null
}

/**
 * 사이드바 · 프로필 메뉴의 그림 이름(화면 시안 v1.6). 그림은 `core/ui/nav-icon.tsx` 가 그린다 —
 * 모듈은 이름만 고르고 SVG 를 갖지 않는다.
 */
export const NAV_ICONS = [
  'dashboard', 'asset', 'software', 'account', 'cost', 'person', 'org', 'job', 'class', 'attr',
  'history', 'login', 'export', 'settings', 'feedback', 'network',
] as const
export type NavIcon = (typeof NAV_ICONS)[number]

/** `/ko/software/1` → `/software/1`. 로캘 마디가 없으면 그대로. 로캘만 있으면 `/`. */
export function stripLocale(pathname: string): string {
  const m = /^\/[a-z]{2}(?=\/|$)/.exec(pathname)
  if (!m) return pathname
  return pathname.slice(m[0].length) || '/'
}
