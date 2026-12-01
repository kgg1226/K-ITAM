// 사람 이름 옆 보조 글 "조직 · 직책"(03-decisions 13-99 · 리뷰 R-54, rulebook 04-ui "사람 이름 옆 보조 글"). 순수 함수 —
// 화면 조각(core/ui/person-sub.tsx)과 고르기 칸의 줄 글자가 함께 쓴다. 직무는 쓰지 않는다(공개 범위로 가려지는 정보다).

export type PersonSubSource = { orgName?: string | null; title?: string | null }

/** "조직 · 직책" — 비면 있는 것만, 둘 다 없으면 빈 글자 */
export function personSubText(p: PersonSubSource): string {
  return [p.orgName, p.title].map((v) => v?.trim() ?? '').filter(Boolean).join(' · ')
}

/** 고르기 칸(`<select>`)의 줄 — "이름 (조직 · 직책)". 보조 글이 없으면 이름만. 줄 안에는 링크를 둘 수 없어 글자로 쓴다 */
export function personOptionLabel(p: PersonSubSource & { name: string }): string {
  return withPersonSub(p.name, p)
}

/**
 * 글자 자리의 "이름 (조직 · 직책)" — 알림 본문처럼 링크를 둘 수 없는 곳(03-flows 17 "본문의 사람 이름", 리뷰 R-57). 보조 글이 없거나
 * 비었으면(같은 이름이 아니거나 조직 · 직책이 다 비었으면) 이름 그대로다. 같은 이름인지는 부르는 쪽이 `sameNameSubs` 로 판정해 넘긴다.
 */
export function withPersonSub(name: string, sub: PersonSubSource | null | undefined): string {
  const text = sub ? personSubText(sub) : ''
  return text ? `${name} (${text})` : name
}
