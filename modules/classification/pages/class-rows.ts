// 분류 트리를 화면에 펴는 순수 함수. 서버 화면(좌측 트리 · 고른 분류 찾기)과 클라이언트 화면(옮길 자리 목록 · 순서 바꾸기)이 함께 쓴다.
import type { ClassNodeDto } from '../dto'

/** 트리를 위에서 아래로 편 한 줄. `path` 는 맨 위부터 이 분류까지의 이름, `siblings` · `index` 는 순서 바꾸기에 쓴다. */
export type ClassRow = { node: ClassNodeDto; depth: number; path: string[]; siblings: ClassNodeDto[]; index: number }

export function flattenClasses(nodes: ClassNodeDto[], depth = 0, above: string[] = []): ClassRow[] {
  return nodes.flatMap((n, index) => {
    const path = [...above, n.name]
    return [{ node: n, depth, path, siblings: nodes, index }, ...flattenClasses(n.children, depth + 1, path)]
  })
}

/** 이 분류와 그 아래 분류 전체의 id. 옮길 자리 목록에서 뺀다 — 자기 하위 아래로는 옮길 수 없다. */
export function subtreeIds(n: ClassNodeDto): Set<string> {
  return new Set([n.id, ...n.children.flatMap((c) => [...subtreeIds(c)])])
}

/**
 * 이 분류 아래의 말단 분류 id(자기가 말단이면 자기). 자산은 말단 분류에만 붙고(02-data-model) 자산 목록의 분류 거르기도
 * 말단만 받으므로, "자산 목록에서 보기" 는 이 id 들을 `classId` 로 여럿 넘긴다(여럿 고르면 OR — R-36).
 */
export function leafIds(n: ClassNodeDto): string[] {
  return n.children.length === 0 ? [n.id] : n.children.flatMap(leafIds)
}
