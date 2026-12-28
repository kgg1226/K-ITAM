// 임직원 자동 반영 — 회사 계정 사용자 목록 읽기와 판정(03-flows 14-3, 03-decisions 13-357 · 리뷰 R-300).
//
// - 방향은 공급자 → 원장 하나뿐이다. 공급자 API 는 core 의 `apiGet`(GET 고정)으로만 부른다 — 이 파일에는 `fetch` 가 없고
//   쓰기 동작(insert · patch · update · delete · POST)을 부르지 않는다(구조 테스트 `tests/arch/seat-sync-readonly.test.ts`).
// - 연결 정보 · 토큰은 업무 도구 시트 자동 반영(03-flows 41)과 같은 것을 쓴다(`core/app/workspace`).
// - 목록을 끝까지 받지 못하면(쪽 하나라도 실패 · 쪽 수 상한 넘음) 예외를 던진다 — 그 공급자는 그날 판정 전체에서 빠진다.
// - 판정(`judgePeople`)은 DB 없이 값만 받는 순수 함수다. 저장은 `service.ts` 의 `runPeopleSync` 가 한 트랜잭션으로 한다.
// - 이메일 · 이름을 로그 · 오류 메시지에 담지 않는다(절대 규칙 9).

import { INTEGRATION_FAIL_WARN_DAYS } from '@/core/domain/integration'
import {
  apiGet, GOOGLE_DIRECTORY_SCOPE, GOOGLE_DIRECTORY_USERS, GOOGLE_LICENSING, GOOGLE_PRODUCT, GOOGLE_SCOPE, googleToken, GRAPH,
  msNextUrl, msToken, SeatParseError, seatEmailOf,
  type GoogleConn, type MicrosoftConn, type SeatConn, type SeatFetch, type SeatProvider,
} from '@/core/app/workspace/http'

/** 한 번의 수집에서 넘지 않는 쪽 수 — 넘으면 목록을 끝까지 받지 못한 것으로 본다(판정에서 뺀다) */
export const PEOPLE_MAX_PAGES = 200
/** 별칭은 사람마다 이만큼까지만 본다 */
const MAX_ALIASES = 30
/** 직책 최대 길이 — person.title 과 같다 */
export const SYNC_TITLE_MAX = 40
/** 이름 최대 길이 — 공급자 이름이 이보다 길면 자른다 */
const NAME_MAX = 100
/** 수집 실패가 이 날수를 넘으면 외부 연동 줄을 주황으로(41 과 같다) */
export const PEOPLE_FAIL_WARN_DAYS = INTEGRATION_FAIL_WARN_DAYS

/** 공급자에서 읽은 사용자 한 명 */
export type ProviderUser = {
  /** 주 이메일(소문자) */
  email: string
  /** 별칭(소문자, 주 이메일 제외) */
  aliases: string[]
  name: string
  /** 활성 — Google 은 정지 · 보관이 아님, Microsoft 는 `accountEnabled` */
  active: boolean
  /** 사용자 라이선스가 하나 이상 */
  licensed: boolean
  department: string | null
  title: string | null
}

const text = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null
  const t = v.trim()
  return t === '' ? null : t.slice(0, max)
}

/** Google `users.list` 한 쪽(`projection=basic`) — 라이선스 유무는 따로 받은 이메일 모음으로 채운다 */
export function parseGoogleUsers(body: unknown, licensed: ReadonlySet<string>): { rows: ProviderUser[]; next: string | null } {
  const b = body as { users?: unknown; nextPageToken?: unknown } | null
  if (!b || typeof b !== 'object') throw new SeatParseError()
  if (b.users !== undefined && !Array.isArray(b.users)) throw new SeatParseError()
  const rows: ProviderUser[] = []
  for (const it of (b.users ?? []) as unknown[]) {
    const u = it as {
      primaryEmail?: unknown; aliases?: unknown; name?: { fullName?: unknown }; suspended?: unknown; archived?: unknown
      organizations?: unknown
    } | null
    const email = seatEmailOf(u?.primaryEmail)
    if (!email) continue
    const aliases = (Array.isArray(u?.aliases) ? (u.aliases as unknown[]) : [])
      .map(seatEmailOf).filter((x): x is string => x !== null && x !== email).slice(0, MAX_ALIASES)
    const orgs = Array.isArray(u?.organizations) ? (u.organizations as { primary?: unknown; department?: unknown; title?: unknown }[]) : []
    const org = orgs.find((o) => o?.primary === true) ?? orgs[0]
    rows.push({
      email, aliases,
      name: text(u?.name?.fullName, NAME_MAX) ?? email.split('@')[0],
      active: u?.suspended !== true && u?.archived !== true,
      licensed: licensed.has(email),
      department: text(org?.department, 200),
      title: text(org?.title, SYNC_TITLE_MAX),
    })
  }
  return { rows, next: typeof b.nextPageToken === 'string' && b.nextPageToken !== '' ? b.nextPageToken : null }
}

/** Google Licensing `listForProduct` 한 쪽 — 라이선스를 가진 이메일만 */
export function parseGoogleLicenseEmails(body: unknown): { emails: string[]; next: string | null } {
  const b = body as { items?: unknown; nextPageToken?: unknown } | null
  if (!b || typeof b !== 'object') throw new SeatParseError()
  if (b.items !== undefined && !Array.isArray(b.items)) throw new SeatParseError()
  const emails = ((b.items ?? []) as { userId?: unknown }[]).map((i) => seatEmailOf(i?.userId)).filter((x): x is string => x !== null)
  return { emails, next: typeof b.nextPageToken === 'string' && b.nextPageToken !== '' ? b.nextPageToken : null }
}

/** Microsoft Graph `users` 한 쪽 — 구성원(`userType` Member)만. 이메일은 `mail`, 비면 `userPrincipalName` */
export function parseMsPeople(body: unknown): { rows: ProviderUser[]; next: string | null } {
  const b = body as { value?: unknown; '@odata.nextLink'?: unknown } | null
  if (!b || !Array.isArray(b.value)) throw new SeatParseError()
  const rows: ProviderUser[] = []
  for (const it of b.value as unknown[]) {
    const u = it as {
      displayName?: unknown; mail?: unknown; userPrincipalName?: unknown; proxyAddresses?: unknown; accountEnabled?: unknown
      userType?: unknown; department?: unknown; jobTitle?: unknown; assignedLicenses?: unknown
    } | null
    if (u?.userType !== 'Member') continue
    const email = seatEmailOf(u?.mail) ?? seatEmailOf(u?.userPrincipalName)
    if (!email) continue
    const aliases = (Array.isArray(u?.proxyAddresses) ? (u.proxyAddresses as unknown[]) : [])
      .map((a) => (typeof a === 'string' && /^smtp:/i.test(a) ? seatEmailOf(a.slice(5)) : null))
      .filter((x): x is string => x !== null && x !== email).slice(0, MAX_ALIASES)
    rows.push({
      email, aliases: [...new Set(aliases)],
      name: text(u?.displayName, NAME_MAX) ?? email.split('@')[0],
      active: u?.accountEnabled === true,
      licensed: Array.isArray(u?.assignedLicenses) && u.assignedLicenses.length > 0,
      department: text(u?.department, 200),
      title: text(u?.jobTitle, SYNC_TITLE_MAX),
    })
  }
  const next = b['@odata.nextLink']
  return { rows, next: typeof next === 'string' && next !== '' ? next : null }
}

type FetchOpts = { maxPages?: number; pageSize?: number }

export async function fetchGooglePeople(f: SeatFetch, c: GoogleConn, now: Date, opts: FetchOpts = {}): Promise<ProviderUser[]> {
  const max = opts.maxPages ?? PEOPLE_MAX_PAGES
  // 라이선스 유무 — 41 과 같은 범위 · 같은 목록
  const licToken = await googleToken(f, c, now, GOOGLE_SCOPE)
  const licensed = new Set<string>()
  let pageToken: string | null = null
  for (let page = 0; ; page++) {
    if (page >= max) throw new SeatParseError()
    const q = new URLSearchParams({ customerId: c.customerId, maxResults: String(opts.pageSize ?? 1000) })
    if (pageToken) q.set('pageToken', pageToken)
    const { emails, next } = parseGoogleLicenseEmails(await apiGet(f, licToken, `${GOOGLE_LICENSING}/${GOOGLE_PRODUCT}/users?${q}`))
    for (const e of emails) licensed.add(e)
    if (!next) break
    pageToken = next
  }
  // 사용자 목록 — 읽기 전용 범위
  const token = await googleToken(f, c, now, GOOGLE_DIRECTORY_SCOPE)
  const out: ProviderUser[] = []
  pageToken = null
  for (let page = 0; ; page++) {
    if (page >= max) throw new SeatParseError()
    const q = new URLSearchParams({ customer: c.customerId, maxResults: String(Math.min(opts.pageSize ?? 500, 500)), projection: 'basic' })
    if (pageToken) q.set('pageToken', pageToken)
    const { rows, next } = parseGoogleUsers(await apiGet(f, token, `${GOOGLE_DIRECTORY_USERS}?${q}`), licensed)
    out.push(...rows)
    if (!next) break
    pageToken = next
  }
  return out
}

export const MS_PEOPLE_SELECT = 'id,displayName,mail,userPrincipalName,proxyAddresses,accountEnabled,userType,department,jobTitle,assignedLicenses'

export async function fetchMicrosoftPeople(f: SeatFetch, c: MicrosoftConn, opts: FetchOpts = {}): Promise<ProviderUser[]> {
  const max = opts.maxPages ?? PEOPLE_MAX_PAGES
  const token = await msToken(f, c)
  const out: ProviderUser[] = []
  let url: string | null = `${GRAPH}/users?$select=${MS_PEOPLE_SELECT}&$top=${opts.pageSize ?? 999}`
  for (let page = 0; url; page++) {
    if (page >= max) throw new SeatParseError()
    const { rows, next } = parseMsPeople(await apiGet(f, token, url))
    out.push(...rows)
    url = next ? msNextUrl(next) : null
  }
  return out
}

/** 공급자 하나의 사용자 목록을 끝까지 읽는다 */
export function fetchPeople(f: SeatFetch, c: SeatConn, now: Date): Promise<ProviderUser[]> {
  return c.provider === 'GOOGLE' ? fetchGooglePeople(f, c, now) : fetchMicrosoftPeople(f, c)
}

// ── 판정(13-357 ②) ────────────────────────────────────

export type SyncPerson = { id: string; email: string; status: 'ACTIVE' | 'ON_LEAVE' | 'LEFT'; disposed: boolean }
export type SyncCheckReason = 'SUSPENDED' | 'LEFT_ACTIVE'
export type SyncCreate = { email: string; name: string; title: string | null; orgId: string | null; provider: SeatProvider }
export type SyncCheck = { personId: string; reason: SyncCheckReason; provider: SeatProvider }

/** 조직 이름 정규화 — 앞뒤 공백 · 대소문자 */
export const orgKey = (name: string): string => name.trim().toLowerCase()

export function judgePeople(input: {
  /** 목록을 끝까지 받은 공급자만. 순서가 등록 때 이름 · 직책 · 부서를 고르는 순서다 */
  lists: ReadonlyMap<SeatProvider, readonly ProviderUser[]>
  people: readonly SyncPerson[]
  /** 전에 보인 적 있는 `공급자|이메일` */
  seen: ReadonlySet<string>
  /** [대상 아님] 으로 둔 이메일 */
  excluded: ReadonlySet<string>
  orgs: readonly { id: string; name: string }[]
}): { create: SyncCreate[]; checks: SyncCheck[]; seen: { provider: SeatProvider; email: string; active: boolean }[]; users: number } {
  const providers = [...input.lists.keys()]
  // 공급자마다 주소(주 이메일 · 별칭) → 사용자
  const index = new Map<SeatProvider, Map<string, ProviderUser>>()
  for (const p of providers) {
    const m = new Map<string, ProviderUser>()
    for (const u of input.lists.get(p)!) for (const a of [u.email, ...u.aliases]) if (!m.has(a)) m.set(a, u)
    index.set(p, m)
  }
  const live = input.people.filter((p) => !p.disposed)
  const ledger = new Set(input.people.map((p) => p.email.toLowerCase()))

  // 원장에 있는 사람 — 공급자마다 상태
  const checks: SyncCheck[] = []
  for (const person of live) {
    const email = person.email.toLowerCase()
    let anyActive = false
    let flaggedBy: SeatProvider | null = null
    for (const p of providers) {
      const u = index.get(p)!.get(email)
      if (u?.active) { anyActive = true; continue }
      // 정지 · 보관, 또는 목록에 없고 전에 보인 적 있음
      if ((u && !u.active) || (!u && input.seen.has(`${p}|${email}`))) flaggedBy ??= p
    }
    if (person.status === 'ACTIVE' && !anyActive && flaggedBy) checks.push({ personId: person.id, reason: 'SUSPENDED', provider: flaggedBy })
    if (person.status === 'LEFT' && anyActive) {
      const by = providers.find((p) => index.get(p)!.get(email)?.active)!
      checks.push({ personId: person.id, reason: 'LEFT_ACTIVE', provider: by })
    }
  }

  // 원장에 없는 사람 — 두 공급자에 같은 주소면 한 사람(한쪽이라도 활성 · 라이선스면 그렇다)
  const orgByKey = new Map<string, string[]>()
  for (const o of input.orgs) orgByKey.set(orgKey(o.name), [...(orgByKey.get(orgKey(o.name)) ?? []), o.id])
  const taken = new Set<string>()
  const create: SyncCreate[] = []
  for (const p of providers) {
    for (const u of input.lists.get(p)!) {
      const addrs = [u.email, ...u.aliases]
      if (addrs.some((a) => ledger.has(a) || taken.has(a))) continue
      const same = providers.map((q) => index.get(q)!.get(u.email) ?? u.aliases.map((a) => index.get(q)!.get(a)).find(Boolean)).filter((x): x is ProviderUser => !!x)
      const all = new Set(same.flatMap((s) => [s.email, ...s.aliases]))
      for (const a of all) taken.add(a)
      if ([...all].some((a) => input.excluded.has(a))) continue
      if (!same.some((s) => s.active) || !same.some((s) => s.licensed)) continue
      const dept = same.map((s) => s.department).find((d) => d !== null) ?? null
      const ids = dept ? orgByKey.get(orgKey(dept)) ?? [] : []
      create.push({
        email: u.email, name: u.name, title: same.map((s) => s.title).find((t) => t !== null) ?? null,
        orgId: ids.length === 1 ? ids[0] : null, provider: p,
      })
    }
  }

  // 보인 시각 — 주소마다(별칭으로 원장에 있는 사람도 "전에 보인 적 있음" 을 알 수 있게)
  const seen: { provider: SeatProvider; email: string; active: boolean }[] = []
  for (const p of providers) for (const [email, u] of index.get(p)!) seen.push({ provider: p, email, active: u.active })
  const users = providers.reduce((s, p) => s + input.lists.get(p)!.length, 0)
  return { create, checks, seen, users }
}
