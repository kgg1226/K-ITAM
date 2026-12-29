// Slack Web API 와 저장한 발송 채널(03-flows 17 "발송 채널", 03-decisions 13-389 · 리뷰 R-326).
//
// - 부르는 곳은 고정 호스트 `https://slack.com/api/` 하나다. 리디렉션을 따르지 않고 10초 안에 끝낸다.
// - Slack 은 실패도 HTTP 200 으로 답한다 — `ok` 를 보고 실패로 다룬다.
// - **토큰은 비밀이다.** 요청 머리에만 싣고 로그 · 오류 글 · dto · 변경 이력에 싣지 않는다(절대 규칙 2 · 9). 오류에는 Slack 이 준
//   오류 코드의 글자만 남긴다 — 응답 본문은 옮기지 않는다.

import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import { open, seal } from '@/core/infra/secret-box'

const API = 'https://slack.com/api/'
const TIMEOUT_MS = 10_000
/** 목록 한 쪽의 수 — Slack 이 200 이하를 권한다. 쪽은 10번까지(2,000개) */
const PAGE = 200
const MAX_PAGES = 10

type Db = Prisma.TransactionClient | typeof prisma

/** 바깥 호출. 테스트는 이 자리에 가짜 응답을 끼운다 */
export type SlackFetch = (url: string, init: RequestInit) => Promise<Response>
const realFetch: SlackFetch = (url, init) => fetch(url, init)

/** 우리가 붙이는 코드 — Slack 오류 코드와 섞이지 않게 대문자로 */
export type SlackOwnCode = 'UNREACHABLE' | 'BAD_RESPONSE' | 'TOKEN_UNREADABLE' | 'NOT_CONNECTED'

/** Slack 호출 실패. `code` 는 Slack 오류 코드(글자만) 또는 `SlackOwnCode`, `needed` 는 부족한 봇 권한 이름 */
export class SlackApiError extends Error {
  constructor(readonly code: string, readonly needed: string | null = null) {
    super(`Slack 호출 실패 — ${code}`)
    this.name = 'SlackApiError'
  }
}

/** 오류 코드 · 권한 이름으로 볼 수 있는 글자만. 그 밖의 값은 옮기지 않는다 */
const wordOr = <T extends string | null>(v: unknown, or: T): string | T => (typeof v === 'string' && /^[a-z0-9_:.,]{1,80}$/.test(v) ? v : or)

async function call(f: SlackFetch, token: string, method: string, params: Record<string, string>): Promise<{ body: Record<string, unknown>; headers: Headers }> {
  let res: Response
  try {
    res = await f(`${API}${method}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/x-www-form-urlencoded; charset=utf-8' },
      body: new URLSearchParams(params).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: 'error',
    })
  } catch {
    throw new SlackApiError('UNREACHABLE')
  }
  if (res.status === 429) throw new SlackApiError('ratelimited')
  const body: unknown = res.ok ? await res.json().catch(() => null) : null
  if (typeof body !== 'object' || body === null) throw new SlackApiError('BAD_RESPONSE')
  const b = body as Record<string, unknown>
  if (b.ok !== true) throw new SlackApiError(wordOr(b.error, 'BAD_RESPONSE'), wordOr(b.needed, null))
  return { body: b, headers: res.headers }
}

export type SlackChannel = { id: string; name: string; isPrivate: boolean }

/**
 * 앱이 참여한 채널 목록. 먼저 `auth.test` 로 토큰이 쓰이는지 보고, 응답 머리 `x-oauth-scopes` 로 봇 권한을 확인한다 —
 * 발송 권한(`chat:write`)이 없으면 목록도 주지 않는다. 읽을 수 있는 종류만 묻는다(`groups:read` 가 없으면 공개 채널만).
 * 머리가 없으면 권한을 모르는 것이므로 둘 다 묻고 Slack 의 답을 따른다.
 */
export async function joinedChannels(token: string, f: SlackFetch = realFetch): Promise<SlackChannel[]> {
  const { headers } = await call(f, token, 'auth.test', {})
  const granted = headers.get('x-oauth-scopes')
  const scopes = granted === null ? null : new Set(granted.split(',').map((s) => s.trim()))
  if (scopes && !scopes.has('chat:write')) throw new SlackApiError('missing_scope', 'chat:write')
  const types = [
    ...(!scopes || scopes.has('channels:read') ? ['public_channel'] : []),
    ...(!scopes || scopes.has('groups:read') ? ['private_channel'] : []),
  ]
  if (types.length === 0) throw new SlackApiError('missing_scope', 'channels:read')

  const found = new Map<string, SlackChannel>()
  let cursor = ''
  for (let page = 0; page < MAX_PAGES; page++) {
    const { body } = await call(f, token, 'users.conversations', {
      types: types.join(','), exclude_archived: 'true', limit: String(PAGE), ...(cursor ? { cursor } : {}),
    })
    for (const c of Array.isArray(body.channels) ? (body.channels as Record<string, unknown>[]) : []) {
      if (typeof c?.id === 'string' && typeof c.name === 'string') found.set(c.id, { id: c.id, name: c.name, isPrivate: c.is_private === true })
    }
    const next = (body.response_metadata as { next_cursor?: unknown } | undefined)?.next_cursor
    if (typeof next !== 'string' || next === '') break
    cursor = next
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name, 'ko'))
}

/** 화면 · 발송이 함께 읽는 저장된 채널. 토큰은 끝 네 자리만 */
export type SavedSlackChannel = { id: string; name: string; tokenTail: string }

export async function savedSlackChannel(db: Db = prisma): Promise<SavedSlackChannel | null> {
  const row = await db.slackConnection.findUnique({ where: { id: 1 }, select: { channelId: true, channelName: true, tokenTail: true } })
  return row ? { id: row.channelId, name: row.channelName, tokenTail: row.tokenTail } : null
}

/** 암호문 → 토큰. 열지 못하면(키가 바뀌었거나 없음) 실패로 다룬다 — 다른 경로로 대신 보내지 않는다 */
export function openSlackToken(sealed: string): string {
  try {
    return open(sealed)
  } catch {
    throw new SlackApiError('TOKEN_UNREADABLE')
  }
}

/** 저장한 채널로 글 한 줄을 보낸다. 링크 미리보기는 끈다 — 알림함 주소를 Slack 이 읽으러 오지 않게 */
export async function postSlackChannel(text: string, f: SlackFetch = realFetch): Promise<void> {
  const row = await prisma.slackConnection.findUnique({ where: { id: 1 }, select: { sealed: true, channelId: true } })
  if (!row) throw new SlackApiError('NOT_CONNECTED')
  await call(f, openSlackToken(row.sealed), 'chat.postMessage', {
    channel: row.channelId, text, unfurl_links: 'false', unfurl_media: 'false',
  })
}

/** 암호화 키를 바꾼 뒤 저장한 토큰을 새 키로 다시 잠근다(`npm run secret:reseal`). 건수만 돌려준다 */
export async function resealSlackToken(): Promise<{ resealed: number }> {
  const row = await prisma.slackConnection.findUnique({ where: { id: 1 }, select: { sealed: true } })
  if (!row) return { resealed: 0 }
  // 그 사이 화면에서 바꿨으면(이미 새 키) 덮지 않는다
  const r = await prisma.slackConnection.updateMany({ where: { id: 1, sealed: row.sealed }, data: { sealed: seal(open(row.sealed)) } })
  return { resealed: r.count }
}
