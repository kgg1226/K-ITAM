// 조직 트리를 화면에 펴는 순수 함수. 서버 화면(좌측 조직도 · 고른 조직 찾기)과 클라이언트 화면(상위 조직 목록 · 순서 바꾸기)이 함께 쓴다.
import type { OrgNodeDto } from '../dto'

/** 트리를 위에서 아래로 편 한 줄. `path` 는 맨 위부터 이 조직까지의 이름, `siblings` · `index` 는 순서 바꾸기에 쓴다. */
export type OrgRow = { node: OrgNodeDto; depth: number; path: string[]; siblings: OrgNodeDto[]; index: number }

export function flattenOrgs(nodes: OrgNodeDto[], depth = 0, above: string[] = []): OrgRow[] {
  return nodes.flatMap((n, index) => {
    const path = [...above, n.name]
    return [{ node: n, depth, path, siblings: nodes, index }, ...flattenOrgs(n.children, depth + 1, path)]
  })
}

/** 이 조직과 그 아래 조직 전체의 id. 상위 조직 목록에서 뺀다 — 자기 하위를 상위로 두면 순환이 생긴다(updateOrg 도 막는다). */
export function orgSubtreeIds(n: OrgNodeDto): Set<string> {
  return new Set([n.id, ...n.children.flatMap((c) => [...orgSubtreeIds(c)])])
}
