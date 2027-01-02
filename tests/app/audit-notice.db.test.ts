// 실사 조사 대상 알림은 보안 사고를 판정할 수 있는 사람이 받는다(docs/flows/core-notify "알림 종류와 받을 수 있는 사람",
// 03-decisions 13-426 · 리뷰 R-383). 알림은 /incidents 로 이동하고 확정 · 종결을 안내한다 — `loss` 조회 · 수정이 필요하다.
// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { NO_PERMS, type Perms } from '@/core/domain/auth/ctx'
import { OLD_ADMIN, asCtx, asSuper } from '@/tests/ctx'
import { giveGroup } from '@/tests/db/perm'
import { setReceivers } from '@/core/app/notify/inbox'
import { registerAsset } from '@/modules/lifecycle/service'
import { closeAuditRound, createAuditRound, findOpenAuditRound, runAuditEscalation } from '@/modules/inventory-audit/service'

// user 는 cleanDb 가 지우지 않으므로(시드 계정을 남긴다) 끝에서 직접 지운다.
const tag = `r383-${Date.now().toString(36)}`
const SU = `${tag}-su`
const ASSET = `${tag}-asset`
const LOSS = `${tag}-loss`
const su = asSuper(SU)
const admin = asCtx(`${tag}-admin`, OLD_ADMIN)
const perms = (p: Partial<Perms>): Perms => ({ ...NO_PERMS, ...p })

async function makeUsers() {
  for (const [id, role] of [[SU, 'SUPERADMIN'], [ASSET, 'USER'], [LOSS, 'USER']] as const) {
    await prisma.user.upsert({ where: { id }, create: { id, name: id, email: `${id}@example.com`, role }, update: { role } })
  }
  await giveGroup([ASSET], perms({ asset: 2 }), '자산 수정만')
  await giveGroup([LOSS], perms({ loss: 2 }), '보안 사고 판정')
}

beforeEach(async () => { await cleanDb(); await makeUsers() })
afterAll(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
  await prisma.$disconnect()
})

/** 자산 한 대를 미확인으로 마감하고 유예를 지나 조사 대상으로 올린다 — 알림 한 건 */
async function escalateOne(): Promise<string> {
  await registerAsset(admin, {
    name: '노트북', serial: null, classId: null, attrs: {}, model: null,
    osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })
  await createAuditRound(admin, { name: '연간 실사' })
  const r = (await findOpenAuditRound(admin))!
  await closeAuditRound(admin, { roundId: r.id, version: r.version })
  expect(await runAuditEscalation(new Date(Date.now() + 40 * 86_400_000))).toEqual({ escalated: 1 })
  return (await prisma.notificationLog.findFirstOrThrow({ where: { kind: 'AUDIT_ESCALATED' } })).id
}
const inboxOf = async (id: string) =>
  (await prisma.notificationInbox.findMany({ where: { notificationId: id }, select: { userId: true } })).map((r) => r.userId).sort()
const superadmins = async () =>
  (await prisma.user.findMany({ where: { role: 'SUPERADMIN' }, select: { id: true } })).map((u) => u.id).sort()

describe('실사 조사 대상 알림의 수신 권한(13-426)', () => {
  it('asset 수정만 가진 계정을 받는 계정으로 정해 두었어도 그 계정에는 가지 않고, 최고 관리자 전원이 NO_RECEIVER 로 받는다', async () => {
    // 변경 전에 정해 둔 설정 — 지금은 받는 계정 정하기가 거절한다(아래)
    await prisma.notificationReceiver.create({ data: { kind: 'AUDIT_ESCALATED', userId: ASSET, assignedBy: SU } })
    const id = await escalateOne()
    const inbox = await inboxOf(id)
    expect(inbox).not.toContain(ASSET)
    expect(inbox).toEqual(await superadmins())
    expect((await prisma.notificationLog.findUniqueOrThrow({ where: { id } })).fallback).toBe('NO_RECEIVER')
  })

  it('asset 수정만 가진 계정은 받는 계정으로 정할 수 없다', async () => {
    await expect(setReceivers(su, { kind: 'AUDIT_ESCALATED', userIds: [ASSET] })).rejects.toThrow()
  })

  it('loss 수정 계정을 받는 계정으로 정하면 그 계정이 받는다', async () => {
    await setReceivers(su, { kind: 'AUDIT_ESCALATED', userIds: [LOSS] })
    const id = await escalateOne()
    expect(await inboxOf(id)).toEqual([LOSS])
    expect((await prisma.notificationLog.findUniqueOrThrow({ where: { id } })).fallback).toBe('NONE')
  })
})
