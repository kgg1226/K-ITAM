// 전체 검색의 검색어 다듬기(screens "전체 검색", step-U U-10). 순수 함수 — 화면과 서버가 같은 규칙을 쓴다.

/** 두 글자부터 찾는다 — 자산번호 숫자 끝자리 같은 한 글자는 찾지 않는다. */
export const SEARCH_MIN = 2
/** 검색어 길이 상한. 넘는 부분은 버린다. */
export const SEARCH_MAX = 50
/** 묶음마다 보이는 건수. */
export const SEARCH_LIMIT = 5

/**
 * 앞뒤 공백을 무시하고 여러 공백을 하나로 줄인다. 대소문자는 찾는 쪽(`ILIKE`)이 무시한다. `·` 는 변환하지 않는다 — 저장된
 * 이름의 `·` 가 그대로이므로 검색어에서만 바꾸면 그 이름을 찾지 못한다(rulebook 03-service "입력 글자의 정규화", 13-441 · 리뷰 R-403).
 * 두 글자에 못 미치면 null — 찾지 않는다.
 */
export function normalizeSearch(raw: string | null | undefined): string | null {
  const q = (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, SEARCH_MAX).trim()
  return q.length >= SEARCH_MIN ? q : null
}
