// CSV 머리글의 비교 값. 순수 함수 — 라이브러리를 쓰지 않는다(core/domain, 절대 규칙 5).
// 정본은 docs/flows/integrity.md 14 "머리글은 공백을 제외하고 비교한다"(03-decisions 13-418 ① · 리뷰 R-374).
// 자산 · 임직원 · 교육 이수 · 구매 정보 가져오기가 함께 쓴다. 원격 접속 기록(ip-guard)은 자기 규칙이 이미 공백을 지운다.

/** 머리글의 비교 값 — 모든 공백(띄어쓰기 · 탭 · 줄바꿈 · 전각 공백)을 지운다. `고용 형태` 와 `고용형태` 는 같은 열이다 */
export function headerKey(cell: string): string {
  return cell.replace(/\s+/g, '')
}

/** 머리글 줄에서 그 열의 위치. 없으면 -1. 같은 비교 값이 둘이면 앞의 것 */
export function headerIndex(keys: readonly string[], column: string): number {
  return keys.indexOf(headerKey(column))
}

/**
 * 읽지 않는 열의 이름 — 머리글 줄에서 `used` 위치가 아니고 빈 칸이 아닌 열(screens/integrity "제외되는 열의 안내", 리뷰 R-415).
 * 이름이 다른 열은 값이 안내 없이 누락되므로 미리보기가 한 줄로 알린다. `skip` 은 예시 파일이 확인용으로 둔 열이다(구매 정보의 `이름`).
 */
export function unknownColumns(cells: readonly string[], used: Iterable<number>, skip: readonly string[] = []): string[] {
  const taken = new Set(used)
  const skipKeys = new Set(skip.map(headerKey))
  return cells.flatMap((c, i) => {
    const name = c.trim()
    return name && !taken.has(i) && !skipKeys.has(headerKey(name)) ? [name] : []
  })
}
