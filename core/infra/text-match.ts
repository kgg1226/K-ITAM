/**
 * 대소문자를 구분하지 않는 조회 조건(rulebook 02-data "대소문자를 구분하지 않는 조회" · 03-decisions 13-437 · 리뷰 R-396).
 *
 * Prisma 7.10.1 은 `mode: 'insensitive'` 의 `equals` · `contains` 를 `ILIKE` 로 변환하고 값을 이스케이프하지 않는다.
 * 값의 `_` 는 모든 한 글자, `%` 는 모든 문자열과 일치한다. 이메일 · 자산번호 · 이름의 조건은 이 파일의 함수로만 만든다
 * — `tests/arch/text-match.test.ts` 가 이 파일 밖의 `equals` + `mode: 'insensitive'` 와 `contains` 직접 사용을 검출한다.
 */

/**
 * 정확히 일치 — `LOWER(열) IN (LOWER(값), …)`. 값을 여럿 주면 그중 하나와 일치한다.
 * 값은 이스케이프하지 않는다(이스케이프하면 일치하는 값을 찾지 못한다).
 */
export function sameText(value: string | readonly string[]): { in: string[]; mode: 'insensitive' } {
  return { in: typeof value === 'string' ? [value] : [...value], mode: 'insensitive' }
}

/** LIKE 의 특수 문자(`\` · `%` · `_`) 앞에 `\` 를 붙인다 — PostgreSQL LIKE 의 기본 이스케이프 문자는 `\` 다 */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`)
}

/**
 * 일부 일치(검색) — `열 ILIKE '%' || 값 || '%'`, 값의 `\` · `%` · `_` 는 글자 그대로.
 * `caseSensitive` 면 `LIKE` — mode 가 없어도 LIKE 이므로 같게 이스케이프한다.
 */
export function partText(value: string): { contains: string; mode: 'insensitive' }
export function partText(value: string, opt: { caseSensitive: true }): { contains: string }
export function partText(value: string, opt?: { caseSensitive: true }): { contains: string; mode?: 'insensitive' } {
  return opt?.caseSensitive ? { contains: escapeLike(value) } : { contains: escapeLike(value), mode: 'insensitive' }
}
