// 폐기할 때 함께 종료하는 기록(docs/flows/lifecycle "함께 종료하는 기록", 03-decisions 13-428 · 리뷰 R-385).
// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, TransitionDenied } from '@/core/domain/errors'
import { kstToday, shiftDays } from '@/core/domain/day'
import { asCtx, asSuper } from '@/tests/ctx'
import { runViolationSync } from '@/modules/loss/service'
import {
  assignAssetManager, extendAssetCarry, getAsset, listAssetPage, recordCarryOut, registerAsset, runAction,
} from '../service'

const tag = `r385-${Date.now().toString(36)}`
const SU = `${tag}-su`
const MG = `${tag}-mg`
const editor = asCtx('editor', { asset: 2 })
const blank = { serial: 'SN-385', attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }
const today = kstToday()

let su: Ctx
let mgr: { id: string }
let approver: { id: string }
let asset: { id: string; assetNo: string }

const dropMine = () => prisma.user.deleteMany({ where: { id: { startsWith: tag } } })

beforeEach(async () => {
  await cleanDb()
  await dropMine()
  mgr = await prisma.person.create({ data: { email: `${tag}-mg@example.com`, name: '받을사람' }, select: { id: true } })
  approver = await prisma.person.create({ data: { email: `${tag}-ap@example.com`, name: '승인자' }, select: { id: true } })
  await prisma.user.create({ data: { id: SU, name: SU, email: `${SU}@example.com`, role: 'SUPERADMIN' } })
  await prisma.user.create({ data: { id: MG, name: MG, email: `${MG}@example.com`, role: 'USER', personId: mgr.id } })
  su = asSuper(SU)
  const a = await registerAsset(editor, { name: '파일 서버', classId: null, ...blank })
  asset = await prisma.asset.findUniqueOrThrow({ where: { id: a.id }, select: { id: true, assetNo: true } })
})

afterAll(async () => {
  await cleanDb()
  await dropMine()
  await prisma.$disconnect()
})

const dispose = () => runAction(su, { id: asset.id, action: 'DISPOSE', confirmAssetNo: asset.assetNo, confirmSerial: 'SN-385', reason: '노후 폐기' })

/** 반출 중(예정일 지남) · 실사 미확인 · 이관 대기 · 조사 중 — 폐기 전에 남을 수 있는 네 가지를 모두 만든다 */
async function withLeftovers() {
  await recordCarryOut(su, { id: asset.id, outAt: shiftDays(today, -10), reason: 'REPAIR', memo: null, approverId: approver.id, dueAt: shiftDays(today, -3) })
  await prisma.asset.update({ where: { id: asset.id }, data: { auditUnchecked: true, incidentStatus: 'INVESTIGATING', incidentKind: 'LOSS' } })
  await assignAssetManager(su, { assetId: asset.id, personId: mgr.id, reason: '서버 담당' })
  await runViolationSync()
}

describe('폐기하면 반출 기록 · 실사 미확인 · 이관 대기를 같은 트랜잭션에서 종료한다', () => {
  it('세 가지를 비우고 변경 전 값은 폐기 이력에, 사고 상태는 그대로, 반입은 기록하지 않는다', async () => {
    await withLeftovers()
    expect(await prisma.violationCase.count({ where: { kind: 'CARRY_OVERDUE', resolvedAt: null } })).toBe(1)
    expect(await prisma.notificationLog.count({ where: { kind: 'MANAGER_TRANSFER', targetId: asset.id, resolvedAt: null } })).toBeGreaterThan(0)

    await dispose()

    const a = await prisma.asset.findUniqueOrThrow({ where: { id: asset.id } })
    expect(a).toMatchObject({
      opStatus: 'DISPOSED', auditUnchecked: false, managerPendingId: null, incidentStatus: 'INVESTIGATING', incidentKind: 'LOSS',
      carryOutAt: null, carryOutReason: null, carryOutMemo: null, carryOutApproverId: null, carryInDueAt: null,
    })
    const ev = await prisma.assetEvent.findFirstOrThrow({ where: { assetId: asset.id, type: 'DISPOSE' } })
    expect(ev.before).toMatchObject({ auditUnchecked: true, carryOutReason: 'REPAIR', carryInDueAt: shiftDays(today, -3), carryOutApproverId: approver.id })
    expect(ev.after).toMatchObject({ auditUnchecked: false, carryInDueAt: null })
    expect(await prisma.assetEvent.count({ where: { assetId: asset.id, type: 'CARRY_IN' } })).toBe(0)

    // 이관 대기 취소 — 권한 변경 한 줄(사유 "자산 폐기")과 이관 요청 알림 처리 완료
    const cancel = await prisma.permissionChange.findMany({ where: { kind: 'MANAGER', reason: '자산 폐기' } })
    expect(cancel).toHaveLength(1)
    expect(cancel[0]!.after).toMatchObject({ id: asset.id, pendingId: null, step: '취소' })
    expect(await prisma.notificationLog.count({ where: { kind: 'MANAGER_TRANSFER', targetId: asset.id, resolvedAt: null } })).toBe(0)

    // 위반 수집이 열린 "반입 예정일 지남" 을 해소한다
    await runViolationSync()
    expect(await prisma.violationCase.count({ where: { kind: 'CARRY_OVERDUE', resolvedAt: null } })).toBe(0)

    // 목록 · 상세의 반출 태그가 사라진다
    const d = await getAsset(su, asset.id)
    expect(d.carry).toBeNull()
    expect(d.can.assignManager).toBe(false)
  })

  it('폐기한 자산에는 관리 책임자 지정과 반입 연장을 거절한다', async () => {
    await dispose()
    await expect(assignAssetManager(su, { assetId: asset.id, personId: mgr.id, reason: '뒤늦은 지정' })).rejects.toBeInstanceOf(Conflict)
    await expect(extendAssetCarry(su, { id: asset.id, dueAt: shiftDays(today, 30), reason: '연장' })).rejects.toBeInstanceOf(TransitionDenied)
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: asset.id } })).managerPendingId).toBeNull()
  })

  it('목록의 "관리 책임자 재지정 필요" 는 폐기한 자산을 제외한다', async () => {
    const left = await prisma.person.create({ data: { email: `${tag}-left@example.com`, name: '퇴사자', status: 'LEFT' }, select: { id: true } })
    const other = await registerAsset(editor, { name: '남은 서버', classId: null, ...blank, serial: 'SN-386' })
    await prisma.asset.updateMany({ where: { id: { in: [asset.id, other.id] } }, data: { managerId: left.id } })
    await dispose()
    const page = await listAssetPage(su, { managerLeft: true })
    expect(page.rows.map((r) => r.id)).toEqual([other.id])
  })
})
