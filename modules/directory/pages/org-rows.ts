// 조직 트리를 화면에 펴는 순수 함수. 서버 화면(좌측 조직도 · 고른 조직 찾기)과 클라이언트 화면(상위 조직 목록 · 순서 바꾸기)이 함께 쓴다.
import type { OrgNodeDto } from '../dto'
import { orgLabels } from '../rules'

/**
 * 트리를 위에서 아래로 편 한 줄. `path` 는 맨 위부터 이 조직까지의 이름, `siblings` · `index` 는 순서 바꾸기에 쓴다.
 * `label` 은 고르는 칸 · 조직도에 적을 글 — 이름이 둘 이상인 조직만 "본사 › 운영팀"(`orgLabels`, 03-decisions 13-178).
 */
export type OrgRow = { node: OrgNodeDto; depth: number; path: string[]; siblings: OrgNodeDto[]; index: number; label: string }

function walk(nodes: OrgNodeDto[], labels: Map<string, string>, depth: number, above: string[]): OrgRow[] {
  return nodes.flatMap((n, index) => {
    const path = [...above, n.name]
    return [
      { node: n, depth, path, siblings: nodes, index, label: labels.get(n.id) ?? n.name },
      ...walk(n.children, labels, depth + 1, path),
    ]
  })
}

export function flattenOrgs(nodes: OrgNodeDto[]): OrgRow[] {
  const all: OrgNodeDto[] = []
  const collect = (ns: OrgNodeDto[]) => ns.forEach((n) => { all.push(n); collect(n.children) })
  collect(nodes)
  return walk(nodes, orgLabels(all), 0, [])
}

/** 조직을 고르는 칸(임직원의 조직 · 임직원 목록 필터)의 선택지 — 트리 순서, 들여쓰기 단계, 글은 `label` */
export function orgOptions(nodes: OrgNodeDto[]): { id: string; name: string; depth: number }[] {
  return flattenOrgs(nodes).map((r) => ({ id: r.node.id, name: r.label, depth: r.depth }))
}

/** 이 조직과 그 아래 조직 전체의 id. 상위 조직 목록에서 뺀다 — 자기 하위를 상위로 두면 순환이 생긴다(updateOrg 도 막는다). */
export function orgSubtreeIds(n: OrgNodeDto): Set<string> {
  return new Set([n.id, ...n.children.flatMap((c) => [...orgSubtreeIds(c)])])
}
