// 알림의 처리 완료(resolvedAt) · 누르면 가는 곳(href) — 03-decisions 13-28 · 13-29, 03-flows 17 "처리 완료와 누르면 가는 곳".
// 일을 끝낸 service 의 같은 트랜잭션에서 처리 완료가 되는가(되돌리면 함께 되돌아가는가), 앱 밖 주소를 막는가. DB 를 쓰는 시험이다.
// 시험은 층 검사의 예외라 모듈의 service 를 직접 불러 밑자료를 만든다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict } from '@/core/domain/errors'
import { OLD_ADMIN, asCtx, asSuper } from '@/tests/ctx'
import { notify, resolveNotices } from '@/core/app/notify'
import { countInbox, listInbox, markInboxRead } from '@/core/app/notify/inbox'
import { changeIncident } from '@/core/app/asset/incident'
import { recordManagerChange } from '@/core/app/access/manager'
import { unitOfWork } from '@/core/infra/prisma/asset-repo'
import { dayIndex, kstToday } from '@/core/domain/day'
import { createPerson } from '@/modules/directory/service'
import { registerAsset, runAction, runWipeRequiredReminder } from '@/modules/lifecycle/service'
import { confirmLoss, dismissLoss, reportLoss } from '@/modules/loss/service'

const tag = `nres-${Date.now().toString(36)}`
const SU = `${tag}-su`
const admin: Ctx = asCtx(`${tag}-ad`, OLD_ADMIN)
const su: Ctx = asSuper(SU)

beforeEach(async () => {
  await cleanDb()
  await prisma.user.upsert({
    where: { id: SU }, create: { id: SU, name: '처리 시험 최고', email: `${SU}@asset-ledger.local`, role: 'SUPERADMIN' }, update: {},
  })
})
afterAll(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
  await prisma.$disconnect()
})

async function laptop(name = '노트북') {
  return registerAsset(admin, {
    name, serial: null, classId: null, attrs: {}, model: null,
    osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })
}
/** 사람이 쓰다가 반납해 초기화 필요가 된 자산 */
async function wipeRequired(name: string) {
  const p = await createPerson(admin, { email: `${tag}-${Math.random()}@asset-ledger.local`, name: '사용자', orgId: null, jobRoleId: null })
  const a = await laptop(name)
  await runAction(admin, { id: a.id, action: 'ASSIGN', holderId: p.id })
  await runAction(admin, { id: a.id, action: 'RETURN' })
  return a.id
}
const versionOf = async (id: string) => (await prisma.asset.findUniqueOrThrow({ where: { id } })).version
const resolved = async (kind: string, targetId?: string | null) =>
  (await prisma.notificationLog.findMany({
    where: { kind, ...(targetId === undefined ? {} : { targetId }) }, orderBy: { createdAt: 'asc' }, select: { resolvedAt: true },
  })).map((n) => n.resolvedAt !== null)

describe('누르면 가는 곳 — 앱 안 경로만 저장한다(03-decisions 13-29)', () => {
  it('앱 밖 주소는 버리고 알림은 남긴다 · 알림함은 링크를 만들지 않는다', async () => {
    for (const bad of ['//evil.example/x', 'https://evil.example', '/ko/incidents', '/people?email=a@b.c', '/assets/../admin']) {
      const id = await notify({ kind: 'EXPIRY_DAILY', title: `만료 ${bad}`, body: '…', href: bad })
      expect(id, bad).not.toBeNull()
      expect((await prisma.notificationLog.findUniqueOrThrow({ where: { id: id! } })).href, bad).toBeNull()
    }
    await notify({ kind: 'EXPIRY_DAILY', title: '만료 정상', body: '…', href: '/' })
    const items = (await listInbox(su)).items
    expect(items.filter((i) => i.href !== null).map((i) => [i.title, i.href])).toEqual([['만료 정상', '/']])
  })

  it('저장된 값이 앱 밖 주소여도(손으로 넣은 줄) 알림함 dto 는 비운다 — 그릴 때 거르는 둘째', async () => {
    const id = (await notify({ kind: 'EXPIRY_DAILY', title: '만료', body: '…', href: '/' }))!
    await prisma.notificationLog.update({ where: { id }, data: { href: '//evil.example' } })
    expect((await listInbox(su)).items[0]!.href).toBeNull()
  })
})

describe('처리 완료 — 일을 끝낸 곳이 같은 트랜잭션에서(03-decisions 13-28)', () => {
  it('분실 신고 — 판정(확정)이 그 자산의 알림을 처리 완료로, 판정이 막히면 그대로', async () => {
    const a = await laptop()
    const b = await laptop('다른 노트북')
    await reportLoss(admin, { assetId: a.id, reason: '택시' })
    await reportLoss(admin, { assetId: b.id, reason: '버스' })
    expect((await prisma.notificationLog.findFirstOrThrow({ where: { targetId: a.id } })).href).toBe('/incidents')
    // 화면이 본 버전과 다르면 판정이 막히고, 처리 완료 표시도 남지 않는다
    await expect(confirmLoss(admin, { assetId: a.id, reason: '못 찾음', version: (await versionOf(a.id)) - 1 })).rejects.toThrow(Conflict)
    expect(await resolved('LOST_REPORTED', a.id)).toEqual([false])
    await confirmLoss(admin, { assetId: a.id, reason: '못 찾음', version: await versionOf(a.id) })
    expect(await resolved('LOST_REPORTED', a.id)).toEqual([true])
    // 다른 자산의 신고는 그대로
    expect(await resolved('LOST_REPORTED', b.id)).toEqual([false])
    await dismissLoss(admin, { assetId: b.id, reason: '찾음', version: await versionOf(b.id) })
    expect(await resolved('LOST_REPORTED', b.id)).toEqual([true])
  })

  it('실사 조사 대상(묶음) — 조사 중 자산이 0대가 되는 판정에서만 처리 완료', async () => {
    const a = await laptop()
    const b = await laptop('둘째')
    for (const id of [a.id, b.id]) {
      await changeIncident(unitOfWork, { assetId: id, action: 'ESCALATE', actorId: null, note: null, source: 'system' })
    }
    await notify({ kind: 'AUDIT_ESCALATED', title: '실사 미확인 자산 2대', body: '…', href: '/incidents' })
    await confirmLoss(admin, { assetId: a.id, reason: '분실', version: await versionOf(a.id) })
    expect(await resolved('AUDIT_ESCALATED')).toEqual([false])
    await dismissLoss(admin, { assetId: b.id, reason: '찾음', version: await versionOf(b.id) })
    expect(await resolved('AUDIT_ESCALATED')).toEqual([true])
  })

  it('초기화 필요(묶음) — 마지막 한 대를 초기화하는 처리에서만 처리 완료, 남은 일이 없는 날의 알림 작업도 같은 표시', async () => {
    const a = await wipeRequired('첫째')
    const b = await wipeRequired('둘째')
    await notify({ kind: 'WIPE_REQUIRED', title: '초기화 필요 2대', body: '…', href: '/assets?status=WIPE_REQUIRED' })
    await runAction(admin, { id: a, action: 'WIPE_DONE' })
    expect(await resolved('WIPE_REQUIRED')).toEqual([false])
    await runAction(admin, { id: b, action: 'WIPE_DONE' })
    expect(await resolved('WIPE_REQUIRED')).toEqual([true])

    // 다른 길로 0대가 된 경우 — 알림 작업(격일)이 남은 자산이 없으면 지난 알림을 처리 완료로
    await notify({ kind: 'WIPE_REQUIRED', title: '초기화 필요 1대', body: '…', href: '/assets?status=WIPE_REQUIRED' })
    const now = new Date()
    const evenDay = dayIndex(kstToday(now)) % 2 === 0 ? now : new Date(now.getTime() + 86_400_000) // 알림 작업이 도는 날(격일)
    expect((await runWipeRequiredReminder(evenDay)).due).toBe(true)
    expect(await resolved('WIPE_REQUIRED')).toEqual([true, true])
  })

  it('관리 책임 이관 — 대기가 끝나는 기록과 같은 트랜잭션, 되돌리면 표시도 되돌아간다', async () => {
    const target = await laptop()
    await notify({ kind: 'MANAGER_TRANSFER', title: '관리 책임 이관 요청', body: '…', targetId: target.id, href: `/assets/${target.id}` })
    const change = {
      object: 'asset' as const, id: target.id, label: '노트북', step: 'CANCEL' as const, reason: '시험',
      before: { managerId: null, pendingId: 'p-1' }, after: { managerId: null, pendingId: null },
    }
    await expect(prisma.$transaction(async (tx) => {
      await recordManagerChange(tx, su, change)
      throw new Error('뒤 단계 실패')
    })).rejects.toThrow('뒤 단계 실패')
    expect(await resolved('MANAGER_TRANSFER', target.id)).toEqual([false])
    await prisma.$transaction((tx) => recordManagerChange(tx, su, change))
    expect(await resolved('MANAGER_TRANSFER', target.id)).toEqual([true])
  })

  it('알리기만 하는 종류는 resolveNotices 의 대상이 아니다 — 종류 · 대상으로만 좁힌다', async () => {
    await notify({ kind: 'LOST_REPORTED', title: '분실 A', body: '…', targetId: 'A', href: '/incidents' })
    await notify({ kind: 'LOST_REPORTED', title: '분실 B', body: '…', targetId: 'B', href: '/incidents' })
    expect(await prisma.$transaction((tx) => resolveNotices(tx, 'LOST_REPORTED', 'A'))).toBe(1)
    expect(await resolved('LOST_REPORTED')).toEqual([true, false])
  })
})

describe('처리 완료 탭 — 일이 끝난 알림 + 읽은 알리기 종류 + 읽은 예전 할 일 알림(03-flows 17)', () => {
  it('할 일은 읽어도 끝나지 않고, 예전 할 일 알림(주소 없음)은 읽으면 처리 완료다', async () => {
    await notify({ kind: 'LOST_REPORTED', title: '분실 새것', body: '…', targetId: 'X', href: '/incidents' })
    const legacy = (await notify({ kind: 'LOST_REPORTED', title: '분실 예전', body: '…', targetId: 'Y', href: '/incidents' }))!
    await prisma.notificationLog.update({ where: { id: legacy }, data: { href: null } }) // 이 칸이 생기기 전 알림
    await notify({ kind: 'EXPIRY_DAILY', title: '만료', body: '…', href: '/' })
    expect((await countInbox(su)).done).toBe(0)

    await markInboxRead(su, { all: true })
    const done = async () => (await listInbox(su, { doneOnly: true })).items.map((i) => i.title).sort()
    // 읽은 알리기 종류 · 읽은 예전 할 일 — 새 할 일은 읽었어도 끝나지 않았다
    expect(await done()).toEqual(['만료', '분실 예전'])
    expect((await countInbox(su)).done).toBe(2)

    await prisma.$transaction((tx) => resolveNotices(tx, 'LOST_REPORTED', 'X'))
    expect(await done()).toEqual(['만료', '분실 새것', '분실 예전'])
    const item = (await listInbox(su)).items.find((i) => i.title === '분실 새것')!
    expect(item.resolved).toBe(true)
  })

  it('일이 끝났으면 읽지 않아도 처리 완료 탭에 있다 — 안 읽음 탭에도 남는다', async () => {
    await notify({ kind: 'LOST_REPORTED', title: '분실', body: '…', targetId: 'Z', href: '/incidents' })
    await prisma.$transaction((tx) => resolveNotices(tx, 'LOST_REPORTED', 'Z'))
    expect((await listInbox(su, { doneOnly: true })).items).toHaveLength(1)
    expect((await listInbox(su, { unreadOnly: true })).items).toHaveLength(1)
    expect(await countInbox(su)).toEqual({ total: 1, unread: 1, done: 1 })
  })
})
