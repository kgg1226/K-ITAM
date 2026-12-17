// 기기 반출입 · 반입 연장(03-flows 29, 03-decisions 13-256, 리뷰 R-194).
// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Invalid, NotFound, TransitionDenied } from '@/core/domain/errors'
import { kstToday, shiftDays } from '@/core/domain/day'
import { createPerson } from '@/modules/directory/service'
import { listDueSoon } from '@/modules/expiry/service'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'
import { extendAssetCarry, getAsset, listAssetPage, recordCarryIn, recordCarryOut, registerAsset } from '../service'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const viewer: Ctx = asUser('u-viewer')
const blank = { attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null, serial: null }
const today = kstToday()

beforeEach(cleanDb)
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

async function setup() {
  const approver = await createPerson(admin, { email: 'approver@example.com', name: '서도윤', orgId: null, jobRoleId: null })
  const server = await registerAsset(admin, { name: '파일 서버', classId: null, ...blank })
  return { approver, server }
}

const outOf = (id: string, approverId: string, p: Partial<{ outAt: string; reason: string; memo: string | null; dueAt: string }> = {}) => ({
  id, outAt: today, reason: 'REPAIR', memo: null, approverId, dueAt: shiftDays(today, 40), ...p,
})

describe('반출 기록 — 운영 상태는 그대로, 반출 칸과 CARRY_OUT 이 한 트랜잭션', () => {
  it('칸을 채우고 이력 한 줄, 운영 상태 · 버전 외에는 그대로', async () => {
    const s = await setup()
    await recordCarryOut(admin, outOf(s.server.id, s.approver.id))
    const a = await prisma.asset.findUniqueOrThrow({ where: { id: s.server.id } })
    expect(a.opStatus).toBe('IN_STOCK')
    expect([a.carryOutReason, a.carryOutApproverId]).toEqual(['REPAIR', s.approver.id])
    const ev = await prisma.assetEvent.findMany({ where: { assetId: s.server.id, type: 'CARRY_OUT' } })
    expect(ev).toHaveLength(1)
    expect(ev[0]!.after).toMatchObject({ carryOutReason: 'REPAIR', carryOutApproverId: s.approver.id, carryInDueAt: shiftDays(today, 40) })
    const d = await getAsset(admin, s.server.id)
    expect(d.carry).toEqual({ outAt: today, dueAt: shiftDays(today, 40), tag: 'OUT', extendCount: 0 })
    expect(d.events[0]!.carryOut).toEqual({ reason: 'REPAIR', memo: null, approver: '서도윤', dueAt: shiftDays(today, 40) })
  })

  it('칸이 틀리면 막고 아무것도 남지 않는다 — 기타 메모 · 반출일 미래 · 예정일 < 반출일 · 퇴사 승인자', async () => {
    const s = await setup()
    await expect(recordCarryOut(admin, outOf(s.server.id, s.approver.id, { reason: 'OTHER' }))).rejects.toBeInstanceOf(Invalid)
    await expect(recordCarryOut(admin, outOf(s.server.id, s.approver.id, { outAt: shiftDays(today, 1) }))).rejects.toBeInstanceOf(Invalid)
    await expect(recordCarryOut(admin, outOf(s.server.id, s.approver.id, { dueAt: shiftDays(today, -1) }))).rejects.toBeInstanceOf(Invalid)
    await prisma.person.update({ where: { id: s.approver.id }, data: { status: 'LEFT' } })
    await expect(recordCarryOut(admin, outOf(s.server.id, s.approver.id))).rejects.toBeInstanceOf(Invalid)
    expect(await prisma.assetEvent.count({ where: { type: 'CARRY_OUT' } })).toBe(0)
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: s.server.id } })).carryInDueAt).toBeNull()
  })

  it('분실 · 폐기 자산과 이미 반출 중인 자산은 거절, 수정 권한이 없으면 NotFound', async () => {
    const s = await setup()
    await prisma.asset.update({ where: { id: s.server.id }, data: { incidentStatus: 'LOST' } })
    await expect(recordCarryOut(admin, outOf(s.server.id, s.approver.id))).rejects.toBeInstanceOf(TransitionDenied)
    await prisma.asset.update({ where: { id: s.server.id }, data: { incidentStatus: 'NONE', opStatus: 'DISPOSED' } })
    await expect(recordCarryOut(admin, outOf(s.server.id, s.approver.id))).rejects.toBeInstanceOf(TransitionDenied)
    await prisma.asset.update({ where: { id: s.server.id }, data: { opStatus: 'IN_STOCK' } })
    await recordCarryOut(admin, outOf(s.server.id, s.approver.id))
    await expect(recordCarryOut(admin, outOf(s.server.id, s.approver.id))).rejects.toBeInstanceOf(TransitionDenied)
    await expect(recordCarryIn(viewer, { id: s.server.id, inAt: today })).rejects.toThrow(NotFound)
    expect(await prisma.assetEvent.count({ where: { type: 'CARRY_OUT' } })).toBe(1)
  })
})

describe('반입 연장 · 반입', () => {
  it('연장 두 번 — 예정일만 바뀌고 CARRY_EXTEND 둘(사유), 지금 값보다 이르면 막는다', async () => {
    const s = await setup()
    await recordCarryOut(admin, outOf(s.server.id, s.approver.id, { outAt: shiftDays(today, -5) }))
    await expect(extendAssetCarry(admin, { id: s.server.id, dueAt: shiftDays(today, 30), reason: '부품 대기' })).rejects.toBeInstanceOf(Invalid)
    await expect(extendAssetCarry(admin, { id: s.server.id, dueAt: shiftDays(today, 60), reason: ' ' })).rejects.toBeInstanceOf(Invalid)
    await extendAssetCarry(admin, { id: s.server.id, dueAt: shiftDays(today, 60), reason: '부품 대기' })
    await extendAssetCarry(admin, { id: s.server.id, dueAt: shiftDays(today, 90), reason: '수리 업체 일정' })
    const d = await getAsset(admin, s.server.id)
    expect(d.carry?.extendCount).toBe(2)
    expect(d.carry?.dueAt).toBe(shiftDays(today, 90))
    expect(d.events[0]!.carryExtend).toEqual({ from: shiftDays(today, 60), to: shiftDays(today, 90), reason: '수리 업체 일정' })
    const a = await prisma.asset.findUniqueOrThrow({ where: { id: s.server.id } })
    expect(a.carryOutApproverId).toBe(s.approver.id)
  })

  it('반입 — 칸을 모두 비우고 CARRY_IN(반입일), 반입일이 반출일보다 앞서거나 미래면 막는다. 반출 중이 아니면 반입 · 연장 거절', async () => {
    const s = await setup()
    const outAt = shiftDays(today, -3)
    await recordCarryOut(admin, outOf(s.server.id, s.approver.id, { outAt }))
    await expect(recordCarryIn(admin, { id: s.server.id, inAt: shiftDays(outAt, -1) })).rejects.toBeInstanceOf(Invalid)
    await expect(recordCarryIn(admin, { id: s.server.id, inAt: shiftDays(today, 1) })).rejects.toBeInstanceOf(Invalid)
    await recordCarryIn(admin, { id: s.server.id, inAt: today })
    const a = await prisma.asset.findUniqueOrThrow({ where: { id: s.server.id } })
    expect([a.carryOutAt, a.carryOutReason, a.carryOutMemo, a.carryOutApproverId, a.carryInDueAt]).toEqual([null, null, null, null, null])
    const ev = await prisma.assetEvent.findFirstOrThrow({ where: { assetId: s.server.id, type: 'CARRY_IN' } })
    expect(ev.after).toMatchObject({ carryInAt: today })
    expect(ev.before).toMatchObject({ carryOutReason: 'REPAIR' })
    expect((await getAsset(admin, s.server.id)).carry).toBeNull()
    await expect(recordCarryIn(admin, { id: s.server.id, inAt: today })).rejects.toBeInstanceOf(TransitionDenied)
    await expect(extendAssetCarry(admin, { id: s.server.id, dueAt: shiftDays(today, 10), reason: 'x' })).rejects.toBeInstanceOf(TransitionDenied)
  })
  it('반출한 날 반입 — 예정일 · 반입일이 반출일과 같아도 된다(13-261), CARRY_OUT · CARRY_IN 둘', async () => {
    const s = await setup()
    await recordCarryOut(admin, outOf(s.server.id, s.approver.id, { outAt: today, dueAt: today }))
    await recordCarryIn(admin, { id: s.server.id, inAt: today })
    const ev = await prisma.assetEvent.findMany({ where: { assetId: s.server.id, type: { in: ['CARRY_OUT', 'CARRY_IN'] } }, orderBy: { occurredAt: 'asc' } })
    expect(ev.map((e) => e.type)).toEqual(['CARRY_OUT', 'CARRY_IN'])
    const a = await prisma.asset.findUniqueOrThrow({ where: { id: s.server.id } })
    expect([a.carryOutAt, a.carryOutReason, a.carryOutMemo, a.carryOutApproverId, a.carryInDueAt]).toEqual([null, null, null, null, null])
  })
})

describe('표시 — 목록 태그 · 반출 거르기 · 곧 만료 "반입"', () => {
  it('지난 예정일은 "반입 지연", 거르기는 반출 중인 자산만, 30일 안 · 지난 것은 곧 만료에', async () => {
    const s = await setup()
    const other = await registerAsset(admin, { name: '스위치 24포트', classId: null, ...blank })
    await recordCarryOut(admin, outOf(s.server.id, s.approver.id, { dueAt: shiftDays(today, 10) }))
    await recordCarryOut(admin, outOf(other.id, s.approver.id, { outAt: shiftDays(today, -20), dueAt: shiftDays(today, 50) }))
    // 지연 — 예정일을 지난날로(반출일 뒤) 옮긴다
    await prisma.asset.update({ where: { id: other.id }, data: { carryInDueAt: new Date(`${shiftDays(today, -2)}T00:00:00.000Z`) } })
    const third = await registerAsset(admin, { name: '노트북', classId: null, ...blank })
    const page = await listAssetPage(admin, { carry: true })
    expect(page.rows.map((r) => [r.name, r.carry]).sort()).toEqual([['스위치 24포트', 'LATE'], ['파일 서버', 'OUT']])
    expect((await listAssetPage(admin, {})).rows.find((r) => r.id === third.id)?.carry).toBeNull()
    const soon = (await listDueSoon(admin)).filter((r) => r.kind === 'CARRY')
    expect(soon.map((r) => [r.id, r.days])).toEqual([[other.id, -2], [s.server.id, 10]])
  })
})
