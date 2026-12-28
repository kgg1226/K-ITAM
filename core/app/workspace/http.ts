// 업무 도구 공급자(Google Workspace · Microsoft 365)를 부르는 공용 바탕(03-flows 41 · 14-3, 03-decisions 13-349 · 13-357 ④ · 리뷰 R-293 · R-300).
//
// 업무 도구 시트 자동 반영(account, 층 1)과 임직원 자동 반영(directory, 층 0)이 같은 연결 정보 · 토큰 · 요청 창구를 쓴다.
// 층 0 이 층 1 을 읽을 수 없어 이 파일을 core 에 둔다.
//
// - 방향은 공급자 → 원장 하나뿐이다. **조회만** 부른다 — 공급자 API 는 `apiGet`(GET 고정) 하나로만, POST 는 두 토큰 끝점
//   (`GOOGLE_TOKEN_URL` · `msTokenUrl`)에만 쓴다(구조 테스트 `tests/arch/seat-sync-readonly.test.ts`).
// - 앱 밖으로 나가는 `fetch` 는 `realSeatFetch` 하나다. 리디렉션을 따르지 않는다.
// - 연결 정보 · 응답 본문 · 주소 · 이메일을 오류 메시지 · 로그에 담지 않는다(절대 규칙 9) — 실패는 이유 코드로만.

import { createSign } from 'node:crypto'

export type SeatProvider = 'GOOGLE' | 'MICROSOFT'
export type SeatFailReason = 'CONFIG' | 'AUTH' | 'HTTP' | 'NETWORK' | 'PARSE'

export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
/** Google Licensing 범위(업무 도구 시트 — 03-flows 41) */
export const GOOGLE_SCOPE = 'https://www.googleapis.com/auth/apps.licensing'
/** Google Directory 사용자 읽기 범위(임직원 자동 반영 — 03-flows 14-3, 읽기 전용) */
export const GOOGLE_DIRECTORY_SCOPE = 'https://www.googleapis.com/auth/admin.directory.user.readonly'
export const GRAPH = 'https://graph.microsoft.com/v1.0'
/** Google Licensing 제품별 배정 목록(`licenseAssignments.listForProduct`, GET 만) — 두 기능이 함께 읽는다 */
export const GOOGLE_LICENSING = 'https://licensing.googleapis.com/apps/licensing/v1/product'
/** Workspace 사용자 라이선스 제품(개발자 안내 "Products and SKUs") */
export const GOOGLE_PRODUCT = 'Google-Apps'
/** Google Directory 사용자 목록(`users.list`, GET 만 — 임직원 자동 반영) */
export const GOOGLE_DIRECTORY_USERS = 'https://admin.googleapis.com/admin/directory/v1/users'
export const msTokenUrl = (tenant: string): string => `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`

/** 연결 정보 — 암호화해 저장하는 평문의 꼴 */
export type GoogleConn = { provider: 'GOOGLE'; clientEmail: string; privateKey: string; privateKeyId: string; adminEmail: string; customerId: string }
/** Microsoft 앱 자격 세 값 — Intune 다른 앱 등록(13-383 ③ · 리뷰 R-316)도 같은 꼴 */
export type MsAppCreds = { tenantId: string; clientId: string; clientSecret: string }
/**
 * Microsoft 연결 하나(13-383 ③) — 시트 · 임직원 · 등록되지 않은 앱 · Intune(PC 관리)이 함께 쓴다. `intune` 은 Intune 을 다른 앱 등록으로
 * 쓰는 설치처만(⋯ [Intune 다른 앱 등록]) — 없으면 Intune 도 이 세 값을 쓴다. 같은 암호문 안에 둔다(02-data-model `seat_sync_connection`)
 */
export type MicrosoftConn = { provider: 'MICROSOFT'; intune?: MsAppCreds } & MsAppCreds
export type SeatConn = GoogleConn | MicrosoftConn

/**
 * 요청 한 번 — 테스트가 응답을 흉내 낼 때 바꾼다. 메서드는 GET · POST 둘뿐이다(POST 는 토큰 끝점만 — 구조 테스트).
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

// ── 토큰 ─────────────────────────────────────────────

const b64url = (v: string | Buffer): string => Buffer.from(v).toString('base64url')

/** 서비스 계정 JWT(RS256, 도메인 전체 위임 `sub` = 대리 관리자, 1시간) — Google "Using OAuth 2.0 for Server to Server Applications" */
export function googleAssertion(c: GoogleConn, now: Date, scope: string = GOOGLE_SCOPE): string {
  const iat = Math.floor(now.getTime() / 1000)
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: c.privateKeyId }))
  const claims = b64url(JSON.stringify({ iss: c.clientEmail, sub: c.adminEmail, scope, aud: GOOGLE_TOKEN_URL, iat, exp: iat + 3600 }))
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

export async function googleToken(f: SeatFetch, c: GoogleConn, now: Date, scope: string = GOOGLE_SCOPE): Promise<string> {
  const body = new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: googleAssertion(c, now, scope) }).toString()
  return tokenOf(await f({ url: GOOGLE_TOKEN_URL, method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body }))
}

export async function msToken(f: SeatFetch, c: MicrosoftConn): Promise<string> {
  const body = new URLSearchParams({
    grant_type: 'client_credentials', client_id: c.clientId, client_secret: c.clientSecret, scope: 'https://graph.microsoft.com/.default',
  }).toString()
  return tokenOf(await f({ url: msTokenUrl(c.tenantId), method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body }))
}

/** 조회 한 번 — 공급자 API 를 부르는 길은 이것 하나다(GET 만) */
export const apiGet = (f: SeatFetch, token: string, url: string): Promise<unknown> =>
  f({ url, method: 'GET', headers: { authorization: `Bearer ${token}`, accept: 'application/json' } })

/** 다음 쪽 주소 — Graph 와 같은 출처만 따른다(토큰을 다른 곳으로 보내지 않는다) */
export function msNextUrl(next: string): string {
  const u = new URL(next)
  if (u.origin !== new URL(GRAPH).origin) throw new SeatParseError()
  return u.toString()
}
