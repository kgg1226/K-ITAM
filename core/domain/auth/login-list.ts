// 로그인 계정 목록의 필터 · 정렬 — 순수 함수만(절대 규칙 5). 03-flows 22 "로그인 계정 목록".
import { passes, type FilterOp } from '../multi-filter'

/** 필터와 정렬이 보는 값 — 목록의 한 줄(`LoginAccountDto`)이 이 모양을 포함한다 */
export type LoginListRow = {
  name: string
  email: string
  /** 로그인한 본인의 계정 */
  me: boolean
  superadmin: boolean
  /** 소속 권한 그룹 — 최고 관리자는 그룹 권한을 사용하지 않으므로 그룹 필터에 넣지 않는다 */
  groupIds: readonly string[]
  /** 로그인 차단의 까닭. 차단되지 않았으면 null */
  lock: string | null
}

/** 권한 그룹 밖의 필터 값 둘 */
export const LOGIN_SUPER = 'super'
export const LOGIN_LOCKED = 'locked'

/**
 * 한 줄이 필터 값에 해당하는가. `super` · `locked` 밖의 값은 권한 그룹 id 다.
 * 차단된 계정은 "로그인 차단" 에만 해당한다 — 사용할 수 없는 계정이 최고 관리자 · 권한 그룹의 건수에 섞이지 않게(13-424)
 */
export function hasLoginMark(row: LoginListRow, v: string): boolean {
  if (v === LOGIN_LOCKED) return row.lock !== null
  if (row.lock !== null) return false
  if (v === LOGIN_SUPER) return row.superadmin
  return !row.superadmin && row.groupIds.includes(v)
}

/** 검색어가 이름 · 이메일의 일부인가(대소문자 무시). 빈 검색어는 모두 해당 */
export function matchesLogin(row: Pick<LoginListRow, 'name' | 'email'>, term: string): boolean {
  const q = term.trim().toLowerCase()
  return q === '' || row.name.toLowerCase().includes(q) || row.email.toLowerCase().includes(q)
}

/** 본인 → 최고 관리자 → 차단되지 않은 계정 → 이름 순 */
export function sortLogins<T extends LoginListRow>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) =>
    Number(b.me) - Number(a.me)
    || Number(b.superadmin) - Number(a.superadmin)
    || Number(a.lock !== null) - Number(b.lock !== null)
    || a.name.localeCompare(b.name, 'ko')
    || a.email.localeCompare(b.email))
}

/**
 * 검색어로 좁힌 뒤 필터 값마다 센 건수(그 값 하나만 선택했을 때의 수)와, 선택한 값까지 적용한 줄.
 * 건수가 선택과 무관하게 같은 기준이어야 버튼의 수가 흔들리지 않는다(StatusFilter 의 규칙).
 * 선택한 값이 없으면 차단되지 않은 계정만 — "사용 중" 이 기본이고 `inUse` 가 그 건수다(13-424).
 */
export function filterLogins<T extends LoginListRow>(
  rows: readonly T[], f: { term: string; selected: readonly string[]; op: FilterOp; values: readonly string[] },
): { rows: T[]; inUse: number; counts: Record<string, number> } {
  const found = rows.filter((r) => matchesLogin(r, f.term))
  const counts = Object.fromEntries(f.values.map((v) => [v, found.filter((r) => hasLoginMark(r, v)).length]))
  const inUse = found.filter((r) => r.lock === null)
  const rowsOf = f.selected.length === 0 ? inUse : found.filter((r) => passes(f.selected, f.op, (v) => hasLoginMark(r, v)))
  return { rows: rowsOf, inUse: inUse.length, counts }
}

/** 이관한 뒤 내 권한 — 최고 관리자 유지 · 권한 없음 · 권한 그룹 하나 */
export type AfterTransfer = { kind: 'KEEP' } | { kind: 'NONE' } | { kind: 'GROUP'; groupId: string }

/** 이관 창이 처음 선택해 두는 값 — 최고 관리자가 되기 전의 그룹, 없으면 기본 제공 그룹(목록의 맨 앞), 그룹이 없으면 권한 없음 */
export function defaultAfterTransfer(mine: readonly string[], groups: readonly { id: string }[]): AfterTransfer {
  const first = groups.find((g) => mine.includes(g.id)) ?? groups[0]
  return first ? { kind: 'GROUP', groupId: first.id } : { kind: 'NONE' }
}
