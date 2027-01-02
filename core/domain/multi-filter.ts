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
import { normalizeText } from './text-normalize'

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
 * 주소의 글자 조건 하나(검색어 `q` · 접속자 `actor` 등)를 읽는다(rulebook 04-ui "필터링된 목록", 03-decisions 13-425 ④ · 리뷰 R-382).
 * 같은 이름이 여럿이면 첫 값, 널 문자(U+0000)는 제거한다 — PostgreSQL 이 글자 값의 널 문자를 거부해 500 이 된다. 빈 값은 undefined.
 * 글자는 `normalizeText` 로 정규화한다(rulebook 03-service "입력 글자의 정규화", 13-436 · 리뷰 R-395) — 분리형으로 입력한 검색어도 찾는다.
 * 화면(Next 검색 조건)과 조회 api(`URLSearchParams.get`)가 이 함수 하나를 쓴다. uuid 조건은 `uuidOrUndefined`(core/http/page-guard)
 */
export function queryText(raw: QueryValue | null): string | undefined {
  const first = raw == null ? undefined : typeof raw === 'string' ? raw : raw[0]
  const v = first === undefined ? undefined : normalizeText(first.replaceAll('\u0000', ''))
  return v ? v : undefined
}

/** 조회 api 의 주소 조건 전체 — 이름마다 `queryText`(첫 값 · 널 문자 제거), 빈 값은 뺀다. zod 에 넘기기 전에 쓴다 */
export function queryRecord(p: URLSearchParams): Record<string, string> {
  const out: Record<string, string> = {}
  for (const key of new Set(p.keys())) {
    const v = queryText(p.get(key))
    if (v !== undefined) out[key] = v
  }
  return out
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
  const cond = filterCondition(rows)
  return cond === null ? null : `${cond} → ${countText(count)}건`
}

/**
 * 결과 문장에서 건수를 뺀 **고른 조건**만 — 내보내기 화면의 "자산 목록 — 거른 조건(…)"(03-decisions 13-183)이 쓴다. 고른 것이 없으면 null.
 */
export function filterCondition(rows: readonly SentenceRow[]): string | null {
  const parts = rows
    .filter((r) => r.labels.length > 0)
    .map((r) => `${r.subject ? `${r.subject} ` : ''}${r.labels.join(` ${OP_WORD[r.op]} `)}`)
  return parts.length === 0 ? null : parts.join(` · ${OP_WORD.and} `)
}

/**
 * 필터 버튼 줄 하나의 규칙 — 버튼이 다음 주소를 만들 때 쓴다. 서버 화면이 넘기는 값이라 직렬화할 수 있는 값만 둔다.
 * `order` 는 아는 값의 순서(버튼 순서), `defaults` · `emptyToken` 은 `encodeSelection` 과 같다.
 */
export type FilterLine = {
  param: string
  order: readonly string[]
  overlappable: boolean
  defaults?: readonly string[]
  emptyToken?: string
}

/** 버튼 하나가 하는 일 — 값 하나 넣거나 빼기 · "전체"(그 줄을 다 풀기) · 묶음 바꾸기 */
export type FilterMove = { kind: 'toggle'; value: string } | { kind: 'clear' } | { kind: 'op'; op: FilterOp }

/**
 * 주소에 적힌 값에서 **지금 고른 값**을 읽는다 — 기본이 있는 줄은 비었으면 기본, `emptyToken` 이면 아무것도 고르지 않음.
 * 화면이 `pickMany` 로 읽는 것과 같은 규칙이다(계정 목록의 "확인 필요" 처럼 기본이 있는 줄도).
 */
export function decodeSelection(raw: QueryValue, line: Pick<FilterLine, 'order' | 'defaults' | 'emptyToken'>): string[] {
  const got = listOf(raw)
  if (line.emptyToken && got.includes(line.emptyToken)) return []
  if (got.length === 0 && line.defaults) return [...line.defaults]
  return pickMany(got, line.order)
}

/**
 * 필터 버튼을 **누를 때의 주소**(`current`)에서 다음 주소의 검색 조건을 만든다(리뷰 R-63 아). 서버가 그린 링크는 그린 때의 주소로
 * 만든 것이라, 주소가 바뀐 직후 화면이 아직 다시 그려지기 전에 다른 버튼을 누르면 앞 상태가 섞였다("진행 중" 을 뺀 직후 "해지" 를
 * 누르면 "진행 중" 이 되살아남). 이 줄의 값 · 묶음만 바꾸고 다른 조건은 지금 주소 그대로 둔다 — 쪽 번호는 버린다.
 *
 * `keepKeys` — 들고 갈 다른 조건의 이름(서버 링크의 `keep` 과 같은 이름들). 주면 그 밖의 이름(예전 주소의 `opStatus` 처럼 화면이 읽고
 * 버리는 것)은 서버 링크처럼 뺀다. 안 주면 이 줄 · 쪽 번호 밖의 모든 조건을 들고 간다.
 */
export function nextFilterQuery(
  current: URLSearchParams, line: FilterLine, move: FilterMove, keepKeys?: readonly string[],
): URLSearchParams {
  const selected = decodeSelection(current.getAll(line.param), line)
  const op = pickOp(current.getAll(opParam(line.param)), line.overlappable)
  const next = move.kind === 'toggle' ? toggled(selected, move.value, line.order) : move.kind === 'clear' ? [] : selected
  const nextOp = move.kind === 'op' ? move.op : op
  const q = new URLSearchParams()
  for (const [k, v] of current) {
    if (k === line.param || k === opParam(line.param) || k === 'page') continue
    if (keepKeys && !keepKeys.includes(k)) continue
    q.append(k, v)
  }
  for (const v of encodeSelection(next, line)) q.append(line.param, v)
  // 묶음은 고른 값이 있을 때만 적는다 — 다 풀면 OR 로 돌아간다(서버가 그린 링크와 같은 규칙)
  if (line.overlappable && nextOp === 'and' && next.length > 0) q.set(opParam(line.param), 'and')
  return q
}
