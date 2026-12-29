// 알림함 · 받는 계정 · 메신저 글(03-flows 17, 2026-11-19 03-decisions E-1~E-7). DB 를 쓰는 테스트다.
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { log } from '@/core/infra/log'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { ASSET_MANAGER, asCtx, asSuper, asUser } from '@/tests/ctx'
import { dropGroups, giveGroup } from '@/tests/db/perm'
import { Forbidden, Invalid } from '@/core/domain/errors'
import { flushNotifications, inboxUrl, notify, postMessenger, purgeNotifications } from '@/core/app/notify'
import { BELL_TAKE, bellOf, countInbox, listInbox, listReceiverRows, markInboxRead, setReceivers } from '@/core/app/notify/inbox'

// 이 파일이 만드는 계정. user 는 cleanDb 가 지우지 않으므로(시드 계정을 남긴다) 끝에서 직접 지운다.
const tag = `inbox-${Date.now().toString(36)}`
const id = (n: string) => `${tag}-${n}`
const SU = id('su')
const AD = id('ad')
const AD2 = id('ad2')
const US = id('us')
// 자산 담당자 둘은 2026-11-23 까지의 ADMIN 이다 — 이제 역할은 USER 이고 기본 그룹 "자산 담당자" 에 든다(03-flows 22).
const su: Ctx = asSuper(SU)
const ad: Ctx = asCtx(AD, ASSET_MANAGER)
const ad2: Ctx = asCtx(AD2, ASSET_MANAGER)
const us: Ctx = asUser(US)

async function makeUsers() {
  const rows: [string, string, string][] = [
    [SU, '운영 테스트', 'SUPERADMIN'],
    [AD, '담당 테스트 하나', 'USER'],
    [AD2, '담당 테스트 둘', 'USER'],
    [US, '임직원 테스트', 'USER'],
  ]
  for (const [userId, name, role] of rows) {
    await prisma.user.upsert({
      where: { id: userId },
      create: { id: userId, name, email: `${userId}@example.com`, role },
      update: { role },
    })
  }
  // 그룹 표는 cleanDb 가 비운다 — 매번 다시 넣는다
  await giveGroup([AD, AD2], ASSET_MANAGER)
}

/** 지금 DB 의 시스템 운영자 전원. 다른 테스트가 남긴 계정도 있을 수 있어 그때그때 센다. */
const operators = async () =>
  (await prisma.user.findMany({ where: { role: 'SUPERADMIN' }, select: { id: true } })).map((u) => u.id).sort()
const inboxOf = async (notificationId: string) =>
  (await prisma.notificationInbox.findMany({ where: { notificationId }, select: { userId: true } })).map((r) => r.userId).sort()

beforeAll(makeUsers)
beforeEach(async () => {
  await clean()
  await makeUsers() // 역할을 바꾼 테스트가 있어 매번 되돌린다
})
afterAll(async () => {
  await clean()
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
  await prisma.$disconnect()
})

const lost = { kind: 'LOST_REPORTED', title: '분실 신고 — A-0007 노바북 프로', body: '사유: 택시. 203.0.113.7 에서 신고', href: '/incidents' } as const
const expiry = { kind: 'EXPIRY_DAILY', title: '만료 알림 3건', body: '홍길동 — 노트북 보증 만료', href: '/' } as const

describe('누가 받나(03-flows 17)', () => {
  it('받는 계정이 없는 종류는 시스템 운영자 전원이 받는다(E-4)', async () => {
    const n = await notify(lost)
    expect(await inboxOf(n!)).toEqual(await operators())
    expect(await inboxOf(n!)).toContain(SU)
  })

  it('정해진 계정이 받는다 — 시스템 운영자도 정해지지 않았으면 받지 않는다', async () => {
    await setReceivers(su, { kind: 'LOST_REPORTED', userIds: [AD] })
    const n = await notify(lost)
    expect(await inboxOf(n!)).toEqual([AD])
  })

  it('알림과 알림함 줄은 함께 생긴다 — 같은 열쇠의 두 번째 알림은 알림함 줄도 만들지 않는다', async () => {
    await setReceivers(su, { kind: 'EXPIRY_DAILY', userIds: [AD, AD2] })
    const a = await notify({ ...expiry, dedupeKey: 'EXPIRY_DAILY:2026-11-19' })
    const b = await notify({ ...expiry, dedupeKey: 'EXPIRY_DAILY:2026-11-19' })
    expect(b).toBeNull()
    expect(await prisma.notificationInbox.count()).toBe(2)
    expect(await inboxOf(a!)).toEqual([AD, AD2].sort())
  })

  it('정한 뒤 권한이 줄어 받을 수 없게 된 계정은 건너뛰고, 아무도 남지 않으면 최고 관리자가 받는다', async () => {
    await setReceivers(su, { kind: 'LOST_REPORTED', userIds: [AD] })
    await dropGroups(AD)
    const n = await notify(lost)
    expect(await inboxOf(n!)).toEqual(await operators())
  })

  it('받는 계정을 바꿔도 이미 들어간 알림은 그대로다 — 새 계정은 다음 알림부터(E-5)', async () => {
    await setReceivers(su, { kind: 'LOST_REPORTED', userIds: [AD] })
    const first = await notify(lost)
    await setReceivers(su, { kind: 'LOST_REPORTED', userIds: [AD2] })
    const second = await notify(lost)
    expect(await inboxOf(first!)).toEqual([AD])
    expect(await inboxOf(second!)).toEqual([AD2])
  })
})

describe('받는 계정 정하기 — 시스템 운영자만, 볼 권한이 있는 역할만(E-3 · E-6)', () => {
  it('자산 담당자는 조회만(고를 거리 없이) 보고 정하지 못한다 · 일반 임직원은 보지도 못한다(단계 U-6 — notify 조회)', async () => {
    await expect(setReceivers(ad, { kind: 'LOST_REPORTED', userIds: [AD] })).rejects.toThrow(Forbidden)
    expect((await listReceiverRows(ad)).every((r) => r.candidates.length === 0)).toBe(true)
    await expect(listReceiverRows(us)).rejects.toThrow(Forbidden)
  })

  it('볼 권한이 없는 역할의 계정은 받는 계정이 될 수 없다', async () => {
    // IP 자동 차단은 로그인 이력을 볼 수 있는 시스템 운영자만
    await expect(setReceivers(su, { kind: 'IP_BLOCKED', userIds: [AD] })).rejects.toThrow(Invalid)
    // 일반 임직원은 어떤 알림도 받지 않는다
    await expect(setReceivers(su, { kind: 'LOST_REPORTED', userIds: [US] })).rejects.toThrow(Invalid)
    expect(await prisma.notificationReceiver.count()).toBe(0)
  })

  it('없는 계정 · 모르는 종류는 막는다', async () => {
    await expect(setReceivers(su, { kind: 'LOST_REPORTED', userIds: [id('none')] })).rejects.toThrow(Invalid)
    await expect(setReceivers(su, { kind: 'TEST', userIds: [] })).rejects.toThrow(Invalid)
  })

  it('바꾸면 바꾸기 전과 뒤가 변경 이력에 한 줄 남는다', async () => {
    await setReceivers(su, { kind: 'LOST_REPORTED', userIds: [AD] })
    await setReceivers(su, { kind: 'LOST_REPORTED', userIds: [AD2, AD] })
    const logs = await prisma.changeLog.findMany({
      where: { type: 'NOTIFICATION_RECEIVER_CHANGE' },
      orderBy: { at: 'asc' },
    })
    expect(logs).toHaveLength(2)
    expect([logs[1]!.entity, logs[1]!.entityId, logs[1]!.label, logs[1]!.actorId])
      .toEqual(['notification_receiver', 'LOST_REPORTED', '보안 사고 신고', SU])
    expect(logs[1]!.before).toEqual({ userIds: [AD] })
    expect(logs[1]!.after).toEqual({ userIds: [AD, AD2].sort() })
  })

  it('표는 고를 수 있는 12종이고, 고를 거리는 받을 수 있는 권한의 계정뿐이다', async () => {
    await setReceivers(su, { kind: 'LOST_REPORTED', userIds: [AD] })
    const all = await listReceiverRows(su)
    // 표는 17종 — 고를 수 있는 12종 뒤에 수신 계정이 고정된 5종(13-391 · 리뷰 R-333). 아래는 고를 수 있는 12종만 본다
    expect(all).toHaveLength(17)
    const rows = all.filter((r) => !r.fixed)
    // 16종 가운데 관리 책임자 처리 내역(최고 관리자 전원) · 관리 책임 이관 요청(지정된 사람)은 고르지 않는다(단계 U-5).
    // 의견 셋 가운데 새 의견만 고른다 — 보안 의견은 최고 관리자 전원, 의견 처리는 적은 사람(03-decisions 13-112 · 13-113, 리뷰 R-46)
    expect(rows).toHaveLength(12)
    expect(rows.map((r) => r.kind)).not.toEqual(expect.arrayContaining(['MANAGER_ACTION']))
    expect(rows.map((r) => r.kind).filter((k) => k.startsWith('FEEDBACK_'))).toEqual(['FEEDBACK_NEW'])
    expect(rows.find((r) => r.kind === 'FEEDBACK_NEW')!.need).toBe('최고 관리자')
    await expect(setReceivers(su, { kind: 'FEEDBACK_STATUS', userIds: [SU] })).rejects.toThrow('받는 사람이 정해져')
    expect(rows.find((r) => r.kind === 'ACCOUNT_REQUEST')!.need).toBe('관리 책임자 → 없으면 소프트웨어 · 계정 수정')
    await expect(setReceivers(su, { kind: 'MANAGER_TRANSFER', userIds: [SU] })).rejects.toThrow('받는 사람이 정해져')
    const lostRow = rows.find((r) => r.kind === 'LOST_REPORTED')!
    const ipRow = rows.find((r) => r.kind === 'IP_BLOCKED')!
    expect(lostRow.receiverIds).toEqual([AD])
    expect(lostRow.slack).toBe(true)
    expect(lostRow.need).toBe('보안 사고 판정 수정')
    expect(lostRow.candidates.map((c) => c.userId)).toEqual(expect.arrayContaining([AD, AD2, SU]))
    expect(lostRow.candidates.map((c) => c.userId)).not.toContain(US)
    expect(ipRow.need).toBe('접속 보안 수정')
    expect(ipRow.candidates.map((c) => c.userId)).not.toContain(AD)
    // 계정은 "이름 (이메일)" 로 보인다 — 수행자 표시와 같다
    expect(lostRow.candidates.find((c) => c.userId === AD)!.label).toBe(`담당 테스트 하나 (${AD}@example.com)`)
  })
})

describe('알림함 — 자기에게 온 것만 보고 고친다(절대 규칙 7)', () => {
  it('목록은 나에게 온 줄뿐이고, 안 읽은 수를 함께 준다', async () => {
    await setReceivers(su, { kind: 'LOST_REPORTED', userIds: [AD] })
    await setReceivers(su, { kind: 'EXPIRY_DAILY', userIds: [AD2] })
    await notify(lost)
    await notify(expiry)
    const mine = await listInbox(ad)
    expect(mine.items.map((i) => i.kind)).toEqual(['LOST_REPORTED'])
    expect(mine.unread).toBe(1)
    expect(mine.items[0]).toMatchObject({ title: lost.title, body: lost.body, read: false, slack: true })
    expect(mine.items[0]!.receivedAt).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
    expect(Object.keys(mine.items[0]!).sort()).toEqual(
      ['body', 'fallback', 'href', 'id', 'kind', 'read', 'receivedAt', 'resolved', 'slack', 'title'],
    )
    expect(mine.items[0]!.fallback).toBe('NONE')
    // 누르면 갈 곳은 앱 안 경로 그대로, 일은 아직 끝나지 않았다(03-decisions 13-28 · 13-29)
    expect(mine.items[0]).toMatchObject({ href: '/incidents', resolved: false })
  })

  it('남의 줄 id 를 보내도 읽음이 되지 않는다', async () => {
    await setReceivers(su, { kind: 'LOST_REPORTED', userIds: [AD, AD2] })
    await notify(lost)
    const other = (await listInbox(ad2)).items[0]!
    expect((await markInboxRead(ad, { ids: [other.id] })).marked).toBe(0)
    expect((await listInbox(ad2)).unread).toBe(1)
  })

  it('고른 줄만, 또는 내 줄 전부를 읽음으로 — 이미 읽은 줄은 세지 않는다', async () => {
    await setReceivers(su, { kind: 'LOST_REPORTED', userIds: [AD, AD2] })
    await notify(lost)
    await notify(lost)
    const [first] = (await listInbox(ad)).items
    expect((await markInboxRead(ad, { ids: [first!.id] })).marked).toBe(1)
    expect((await markInboxRead(ad, { ids: [first!.id] })).marked).toBe(0)
    expect((await listInbox(ad, { unreadOnly: true })).items).toHaveLength(1)
    expect((await markInboxRead(ad, { all: true })).marked).toBe(1)
    expect((await listInbox(ad)).unread).toBe(0)
    // 다른 사람의 줄은 그대로다
    expect((await listInbox(ad2)).unread).toBe(2)
  })

  it('읽음은 변경 이력에 남기지 않는다 — 그 사람의 표시다', async () => {
    await notify(lost)
    await markInboxRead(su, { all: true })
    expect(await prisma.changeLog.count()).toBe(0)
  })

  it('일반 사용자도 알림함을 연다 — 늘 자기 줄만 읽으므로 남의 알림은 보이지 않는다(05-questions X-5)', async () => {
    await notify(lost)
    expect((await listInbox(su)).items.length).toBe(1)
    const mine = await listInbox(us)
    expect(mine.items).toEqual([])
    expect(mine.unread).toBe(0)
    // 읽음 표시도 자기 줄만 — 남의 줄은 건드리지 않는다
    expect(await markInboxRead(us, { all: true })).toEqual({ marked: 0 })
    expect((await listInbox(su)).unread).toBe(1)
  })

  it('종 버튼 — 자기 것만, 최신순으로 5건까지, 안 읽은 수는 전부를 센다(05-questions U1-6)', async () => {
    for (let i = 0; i < 7; i++) await notify({ ...expiry, title: `만료 알림 ${i}건` })
    const bell = await bellOf(su)
    expect(bell.items).toHaveLength(BELL_TAKE)
    expect(bell.unread).toBe(7)
    // 최신순 — 같은 밀리초에 든 줄은 순서가 갈리지 않으므로 시각이 줄어들지 않는지만 본다
    const at = bell.items.map((i) => i.receivedAt)
    expect([...at].sort().reverse()).toEqual(at)
    expect(bell.items.every((i) => i.kindLabel === '만료 알림' && !i.read)).toBe(true)
    // 팝업은 읽음 처리를 하지 않는다 — 다시 불러도 안 읽은 수가 그대로다
    expect((await bellOf(su)).unread).toBe(7)
    expect((await bellOf(us)).items).toEqual([])
  })

  it('종류로 거른다', async () => {
    await notify(lost)
    await notify(expiry)
    expect((await listInbox(su, { kind: 'EXPIRY_DAILY' })).items.map((i) => i.kind)).toEqual(['EXPIRY_DAILY'])
  })

  it('필터 버튼(전체 · 안 읽음) 건수는 목록과 같은 조건 — 자기 줄 · 고른 종류로 센다(03-decisions 13-5)', async () => {
    await notify(lost)
    await notify(expiry)
    await notify({ ...expiry, title: '만료 알림 2건' })
    const first = (await listInbox(su, { kind: 'EXPIRY_DAILY' })).items[0]!
    await markInboxRead(su, { ids: [first.id] })
    // 처리 완료 = 읽은 알리기 종류(만료 알림 1건). 분실 신고는 할 일이라 읽어도 끝나지 않는다(13-28)
    expect(await countInbox(su)).toEqual({ total: 3, unread: 2, done: 1 })
    expect(await countInbox(su, { kind: 'EXPIRY_DAILY' })).toEqual({ total: 2, unread: 1, done: 1 })
    expect((await listInbox(su, { kind: 'EXPIRY_DAILY', unreadOnly: true })).items).toHaveLength(1)
    expect((await listInbox(su, { doneOnly: true })).items.map((i) => i.id)).toEqual([first.id])
    // 남의 알림함은 세지 않는다
    expect(await countInbox(us)).toEqual({ total: 0, unread: 0, done: 0 })
  })

  it('알림을 1년 뒤 지우면 알림함 줄도 함께 지워진다', async () => {
    await notify(lost)
    await prisma.notificationLog.updateMany({ data: { createdAt: new Date('2024-01-01T00:00:00Z') } })
    expect((await purgeNotifications(new Date('2026-11-19T00:00:00Z'))).deleted).toBe(1)
    expect(await prisma.notificationInbox.count()).toBe(0)
  })
})

describe('Slack — 종류 · 건수 · 알림함 주소만(5-2)', () => {
  it('Slack 종류는 종류별로 한 통씩 묶어 보내고, 제목과 본문은 보내지 않는다', async () => {
    await notify(lost)
    await notify(lost)
    await notify(expiry)
    const sent: string[] = []
    const r = await flushNotifications(new Date(Date.now() + 1_000), async (text) => { sent.push(text) })
    expect(r.sent).toBe(3)
    expect(sent).toEqual([`[K-ITAM] 보안 사고 신고 2건 — 알림함에서 확인하십시오: ${inboxUrl()}`])
    // 자산 이름 · IP · 사람 이름이 하나도 가지 않는다
    for (const secret of ['노바북', 'A-0007', '203.0.113.7', '택시', '홍길동']) {
      expect(sent.join('\n'), secret).not.toContain(secret)
    }
    expect(await prisma.notificationLog.count({ where: { result: 'SENT' } })).toBe(3)
  })

  it('무엇을 Slack 으로 보낼지는 설정 값 한 곳에서 읽는다', async () => {
    // 설정 줄이 없으면 기본 5종으로 만든다 — 분실 신고는 SLACK, 만료 알림은 SYSTEM
    const a = await notify(lost)
    const b = await notify(expiry)
    expect((await prisma.notificationLog.findUniqueOrThrow({ where: { id: a! } })).channel).toBe('SLACK')
    expect((await prisma.notificationLog.findUniqueOrThrow({ where: { id: b! } })).channel).toBe('SYSTEM')
    // 값을 바꾸면 그대로 따른다 — 나중에 화면은 이 값만 고치면 된다
    await prisma.appSetting.update({ where: { id: 1 }, data: { notifyChannels: { slack: ['EXPIRY_DAILY'] } } })
    const c = await notify(lost)
    const d = await notify(expiry)
    expect((await prisma.notificationLog.findUniqueOrThrow({ where: { id: c! } })).channel).toBe('SYSTEM')
    expect((await prisma.notificationLog.findUniqueOrThrow({ where: { id: d! } })).channel).toBe('SLACK')
  })

  it('보내지 못해도 알림함에는 이미 들어가 있다', async () => {
    const n = await notify(lost)
    await flushNotifications(new Date(Date.now() + 1_000), async () => { throw new Error('막힘') })
    expect(await inboxOf(n!)).toEqual(await operators())
    expect((await prisma.notificationLog.findUniqueOrThrow({ where: { id: n! } })).result).toBe('PENDING')
  })
})

describe('웹훅으로 실제로 보낸다 — 본문은 {"text": …} 하나', () => {
  const got: { body: string; type: string | undefined }[] = []
  let status = 200
  const server = createServer((req: IncomingMessage, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      got.push({ body, type: req.headers['content-type'] })
      res.statusCode = status
      res.end('ok')
    })
  })
  let url = ''
  const before = process.env.SLACK_WEBHOOK_URL

  beforeAll(async () => {
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/services/secret-path`
  })
  afterAll(async () => {
    process.env.SLACK_WEBHOOK_URL = before
    await new Promise<void>((r) => server.close(() => r()))
  })

  it('JSON 의 text 하나로 보낸다', async () => {
    process.env.SLACK_WEBHOOK_URL = url
    await postMessenger('[K-ITAM] 분실 신고 1건')
    expect(got.at(-1)).toEqual({ body: JSON.stringify({ text: '[K-ITAM] 분실 신고 1건' }), type: 'application/json' })
  })

  it('실패 글에 웹훅 주소를 담지 않는다 — 주소는 비밀이다', async () => {
    process.env.SLACK_WEBHOOK_URL = url
    status = 500
    // 실패가 **반드시** 나야 한다 — 성공하면 아래 비교가 null 과 만나 빨개진다.
    const failure = (p: Promise<void>) => p.then(() => null, (e: Error) => e.message)
    const on500 = await failure(postMessenger('x'))
    expect(on500).toBe('Slack 웹훅이 500 로 답했다')
    expect(on500).not.toContain('secret-path')
    status = 200

    process.env.SLACK_WEBHOOK_URL = 'http://127.0.0.1:1/services/secret-path'
    const unreachable = await failure(postMessenger('x'))
    expect(unreachable).toBe('Slack 웹훅에 닿지 못했다')
    expect(unreachable).not.toContain('secret-path')
  })

  it('웹훅 주소가 없으면 보내지 못한 것으로 다룬다 — 다시 보낸다', async () => {
    delete process.env.SLACK_WEBHOOK_URL
    // 서버 설정도 화면에서 넣은 주소도 없다(리뷰 R-62 — 예전 문구 "SLACK_WEBHOOK_URL 이 없어")
    await expect(postMessenger('x')).rejects.toThrow('메신저 웹훅 주소가 없어')
  })

  it('Teams 는 적응형 카드 한 장으로 보낸다(서버 설정 MESSENGER=teams, 13-281)', async () => {
    process.env.MESSENGER = 'teams'
    process.env.MESSENGER_WEBHOOK_URL = url
    try {
      await postMessenger('[K-ITAM] 분실 신고 1건')
    } finally {
      delete process.env.MESSENGER
      delete process.env.MESSENGER_WEBHOOK_URL
    }
    const body = JSON.parse(got.at(-1)!.body) as { type: string; attachments: { content: { body: { text: string }[] } }[] }
    expect(body.type).toBe('message')
    expect(body.attachments[0]!.content.body[0]!.text).toBe('[K-ITAM] 분실 신고 1건')
  })

  it('발송이 실패해도 로그에 웹훅 주소가 없다(절대 규칙 9 · 리뷰 R-234)', async () => {
    process.env.MESSENGER = 'google-chat'
    process.env.MESSENGER_WEBHOOK_URL = 'http://127.0.0.1:1/v1/spaces/secret-space/messages?key=k&token=secret-token'
    const lines: string[] = []
    const spy = vi.spyOn(log, 'warn').mockImplementation(((...args: unknown[]) => { lines.push(JSON.stringify(args)) }) as never)
    try {
      await notify(lost)
      await flushNotifications(new Date())
    } finally {
      spy.mockRestore()
      delete process.env.MESSENGER
      delete process.env.MESSENGER_WEBHOOK_URL
    }
    expect(lines.length).toBeGreaterThan(0)
    expect(lines.join('\n')).toContain('알림 발송 실패')
    expect(lines.join('\n')).not.toMatch(/secret-space|secret-token|127\.0\.0\.1/)
  })
})

describe('알림함 종류 여러 개 고르기 (03-decisions 13-7, R-36)', () => {
  it('종류를 여럿 고르면 OR — 목록과 건수가 같은 조건을 쓴다', async () => {
    await setReceivers(su, { kind: 'LOST_REPORTED', userIds: [AD] })
    await setReceivers(su, { kind: 'EXPIRY_DAILY', userIds: [AD] })
    await notify(lost)
    await notify(expiry)
    expect((await listInbox(ad, { kinds: ['LOST_REPORTED', 'EXPIRY_DAILY'] })).items).toHaveLength(2)
    expect((await listInbox(ad, { kinds: ['EXPIRY_DAILY'] })).items.map((i) => i.kind)).toEqual(['EXPIRY_DAILY'])
    expect(await countInbox(ad, { kinds: ['LOST_REPORTED', 'EXPIRY_DAILY'] })).toEqual({ total: 2, unread: 2, done: 0 })
    expect(await countInbox(ad, { kinds: ['IP_BLOCKED'] })).toEqual({ total: 0, unread: 0, done: 0 })
    // 고르지 않으면 모두
    expect((await listInbox(ad, { kinds: [] })).items).toHaveLength(2)
  })
})
