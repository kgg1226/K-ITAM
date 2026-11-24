/**
 * 화면 테마(design-system "테마"). 고른 값은 쿠키 `theme` 에 들고, 서버가 `<html data-theme>` 에 그린다.
 * 쿠키가 없으면 아무것도 그리지 않는다 — 라이트가 기본이다. `system` 은 사람이 고른 때만 기기를 따른다.
 */
export const THEMES = ['light', 'dark', 'system'] as const
export type Theme = (typeof THEMES)[number]

/** 쿠키에 적힌 값만 믿는다. 아무 문자열이나 data-theme 에 그대로 넣지 않는다. */
export function readTheme(v: unknown): Theme | undefined {
  return typeof v === 'string' && (THEMES as readonly string[]).includes(v) ? (v as Theme) : undefined
}
