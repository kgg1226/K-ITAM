/**
 * **필터 여러 개 고르기**(03-decisions 13-7 · 13-9, 01-structure R-36, screens "필터 여러 개 고르기").
 *
 * - 한 줄 안은 OR(하나라도 맞음)가 기본이고, 값이 겹칠 수 있는 줄만 AND(모두 맞음)로 바꾼다. 값이 하나뿐인 줄은 OR 로 잠근다 — AND 면 늘 0건이다.
 * - 줄과 줄 사이는 늘 AND 다.
 * - 주소는 값마다 같은 이름을 되풀이하고(`status=a&status=b`), 줄의 묶음은 `<이름>Op=and`(없으면 or). 모르는 값 · 잠근 줄의 and 는 무시한다.
 *
 * 화면 말은 AND · OR 그대로 쓴다(06-glossary). 외부 라이브러리를 쓰지 않는다(절대 규칙 5).
 */
import { countText } from './money-view'

/** 줄의 묶음 */
export type FilterOp = 'or' | 'and'

/** 주소 한 칸 — Next 의 검색 조건은 이름이 되풀이되면 배열로 온다 */
export type QueryValue = string | readonly string[] | undefined

/** 주소에 그대로 들고 갈 다른 조건 */
export type QueryKeep = Record<string, QueryValue>

/** 줄의 묶음을 적는 주소 이름 — `status` 의 묶음은 `statusOp` */
export const opParam = (param: string) => `${param}Op`

/** 주소 한 칸을 값 목록으로 — 빈 값은 버린다 */
export function listOf(raw: QueryValue): string[] {
  if (raw === undefined) return []
  return (typeof raw === 'string' ? [raw] : [...raw]).filter((v) => v !== '')
}

/**
 * 주소의 값(하나 · 여럿)을 **아는 값으로만** 좁힌다. 순서는 아는 값의 순서, 겹친 값은 하나로.
 * 예전 주소(값 하나)도 그대로 읽힌다. 그대로 넘기면 Prisma 까지 내려가 500 이 된다.
 */
export function pickMany<T extends string>(raw: QueryValue, allowed: readonly T[]): T[] {
  const got = new Set(listOf(raw))
  return allowed.filter((v) => got.has(v))
}

/** 줄의 묶음 — `and` 일 때만 AND. **잠근 줄(값이 하나뿐인 줄)은 and 가 와도 OR** 다 */
export function pickOp(raw: QueryValue, overlappable: boolean): FilterOp {
  return overlappable && listOf(raw).includes('and') ? 'and' : 'or'
}

/**
 * 한 건이 줄을 지나는가 — 고른 값이 없으면 지난다(그 줄은 거르지 않는다). OR 는 하나라도, AND 는 모두.
 * 목록을 화면에서 가르는 곳(소프트웨어 · 계약)이 쓴다. DB 에서 거르는 곳은 같은 규칙을 `where` 로 쓴다.
 */
export function passes<T extends string>(selected: readonly T[], op: FilterOp, has: (v: T) => boolean): boolean {
  if (selected.length === 0) return true
  return op === 'and' ? selected.every(has) : selected.some(has)
}

/** 고른 값에 하나를 넣거나 뺀다 — 필터 버튼을 누를 때. 순서는 `order` 를 따른다 */
export function toggled<T extends string>(selected: readonly T[], value: T, order: readonly T[]): T[] {
  const next = new Set(selected)
  if (next.has(value)) next.delete(value)
  else next.add(value)
  return order.filter((v) => next.has(v))
}

/** 다른 조건을 주소에 붙인다 — `skip` 에 든 이름과 빈 값은 뺀다. 값 목록은 이름을 되풀이한다 */
export function appendKeep(q: URLSearchParams, keep: QueryKeep, skip: readonly string[] = []): URLSearchParams {
  for (const [k, v] of Object.entries(keep)) {
    if (skip.includes(k)) continue
    for (const one of listOf(v)) q.append(k, one)
  }
  return q
}

/**
 * 고른 값을 **주소에 적을 값**으로 — 기본값이 있는 줄(계정의 "확인 필요" · 계정 상태 "활성 · 비활성")은 기본과 같으면 비우고,
 * 아무것도 고르지 않으면 `emptyToken`(예: `all`)을 적어 "기본" 과 "전체" 를 가른다. 기본이 없는 줄은 고른 값 그대로다.
 */
export function encodeSelection(
  next: readonly string[], opts: { defaults?: readonly string[]; emptyToken?: string } = {},
): string[] {
  const { defaults, emptyToken } = opts
  if (defaults && next.length === defaults.length && next.every((v) => defaults.includes(v))) return []
  if (next.length === 0 && emptyToken) return [emptyToken]
  return [...next]
}

/** 결과 문장의 한 줄 — `subject` 는 "상태가" 처럼 조사까지 붙인 줄 이름(버튼 줄은 비운다) */
export type SentenceRow = { subject?: string; labels: readonly string[]; op: FilterOp }

const OP_WORD: Record<FilterOp, string> = { or: 'OR', and: 'AND' }

/**
 * **결과 문장**(screens "필터 여러 개 고르기") — 표 위 한 줄. 줄 안은 고른 묶음(AND · OR)으로, 줄 사이는 " · AND " 로 잇고
 * 끝에 지금 목록의 건수를 붙인다. 예: "확인 필요 AND 관리 전용 · AND 상태가 활성 OR 비활성 → 1건".
 * 고른 것이 하나도 없으면 문장이 없다(null).
 */
export function filterSentence(rows: readonly SentenceRow[], count: number): string | null {
  const parts = rows
    .filter((r) => r.labels.length > 0)
    .map((r) => `${r.subject ? `${r.subject} ` : ''}${r.labels.join(` ${OP_WORD[r.op]} `)}`)
  if (parts.length === 0) return null
  return `${parts.join(` · ${OP_WORD.and} `)} → ${countText(count)}건`
}
