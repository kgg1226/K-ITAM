/** 필터 버튼 하나 — `value` 가 null 이면 그 화면의 기본(대개 "전체" — 그 거르기를 뺀다). */
export type StatusItem = { value: string | null; label: string; count: number }

/**
 * 필터 버튼을 **줄에 둘 것**과 **더 보기(⋯) 안에 접을 것**으로 가른다(03-decisions 13-2 — 자산 목록만 접는다).
 *
 * - 건수 0 인 버튼은 ⋯ 안으로 간다. 순서는 그대로다.
 * - **고른 버튼은 0건이어도 줄에 남는다**(여럿 고를 수 있다, R-36) — 무엇으로 걸렀는지가 줄에서 사라지면 빈 목록의 까닭을 찾을 수 없다.
 * - 접지 않으면(`collapseEmpty` 꺼짐) 모두 줄에 둔다.
 */
export function splitFilterItems(
  items: readonly StatusItem[],
  selected: readonly string[],
  collapseEmpty: boolean,
): { shown: StatusItem[]; folded: StatusItem[] } {
  if (!collapseEmpty) return { shown: [...items], folded: [] }
  const shown: StatusItem[] = []
  const folded: StatusItem[] = []
  // "전체"(값 없음)는 접지 않는다 — 건수가 0 이어도 고른 것을 모두 푸는 단추다
  for (const it of items) (it.value === null || it.count > 0 || selected.includes(it.value) ? shown : folded).push(it)
  return { shown, folded }
}
