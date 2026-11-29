/**
 * 변경 이력의 **대상 하나만 거르기**(screens.md "변경 이력", 03-decisions 13-24 — 임직원 상세 ⋯ "변경 이력 보기").
 * 주소 `?entity=person&id={uuid}`(또는 `software`)를 읽는다. 거를 수 있는 종류는 여기 적은 것만이고, 종류가 꼭 하나 · id 가 uuid 모양일 때만
 * 거른다 — 아니면 `null`(거르기를 무시하고 전체를 보인다). 목록 · 건수 · 내보내기 화면의 변경 이력이 같은 결과를 쓴다(04-ui "같은 조건").
 */

/**
 * 대상 id 로 거를 수 있는 종류와 안내 글에 쓸 말("임직원 한 명의 기록만 보고 있습니다"). `software` 는 소프트웨어 상세
 * "변경 이력" 탭의 링크다(03-decisions 13-34) — 그 소프트웨어 줄의 기록만이고 플랜 · 계정 기록은 대상 종류가 달라 빠진다.
 */
export const CHANGE_TARGETS: Readonly<Record<string, string>> = { person: '임직원 한 명', software: '소프트웨어 하나' }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type ChangeTarget = { entity: string; entityId: string; label: string }

/** `entity` 는 주소의 값 그대로(하나 · 여럿 · 없음), `id` 도 그대로 받는다 */
export function changeTarget(entity: string | readonly string[] | undefined, id: string | readonly string[] | undefined): ChangeTarget | null {
  const kinds = entity === undefined ? [] : typeof entity === 'string' ? [entity] : [...entity]
  const ids = id === undefined ? [] : typeof id === 'string' ? [id] : [...id]
  if (kinds.length !== 1 || ids.length !== 1) return null
  const kind = kinds[0]!
  const one = ids[0]!
  if (!Object.hasOwn(CHANGE_TARGETS, kind) || !UUID.test(one)) return null
  return { entity: kind, entityId: one.toLowerCase(), label: CHANGE_TARGETS[kind]! }
}
