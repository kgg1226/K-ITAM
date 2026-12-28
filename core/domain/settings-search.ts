// 설정 검색의 맞추기(screens.md "설정 검색", 단계 U-6). 화면(클라이언트)과 테스트가 같은 함수를 쓴다. 외부 라이브러리 없음.
//
// **무엇을 찾을지는 서버가 정한다** — 화면에는 권한으로 거른 목록(`settingsOf`)만 내려간다. 이 함수는 그 목록 안에서만 고른다.

/** 검색 대상 한 줄의 모양(`core/slots` 의 `SettingItem` 에서 `can` 을 뺀 것). */
export type SearchableSetting = { label: string; path: string; description: string; keywords: readonly string[] }

/**
 * 같은 말로 볼 한글 · 영문 표기(screens.md — "슬랙 · Slack"). 왼쪽(한글)을 오른쪽(영문 소문자)으로 바꿔 맞춘다.
 * 항목의 `keywords` 에 두 표기를 모두 적지 않아도 같은 결과가 나오게 한다.
 */
export const SEARCH_ALIASES: Readonly<Record<string, string>> = {
  슬랙: 'slack',
  팀즈: 'teams',
  구글챗: 'googlechat',
  아이피: 'ip',
  웹훅: 'webhook',
  세션: 'session',
  테마: 'theme',
  다크: 'dark',
  라이트: 'light',
}

/** 대소문자 · 띄어쓰기를 가리지 않고, 한글 표기를 영문 표기로 바꾼다. */
export function normalizeSearch(text: string): string {
  let out = text.toLowerCase().replace(/\s+/g, '')
  for (const [ko, en] of Object.entries(SEARCH_ALIASES)) out = out.replaceAll(ko, en)
  return out
}

/** 검색어에 맞는 항목 — 이름 · 위치 · 설명 · 찾을 말 가운데 하나라도 검색어를 품으면 맞다. 목록 순서를 그대로 둔다. */
export function searchSettings<T extends SearchableSetting>(items: readonly T[], query: string): T[] {
  const q = normalizeSearch(query)
  if (q.length === 0) return []
  return items.filter((i) =>
    [i.label, i.path, i.description, ...i.keywords].some((t) => normalizeSearch(t).includes(q)),
  )
}
