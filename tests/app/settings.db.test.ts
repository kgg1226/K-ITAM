// 설정 재편(단계 U-6) — 끈 알림과 대신 받음 · 받을 알림 · 회사 정보 · Slack 발송 · 연결 상태 · 테스트 발송 · 화면 안내.
// 03-flows 17, 05-questions U6-1 ~ U6-3. DB 를 쓰는 테스트다.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { ASSET_MANAGER, asCtx, asSuper, asUser } from '@/tests/ctx'
import { giveGroup } from '@/tests/db/perm'
import { Forbidden, Invalid } from '@/core/domain/errors'
import { notify, readSlackKinds } from '@/core/app/notify'
import { listInbox, listReceiverRows, setReceivers } from '@/core/app/notify/inbox'
import { getMessengerStatus, saveMessenger, saveNotifySettings, saveWebhookUrl, sendMessengerTest } from '@/core/app/notify/settings'
import { flushNotifications, postMessenger } from '@/core/app/notify'
import { getCompany, readCompanyName, updateCompany } from '@/core/app/settings/company'
import { IP_GUIDE, boxGuides, dismissGuide, dismissedGuidesOf, listMyNotifications, resetGuides, restoreGuide, setNotificationMute } from '@/core/app/settings/prefs'
import { issueAssetNo } from '@/core/app/asset/asset-no'

// user 는 cleanDb 가 지우지 않으므로(시드 계정을 남긴다) 끝에서 직접 지운다.
const tag = `set-${Date.now().toString(36)}`
const id = (n: string) => `${tag}-${n}`
const SU = id('su')
const A = id('a')
const B = id('b')
const US = id('us')
const su: Ctx = asSuper(SU)
// 분실 판정(loss 수정)이 있는 두 사람 — 자산 담당자 기본값에 loss 2 가 있다
const a: Ctx = asCtx(A, ASSET_MANAGER)
const b: Ctx = asCtx(B, ASSET_MANAGER)
const us: Ctx = asUser(US)
// notify 수정 · company 수정 권한만 따로 준 사람
const editor: Ctx = asCtx(id('ed'), { notify: 2, company: 2 })

async function makeUsers() {
  const rows: [string, string, string][] = [
    [SU, '설정 테스트 최고', 'SUPERADMIN'],
    [A, '설정 테스트 가', 'USER'],
    [B, '설정 테스트 나', 'USER'],
    [US, '설정 테스트 임직원', 'USER'],
  ]
  for (const [userId, name, role] of rows) {
    await prisma.user.upsert({
      where: { id: userId },
      create: { id: userId, name, email: `${userId}@example.com`, role },
      update: { role },
    })
  }
  await giveGroup([A, B], ASSET_MANAGER)
}

const superadmins = async () =>
  (await prisma.user.findMany({ where: { role: 'SUPERADMIN' }, select: { id: true } })).map((u) => u.id).sort()
const inboxOf = async (notificationId: string) =>
  (await prisma.notificationInbox.findMany({ where: { notificationId }, select: { userId: true } })).map((r) => r.userId).sort()
const fallbackOf = async (notificationId: string) =>
  (await prisma.notificationLog.findUniqueOrThrow({ where: { id: notificationId }, select: { fallback: true } })).fallback

beforeAll(makeUsers)
beforeEach(async () => {
  await clean()
  await makeUsers()
  delete process.env.SLACK_WEBHOOK_URL
  delete process.env.MESSENGER_WEBHOOK_URL
  delete process.env.MESSENGER
  delete process.env.DEMO_MODE
  delete process.env.VERCEL
})
afterAll(async () => {
  await clean()
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
  await prisma.$disconnect()
})

const lost = { kind: 'LOST_REPORTED', title: '분실 신고 — A-0007', body: '사유: 택시', href: '/incidents' } as const

describe('끈 알림과 대신 받음(03-flows 17, 05-questions U6-1 · 03-decisions 7-4)', () => {
  it('한 종류를 받는 두 사람이 모두 끄면 최고 관리자 알림함에 "대신 받음"(ALL_MUTED) 으로 들어온다 — 완료 조건', async () => {
    await setReceivers(su, { kind: 'LOST_REPORTED', userIds: [A, B] })
    await setNotificationMute(a, { kind: 'LOST_REPORTED', muted: true })
    await setNotificationMute(b, { kind: 'LOST_REPORTED', muted: true })
    const n = (await notify(lost))!
    expect(await inboxOf(n)).toEqual(await superadmins())
    expect(await inboxOf(n)).not.toContain(A)
    expect(await fallbackOf(n)).toBe('ALL_MUTED')
    const mine = await listInbox(su)
    expect(mine.items.find((i) => i.title === lost.title)?.fallback).toBe('ALL_MUTED')
  })

  it('한 사람만 끄면 남은 사람만 받고, 대신 받지 않는다', async () => {
    await setReceivers(su, { kind: 'LOST_REPORTED', userIds: [A, B] })
    await setNotificationMute(a, { kind: 'LOST_REPORTED', muted: true })
    const n = (await notify(lost))!
    expect(await inboxOf(n)).toEqual([B])
    expect(await fallbackOf(n)).toBe('NONE')
  })

  it('받는 계정을 정하지 않았으면 최고 관리자가 받고 NO_RECEIVER 가 남는다', async () => {
    const n = (await notify(lost))!
    expect(await inboxOf(n)).toEqual(await superadmins())
    expect(await fallbackOf(n)).toBe('NO_RECEIVER')
  })

  it('최고 관리자 전원에게 가는 종류는 대신 받는 것이 아니다(NONE)', async () => {
    const n = (await notify({ kind: 'MANAGER_ACTION', title: '관리 책임자 처리', body: '…', href: '/software' }))!
    expect(await fallbackOf(n)).toBe('NONE')
  })

  it('다시 켜면 다음 알림부터 받는다 — 이미 들어간 알림은 그대로다', async () => {
    await setReceivers(su, { kind: 'LOST_REPORTED', userIds: [A] })
    await setNotificationMute(a, { kind: 'LOST_REPORTED', muted: true })
    const first = (await notify(lost))!
    await setNotificationMute(a, { kind: 'LOST_REPORTED', muted: false })
    const second = (await notify({ ...lost, title: '분실 신고 — A-0008' }))!
    expect(await inboxOf(first)).not.toContain(A)
    expect(await inboxOf(second)).toEqual([A])
  })

  it('수신 계정으로 지정되지 않은 종류는 끄지 못한다 — 관리 책임자 · 최고 관리자로 받는 길은 끌 수 없다', async () => {
    await expect(setNotificationMute(a, { kind: 'LOST_REPORTED', muted: true })).rejects.toBeInstanceOf(Invalid)
    await expect(setNotificationMute(su, { kind: 'MANAGER_ACTION', muted: true })).rejects.toBeInstanceOf(Invalid)
    await expect(setNotificationMute(a, { kind: 'NOT_A_KIND', muted: true })).rejects.toBeInstanceOf(Invalid)
    expect(await prisma.notificationMute.count()).toBe(0)
  })
})

describe('받을 알림 목록(screens.md "일반 설정")', () => {
  it('수신 계정 지정 · 관리 책임자 · 최고 관리자 꼬리표, 끌 수 있는 것은 수신 계정 줄뿐', async () => {
    await setReceivers(su, { kind: 'LOST_REPORTED', userIds: [A, SU] })
    await setNotificationMute(a, { kind: 'LOST_REPORTED', muted: true })
    const mine = await listMyNotifications(a, ['Talkbase', 'Sketchline'])
    const lostRow = mine.find((r) => r.kind === 'LOST_REPORTED')!
    expect(lostRow).toMatchObject({ reasons: ['RECEIVER'], canMute: true, muted: true })
    expect(mine.find((r) => r.kind === 'ACCOUNT_REQUEST')).toMatchObject({ reasons: ['MANAGER'], managerOf: 'Talkbase 외 1건', canMute: false })
    // 지정되지 않은 종류는 보이지 않는다
    expect(mine.map((r) => r.kind)).toEqual(['LOST_REPORTED', 'ACCOUNT_REQUEST'])

    const top = await listMyNotifications(su)
    // 수신 계정이 정해진 종류는 최고 관리자 자신이 그 계정이라 끌 수 있다
    expect(top.find((r) => r.kind === 'LOST_REPORTED')).toMatchObject({ reasons: ['RECEIVER'], canMute: true })
    // 아무도 정하지 않은 종류와 최고 관리자 전원 종류는 "최고 관리자" 로 잠긴다
    expect(top.find((r) => r.kind === 'WIPE_REQUIRED')).toMatchObject({ reasons: ['SUPERADMIN'], canMute: false })
    expect(top.find((r) => r.kind === 'MANAGER_ACTION')).toMatchObject({ reasons: ['SUPERADMIN'], canMute: false })
    expect(top.some((r) => r.kind === 'MANAGER_TRANSFER')).toBe(false)
  })

  it('아무 권한도 지정도 없는 사람에게는 빈 목록이다', async () => {
    expect(await listMyNotifications(us)).toEqual([])
  })
})

describe('관리자 설정 › 알림 · 메신저(03-flows 17, U6-2 · U6-3)', () => {
  it('조회만 가능하면 표는 보이되 고를 거리(candidates)가 없다 · 받는 계정은 이름으로 보인다', async () => {
    await setReceivers(su, { kind: 'LOST_REPORTED', userIds: [A] })
    const rows = await listReceiverRows(a) // 자산 담당자는 notify 조회
    expect(rows.every((r) => r.candidates.length === 0)).toBe(true)
    expect(rows.find((r) => r.kind === 'LOST_REPORTED')?.receivers.map((r) => r.userId)).toEqual([A])
    await expect(listReceiverRows(us)).rejects.toBeInstanceOf(Forbidden)
    expect((await listReceiverRows(su)).find((r) => r.kind === 'LOST_REPORTED')!.candidates.length).toBeGreaterThan(0)
    // 할당 · 해제 요청만 관리 책임자가 먼저 받는다(U6-2) — 화면이 줄 아래에 적는다
    expect(rows.filter((r) => r.managerFirst).map((r) => r.kind)).toEqual(['ACCOUNT_REQUEST'])
  })

  it('Slack 발송을 켜고 끄면(관리자 설정 한 곳, 13-391) 설정 한 곳이 바뀌고 이력이 남으며, 다음 알림부터 그 채널로 간다', async () => {
    expect(await readSlackKinds()).not.toContain('EXPIRY_DAILY')
    await saveNotifySettings(editor, { receivers: [], slack: [{ kind: 'EXPIRY_DAILY', slack: true }] })
    expect(await readSlackKinds()).toContain('EXPIRY_DAILY')
    const n = (await notify({ kind: 'EXPIRY_DAILY', title: '만료 알림', body: '…', href: '/' }))!
    expect((await prisma.notificationLog.findUniqueOrThrow({ where: { id: n } })).channel).toBe('SLACK')
    const log = await prisma.changeLog.findMany({ where: { type: 'SETTING_UPDATE', entityId: 'notifyChannels' } })
    expect(log).toHaveLength(1)
    expect((log[0]!.after as { slack: string[] }).slack).toContain('EXPIRY_DAILY')
    // 같은 상태로 다시 보내면 아무것도 남지 않는다
    await saveNotifySettings(editor, { receivers: [], slack: [{ kind: 'EXPIRY_DAILY', slack: true }] })
    expect(await prisma.changeLog.count({ where: { type: 'SETTING_UPDATE' } })).toBe(1)
    await expect(saveNotifySettings(a, { receivers: [], slack: [{ kind: 'EXPIRY_DAILY', slack: false }] })).rejects.toBeInstanceOf(Forbidden)
  })

  it('알림 · 메신저 표는 17종 — 지정할 수 있는 12종 다음에 수신 계정이 고정된 5종, 메신저 발송은 이 표에서만(13-391 · 리뷰 R-333)', async () => {
    const rows = await listReceiverRows(su)
    expect(rows).toHaveLength(17)
    expect(rows.filter((r) => !r.fixed)).toHaveLength(12)
    expect(rows.slice(12).map((r) => r.kind)).toEqual(['MANAGER_ACTION', 'FEEDBACK_SECURITY', 'PRIVILEGE_RAISED', 'UNMASKED_EXPORT', 'LOGIN_SPRAY'])
    expect(rows.slice(12).every((r) => r.fixed && r.candidates.length === 0 && r.receiverIds.length === 0)).toBe(true)
    // 이상 행위 3종만 잠긴다 — 값은 sendsToMessenger 로 계산해 켬
    expect(rows.filter((r) => r.slackLocked).map((r) => r.kind)).toEqual(['PRIVILEGE_RAISED', 'UNMASKED_EXPORT', 'LOGIN_SPRAY'])
    expect(rows.filter((r) => r.slackLocked).every((r) => r.slack)).toBe(true)
    // 고정 5종의 받는 계정 저장은 거절, 이상 행위 3종의 메신저 변경도 거절 — 아무것도 남지 않는다
    for (const kind of ['MANAGER_ACTION', 'FEEDBACK_SECURITY', 'PRIVILEGE_RAISED', 'UNMASKED_EXPORT', 'LOGIN_SPRAY']) {
      await expect(saveNotifySettings(su, { receivers: [{ kind, userIds: [SU] }], slack: [] })).rejects.toBeInstanceOf(Invalid)
    }
    for (const kind of ['PRIVILEGE_RAISED', 'UNMASKED_EXPORT', 'LOGIN_SPRAY']) {
      await expect(saveNotifySettings(su, { receivers: [], slack: [{ kind, slack: false }] })).rejects.toBeInstanceOf(Invalid)
    }
    expect(await prisma.changeLog.count()).toBe(0)
    // 보안 의견은 수신 계정이 고정이어도 메신저 발송은 이 표에서 변경할 수 있고 이력이 남는다
    const on = (await readSlackKinds()).includes('FEEDBACK_SECURITY')
    await saveNotifySettings(su, { receivers: [], slack: [{ kind: 'FEEDBACK_SECURITY', slack: !on }] })
    expect((await readSlackKinds()).includes('FEEDBACK_SECURITY')).toBe(!on)
    expect((await listReceiverRows(su)).find((r) => r.kind === 'FEEDBACK_SECURITY')!.slack).toBe(!on)
    expect(await prisma.changeLog.count({ where: { type: 'SETTING_UPDATE', entityId: 'notifyChannels' } })).toBe(1)
  })

  it('저장 한 번(S-13) — 여러 종류의 받는 계정 · Slack 발송을 한 트랜잭션으로, 바뀐 종류마다 이력 · Slack 은 한 줄', async () => {
    const before = await readSlackKinds()
    expect(before).toContain('LOST_REPORTED')
    expect(before).not.toContain('EXPIRY_DAILY')
    await saveNotifySettings(editor, {
      receivers: [
        { kind: 'LOST_REPORTED', userIds: [A, B] },
        // 지금과 같은 값(아무도 없음) — 이력에 남지 않는다
        { kind: 'EXPIRY_DAILY', userIds: [] },
      ],
      slack: [
        { kind: 'LOST_REPORTED', slack: false },
        { kind: 'EXPIRY_DAILY', slack: true },
      ],
    })
    expect((await listReceiverRows(su)).find((r) => r.kind === 'LOST_REPORTED')!.receiverIds.sort()).toEqual([A, B].sort())
    const slack = await readSlackKinds()
    expect(slack).not.toContain('LOST_REPORTED')
    expect(slack).toContain('EXPIRY_DAILY')
    const recv = await prisma.changeLog.findMany({ where: { type: 'NOTIFICATION_RECEIVER_CHANGE' } })
    expect(recv.map((r) => r.entityId)).toEqual(['LOST_REPORTED'])
    const set = await prisma.changeLog.findMany({ where: { type: 'SETTING_UPDATE', entityId: 'notifyChannels' } })
    expect(set).toHaveLength(1)
    expect(set[0]!.label).toBe('메신저 발송 — 보안 사고 신고 끔 · 만료 알림 켬')
    // 한 번의 저장에서 나온 이력은 같은 시각 · 같은 수행자다
    expect(new Set([...recv, ...set].map((r) => r.actorId))).toEqual(new Set([editor.userId]))
  })

  it('저장 한 번(S-13) — 한 종류라도 막히면 아무것도 바뀌지 않는다', async () => {
    const slackBefore = await readSlackKinds()
    // 두 번째 종류에 받을 권한이 없는 사람(임직원)이 들어 있다 — 첫 종류 · Slack 도 저장되지 않는다
    await expect(saveNotifySettings(su, {
      receivers: [
        { kind: 'LOST_REPORTED', userIds: [A] },
        { kind: 'EXPIRY_DAILY', userIds: [US] },
      ],
      slack: [{ kind: 'EXPIRY_DAILY', slack: true }],
    })).rejects.toBeInstanceOf(Invalid)
    expect((await listReceiverRows(su)).find((r) => r.kind === 'LOST_REPORTED')!.receiverIds).toEqual([])
    expect(await readSlackKinds()).toEqual(slackBefore)
    expect(await prisma.changeLog.count()).toBe(0)
    // 정해진 종류 · 모르는 종류 · 같은 종류 두 번 · 권한 없음
    await expect(saveNotifySettings(su, { receivers: [{ kind: 'MANAGER_TRANSFER', userIds: [SU] }], slack: [] })).rejects.toThrow('받는 사람이 정해져')
    await expect(saveNotifySettings(su, { receivers: [], slack: [{ kind: 'NOPE', slack: true }] })).rejects.toBeInstanceOf(Invalid)
    await expect(saveNotifySettings(su, {
      receivers: [{ kind: 'LOST_REPORTED', userIds: [A] }, { kind: 'LOST_REPORTED', userIds: [B] }], slack: [],
    })).rejects.toThrow('두 번')
    await expect(saveNotifySettings(a, { receivers: [], slack: [{ kind: 'EXPIRY_DAILY', slack: true }] })).rejects.toBeInstanceOf(Forbidden)
    expect(await prisma.changeLog.count()).toBe(0)
  })

  it('연결 상태 — 웹훅 없음 · 기록 없음 · 연결됨 · 발송 실패(n일 · 2일 넘으면 주황)', async () => {
    expect((await getMessengerStatus(a)).state).toBe('NOT_SET')
    process.env.SLACK_WEBHOOK_URL = 'https://hooks.example.invalid/test'
    expect((await getMessengerStatus(a)).state).toBe('NO_HISTORY')
    const sentAt = new Date('2026-11-23T00:12:00Z')
    await prisma.notificationLog.create({
      data: { kind: 'LOST_REPORTED', title: 't', body: 'b', channel: 'SLACK', result: 'SENT', sentAt, createdAt: new Date('2026-11-23T00:11:00Z') },
    })
    // 서버 설정 주소 — 어디서 왔는지만, 끝 네 자리도 싣지 않는다(리뷰 R-62). 예전 이름 SLACK_WEBHOOK_URL 은 Slack
    expect(await getMessengerStatus(a)).toEqual({
      messenger: 'SLACK', state: 'CONNECTED', lastSentAt: '2026-11-23 09:12', failDays: 0, warn: false, source: 'ENV', tail: null,
      channel: null, canSeal: expect.any(Boolean),
    })
    await prisma.notificationLog.create({
      data: {
        kind: 'LOST_REPORTED', title: 't', body: 'b', channel: 'SLACK', result: 'PENDING', retryCount: 1, nextTryAt: new Date(),
        createdAt: new Date('2026-12-17T01:00:00Z'),
      },
    })
    expect(await getMessengerStatus(a, new Date('2026-12-19T03:00:00Z'))).toMatchObject({ state: 'FAILING', failDays: 2, warn: false })
    expect(await getMessengerStatus(a, new Date('2026-12-20T03:00:00Z'))).toMatchObject({ state: 'FAILING', failDays: 3, warn: true })
    await expect(getMessengerStatus(us)).rejects.toBeInstanceOf(Forbidden)
  })

  it('테스트 발송 글에 이름 · 이메일 · IP 가 없다 — 고정 문구만 그 자리에서 보내고 기록하지 않는다(완료 조건)', async () => {
    process.env.SLACK_WEBHOOK_URL = 'https://hooks.example.invalid/test'
    const sent: string[] = []
    await sendMessengerTest(su, async (text) => { sent.push(text) })
    expect(sent).toHaveLength(1)
    const user = await prisma.user.findUniqueOrThrow({ where: { id: SU }, select: { name: true, email: true } })
    expect(sent[0]).not.toContain(user.name)
    expect(sent[0]).not.toContain(user.email)
    expect(sent[0]).not.toMatch(/@/)
    expect(sent[0]).toMatch(/^\[K-ITAM\] 메신저 연결 테스트 — 알림함에서 확인하십시오: /)
    expect(await prisma.notificationLog.count()).toBe(0)
    // 실패하면 고칠 방법을 적어 알린다 · 수정 권한이 없으면 막는다 · 웹훅이 없으면 보내지 않는다
    await expect(sendMessengerTest(su, async () => { throw new Error('boom') })).rejects.toThrow('Slack 으로 보내지 못했습니다')
    await expect(sendMessengerTest(a, async () => {})).rejects.toBeInstanceOf(Forbidden)
    delete process.env.SLACK_WEBHOOK_URL
    await expect(sendMessengerTest(su, async () => { sent.push('x') })).rejects.toBeInstanceOf(Invalid)
    expect(sent).toHaveLength(1)
  })
})

// "웹훅 주소" 칸(03-decisions 13-147 · 13-281, 03-flows 17, 리뷰 R-62 · R-234). 예시 주소는 지어낸 값이고 실제 메신저로 보내지 않는다(가짜 fetch).
const HOOK = 'https://hooks.slack.com/services/T0000EXAMPLE/B0000EXAMPLE/secretEXAMPLEwxyz'
const TEAMS = 'https://prod-00.example-region.logic.azure.com:443/workflows/0000example/triggers/manual/paths/invoke?api-version=2016-06-01&sig=secretEXAMPLEteam'
const GCHAT = 'https://chat.googleapis.com/v1/spaces/AAAAexample/messages?key=EXAMPLEkey&token=secretEXAMPLEchat'

describe('관리자 설정 › 알림 · 메신저 — 웹훅 주소 칸(13-147, 리뷰 R-62)', () => {
  it('넣으면 화면에서 넣은 주소로 연결 — dto 에는 어디서 왔는지와 끝 네 자리만, 이력에는 값이 없다', async () => {
    expect(await getMessengerStatus(a)).toMatchObject({ messenger: 'SLACK', state: 'NOT_SET', source: 'NONE', tail: null })
    const dto = await saveWebhookUrl(editor, `  ${HOOK}  `)
    expect(dto).toEqual({ messenger: 'SLACK', state: 'NO_HISTORY', lastSentAt: null, failDays: 0, warn: false, source: 'SETTING', tail: 'wxyz', channel: null, canSeal: expect.any(Boolean) })
    expect(JSON.stringify(dto)).not.toContain('secretEXAMPLE')
    expect(JSON.stringify(await getMessengerStatus(a))).not.toContain('hooks.slack.com')
    expect((await prisma.appSetting.findUniqueOrThrow({ where: { id: 1 }, select: { messengerWebhookUrl: true } })).messengerWebhookUrl).toBe(HOOK)
    // 이력 — "바꿨다" 한 줄, 전 · 후 값 없음
    const log = await prisma.changeLog.findMany({ where: { type: 'SETTING_UPDATE', entityId: 'messengerWebhookUrl' } })
    expect(log).toHaveLength(1)
    expect(log[0]).toMatchObject({ label: 'Slack 웹훅 주소를 변경했다', before: null, after: null, actorId: editor.userId })
    expect(JSON.stringify(log)).not.toContain('hooks.slack.com')
    // 같은 값이면 아무것도 바꾸지 않는다
    await saveWebhookUrl(editor, HOOK)
    expect(await prisma.changeLog.count({ where: { entityId: 'messengerWebhookUrl' } })).toBe(1)
    // 빈 값은 지우기 — "지웠다", 다시 연결 안 됨
    expect(await saveWebhookUrl(editor, '   ', { confirmed: true })).toMatchObject({ state: 'NOT_SET', source: 'NONE', tail: null })
    expect((await prisma.appSetting.findUniqueOrThrow({ where: { id: 1 }, select: { messengerWebhookUrl: true } })).messengerWebhookUrl).toBeNull()
    const labels = (await prisma.changeLog.findMany({ where: { entityId: 'messengerWebhookUrl' }, orderBy: { at: 'asc' } })).map((l) => l.label)
    expect(labels).toEqual(['Slack 웹훅 주소를 변경했다', 'Slack 웹훅 주소를 삭제했다'])
  })

  it('받지 않는 주소 · 다른 메신저의 주소 · 권한 없음은 막고, 거절 글에 넣은 값이 없다', async () => {
    const bad = 'https://evil.example/services/leak-me'
    const err = await saveWebhookUrl(editor, bad).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(Invalid)
    expect((err as Error).message).toBe('Slack 에서 만든 웹훅 주소만 넣을 수 있습니다.')
    expect((err as Error).message).not.toContain('leak-me')
    await expect(saveWebhookUrl(editor, 'http://hooks.slack.com/services/T0/B0/x')).rejects.toBeInstanceOf(Invalid)
    await expect(saveWebhookUrl(editor, TEAMS)).rejects.toThrow('Slack 에서 만든 웹훅 주소만')
    // notify 조회만 가능한 자산 담당자 · 일반 사용자는 못 바꾼다
    await expect(saveWebhookUrl(a, HOOK)).rejects.toBeInstanceOf(Forbidden)
    await expect(saveWebhookUrl(us, HOOK)).rejects.toBeInstanceOf(Forbidden)
    await expect(saveMessenger(a, 'TEAMS')).rejects.toBeInstanceOf(Forbidden)
    await expect(saveMessenger(editor, 'MAIL')).rejects.toThrow('모르는 메신저입니다.')
    expect(await prisma.changeLog.count({ where: { entityId: { in: ['messengerWebhookUrl', 'messenger'] } } })).toBe(0)
  })

  it('서버 설정이 먼저 — 있으면 두 칸을 잠그고(저장 막음) 그 메신저 · 주소로 보낸다', async () => {
    await saveWebhookUrl(editor, HOOK)
    process.env.SLACK_WEBHOOK_URL = 'https://hooks.slack.com/services/ENV0EXAMPLE/B0/envEXAMPLE'
    expect(await getMessengerStatus(a)).toMatchObject({ messenger: 'SLACK', state: 'NO_HISTORY', source: 'ENV', tail: null })
    await expect(saveWebhookUrl(editor, '')).rejects.toThrow('서버 설정으로 연결되어 있어 변경할 수 없습니다')
    await expect(saveMessenger(editor, 'TEAMS')).rejects.toThrow('서버 설정으로 연결되어 있어 변경할 수 없습니다')
    const fetched: { url: string; body: unknown }[] = []
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      fetched.push({ url: String(input), body: JSON.parse(String(init?.body)) })
      // 리디렉션을 따르지 않는다 — 받은 주소에서 다른 곳으로 넘어가지 않게
      expect(init?.redirect).toBe('error')
      return new Response('ok', { status: 200 })
    })
    try {
      await postMessenger('테스트')
      // 새 이름 MESSENGER_WEBHOOK_URL 이 예전 이름보다 먼저, 메신저는 MESSENGER
      process.env.MESSENGER = 'google-chat'
      process.env.MESSENGER_WEBHOOK_URL = GCHAT
      expect(await getMessengerStatus(a)).toMatchObject({ messenger: 'GOOGLE_CHAT', source: 'ENV' })
      await postMessenger('테스트')
      delete process.env.SLACK_WEBHOOK_URL
      delete process.env.MESSENGER_WEBHOOK_URL
      delete process.env.MESSENGER
      await postMessenger('테스트')
    } finally {
      spy.mockRestore()
    }
    // 서버 설정이 있을 때는 그것, 지우면 화면에서 넣은 주소
    expect(fetched.map((f) => f.url)).toEqual(['https://hooks.slack.com/services/ENV0EXAMPLE/B0/envEXAMPLE', GCHAT, HOOK])
    expect(fetched[1]!.body).toEqual({ text: '테스트' })
  })

  it('시연 환경에서는 바꿀 수 없다 — 시연 계정이 남의 채널로 돌려 놓지 않게', async () => {
    process.env.DEMO_MODE = '1'
    process.env.VERCEL = '1'
    await expect(saveWebhookUrl(editor, HOOK)).rejects.toThrow('시연 환경에서는 변경할 수 없습니다.')
    await expect(saveWebhookUrl(su, '')).rejects.toThrow('시연 환경에서는 변경할 수 없습니다.')
    await expect(saveMessenger(su, 'TEAMS')).rejects.toThrow('시연 환경에서는 변경할 수 없습니다.')
    expect(await prisma.changeLog.count({ where: { entityId: { in: ['messengerWebhookUrl', 'messenger'] } } })).toBe(0)
  })

  it('화면에서 넣은 주소로도 테스트 발송 — 주소가 없으면 칸에 넣으라고 알린다', async () => {
    await expect(sendMessengerTest(su, async () => {})).rejects.toThrow('"웹훅 주소" 칸')
    await saveWebhookUrl(su, HOOK)
    const sent: string[] = []
    await sendMessengerTest(su, async (text) => { sent.push(text) })
    expect(sent).toHaveLength(1)
  })
})

describe('관리자 설정 › 알림 · 메신저 — 메신저 선택(13-281, 리뷰 R-234)', () => {
  it('바꾸면 넣어 둔 주소를 지우고 이력 한 줄(주소 값 없음), 새 메신저의 꼴만 받는다', async () => {
    await saveWebhookUrl(editor, HOOK)
    const dto = await saveMessenger(editor, 'TEAMS', { confirmed: true })
    expect(dto).toMatchObject({ messenger: 'TEAMS', state: 'NOT_SET', source: 'NONE', tail: null })
    const row = await prisma.appSetting.findUniqueOrThrow({ where: { id: 1 }, select: { messenger: true, messengerWebhookUrl: true } })
    expect(row).toEqual({ messenger: 'TEAMS', messengerWebhookUrl: null })
    const log = await prisma.changeLog.findMany({ where: { entityId: 'messenger' } })
    expect(log).toHaveLength(1)
    expect(log[0]).toMatchObject({ label: '메신저 Slack → Microsoft Teams · 웹훅 주소 삭제', before: { messenger: 'SLACK' }, after: { messenger: 'TEAMS' } })
    expect(JSON.stringify(log)).not.toContain('secretEXAMPLE')
    // 같은 값이면 아무것도 바꾸지 않는다
    await saveMessenger(editor, 'TEAMS', { confirmed: true })
    expect(await prisma.changeLog.count({ where: { entityId: 'messenger' } })).toBe(1)
    // Teams 꼴만 받는다
    await expect(saveWebhookUrl(editor, HOOK)).rejects.toThrow('Microsoft Teams 에서 만든 웹훅 주소만')
    expect(await saveWebhookUrl(editor, TEAMS)).toMatchObject({ messenger: 'TEAMS', source: 'SETTING', tail: 'team' })
  })

  it('Teams 는 적응형 카드, Google Chat 은 text 로 같은 한 줄을 보낸다', async () => {
    await saveMessenger(editor, 'TEAMS', { confirmed: true })
    await saveWebhookUrl(editor, TEAMS)
    const bodies: unknown[] = []
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      bodies.push(JSON.parse(String(init?.body)))
      // Teams Workflows 는 202 로 답한다
      return new Response(null, { status: 202 })
    })
    try {
      await postMessenger('[K-ITAM] 분실 신고 1건')
      await saveMessenger(editor, 'GOOGLE_CHAT', { confirmed: true })
      await saveWebhookUrl(editor, GCHAT)
      await postMessenger('[K-ITAM] 분실 신고 1건')
    } finally {
      spy.mockRestore()
    }
    expect(bodies[0]).toMatchObject({
      type: 'message',
      attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', content: { type: 'AdaptiveCard', body: [{ type: 'TextBlock', text: '[K-ITAM] 분실 신고 1건', wrap: true }] } }],
    })
    expect(bodies[1]).toEqual({ text: '[K-ITAM] 분실 신고 1건' })
  })

  it('메신저를 바꿔도 기다리는 알림은 그대로 새 메신저로 간다 · 사용 안 함이면 새 알림은 알림함으로만', async () => {
    await saveWebhookUrl(editor, HOOK)
    // Slack 으로 보내려다 실패해 다시 보낼 줄 하나
    await notify({ kind: 'LOST_REPORTED', title: '분실 신고', body: 'b', href: null })
    const failed = await flushNotifications(new Date(), async () => { throw new Error('boom') })
    expect(failed.sent).toBe(0)
    const pending = await prisma.notificationLog.findFirstOrThrow({ select: { id: true, channel: true, result: true, retryCount: true } })
    expect(pending).toMatchObject({ channel: 'SLACK', result: 'PENDING', retryCount: 1 })
    // Teams 로 바꾼다 — 기다리는 줄은 지워지지도 끝나지도 않는다
    await saveMessenger(editor, 'TEAMS', { confirmed: true })
    await saveWebhookUrl(editor, TEAMS)
    expect(await prisma.notificationLog.findUniqueOrThrow({ where: { id: pending.id }, select: { result: true } })).toEqual({ result: 'PENDING' })
    const urls: string[] = []
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      urls.push(String(input))
      return new Response(null, { status: 202 })
    })
    try {
      const r = await flushNotifications(new Date(Date.now() + 2 * 60_000))
      expect(r.sent).toBe(1)
    } finally {
      spy.mockRestore()
    }
    expect(urls).toEqual([TEAMS])
    expect(await prisma.notificationLog.findUniqueOrThrow({ where: { id: pending.id }, select: { result: true } })).toEqual({ result: 'SENT' })
    // 사용 안 함 — 메신저로 보낼 종류라도 알림함으로만(SYSTEM)
    await saveMessenger(editor, 'NONE', { confirmed: true })
    expect(await getMessengerStatus(a)).toMatchObject({ messenger: 'NONE', state: 'OFF' })
    await notify({ kind: 'LOST_REPORTED', title: '분실 신고 2', body: 'b', href: null })
    const last = await prisma.notificationLog.findFirstOrThrow({ where: { title: '분실 신고 2' }, select: { channel: true } })
    expect(last.channel).toBe('SYSTEM')
    await expect(saveWebhookUrl(editor, HOOK)).rejects.toThrow('메신저를 먼저 선택하십시오.')
    await expect(sendMessengerTest(su, async () => {})).rejects.toThrow('메신저를 사용하지 않도록')
  })
})

describe('관리자 설정 › 회사 정보(05-questions U6-3 (가))', () => {
  it('회사명 · 양식을 저장하면 칸마다 이력이 남고, 일련번호는 이어진다', async () => {
    await prisma.$transaction((tx) => issueAssetNo(tx, 'NB')) // 일련번호 1
    await prisma.$transaction((tx) => issueAssetNo(tx, 'NB')) // 2
    expect((await getCompany(a)).nextSeq).toBe(3)
    await updateCompany(editor, { companyName: '  예시 주식회사  ', assetNoFormat: 'IT-{seq:5}' })
    const after = await getCompany(a)
    expect(after).toMatchObject({ companyName: '예시 주식회사', assetNoFormat: 'IT-{seq:5}', nextSeq: 3 })
    expect(await prisma.$transaction((tx) => issueAssetNo(tx, 'NB'))).toBe('IT-00003')
    const log = await prisma.changeLog.findMany({ where: { type: 'SETTING_UPDATE' }, orderBy: { entityId: 'asc' } })
    expect(log.map((l) => l.entityId)).toEqual(['assetNoFormat', 'companyName'])
    expect(await readCompanyName()).toBe('예시 주식회사')
  })

  it('{seq:N} 이 없거나 둘인 양식 · 빈 회사명은 저장하지 않는다', async () => {
    await expect(updateCompany(editor, { companyName: '예시', assetNoFormat: '{분류}-{YYYY}' })).rejects.toBeInstanceOf(Invalid)
    await expect(updateCompany(editor, { companyName: '예시', assetNoFormat: '{seq:2}{seq:2}' })).rejects.toBeInstanceOf(Invalid)
    await expect(updateCompany(editor, { companyName: '  ', assetNoFormat: '{seq:4}' })).rejects.toBeInstanceOf(Invalid)
    expect(await prisma.changeLog.count()).toBe(0)
  })

  it('조회만 가능하면 읽되 저장하지 못하고, 권한이 없으면 읽지도 못한다', async () => {
    await expect(updateCompany(a, { companyName: '예시', assetNoFormat: '{seq:4}' })).rejects.toBeInstanceOf(Forbidden)
    await expect(getCompany(us)).rejects.toBeInstanceOf(Forbidden)
  })

  it('바뀐 것이 없으면 이력을 남기지 않는다', async () => {
    expect(await updateCompany(su, { companyName: '예시', assetNoFormat: '{분류}-{seq:4}' })).toEqual({ changed: 2 })
    const now = await getCompany(su)
    expect(await updateCompany(su, { companyName: now.companyName, assetNoFormat: now.assetNoFormat })).toEqual({ changed: 0 })
    expect(await prisma.changeLog.count()).toBe(2)
  })
})

describe('화면 안내(03-decisions U-23)', () => {
  it('닫은 안내는 내 목록에만 남고, "모두 다시 보기" 가 비운다', async () => {
    await dismissGuide(a, { key: 'attributes' })
    await dismissGuide(a, { key: 'attributes' })
    expect(await dismissedGuidesOf(a)).toEqual(['attributes'])
    expect(await dismissedGuidesOf(b)).toEqual([])
    expect(await resetGuides(a)).toEqual({ reset: 1 })
    expect(await dismissedGuidesOf(a)).toEqual([])
    expect(await resetGuides(a)).toEqual({ reset: 0 })
    await expect(dismissGuide(a, { key: 'Bad Key!' })).rejects.toBeInstanceOf(Invalid)
  })

  it('IP 제한 안내는 스위치가 따로 켜고 끈다 — "닫아 둔 안내 n개" 에 세지 않고 "모두 다시 보기" 도 건드리지 않는다(03-decisions ⑩ S-14)', async () => {
    await dismissGuide(a, { key: IP_GUIDE })
    await dismissGuide(a, { key: 'attributes' })
    expect(boxGuides(await dismissedGuidesOf(a))).toEqual(['attributes'])
    expect(await resetGuides(a)).toEqual({ reset: 1 })
    expect(await dismissedGuidesOf(a)).toEqual([IP_GUIDE])
    await restoreGuide(a, { key: IP_GUIDE })
    await restoreGuide(a, { key: IP_GUIDE })
    expect(await dismissedGuidesOf(a)).toEqual([])
    await expect(restoreGuide(a, { key: 'Bad Key!' })).rejects.toBeInstanceOf(Invalid)
  })
})
