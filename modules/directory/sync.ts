// 보안 교육 이수 · 서약 자동 수집의 바깥 조회(03-flows 34 "자동 수집", 03-decisions 13-290 · 리뷰 R-244).
//
// 교육은 xAPI(LRS) statements, 서약은 Docusign eSignature 완료 봉투. SDK 를 넣지 않고 REST 를 직접 부른다(06-tech-choices
// "바깥 주소 허용 목록"). 받는 값은 이메일 · 날짜 · 서명본뿐 — 점수 · 응답 내용 · 서명 위치는 읽지 않고 버린다.
//
// 자격(`XAPI_LRS_SECRET` · `DOCUSIGN_PRIVATE_KEY` 등)은 `.env` 로만 읽는다. 로그 · 화면 · 오류 메시지 · 기록에 남기지 않는다(절대 규칙 9) —
// 실패는 까닭 코드(`CONFIG` · `AUTH` · `HTTP` · `NETWORK` · `PARSE`)로만 넘긴다. 리디렉션을 따르지 않는다(13-278 과 같다).
// 저장은 `service.ts` 의 `runTrainingSync` 가 한 트랜잭션으로 한다.

import { INTEGRATION_FAIL_WARN_DAYS } from '@/core/domain/integration'
import { createSign } from 'node:crypto'
import { kstDayOf } from '@/core/domain/day'

/** 설치처 설정값 — 테스트가 가짜 값을 넘길 수 있게 `process.env` 보다 넓게 */
export type SyncEnv = Readonly<Record<string, string | undefined>>

export type SyncKind = 'TRAINING' | 'PLEDGE'
export type SyncProvider = 'XAPI' | 'DOCUSIGN'
export type SyncFailReason = 'CONFIG' | 'AUTH' | 'HTTP' | 'NETWORK' | 'PARSE'

/** 받은 기록 하나 — 이메일(소문자)과 한국 날짜. 서약은 공급자 쪽 식별자와 서명본을 받을 봉투 id 를 함께 */
export type SyncRecord = { email: string; day: string; externalId?: string; envelopeId?: string }

/** 수집 기간 — 매번 지난 365일을 다시 읽는다. 원장에 나중에 들어온 사람도 다음 날 채워진다(02-data-model `training_sync_unknown`) */
export const SYNC_WINDOW_DAYS = 365
/** 한 번의 수집에서 넘지 않는 쪽 수 — 응답이 다음 쪽을 끝없이 주어도 멈춘다 */
const MAX_PAGES = 200
/** 원장에 없는 이메일이 이 날수를 넘게 남으면 매월 로그 점검 줄에 더한다(13-290 ④) */
export const UNKNOWN_STALE_DAYS = 30
/** 수집 실패가 이 날수를 넘으면 외부 연동 줄을 주황으로(13-290 ⑤ — 13-278 과 같다) */
export const SYNC_FAIL_WARN_DAYS = INTEGRATION_FAIL_WARN_DAYS

/** 요청 한 번 — 테스트가 응답을 흉내 낼 때 바꾼다(PC 보안 상태 수집 `EndpointFetch` 와 같은 자리). `bytes` 면 본문을 바이트로 */
export type SyncFetch = (req: {
  url: string; method: 'GET' | 'POST'; headers: Record<string, string>; body?: string; bytes?: boolean
}) => Promise<unknown>

export class SyncHttpError extends Error {
  constructor(readonly status: number) { super(`자동 수집 응답 ${status}`) }
}
export class SyncNetworkError extends Error {
  constructor() { super('자동 수집 대상에 닿지 못했다') }
}
export class SyncConfigError extends Error {
  constructor() { super('자동 수집 설정 값이 비어 있거나 맞지 않는다') }
}
export class SyncAuthError extends Error {
  constructor() { super('자동 수집 자격이 거절되었다') }
}
export class SyncParseError extends Error {
  constructor() { super('자동 수집 응답을 읽지 못했다') }
}

export const realSyncFetch: SyncFetch = async (req) => {
  let res: Response
  try {
    // 리디렉션을 따르지 않는다 — 자격을 든 요청이 다른 곳으로 가지 않게
    res = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body, redirect: 'error', signal: AbortSignal.timeout(30_000) })
  } catch {
    // fetch 의 오류에는 주소가 섞일 수 있다 — 원인을 넘기지 않는다
    throw new SyncNetworkError()
  }
  if (!res.ok) throw new SyncHttpError(res.status)
  if (req.bytes) return new Uint8Array(await res.arrayBuffer())
  try {
    return await res.json()
  } catch {
    throw new SyncParseError()
  }
}

export function reasonOf(e: unknown): SyncFailReason {
  if (e instanceof SyncConfigError) return 'CONFIG'
  if (e instanceof SyncAuthError) return 'AUTH'
  if (e instanceof SyncHttpError) return e.status === 401 || e.status === 403 ? 'AUTH' : 'HTTP'
  if (e instanceof SyncParseError) return 'PARSE'
  return 'NETWORK'
}

/** 설치처의 공급자 — 비었거나 모르는 값이면 연동 안 함 */
export function syncProvider(kind: SyncKind, env: SyncEnv = process.env): SyncProvider | null {
  const v = (kind === 'TRAINING' ? env.TRAINING_PROVIDER : env.PLEDGE_PROVIDER)?.trim().toLowerCase()
  if (kind === 'TRAINING') return v === 'xapi' ? 'XAPI' : null
  return v === 'docusign' ? 'DOCUSIGN' : null
}

const need = (env: SyncEnv, k: string): string => {
  const v = env[k]?.trim()
  if (!v) throw new SyncConfigError()
  return v
}

/** 이메일 꼴만 받는다 — 소문자로. 아니면 null */
export function emailOf(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim().replace(/^mailto:/i, '').toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) && s.length <= 320 ? s : null
}

/** ISO 시각 → 한국 날짜. 읽지 못하면 null */
function kstDayOfIso(v: unknown): string | null {
  if (typeof v !== 'string' || v === '') return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : kstDayOf(d)
}

// ── xAPI(LRS) ─────────────────────────────────────────

export const XAPI_VERBS = ['http://adlnet.gov/expapi/verbs/completed', 'http://adlnet.gov/expapi/verbs/passed'] as const

/**
 * statements 응답 한 쪽 — `{ statements: [...], more: "/xapi/statements?..." }`(xAPI 1.0.3 "StatementResult").
 * 행위자 `mbox` 의 이메일과 `timestamp`(없으면 `stored`)의 한국 날짜만 꺼낸다. 이메일이 없는 행위자(계정 꼴)는 `noEmail` 로만 센다.
 */
export function parseXapiPage(body: unknown): { records: SyncRecord[]; noEmail: number; more: string | null } {
  const b = body as { statements?: unknown; more?: unknown } | null
  if (!b || typeof b !== 'object' || !Array.isArray(b.statements)) throw new SyncParseError()
  const records: SyncRecord[] = []
  let noEmail = 0
  for (const s of b.statements as unknown[]) {
    const st = s as { actor?: { mbox?: unknown }; timestamp?: unknown; stored?: unknown } | null
    const day = kstDayOfIso(st?.timestamp) ?? kstDayOfIso(st?.stored)
    const email = emailOf(st?.actor?.mbox)
    if (!day) continue
    if (!email) { noEmail++; continue }
    records.push({ email, day })
  }
  const more = typeof b.more === 'string' && b.more !== '' ? b.more : null
  return { records, noEmail, more }
}

/** 다음 쪽 주소 — LRS 주소와 같은 출처만 따른다(자격을 다른 곳으로 보내지 않는다) */
export function xapiNextUrl(base: string, more: string): string {
  const origin = new URL(base).origin
  const next = new URL(more, origin + '/')
  if (next.origin !== origin) throw new SyncParseError()
  return next.toString()
}

export async function fetchXapi(f: SyncFetch, now: Date, env: SyncEnv = process.env): Promise<{ records: SyncRecord[]; received: number }> {
  const base = need(env, 'XAPI_LRS_URL').replace(/\/+$/, '')
  if (!base.startsWith('https://')) throw new SyncConfigError()
  const auth = 'Basic ' + Buffer.from(`${need(env, 'XAPI_LRS_KEY')}:${need(env, 'XAPI_LRS_SECRET')}`).toString('base64')
  const course = need(env, 'XAPI_COURSE_ID')
  const since = new Date(now.getTime() - SYNC_WINDOW_DAYS * 86_400_000).toISOString()
  const headers = { authorization: auth, 'x-experience-api-version': '1.0.3', accept: 'application/json' }
  const records: SyncRecord[] = []
  let received = 0
  for (const verb of XAPI_VERBS) {
    const q = new URLSearchParams({ verb, activity: course, since, limit: '500' })
    let url: string | null = `${base}/statements?${q}`
    for (let i = 0; url && i < MAX_PAGES; i++) {
      const page = parseXapiPage(await f({ url, method: 'GET', headers }).catch(asAuth))
      received += page.records.length + page.noEmail
      records.push(...page.records)
      url = page.more ? xapiNextUrl(base, page.more) : null
    }
  }
  return { records, received }
}

// ── Docusign ─────────────────────────────────────────

/** 인증 호스트 — 운영 · 테스트 계정 둘만(06-tech-choices "바깥 주소 허용 목록") */
const DOCUSIGN_HOSTS = ['account.docusign.com', 'account-d.docusign.com'] as const

export function docusignAuthHost(env: SyncEnv = process.env): string {
  const v = env.DOCUSIGN_AUTH_HOST?.trim().toLowerCase() || DOCUSIGN_HOSTS[0]
  if (!(DOCUSIGN_HOSTS as readonly string[]).includes(v)) throw new SyncConfigError()
  return v
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url')

/** JWT 자격 요청에 쓰는 서명한 assertion(RS256, 1시간). 개인 키는 PEM — `.env` 의 `\n` 은 줄바꿈으로 */
export function docusignAssertion(p: { integrationKey: string; userId: string; authHost: string; privateKey: string }, now: Date): string {
  const iat = Math.floor(now.getTime() / 1000)
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const body = b64url(JSON.stringify({ iss: p.integrationKey, sub: p.userId, aud: p.authHost, iat, exp: iat + 3600, scope: 'signature impersonation' }))
  let sig: Buffer
  try {
    sig = createSign('RSA-SHA256').update([head, body].join('.')).sign(p.privateKey.replace(/\\n/g, '\n'))
  } catch {
    // 키를 읽지 못함 — 키 글자를 오류에 싣지 않는다
    throw new SyncConfigError()
  }
  return [head, body, b64url(sig)].join('.')
}

/** userinfo 에서 그 계정의 `base_uri` — `https://` 이고 `.docusign.net` 으로 끝날 때만(토큰을 그 밖으로 보내지 않는다) */
export function docusignBaseUri(body: unknown, accountId: string): string {
  const accounts = (body as { accounts?: unknown } | null)?.accounts
  if (!Array.isArray(accounts)) throw new SyncParseError()
  const a = (accounts as { account_id?: unknown; base_uri?: unknown }[]).find((x) => x?.account_id === accountId)
  if (!a) throw new SyncConfigError()
  if (typeof a.base_uri !== 'string') throw new SyncParseError()
  let u: URL
  try {
    u = new URL(a.base_uri)
  } catch {
    throw new SyncParseError()
  }
  if (u.protocol !== 'https:' || !u.hostname.endsWith('.docusign.net')) throw new SyncParseError()
  return u.origin
}

/**
 * 봉투 목록 한 쪽(listStatusChanges, `include=recipients`). 제목에 `subject` 글자가 든 완료 봉투의 서명자마다 한 줄 —
 * 이메일 · 서명 시각(없으면 봉투 완료 시각)의 한국 날짜 · 식별자 `봉투 id:서명자 id`. 서명하지 않은 서명자는 뺀다.
 */
export function parseDocusignPage(body: unknown, subject: string): { records: SyncRecord[]; received: number; total: number; end: number } {
  const b = body as { envelopes?: unknown; totalSetSize?: unknown; endPosition?: unknown } | null
  if (!b || typeof b !== 'object') throw new SyncParseError()
  const envelopes = b.envelopes === undefined ? [] : b.envelopes
  if (!Array.isArray(envelopes)) throw new SyncParseError()
  const records: SyncRecord[] = []
  let received = 0
  const want = subject.toLowerCase()
  for (const e of envelopes as unknown[]) {
    const env = e as { envelopeId?: unknown; status?: unknown; emailSubject?: unknown; completedDateTime?: unknown; recipients?: { signers?: unknown } } | null
    if (typeof env?.envelopeId !== 'string' || env.status !== 'completed') continue
    if (typeof env.emailSubject !== 'string' || !env.emailSubject.toLowerCase().includes(want)) continue
    const signers = Array.isArray(env.recipients?.signers) ? (env.recipients.signers as unknown[]) : []
    for (const s of signers) {
      const sg = s as { email?: unknown; status?: unknown; recipientId?: unknown; signedDateTime?: unknown } | null
      if (sg?.status !== 'completed') continue
      received++
      const email = emailOf(sg.email)
      const day = kstDayOfIso(sg.signedDateTime) ?? kstDayOfIso(env.completedDateTime)
      if (!email || !day || (typeof sg.recipientId !== 'string' && typeof sg.recipientId !== 'number')) continue
      records.push({ email, day, externalId: `${env.envelopeId}:${String(sg.recipientId)}`.slice(0, 80), envelopeId: env.envelopeId })
    }
  }
  const total = typeof b.totalSetSize === 'string' || typeof b.totalSetSize === 'number' ? Number(b.totalSetSize) : 0
  const end = typeof b.endPosition === 'string' || typeof b.endPosition === 'number' ? Number(b.endPosition) : -1
  return { records, received, total: Number.isFinite(total) ? total : 0, end: Number.isFinite(end) ? end : -1 }
}

/** 날짜 `M/D/YYYY`(listStatusChanges `from_date` 꼴) — 한국 시각과 무관하게 UTC 날짜 */
const usDay = (d: Date) => `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}`

export type DocusignSession = { base: string; accountId: string; token: string }

export async function docusignSession(f: SyncFetch, now: Date, env: SyncEnv = process.env): Promise<DocusignSession> {
  const authHost = docusignAuthHost(env)
  const accountId = need(env, 'DOCUSIGN_ACCOUNT_ID')
  const assertion = docusignAssertion({
    integrationKey: need(env, 'DOCUSIGN_INTEGRATION_KEY'), userId: need(env, 'DOCUSIGN_USER_ID'),
    authHost, privateKey: need(env, 'DOCUSIGN_PRIVATE_KEY'),
  }, now)
  const form = new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion })
  const tok = await f({
    url: `https://${authHost}/oauth/token`, method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form.toString(),
  }).catch(asAuth)
  const token = (tok as { access_token?: unknown } | null)?.access_token
  if (typeof token !== 'string' || !token) throw new SyncAuthError()
  const info = await f({ url: `https://${authHost}/oauth/userinfo`, method: 'GET', headers: { authorization: `Bearer ${token}` } }).catch(asAuth)
  return { base: docusignBaseUri(info, accountId), accountId, token }
}

export async function fetchDocusign(f: SyncFetch, s: DocusignSession, now: Date, env: SyncEnv = process.env): Promise<{ records: SyncRecord[]; received: number }> {
  const subject = need(env, 'DOCUSIGN_PLEDGE_SUBJECT')
  const from = usDay(new Date(now.getTime() - SYNC_WINDOW_DAYS * 86_400_000))
  const records: SyncRecord[] = []
  let received = 0
  const size = 100
  for (let page = 0; page < MAX_PAGES; page++) {
    const q = new URLSearchParams({ from_date: from, status: 'completed', include: 'recipients', count: String(size), start_position: String(page * size) })
    const r = parseDocusignPage(await f({
      url: `${s.base}/restapi/v2.1/accounts/${encodeURIComponent(s.accountId)}/envelopes?${q}`, method: 'GET',
      headers: { authorization: `Bearer ${s.token}`, accept: 'application/json' },
    }).catch(asAuth), subject)
    records.push(...r.records)
    received += r.received
    if (r.end < 0 || r.end + 1 >= r.total) break
  }
  return { records, received }
}

/** 서명본(모든 문서를 합친 PDF) — 받지 못하면 null(날짜만 남긴다) */
export async function fetchDocusignFile(f: SyncFetch, s: DocusignSession, envelopeId: string): Promise<Uint8Array | null> {
  const b = await f({
    url: `${s.base}/restapi/v2.1/accounts/${encodeURIComponent(s.accountId)}/envelopes/${encodeURIComponent(envelopeId)}/documents/combined`,
    method: 'GET', headers: { authorization: `Bearer ${s.token}`, accept: 'application/pdf' }, bytes: true,
  }).catch(() => null)
  return b instanceof Uint8Array ? b : null
}

/** 토큰 · 첫 조회의 400 · 401 · 403 은 자격 문제다 */
function asAuth(e: unknown): never {
  if (e instanceof SyncHttpError && (e.status === 400 || e.status === 401 || e.status === 403)) throw new SyncAuthError()
  throw e
}

// ── 맞춤 ─────────────────────────────────────────

/**
 * 받은 기록을 원장 사람에 맞춘다(이메일 대소문자 무시). 퇴사자는 맞춘 수에만 세고 넣지 않는다.
 * 원장에 없는 이메일은 서로 다른 이메일마다 기록 수를 센다(`training_sync_unknown.count`).
 */
export function matchRecords(
  records: readonly SyncRecord[], people: readonly { id: string; email: string; status: string }[],
): { matched: number; toAdd: (SyncRecord & { personId: string })[]; unknown: Map<string, number> } {
  const byEmail = new Map(people.map((p) => [p.email.trim().toLowerCase(), p]))
  const toAdd: (SyncRecord & { personId: string })[] = []
  const unknown = new Map<string, number>()
  let matched = 0
  for (const r of records) {
    const p = byEmail.get(r.email)
    if (!p) { unknown.set(r.email, (unknown.get(r.email) ?? 0) + 1); continue }
    matched++
    if (p.status === 'LEFT') continue
    toAdd.push({ ...r, personId: p.id })
  }
  return { matched, toAdd, unknown }
}
