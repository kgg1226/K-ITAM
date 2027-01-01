// 받는 사람이 퇴사하면 소프트웨어 · 공용 계정의 관리 책임 이관 대기를 거둠(03-flows 21, 리뷰 34 · 단계 U-8b). DB 를 쓰는 테스트다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { runAccountManagerPendingCleanup } from '../service'

const tag = `mp-${Date.now().toString(36)}`
const SU = `${tag}-su`

const dropMine = () => prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
beforeEach(async () => { await cleanDb(); await dropMine() })
afterAll(async () => { await cleanDb(); await dropMine(); await prisma.$disconnect() })

const inbox = async (userId: string) =>
  (await prisma.notificationInbox.findMany({ where: { userId }, include: { notification: { select: { kind: true, title: true } } } }))
    .map((r) => r.notification)

async function world() {
  await prisma.user.create({ data: { id: SU, name: SU, email: `${SU}@example.com`, role: 'SUPERADMIN' } })
  const person = (n: string) => prisma.person.create({ data: { name: n, email: `${tag}-${n}@example.com` } })
  const [mgr, rcv, onLeave] = await Promise.all([person('맡은사람'), person('받는사람'), person('휴직자')])
  const sketchline = await prisma.software.create({ data: { name: `${tag} Sketchline`, type: 'SAAS', managerId: mgr.id, managerPendingId: rcv.id } })
  const talkbase = await prisma.software.create({ data: { name: `${tag} Talkbase`, type: 'SAAS', managerId: mgr.id, managerPendingId: onLeave.id } })
  const shared = await prisma.softwareAccount.create({
    data: {
      softwareId: sketchline.id, isShared: true, consumesSeat: false, personId: null,
      sharedAccountResponsibleId: mgr.id, sharedAccountResponsiblePendingId: rcv.id,
    },
  })
  await prisma.person.update({ where: { id: rcv.id }, data: { status: 'LEFT' } })
  await prisma.person.update({ where: { id: onLeave.id }, data: { status: 'ON_LEAVE' } })
  return { mgr, rcv, onLeave, sketchline, talkbase, shared }
}

describe('받는 사람이 퇴사하면 이관 대기를 거둔다 — 소프트웨어 · 공용 계정(완료 조건, step-U U-8b)', () => {
  it('대기 칸이 비고, 지금 관리 책임자 · 책임자는 그대로, 휴직은 그대로', async () => {
    const w = await world()
    expect(await runAccountManagerPendingCleanup()).toEqual({ cancelled: 2, requests: 0 })
    const sketchline = await prisma.software.findUniqueOrThrow({ where: { id: w.sketchline.id } })
    expect([sketchline.managerId, sketchline.managerPendingId]).toEqual([w.mgr.id, null])
    const shared = await prisma.softwareAccount.findUniqueOrThrow({ where: { id: w.shared.id } })
    expect([shared.sharedAccountResponsibleId, shared.sharedAccountResponsiblePendingId]).toEqual([w.mgr.id, null])
    const talkbase = await prisma.software.findUniqueOrThrow({ where: { id: w.talkbase.id } })
    expect(talkbase.managerPendingId).toBe(w.onLeave.id)
  })

  it('권한 변경 기록에 "취소 · 시스템"(수행자 없음 · 사유 받는 사람 퇴사)이 남고, 최고 관리자에게 알림이 간다', async () => {
    const w = await world()
    await runAccountManagerPendingCleanup()
    const rows = await prisma.permissionChange.findMany({ where: { kind: 'MANAGER' }, orderBy: { at: 'asc' } })
    expect(rows).toHaveLength(2)
    for (const r of rows) {
      expect(r).toMatchObject({ source: 'SYSTEM', changedBy: null, reason: '받는 사람 퇴사' })
      expect(r.after).toMatchObject({ step: '취소', managerId: w.mgr.id, pendingId: null })
      expect(r.before).toMatchObject({ managerId: w.mgr.id, pendingId: w.rcv.id })
    }
    expect(rows.map((r) => (r.after as { object: string }).object).sort()).toEqual(['shared', 'software'])
    const got = await inbox(SU)
    expect(got.map((n) => n.kind)).toEqual(['MANAGER_ACTION', 'MANAGER_ACTION'])
    expect(got.every((n) => n.title.startsWith('이관 대기 자동 취소 — ') && n.title.endsWith(' · 받는 사람 퇴사'))).toBe(true)
  })

  it('두 번 돌려도 더 거두지 않는다', async () => {
    await world()
    await runAccountManagerPendingCleanup()
    expect(await runAccountManagerPendingCleanup()).toEqual({ cancelled: 0, requests: 0 })
    expect(await prisma.permissionChange.count({ where: { kind: 'MANAGER' } })).toBe(2)
  })
})
