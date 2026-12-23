// 업무 도구 시트 할당 자동 반영의 바깥 조회와 대조 규칙(03-flows 41, 03-decisions 13-349 · 리뷰 R-293).
//
// - 방향은 공급자 → 원장 하나뿐이다. 이 파일은 **조회만** 부른다 — Google Licensing 의 insert · patch · update · delete,
//   Microsoft Graph 의 `assignLicense` 와 POST · PATCH · DELETE 를 부르지 않는다(구조 시험 `tests/arch/seat-sync-readonly.test.ts`).
//   POST 는 두 토큰 끝점(`GOOGLE_TOKEN_URL` · `msTokenUrl`)에만 쓴다.
// - SDK 를 넣지 않고 REST 를 직접 부른다(06-tech-choices "바깥 주소 허용 목록"). Google 서비스 계정 JWT 는 Node 내장 `crypto` 로 RS256 서명.
// - 연결 정보(서비스 계정 키 · 클라이언트 암호)는 로그 · 화면 · 오류 메시지 · 기록에 남기지 않는다(절대 규칙 9) —
//   실패는 이유 코드(`CONFIG` · `AUTH` · `HTTP` · `NETWORK` · `PARSE`)로만 넘긴다. 리디렉션을 따르지 않는다.
// - 저장은 `service.ts` 의 `runSeatSync` 가 한다. 대조 규칙(`reconcileSeats`)은 DB 없이 값만 받는 순수 함수다.

import { createSign } from 'node:crypto'

export type SeatProvider = 'GOOGLE' | 'MICROSOFT'
export type SeatFailReason = 'CONFIG' | 'AUTH' | 'HTTP' | 'NETWORK' | 'PARSE'

/** 수집 실패가 이 날수를 넘으면 외부 연동 줄을 주황으로(13-342 · 13-278 과 같다) */
export const SEAT_FAIL_WARN_DAYS = 2
/** 한 번의 수집에서 넘지 않는 쪽 수 — 응답이 다음 쪽을 끝없이 주어도 멈춘다 */
const MAX_PAGES = 500

export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const GOOGLE_LICENSING = 'https://licensing.googleapis.com/apps/licensing/v1/product'
export const GOOGLE_SCOPE = 'https://www.googleapis.com/auth/apps.licensing'
/** Workspace 사용자 라이선스 제품(개발자 안내 "Products and SKUs") */
export const GOOGLE_PRODUCT = 'Google-Apps'
const GRAPH = 'https://graph.microsoft.com/v1.0'
export const msTokenUrl = (tenant: string): string => `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`
/** Microsoft 권한 이름 — 저장 전 확인에서 권한이 없던 것을 외부 연동 줄 title 에 */
export const MS_PERMISSIONS = { users: 'User.Read.All', skus: 'LicenseAssignment.Read.All' } as const

/** 연결 정보 — 암호화해 저장하는 평문의 꼴 */
export type GoogleConn = { provider: 'GOOGLE'; clientEmail: string; privateKey: string; privateKeyId: string; adminEmail: string; customerId: string }
export type MicrosoftConn = { provider: 'MICROSOFT'; tenantId: string; clientId: string; clientSecret: string }
export type SeatConn = GoogleConn | MicrosoftConn

/**
 * 요청 한 번 — 시험이 응답을 흉내 낼 때 바꾼다. 메서드는 GET · POST 둘뿐이다(POST 는 토큰 끝점만 — 구조 시험).
 */
export type SeatFetch = (req: { url: string; method: 'GET' | 'POST'; headers: Record<string, string>; body?: string }) => Promise<unknown>

export class SeatHttpError extends Error {
  constructor(readonly status: number) { super(`시트 수집 응답 ${status}`) }
}
export class SeatNetworkError extends Error { constructor() { super('시트 수집 대상에 닿지 못했다') } }
export class SeatConfigError extends Error { constructor() { super('시트 수집 연결 정보가 비어 있거나 맞지 않는다') } }
export class SeatParseError extends Error { constructor() { super('시트 수집 응답을 읽지 못했다') } }

export const realSeatFetch: SeatFetch = async (req) => {
  let res: Response
  try {
    // 리디렉션을 따르지 않는다 — 자격을 든 요청이 다른 곳으로 가지 않게
    res = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body, redirect: 'error', signal: AbortSignal.timeout(30_000) })
  } catch {
    // fetch 의 오류에는 주소가 섞일 수 있다 — 원인을 넘기지 않는다
    throw new SeatNetworkError()
  }
  if (!res.ok) throw new SeatHttpError(res.status)
  try {
    return await res.json()
  } catch {
    throw new SeatParseError()
  }
}

export function seatReasonOf(e: unknown): SeatFailReason {
  if (e instanceof SeatConfigError) return 'CONFIG'
  if (e instanceof SeatHttpError) return e.status === 401 || e.status === 403 ? 'AUTH' : 'HTTP'
  if (e instanceof SeatParseError) return 'PARSE'
  return 'NETWORK'
}

/** 이메일 꼴만 받는다 — 소문자로. 아니면 null */
export function seatEmailOf(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim().toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) && s.length <= 320 ? s : null
}

// ── 연결 정보 읽기 ────────────────────────────────────

const str = (v: unknown, max = 4096): string | null => (typeof v === 'string' && v.trim() !== '' && v.length <= max ? v.trim() : null)
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * 입력 창의 값 → 연결 정보. 꼴이 틀리면 사람에게 보일 이유 하나(값은 담지 않는다). Google 은 서비스 계정 키 JSON 을 통째로 받는다
 */
export function parseSeatConn(provider: SeatProvider, raw: Record<string, unknown>): { ok: true; conn: SeatConn } | { ok: false; field: string } {
  if (provider === 'GOOGLE') {
    let key: Record<string, unknown>
    try {
      key = JSON.parse(String(raw.serviceAccountKey ?? '')) as Record<string, unknown>
    } catch {
      return { ok: false, field: 'serviceAccountKey' }
    }
    const clientEmail = str(key?.client_email, 320)
    const privateKey = str(key?.private_key, 8192)
    const privateKeyId = str(key?.private_key_id, 128)
    if (key?.type !== 'service_account' || !clientEmail || !privateKey?.includes('PRIVATE KEY') || !privateKeyId) return { ok: false, field: 'serviceAccountKey' }
    const adminEmail = seatEmailOf(raw.adminEmail)
    if (!adminEmail) return { ok: false, field: 'adminEmail' }
    const customerId = str(raw.customerId, 64)
    if (!customerId || !/^C[0-9a-z]{5,20}$/i.test(customerId)) return { ok: false, field: 'customerId' }
    return { ok: true, conn: { provider, clientEmail, privateKey, privateKeyId, adminEmail, customerId } }
  }
  const tenantId = str(raw.tenantId, 64)
  const clientId = str(raw.clientId, 64)
  const clientSecret = str(raw.clientSecret, 512)
  if (!tenantId || !GUID.test(tenantId)) return { ok: false, field: 'tenantId' }
  if (!clientId || !GUID.test(clientId)) return { ok: false, field: 'clientId' }
  if (!clientSecret) return { ok: false, field: 'clientSecret' }
  return { ok: true, conn: { provider, tenantId, clientId, clientSecret } }
}

/** 화면 · 변경 이력에 보이는 끝 4자리 — Google 키 ID · Microsoft 클라이언트 ID */
export const seatHintOf = (c: SeatConn): string => (c.provider === 'GOOGLE' ? c.privateKeyId : c.clientId).slice(-4)

// ── 토큰 ─────────────────────────────────────────────

const b64url = (v: string | Buffer): string => Buffer.from(v).toString('base64url')

/** 서비스 계정 JWT(RS256, 도메인 전체 위임 `sub` = 대리 관리자, 1시간) — Google "Using OAuth 2.0 for Server to Server Applications" */
export function googleAssertion(c: GoogleConn, now: Date): string {
  const iat = Math.floor(now.getTime() / 1000)
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: c.privateKeyId }))
  const claims = b64url(JSON.stringify({ iss: c.clientEmail, sub: c.adminEmail, scope: GOOGLE_SCOPE, aud: GOOGLE_TOKEN_URL, iat, exp: iat + 3600 }))
  let sig: string
  try {
    sig = createSign('RSA-SHA256').update(`${head}.${claims}`).sign(c.privateKey).toString('base64url')
  } catch {
    // 키가 깨졌다 — 키 내용은 넘기지 않는다
    throw new SeatConfigError()
  }
  return [head, claims, sig].join('.')
}

function tokenOf(body: unknown): string {
  const t = (body as { access_token?: unknown } | null)?.access_token
  if (typeof t !== 'string' || t === '') throw new SeatParseError()
  return t
}

async function googleToken(f: SeatFetch, c: GoogleConn, now: Date): Promise<string> {
  const body = new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: googleAssertion(c, now) }).toString()
  return tokenOf(await f({ url: GOOGLE_TOKEN_URL, method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body }))
}

async function msToken(f: SeatFetch, c: MicrosoftConn): Promise<string> {
  const body = new URLSearchParams({
    grant_type: 'client_credentials', client_id: c.clientId, client_secret: c.clientSecret, scope: 'https://graph.microsoft.com/.default',
  }).toString()
  return tokenOf(await f({ url: msTokenUrl(c.tenantId), method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body }))
}

/** 조회 한 번 — 이 파일에서 공급자 API 를 부르는 길은 이것 하나다(GET 만) */
const apiGet = (f: SeatFetch, token: string, url: string): Promise<unknown> =>
  f({ url, method: 'GET', headers: { authorization: `Bearer ${token}`, accept: 'application/json' } })

// ── 받은 값 ───────────────────────────────────────────

/** 공급자 라이선스 하나 */
export type SeatSku = { skuKey: string; name: string; assigned: number; purchased: number | null }
/** 받은 배정 — 이메일(소문자) · SKU 열쇠 */
export type SeatAssignment = { email: string; skuKey: string }
export type SeatSnapshot = { skus: SeatSku[]; assignments: SeatAssignment[] }

/** Google `LicenseAssignmentList` 한 쪽 */
export function parseGooglePage(body: unknown): { rows: { email: string; skuId: string; skuName: string }[]; next: string | null } {
  const b = body as { items?: unknown; nextPageToken?: unknown } | null
  if (!b || typeof b !== 'object') throw new SeatParseError()
  if (b.items !== undefined && !Array.isArray(b.items)) throw new SeatParseError()
  const rows: { email: string; skuId: string; skuName: string }[] = []
  for (const it of (b.items ?? []) as unknown[]) {
    const i = it as { userId?: unknown; skuId?: unknown; skuName?: unknown } | null
    const email = seatEmailOf(i?.userId)
    const skuId = str(i?.skuId, 128)
    if (!email || !skuId) continue
    rows.push({ email, skuId, skuName: str(i?.skuName, 200) ?? skuId })
  }
  return { rows, next: typeof b.nextPageToken === 'string' && b.nextPageToken !== '' ? b.nextPageToken : null }
}

export async function fetchGoogle(f: SeatFetch, c: GoogleConn, now: Date, opts: { maxResults?: number; maxPages?: number } = {}): Promise<SeatSnapshot> {
  const token = await googleToken(f, c, now)
  const skus = new Map<string, SeatSku>()
  const assignments: SeatAssignment[] = []
  let pageToken: string | null = null
  for (let page = 0; page < (opts.maxPages ?? MAX_PAGES); page++) {
    const q = new URLSearchParams({ customerId: c.customerId, maxResults: String(opts.maxResults ?? 1000) })
    if (pageToken) q.set('pageToken', pageToken)
    const { rows, next } = parseGooglePage(await apiGet(f, token, `${GOOGLE_LICENSING}/${GOOGLE_PRODUCT}/users?${q}`))
    for (const r of rows) {
      const skuKey = `${GOOGLE_PRODUCT}/${r.skuId}`
      const s = skus.get(skuKey) ?? { skuKey, name: r.skuName, assigned: 0, purchased: null }
      s.assigned++
      skus.set(skuKey, s)
      assignments.push({ email: r.email, skuKey })
    }
    if (!next) break
    pageToken = next
  }
  return { skus: [...skus.values()], assignments }
}

/** Microsoft `subscribedSkus` — 사용자에게 배정하는 SKU 만(`appliesTo` User) */
export function parseMsSkus(body: unknown): SeatSku[] {
  const v = (body as { value?: unknown } | null)?.value
  if (!Array.isArray(v)) throw new SeatParseError()
  const out: SeatSku[] = []
  for (const it of v as unknown[]) {
    const s = it as { skuId?: unknown; skuPartNumber?: unknown; consumedUnits?: unknown; prepaidUnits?: { enabled?: unknown }; appliesTo?: unknown } | null
    const skuKey = str(s?.skuId, 64)
    if (!skuKey || (s?.appliesTo !== undefined && s.appliesTo !== 'User')) continue
    const n = (x: unknown): number | null => (typeof x === 'number' && Number.isInteger(x) && x >= 0 ? x : null)
    out.push({ skuKey: skuKey.toLowerCase(), name: str(s?.skuPartNumber, 200) ?? skuKey, assigned: n(s?.consumedUnits) ?? 0, purchased: n(s?.prepaidUnits?.enabled) })
  }
  return out
}

/** Microsoft `users` 한 쪽 — 이메일은 `mail`, 비면 `userPrincipalName` */
export function parseMsUsers(body: unknown): { rows: SeatAssignment[]; next: string | null } {
  const b = body as { value?: unknown; '@odata.nextLink'?: unknown } | null
  if (!b || !Array.isArray(b.value)) throw new SeatParseError()
  const rows: SeatAssignment[] = []
  for (const it of b.value as unknown[]) {
    const u = it as { mail?: unknown; userPrincipalName?: unknown; assignedLicenses?: unknown } | null
    const email = seatEmailOf(u?.mail) ?? seatEmailOf(u?.userPrincipalName)
    if (!email || !Array.isArray(u?.assignedLicenses)) continue
    for (const l of u.assignedLicenses as unknown[]) {
      const skuKey = str((l as { skuId?: unknown } | null)?.skuId, 64)
      if (skuKey) rows.push({ email, skuKey: skuKey.toLowerCase() })
    }
  }
  const next = b['@odata.nextLink']
  return { rows, next: typeof next === 'string' && next !== '' ? next : null }
}

/** 다음 쪽 주소 — Graph 와 같은 출처만 따른다(토큰을 다른 곳으로 보내지 않는다) */
export function msNextUrl(next: string): string {
  const u = new URL(next)
  if (u.origin !== new URL(GRAPH).origin) throw new SeatParseError()
  return u.toString()
}

export async function fetchMicrosoft(f: SeatFetch, c: MicrosoftConn, opts: { top?: number; maxPages?: number; part?: 'skus' | 'users' } = {}): Promise<SeatSnapshot> {
  const token = await msToken(f, c)
  const skus = opts.part === 'users' ? [] : parseMsSkus(await apiGet(f, token, `${GRAPH}/subscribedSkus`))
  const assignments: SeatAssignment[] = []
  if (opts.part !== 'skus') {
    let url: string | null = `${GRAPH}/users?$select=id,mail,userPrincipalName,assignedLicenses&$top=${opts.top ?? 999}`
    for (let page = 0; url && page < (opts.maxPages ?? MAX_PAGES); page++) {
      const { rows, next } = parseMsUsers(await apiGet(f, token, url))
      assignments.push(...rows)
      url = next ? msNextUrl(next) : null
    }
  }
  return { skus, assignments }
}

/** 공급자 하나를 끝까지 읽는다 */
export function fetchSeats(f: SeatFetch, c: SeatConn, now: Date): Promise<SeatSnapshot> {
  return c.provider === 'GOOGLE' ? fetchGoogle(f, c, now) : fetchMicrosoft(f, c)
}

/** 저장 전 확인(03-flows 41 "저장 전 확인") — 한 쪽씩만 불러 본다. 권한 없음은 'denied' */
export type SeatProbe = 'ok' | 'denied' | 'error'
async function probe(run: () => Promise<unknown>): Promise<SeatProbe> {
  try {
    await run()
    return 'ok'
  } catch (e) {
    return e instanceof SeatHttpError && (e.status === 401 || e.status === 403) ? 'denied' : 'error'
  }
}

export async function verifySeatConn(f: SeatFetch, c: SeatConn, now: Date): Promise<{ ok: boolean; missing: string[] }> {
  if (c.provider === 'GOOGLE') {
    const r = await probe(() => fetchGoogle(f, c, now, { maxResults: 1, maxPages: 1 }))
    return { ok: r === 'ok', missing: [] }
  }
  const [skus, users] = await Promise.all([
    probe(() => fetchMicrosoft(f, c, { part: 'skus' })),
    probe(() => fetchMicrosoft(f, c, { part: 'users', top: 1, maxPages: 1 })),
  ])
  const missing = [...(users === 'denied' ? [MS_PERMISSIONS.users] : []), ...(skus === 'denied' ? [MS_PERMISSIONS.skus] : [])]
  // 사용자 배정을 못 읽으면 반영할 것이 없다 — 저장하지 않는다
  return { ok: users === 'ok', missing }
}

// ── 대조 규칙(03-flows 41 "대조 규칙", 13-349 ④) ─────────

export type SeatPerson = { id: string; email: string; status: 'ACTIVE' | 'ON_LEAVE' | 'LEFT' }
/** 연결한 플랜의 열린(해제 아님) 개인 할당 */
export type SeatAccount = {
  id: string; personId: string; planId: string; autoProvider: SeatProvider | null; autoOff: boolean; autoMissingAt: Date | null
}
export type SeatUnmatchedReason = 'NO_PERSON' | 'DUPLICATE'

export type SeatPlan = {
  /** 할당 — 사람 · 플랜 */
  assign: { personId: string; planId: string; email: string; skuKey: string }[]
  /** 자동 해제 — 자동으로 들어오고 직접 수정하지 않은 할당 */
  release: { accountId: string; personId: string; planId: string }[]
  /** 그대로(자동 할당이면 마지막 수집 시각을 새로) */
  keep: { accountId: string; auto: boolean }[]
  /** 확인 필요 "연동에 없음" — 직접 넣었거나 수정한 할당 */
  missing: { accountId: string }[]
  /** "연동에 없음" 에서 다시 보인 할당 — 표시를 지운다 */
  found: { accountId: string }[]
  /** 확인 필요 공급자 배정(연결한 SKU 만) */
  unmatched: { email: string; skuKey: string; reason: SeatUnmatchedReason }[]
  /** 퇴사자 이메일과만 같아 손대지 않은 배정 수 */
  leftOnly: number
  /** 연결하지 않은 SKU 열쇠 — 읽기만 한다 */
  unlinked: string[]
}

/**
 * 받은 배정을 원장에 맞춘다. 값만 받고 값을 돌려준다(DB 없음).
 * - `links`: SKU 열쇠 → 플랜 id(연결한 것만). `remembered`: 이메일 → 사람 id(확인 필요에서 사람이 연결한 것).
 * - `accounts`: 연결한 플랜들의 열린 개인 할당 전부(공용 · 사람 없는 할당은 넣지 않는다).
 */
export function reconcileSeats(input: {
  provider: SeatProvider
  snapshot: SeatSnapshot
  links: ReadonlyMap<string, string>
  people: readonly SeatPerson[]
  remembered: ReadonlyMap<string, string>
  accounts: readonly SeatAccount[]
}): SeatPlan {
  const { snapshot, links, people, remembered, accounts } = input
  const byEmail = new Map<string, SeatPerson[]>()
  for (const p of people) {
    const e = p.email.toLowerCase()
    byEmail.set(e, [...(byEmail.get(e) ?? []), p])
  }
  const byId = new Map(people.map((p) => [p.id, p]))
  const open = new Map<string, SeatAccount>()
  for (const a of accounts) open.set(`${a.personId}|${a.planId}`, a)

  const out: SeatPlan = { assign: [], release: [], keep: [], missing: [], found: [], unmatched: [], leftOnly: 0, unlinked: [] }
  const seenSku = new Set(snapshot.skus.map((s) => s.skuKey))
  const unlinked = new Set<string>()
  /** 공급자가 배정한 (사람, 플랜) — 해제 쪽 대조에 쓴다 */
  const present = new Set<string>()
  /** 같은 (이메일, SKU) 가 두 번 와도 한 번만 */
  const done = new Set<string>()

  for (const a of snapshot.assignments) {
    seenSku.add(a.skuKey)
    const planId = links.get(a.skuKey)
    if (!planId) { unlinked.add(a.skuKey); continue }
    const dupKey = `${a.email}|${a.skuKey}`
    if (done.has(dupKey)) continue
    done.add(dupKey)

    // 사람 찾기 — 기억한 연결이 먼저, 그다음 이메일(대소문자 무시)
    const rememberedId = remembered.get(a.email)
    const rememberedPerson = rememberedId ? byId.get(rememberedId) : undefined
    const candidates = rememberedPerson ? [rememberedPerson] : (byEmail.get(a.email) ?? [])
    const working = candidates.filter((p) => p.status !== 'LEFT')
    if (working.length > 1) { out.unmatched.push({ email: a.email, skuKey: a.skuKey, reason: 'DUPLICATE' }); continue }
    if (working.length === 0) {
      if (candidates.length > 0) {
        // 퇴사자 이메일과만 같다 — 공급자 쪽에 계정이 남아 있다는 뜻. 할당 · 해제하지 않는다(열린 할당이면 회수 대기가 드러낸다)
        out.leftOnly++
        for (const p of candidates) present.add(`${p.id}|${planId}`)
        continue
      }
      out.unmatched.push({ email: a.email, skuKey: a.skuKey, reason: 'NO_PERSON' })
      continue
    }
    const person = working[0]!
    const key = `${person.id}|${planId}`
    present.add(key)
    const acc = open.get(key)
    if (acc) {
      out.keep.push({ accountId: acc.id, auto: acc.autoProvider !== null && !acc.autoOff })
      if (acc.autoMissingAt) out.found.push({ accountId: acc.id })
    } else if (!out.assign.some((x) => x.personId === person.id && x.planId === planId)) {
      out.assign.push({ personId: person.id, planId, email: a.email, skuKey: a.skuKey })
    }
  }

  // 해제 쪽 — 배정이 하나도 오지 않은 날은 하지 않는다(권한이 바뀌어 빈 목록이 온 날 전원이 해제되지 않게)
  if (snapshot.assignments.length > 0) {
    // 응답의 SKU 목록에 없는 연결 SKU 의 플랜은 건너뛴다
    const checkable = new Set([...links].filter(([sku]) => seenSku.has(sku)).map(([, planId]) => planId))
    for (const acc of accounts) {
      if (!checkable.has(acc.planId) || present.has(`${acc.personId}|${acc.planId}`)) continue
      if (acc.autoProvider === input.provider && !acc.autoOff) out.release.push({ accountId: acc.id, personId: acc.personId, planId: acc.planId })
      else if (!acc.autoMissingAt) out.missing.push({ accountId: acc.id })
    }
  }
  out.unlinked = [...unlinked].sort()
  return out
}

/** 상한을 넘긴 플랜 — 공급자에서 이미 배정된 실제 상태라 막지 않고 드러낸다(13-349 ④) */
export function overPlans(seats: ReadonlyMap<string, { total: number | null; used: number }>): string[] {
  return [...seats].filter(([, s]) => s.total !== null && s.used > s.total).map(([id]) => id)
}
