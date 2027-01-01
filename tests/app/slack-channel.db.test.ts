// Slack 발송 채널(03-flows 17 "발송 채널", 03-decisions 13-389 · 리뷰 R-326). DB 를 쓰는 테스트다.
// Slack 으로 나가지 않는다 — 응답을 고정한다. 토큰 · 채널 이름은 지어낸 값이다.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { randomBytes } from 'node:crypto'
import { prisma } from '@/core/infra/db'
import { log } from '@/core/infra/log'
import { open } from '@/core/infra/secret-box'
import { Conflict, Invalid, NeedsConfirm, NotFound } from '@/core/domain/errors'
import { flushNotifications, notify, postMessenger } from '@/core/app/notify'
import { getMessengerStatus, saveMessenger, saveWebhookUrl, sendMessengerTest } from '@/core/app/notify/settings'
import { postSlackChannel, resealSlackToken, type SlackFetch } from '@/core/app/notify/slack'
import { deleteSlackChannel, listSlackChannels, saveSlackChannel } from '@/core/app/notify/slack-channel'
import { OLD_ADMIN, asCtx, asSuper, asUser } from '@/tests/ctx'
import { cleanDb } from '../db/clean'

const SU = 'slack-su'
const su = asSuper(SU)
/** `notify` 수정까지 모두 있는 관리자 — 최고 관리자가 아니다 */
const admin = asCtx('slack-admin', OLD_ADMIN)
const TOKEN = ['xoxb', 'EXAMPLE', 'notARealSlackToken', 'wxyz'].join('-')
const TOKEN2 = ['xoxb', 'EXAMPLE', 'anotherFakeSlackToken', 'mnop'].join('-')
const HOOK = 'https://hooks.slack.com/services/T0000EXAMPLE/B0000EXAMPLE/secretEXAMPLEwxyz'
const ALL = 'chat:write,channels:read,groups:read'

type Asked = { method: string; auth: string | null; params: URLSearchParams; init: RequestInit }
const CHANNELS = [
  { id: 'C0IT', name: 'it-알림', is_private: false },
  { id: 'C0SEC', name: 'security', is_private: true },
]

/** Slack Web API 흉내. `scopes` 가 null 이면 권한 머리를 주지 않는다 */
function slack(o: { scopes?: string | null; pages?: (typeof CHANNELS)[]; fail?: Record<string, object>; status?: number } = {}) {
  const asked: Asked[] = []
  const pages = o.pages ?? [CHANNELS]
  const f: SlackFetch = async (url, init) => {
    expect(url).toMatch(/^https:\/\/slack\.com\/api\/[a-zA-Z.]+$/)
    expect(init.redirect).toBe('error')
    const method = url.split('/api/')[1]!
    const params = new URLSearchParams(String(init.body))
    asked.push({ method, auth: new Headers(init.headers).get('authorization'), params, init })
    if (o.status) return new Response('gateway html', { status: o.status })
    const headers: Record<string, string> = o.scopes === null ? {} : { 'x-oauth-scopes': o.scopes ?? ALL }
    if (o.fail?.[method]) return Response.json({ ok: false, ...o.fail[method] }, { headers })
    if (method === 'users.conversations') {
      const at = Number(params.get('cursor') ?? 0)
      return Response.json({ ok: true, channels: pages[at], response_metadata: { next_cursor: at + 1 < pages.length ? String(at + 1) : '' } }, { headers })
    }
    return Response.json({ ok: true }, { headers })
  }
  return { f, asked }
}

const said: string[] = []
const history = () => prisma.changeLog.findMany({ where: { entityId: 'slackChannel' }, orderBy: { at: 'asc' } })
const webhookOf = async () => (await prisma.appSetting.findUnique({ where: { id: 1 }, select: { messengerWebhookUrl: true } }))?.messengerWebhookUrl ?? null
const ENV = ['DATA_ENCRYPTION_KEY', 'DATA_ENCRYPTION_KEY_PREVIOUS', 'MESSENGER', 'MESSENGER_WEBHOOK_URL', 'SLACK_WEBHOOK_URL', 'DEMO_MODE'] as const

beforeEach(async () => {
  await cleanDb()
  said.length = 0
  for (const level of ['info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(log, level).mockImplementation(((...a: unknown[]) => { said.push(JSON.stringify(a)) }) as never)
  }
  for (const k of ENV) delete process.env[k]
  process.env.DATA_ENCRYPTION_KEY = randomBytes(32).toString('base64')
  await prisma.user.upsert({ where: { id: SU }, create: { id: SU, name: '채널 테스트 최고', email: `${SU}@example.com`, role: 'SUPERADMIN' }, update: {} })
})
afterEach(async () => {
  // 어느 경우에도 토큰이 로그 · 변경 이력에 없다(절대 규칙 9)
  const rows = await prisma.changeLog.findMany()
  for (const secret of [TOKEN, TOKEN2, 'notARealSlackToken', 'anotherFakeSlackToken']) {
    expect(said.join('\n')).not.toContain(secret)
    expect(JSON.stringify(rows)).not.toContain(secret)
  }
  vi.restoreAllMocks()
  for (const k of ENV) delete process.env[k]
})
afterAll(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: SU } })
})

describe('채널 조회', () => {
  it('앱이 참여한 채널을 끝까지 넘겨 읽고 이름 순으로 — 토큰은 머리에만, 저장하지 않는다', async () => {
    const { f, asked } = slack({ pages: [[CHANNELS[1]!], [CHANNELS[0]!]] })
    expect(await listSlackChannels(su, { token: ` ${TOKEN} ` }, f)).toEqual({
      channels: [{ id: 'C0IT', name: 'it-알림', isPrivate: false }, { id: 'C0SEC', name: 'security', isPrivate: true }]
        .sort((a, b) => a.name.localeCompare(b.name, 'ko')),
    })
    expect(asked.map((a) => a.method)).toEqual(['auth.test', 'users.conversations', 'users.conversations'])
    expect(asked.every((a) => a.auth === `Bearer ${TOKEN}` && !String(a.init.body).includes(TOKEN))).toBe(true)
    expect(asked[1]!.params.get('types')).toBe('public_channel,private_channel')
    expect(asked[1]!.params.get('exclude_archived')).toBe('true')
    expect(await prisma.slackConnection.count()).toBe(0)
    expect(await prisma.changeLog.count()).toBe(0)
  })

  it('봇 권한 — 비공개 권한이 없으면 공개 채널만 묻고, 발송 · 조회 권한이 없으면 권한 이름을 알린다', async () => {
    const pub = slack({ scopes: 'chat:write, channels:read' })
    await listSlackChannels(su, { token: TOKEN }, pub.f)
    expect(pub.asked[1]!.params.get('types')).toBe('public_channel')
    const noWrite = slack({ scopes: 'channels:read' })
    await expect(listSlackChannels(su, { token: TOKEN }, noWrite.f)).rejects.toThrow('chat:write 권한을 추가하고')
    expect(noWrite.asked.map((a) => a.method)).toEqual(['auth.test'])
    await expect(listSlackChannels(su, { token: TOKEN }, slack({ scopes: 'chat:write' }).f)).rejects.toThrow('channels:read 권한을 추가하고')
    // 권한 머리가 없으면 둘 다 묻고 Slack 의 답을 따른다
    const unknown = slack({ scopes: null, fail: { 'users.conversations': { error: 'missing_scope', needed: 'groups:read' } } })
    await expect(listSlackChannels(su, { token: TOKEN }, unknown.f)).rejects.toThrow('groups:read 권한을 추가하고')
  })

  it('실패 문구 — 폐기된 토큰 · 연결 실패 · 모르는 코드. Slack 의 답 본문을 옮기지 않는다', async () => {
    const run = (o: Parameters<typeof slack>[0]) => listSlackChannels(su, { token: TOKEN }, slack(o).f)
    await expect(run({ fail: { 'auth.test': { error: 'token_revoked' } } })).rejects.toThrow('Slack 토큰을 사용할 수 없습니다')
    await expect(run({ status: 502 })).rejects.toThrow('서버에서 Slack 에 연결하지 못했습니다')
    await expect(run({ status: 429 })).rejects.toThrow('요청 한도를 초과했습니다')
    await expect(run({ fail: { 'auth.test': { error: 'some_new_error' } } })).rejects.toThrow('(오류 코드 some_new_error)')
    const odd = await run({ fail: { 'auth.test': { error: '<script>x</script>' } } }).catch((e: unknown) => e)
    expect(odd).toBeInstanceOf(Invalid)
    expect((odd as Error).message).not.toContain('script')
    await expect(listSlackChannels(su, { token: TOKEN }, async () => { throw new Error(`fetch failed ${TOKEN}`) })).rejects.toThrow('서버에서 Slack 에 연결하지 못했습니다')
  })

  it('최고 관리자가 아니면 404 · 토큰 형식 · 암호화 키 없음 · Slack 이 아닌 메신저는 거부 — Slack 을 부르지 않는다', async () => {
    const { f, asked } = slack()
    for (const ctx of [admin, asUser('slack-user')]) {
      await expect(listSlackChannels(ctx, { token: TOKEN }, f)).rejects.toBeInstanceOf(NotFound)
      await expect(saveSlackChannel(ctx, { token: TOKEN, channelId: 'C0IT' }, f)).rejects.toBeInstanceOf(NotFound)
      await expect(deleteSlackChannel(ctx)).rejects.toBeInstanceOf(NotFound)
    }
    const bad = await listSlackChannels(su, { token: 'xoxp-user-token-leak-me-please' }, f).catch((e: unknown) => e)
    expect((bad as Error).message).toBe('xoxb- 로 시작하는 Bot User OAuth Token 만 입력할 수 있습니다.')
    await expect(listSlackChannels(su, {}, f)).rejects.toThrow('Slack 토큰을 입력하십시오.')
    delete process.env.DATA_ENCRYPTION_KEY
    await expect(saveSlackChannel(su, { token: TOKEN, channelId: 'C0IT' }, f)).rejects.toThrow('암호화 키(DATA_ENCRYPTION_KEY)가 없어')
    expect((await getMessengerStatus(su)).canSeal).toBe(false)
    await saveMessenger(su, 'TEAMS', { confirmed: true })
    await expect(listSlackChannels(su, { token: TOKEN }, f)).rejects.toThrow('메신저가 Slack 일 때만')
    expect(asked).toEqual([])
    expect(await prisma.slackConnection.count()).toBe(0)
  })
})

describe('저장 · 변경 · 지우기', () => {
  it('토큰과 채널을 저장한다 — 암호문만, 이름은 Slack 의 답에서, 웹훅 주소는 같은 트랜잭션에서 삭제', async () => {
    await saveWebhookUrl(su, HOOK)
    await saveSlackChannel(su, { token: TOKEN, channelId: 'C0SEC' }, slack().f)
    const row = await prisma.slackConnection.findUniqueOrThrow({ where: { id: 1 } })
    expect(row).toMatchObject({ channelId: 'C0SEC', channelName: 'security', tokenTail: 'wxyz', savedBy: SU })
    expect(row.sealed).not.toContain('notARealSlackToken')
    expect(open(row.sealed)).toBe(TOKEN)
    expect(await webhookOf()).toBeNull()
    const dto = await getMessengerStatus(su)
    expect(dto).toEqual({
      messenger: 'SLACK', state: 'NO_HISTORY', lastSentAt: null, failDays: 0, warn: false, source: 'NONE', tail: null,
      channel: { name: 'security', tokenTail: 'wxyz' }, canSeal: true,
    })
    expect(await history()).toMatchObject([
      { type: 'SETTING_UPDATE', action: 'CREATE', label: 'Slack 발송 채널 #security · 웹훅 주소 삭제', before: null, after: { slackChannel: '#security' }, actorId: SU },
    ])
    // 채널을 쓰는 동안 웹훅 주소를 넣을 수 없다 — 발송 경로는 하나다
    await expect(saveWebhookUrl(su, HOOK)).rejects.toThrow('발송 채널을 사용하고 있어')
  })

  it('채널만 변경 — 저장된 토큰으로. 같은 채널이면 이력을 남기지 않고, 토큰을 새로 넣으면 함께 바뀐다', async () => {
    await saveSlackChannel(su, { token: TOKEN, channelId: 'C0IT' }, slack().f)
    const s = slack()
    await saveSlackChannel(su, { channelId: 'C0SEC' }, s.f)
    expect(s.asked.every((a) => a.auth === `Bearer ${TOKEN}`)).toBe(true)
    await saveSlackChannel(su, { channelId: 'C0SEC' }, slack().f)
    await saveSlackChannel(su, { token: TOKEN2, channelId: 'C0SEC' }, slack().f)
    expect((await history()).map((h) => h.label)).toEqual([
      'Slack 발송 채널 #it-알림', 'Slack 발송 채널 #it-알림 → #security', 'Slack 발송 채널 #security · Slack 토큰 변경',
    ])
    expect((await getMessengerStatus(su)).channel).toEqual({ name: 'security', tokenTail: 'mnop' })
  })

  it('참여하지 않은 채널 · 저장 중 바뀐 토큰은 저장하지 않는다', async () => {
    await expect(saveSlackChannel(su, { token: TOKEN, channelId: 'C0OTHER' }, slack().f)).rejects.toThrow('참여하고 있지 않습니다')
    expect(await prisma.slackConnection.count()).toBe(0)
    await saveSlackChannel(su, { token: TOKEN, channelId: 'C0IT' }, slack().f)
    // 목록을 읽는 사이 다른 최고 관리자가 토큰을 바꾼다
    const inner = slack()
    const racing: SlackFetch = async (url, init) => {
      if (url.endsWith('users.conversations')) await saveSlackChannel(su, { token: TOKEN2, channelId: 'C0IT' }, slack().f)
      return inner.f(url, init)
    }
    await expect(saveSlackChannel(su, { channelId: 'C0SEC' }, racing)).rejects.toBeInstanceOf(Conflict)
    expect((await getMessengerStatus(su)).channel).toEqual({ name: 'it-알림', tokenTail: 'mnop' })
  })

  it('지우기 — 토큰과 채널을 함께. 메신저를 바꿔도 함께 지운다', async () => {
    await saveSlackChannel(su, { token: TOKEN, channelId: 'C0IT' }, slack().f)
    await deleteSlackChannel(su, { confirmed: true })
    expect(await getMessengerStatus(su)).toMatchObject({ state: 'NOT_SET', channel: null })
    expect((await history()).at(-1)).toMatchObject({ action: 'DELETE', label: 'Slack 발송 채널 #it-알림 삭제', before: { slackChannel: '#it-알림' }, after: null })
    await expect(deleteSlackChannel(su)).rejects.toBeInstanceOf(NotFound)
    await saveSlackChannel(su, { token: TOKEN, channelId: 'C0IT' }, slack().f)
    await saveMessenger(su, 'TEAMS', { confirmed: true })
    expect(await prisma.slackConnection.count()).toBe(0)
    const log = await prisma.changeLog.findFirstOrThrow({ where: { entityId: 'messenger' } })
    expect(log.label).toBe('메신저 Slack → Microsoft Teams · Slack 발송 채널 삭제')
  })

  it('발송 채널 삭제 · 메신저 변경 · 웹훅 주소 삭제는 확인 표시가 없으면 409 와 영향 줄, 값은 그대로(confirm-0101, 13-431 · 리뷰 R-389)', async () => {
    await saveSlackChannel(su, { token: TOKEN, channelId: 'C0IT' }, slack().f)
    const lines = async (p: Promise<unknown>) => {
      const e = await p.catch((x: unknown) => x)
      expect(e).toBeInstanceOf(NeedsConfirm)
      return (e as NeedsConfirm).lines
    }
    expect(await lines(deleteSlackChannel(su))).toEqual(['Slack 토큰도 삭제됩니다.', '메신저로 알림을 발송하지 않습니다.'])
    // 서버 설정의 웹훅 주소가 있으면 그쪽으로 발송한다는 줄
    process.env.SLACK_WEBHOOK_URL = HOOK
    expect(await lines(deleteSlackChannel(su))).toEqual(['Slack 토큰도 삭제됩니다.', '서버 설정의 웹훅 주소로 발송합니다.'])
    delete process.env.SLACK_WEBHOOK_URL
    expect(await lines(saveMessenger(su, 'TEAMS'))).toEqual(['저장된 발송 채널이 삭제됩니다.'])
    expect(await prisma.slackConnection.count()).toBe(1)
    expect(await history()).toHaveLength(1)
    // 웹훅 주소만 저장된 경우
    await deleteSlackChannel(su, { confirmed: true })
    await saveWebhookUrl(su, HOOK)
    expect(await lines(saveWebhookUrl(su, ''))).toEqual(['메신저로 알림을 발송하지 않습니다.'])
    expect(await lines(saveMessenger(su, 'NONE'))).toEqual(['저장된 웹훅 주소가 삭제됩니다.'])
    expect(await webhookOf()).toBe(HOOK)
    // 저장된 것이 없으면 확인 없이 변경한다
    await saveWebhookUrl(su, '', { confirmed: true })
    expect(await saveMessenger(su, 'TEAMS')).toMatchObject({ messenger: 'TEAMS' })
  })

  it('암호화 키를 바꾼 뒤 다시 잠근다 — 앞 키로 열고 지금 키로', async () => {
    expect(await resealSlackToken()).toEqual({ resealed: 0 })
    await saveSlackChannel(su, { token: TOKEN, channelId: 'C0IT' }, slack().f)
    process.env.DATA_ENCRYPTION_KEY_PREVIOUS = process.env.DATA_ENCRYPTION_KEY
    process.env.DATA_ENCRYPTION_KEY = randomBytes(32).toString('base64')
    expect(await resealSlackToken()).toEqual({ resealed: 1 })
    delete process.env.DATA_ENCRYPTION_KEY_PREVIOUS
    expect(open((await prisma.slackConnection.findUniqueOrThrow({ where: { id: 1 } })).sealed)).toBe(TOKEN)
  })
})

describe('발송', () => {
  /** 전역 fetch 를 바꿔 실제 발송 길(postMessenger)을 지나게 한다 */
  const route = (f: SlackFetch, others: string[] = []) => vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    if (!String(input).startsWith('https://slack.com/')) { others.push(String(input)); return new Response('ok') }
    return f(String(input), init!)
  })

  it('앱 알림 · 테스트 발송이 저장한 채널로 간다 — 서버 설정 웹훅이 있어도. 글은 종류 · 건수 · 알림함 주소뿐', async () => {
    process.env.MESSENGER_WEBHOOK_URL = HOOK
    await saveSlackChannel(su, { token: TOKEN, channelId: 'C0IT' }, slack().f)
    expect(await getMessengerStatus(su)).toMatchObject({ source: 'ENV', channel: { name: 'it-알림' }, state: 'NO_HISTORY' })
    const s = slack()
    const others: string[] = []
    route(s.f, others)
    await notify({ kind: 'LOST_REPORTED', title: '제목 비밀', body: '본문 비밀', href: null })
    expect(await flushNotifications()).toEqual({ sent: 1, failed: 0 })
    await sendMessengerTest(su)
    expect(others).toEqual([])
    expect(s.asked.map((a) => [a.method, a.params.get('channel')])).toEqual([['chat.postMessage', 'C0IT'], ['chat.postMessage', 'C0IT']])
    expect(s.asked[0]!.params.get('text')).toMatch(/^\[K-ITAM\] .+ 1건 — 알림함에서 확인하십시오: /)
    expect(s.asked[0]!.params.get('unfurl_links')).toBe('false')
    expect(s.asked.map((a) => String(a.init.body)).join()).not.toContain(encodeURIComponent('비밀'))
    // 채널을 지우면 서버 설정 웹훅으로 돌아간다
    await deleteSlackChannel(su, { confirmed: true })
    await postMessenger('x')
    expect(others).toEqual([HOOK])
  })

  it('채널로 보내지 못하면 실패로 두고 다시 보낸다 — 웹훅으로 대신 보내지 않는다', async () => {
    process.env.MESSENGER_WEBHOOK_URL = HOOK
    await saveSlackChannel(su, { token: TOKEN, channelId: 'C0IT' }, slack().f)
    const others: string[] = []
    route(slack({ fail: { 'chat.postMessage': { error: 'not_in_channel' } } }).f, others)
    await notify({ kind: 'LOST_REPORTED', title: 't', body: 'b', href: null })
    expect(await flushNotifications()).toEqual({ sent: 0, failed: 0 })
    expect(await prisma.notificationLog.findFirstOrThrow()).toMatchObject({ result: 'PENDING', retryCount: 1 })
    await expect(sendMessengerTest(su)).rejects.toThrow('#it-알림 채널에 Slack 앱이 참여하고 있지 않습니다')
    // 암호화 키가 바뀌어 토큰을 열 수 없을 때도 같다
    process.env.DATA_ENCRYPTION_KEY = randomBytes(32).toString('base64')
    await expect(postSlackChannel('x')).rejects.toMatchObject({ code: 'TOKEN_UNREADABLE' })
    await expect(sendMessengerTest(su)).rejects.toThrow('토큰을 다시 입력하십시오')
    expect(others).toEqual([])
  })
})
