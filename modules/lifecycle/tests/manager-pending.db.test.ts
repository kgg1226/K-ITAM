// 받는 사람이 퇴사하면 자산의 관리 책임 이관 대기를 거둠(03-flows 21, 리뷰 34 · 단계 U-8b). DB 를 쓰는 테스트다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { SYSTEM_CTX } from '@/core/domain/auth/ctx'
import { registerAsset, runAssetManagerPendingCleanup } from '../service'

const tag = `amp-${Date.now().toString(36)}`
const SU = `${tag}-su`

const dropMine = () => prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
beforeEach(async () => { await cleanDb(); await dropMine() })
afterAll(async () => { await cleanDb(); await dropMine(); await prisma.$disconnect() })

async function asset(name: string) {
  return registerAsset(SYSTEM_CTX, {
    name, serial: null, classId: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null,
    warrantyUntil: null, eolUntil: null,
  })
}

describe('받는 사람이 퇴사하면 이관 대기를 거둔다 — 하드웨어 자산(완료 조건, step-U U-8b)', () => {
  it('퇴사한 받는 사람의 대기만 비우고, 관리 책임자는 그대로, 권한 변경 기록은 "취소 · 시스템", 최고 관리자에게 알림', async () => {
    await prisma.user.create({ data: { id: SU, name: SU, email: `${SU}@example.com`, role: 'SUPERADMIN' } })
    const person = (n: string) => prisma.person.create({ data: { name: n, email: `${tag}-${n}@example.com` } })
    const [mgr, rcv, onLeave] = await Promise.all([person('맡은사람'), person('받는사람'), person('휴직자')])
    const nb = await asset('노트북')
    const ph = await asset('휴대폰')
    await prisma.asset.update({ where: { id: nb.id }, data: { managerId: mgr.id, managerPendingId: rcv.id } })
    await prisma.asset.update({ where: { id: ph.id }, data: { managerId: mgr.id, managerPendingId: onLeave.id } })
    await prisma.person.update({ where: { id: rcv.id }, data: { status: 'LEFT' } })
    await prisma.person.update({ where: { id: onLeave.id }, data: { status: 'ON_LEAVE' } })

    expect(await runAssetManagerPendingCleanup()).toEqual({ cancelled: 1 })
    const a = await prisma.asset.findUniqueOrThrow({ where: { id: nb.id } })
    expect([a.managerId, a.managerPendingId]).toEqual([mgr.id, null])
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: ph.id } })).managerPendingId).toBe(onLeave.id)

    const [row] = await prisma.permissionChange.findMany({ where: { kind: 'MANAGER' } })
    expect(row).toMatchObject({ source: 'SYSTEM', changedBy: null, reason: '받는 사람 퇴사' })
    expect(row!.after).toMatchObject({ object: 'asset', step: '취소', managerId: mgr.id, pendingId: null })
    const inbox = await prisma.notificationInbox.findMany({ where: { userId: SU }, include: { notification: true } })
    expect(inbox.map((r) => r.notification.kind)).toEqual(['MANAGER_ACTION'])
    expect(inbox[0]!.notification.title).toContain('이관 대기 자동 취소')

    expect(await runAssetManagerPendingCleanup()).toEqual({ cancelled: 0 })
  })
})
