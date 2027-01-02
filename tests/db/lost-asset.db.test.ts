// 분실로 확정한 자산을 처리할 일에서 제외한다(docs/flows/loss "분실로 확정한 자산", 03-decisions 13-461 · 리뷰 R-428).
// 퇴사 · 만료와 지연 · 보안 위반 · 실사 · 거절하는 동작 · 폐기 · 되찾음. 확정 전(분실 의심 · 조사 중)은 제외하지 않는다.
// DB 를 쓰는 테스트다. npm run test:db 로 돌린다. 이름 · 이메일은 지어낸 값만.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { TransitionDenied } from '@/core/domain/errors'
import { dayIndex, dayToDate, kstToday, shiftDays } from '@/core/domain/day'
import { toCsv } from '@/core/domain/csv/write'
import { changePersonStatus, countLeaveBlockingAssets, createPerson } from '@/modules/directory/service'
import { applyImport, createImport, getImportPreview } from '@/modules/integrity/service'
import {
  countWipeRequired, extendAssetCarry, extendAssetLoan, listAssetPage, listAssetViolationsTx, listLeaveAssets, recordCarryIn,
  registerAsset, runAction, runWipeRequiredReminder,
} from '@/modules/lifecycle/service'
import { listAuditTargetIds, listCarryDue, listLoanDue, listOsAssets, listWarrantyDue } from '@/modules/lifecycle/reads'
import { confirmLoss, dismissLoss, reportLoss } from '@/modules/loss/service'
import { checkAuditByAssetNo, closeAuditRound, createAuditRound, findOpenAuditRound } from '@/modules/inventory-audit/service'
import { OLD_ADMIN, asCtx, asSuper } from '@/tests/ctx'

const admin: Ctx = asCtx('u-la-admin', OLD_ADMIN)
const su: Ctx = asSuper('u-la-super')
const today = kstToday()

beforeEach(cleanDb)
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

const reg = (name: string, over: { warrantyUntil?: string | null; osProduct?: string | null; osRelease?: string | null } = {}) => registerAsset(admin, {
  name, classId: null, serial: null, attrs: {}, model: null, osProduct: over.osProduct ?? null, osRelease: over.osRelease ?? null, osEdition: null,
  warrantyUntil: over.warrantyUntil ?? null, eolUntil: null,
})
const row = (id: string) => prisma.asset.findUniqueOrThrow({ where: { id } })
const person = (n: number) => createPerson(admin, { email: `la-${n}@example.com`, name: `임직원${n}`, orgId: null, jobRoleId: null })
const leave = async (id: string) => changePersonStatus(su, {
  id, version: (await prisma.person.findUniqueOrThrow({ where: { id } })).version, status: 'LEFT', retainUntil: shiftDays(today, 365),
})
async function report(id: string) {
  await reportLoss(admin, { assetId: id, reason: '택시에 두고 내림' })
}
async function confirm(id: string) {
  await confirmLoss(su, { assetId: id, reason: '찾지 못함', version: (await row(id)).version })
}
async function lose(id: string) { await report(id); await confirm(id) }
async function recover(id: string) {
  await dismissLoss(su, { assetId: id, reason: '사무실에서 찾음', version: (await row(id)).version })
}
async function inUse(name: string, holderId: string, over: Parameters<typeof reg>[1] = {}) {
  const a = await reg(name, over)
  await runAction(admin, { id: a.id, action: 'ASSIGN', holderId })
  return a
}

describe('퇴사 처리', () => {
  it('분실 자산만 있는 사람 — 퇴사를 막지 않고, 퇴사 정리에는 동작 없는 "분실" 줄로만 남는다', async () => {
    const p = await person(1)
    const a = await inUse('노트북 A', p.id)
    expect(await countLeaveBlockingAssets(su, p.id)).toBe(1)
    await lose(a.id)
    expect(await countLeaveBlockingAssets(su, p.id)).toBe(0)
    expect(await listLeaveAssets(su, p.id)).toEqual([{ id: a.id, assetNo: expect.any(String), name: '노트북 A', opStatus: 'IN_USE', lost: true }])
    await leave(p.id)
    expect((await prisma.person.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('LEFT')
  })

  it('분실 의심 · 조사 중은 지금처럼 퇴사를 막는다', async () => {
    const p = await person(2)
    const a = await inUse('노트북 B', p.id)
    await report(a.id)
    expect(await countLeaveBlockingAssets(su, p.id)).toBe(1)
    expect((await listLeaveAssets(su, p.id))![0]).toMatchObject({ id: a.id, send: { action: 'RETURN' } })
    await expect(leave(p.id)).rejects.toThrow()
  })
})

describe('폐기와 되찾음', () => {
  it('사용 중 · 수리 중인 분실 자산을 회수 없이 폐기한다 — 자산번호 · 시리얼 재입력과 사유는 같다', async () => {
    const p = await person(3)
    const use = await inUse('노트북 C', p.id)
    const rep = await inUse('노트북 D', p.id)
    await runAction(admin, { id: rep.id, action: 'REPAIR_IN' })
    for (const a of [use, rep]) {
      await lose(a.id)
      const r = await row(a.id)
      await expect(runAction(su, { id: a.id, action: 'DISPOSE', confirmAssetNo: 'WRONG', confirmSerial: null, reason: '분실 처리' })).rejects.toThrow()
      await runAction(su, { id: a.id, action: 'DISPOSE', confirmAssetNo: r.assetNo, confirmSerial: null, reason: '분실 처리' })
      expect(await row(a.id)).toMatchObject({ opStatus: 'DISPOSED', holderId: null, incidentStatus: 'LOST' })
    }
    // 분실 의심이면 지금처럼 사용 중에서 바로 폐기하지 않는다
    const s = await inUse('노트북 E', p.id)
    await report(s.id)
    await expect(runAction(su, { id: s.id, action: 'DISPOSE', confirmAssetNo: (await row(s.id)).assetNo, confirmSerial: null, reason: 'x' }))
      .rejects.toBeInstanceOf(TransitionDenied)
  })

  it('되찾음 — 사용자가 재직 중이면 운영 상태 그대로, 퇴사했으면 초기화 필요로 바꾸고 대여 정보를 비운다. 전후는 이력에 남는다', async () => {
    const stay = await person(4)
    const gone = await person(5)
    const a = await inUse('노트북 F', stay.id)
    const b = await inUse('노트북 G', gone.id)
    await prisma.asset.update({ where: { id: b.id }, data: { loanDueAt: dayToDate(shiftDays(today, 10)), loanApproverId: stay.id, loanReason: '출장' } })
    await lose(a.id)
    await lose(b.id)
    await leave(gone.id)
    await recover(a.id)
    await recover(b.id)
    expect(await row(a.id)).toMatchObject({ incidentStatus: 'NONE', opStatus: 'IN_USE', holderId: stay.id })
    expect(await row(b.id)).toMatchObject({ incidentStatus: 'NONE', opStatus: 'WIPE_REQUIRED', holderId: gone.id, loanDueAt: null, loanApproverId: null, loanReason: null })
    const ev = await prisma.assetEvent.findFirstOrThrow({ where: { assetId: b.id, type: 'LOST_DISMISS' } })
    expect(ev.before).toMatchObject({ opStatus: 'IN_USE', incidentStatus: 'LOST' })
    expect(ev.after).toMatchObject({ opStatus: 'WIPE_REQUIRED', incidentStatus: 'NONE' })
    // 되찾으면 다시 퇴사를 막는 자산이 된다(재직자의 사용 중)
    expect(await countLeaveBlockingAssets(su, stay.id)).toBe(1)
  })
})

describe('거절하는 동작', () => {
  it('회수 접수 · 수리 입고 · 초기화 완료 · 수리 완료 · 반입 기록 · 반입 연장 · 대여 연장을 사고 상태 거절로 막는다', async () => {
    const p = await person(6)
    const a = await inUse('노트북 H', p.id)
    await prisma.asset.update({
      where: { id: a.id },
      data: {
        carryOutAt: dayToDate(shiftDays(today, -5)), carryInDueAt: dayToDate(shiftDays(today, -1)), carryOutReason: 'TRIP', carryOutApproverId: p.id,
        loanDueAt: dayToDate(shiftDays(today, 5)), loanApproverId: p.id, loanReason: '출장',
      },
    })
    await lose(a.id)
    const denied = async (fn: () => Promise<unknown>) => {
      const e = await fn().catch((x: unknown) => x)
      expect(e).toBeInstanceOf(TransitionDenied)
      expect((e as TransitionDenied).incident).toBe('LOST')
    }
    await denied(() => runAction(admin, { id: a.id, action: 'RETURN' }))
    await denied(() => runAction(admin, { id: a.id, action: 'REPAIR_IN' }))
    await denied(() => recordCarryIn(admin, { id: a.id, inAt: today }))
    await denied(() => extendAssetCarry(admin, { id: a.id, dueAt: shiftDays(today, 20), reason: '연장' }))
    await denied(() => extendAssetLoan(admin, { id: a.id, dueAt: shiftDays(today, 20), reason: '연장' }))
    await prisma.asset.update({ where: { id: a.id }, data: { opStatus: 'WIPE_REQUIRED' } })
    await denied(() => runAction(admin, { id: a.id, action: 'WIPE_DONE' }))
    await prisma.asset.update({ where: { id: a.id }, data: { opStatus: 'REPAIR' } })
    await denied(() => runAction(admin, { id: a.id, action: 'REPAIR_OUT', repairTo: 'WIPE_REQUIRED' }))
    expect(await row(a.id)).toMatchObject({ opStatus: 'REPAIR', carryInDueAt: expect.any(Date) })
  })

  it('CSV 가져오기 — 분실 자산의 상태 변경 행은 같은 사고 상태 문장으로 오류다', async () => {
    const p = await person(7)
    const a = await inUse('노트북 I', p.id)
    await lose(a.id)
    const bytes = new TextEncoder().encode(toCsv(['자산번호', '운영 상태'], [[(await row(a.id)).assetNo, '초기화 필요']]))
    const { id } = await createImport(admin, { filename: 'assets.csv', bytes })
    const pv = await getImportPreview(admin, id)
    expect(JSON.stringify(pv)).toContain('분실 상태인 자산은 회수 접수할 수 없습니다')
    await applyImport(admin, { batchId: id, version: pv.batch.version }).catch(() => undefined)
    expect((await row(a.id)).opStatus).toBe('IN_USE')
  })
})

describe('만료와 지연 · 보안 위반 · 보안 지원 종료', () => {
  it('분실로 확정한 자산은 빠지고, 분실 의심 · 조사 중은 남는다', async () => {
    const p = await person(8)
    const soon = shiftDays(today, 10)
    const mk = (name: string) => inUse(name, p.id, { warrantyUntil: soon, osProduct: 'Windows', osRelease: '10-22h2' })
    const lost = await mk('분실 노트북')
    const sus = await mk('의심 노트북')
    const inv = await mk('조사 노트북')
    for (const a of [lost, sus, inv]) {
      await prisma.asset.update({
        where: { id: a.id },
        data: {
          loanDueAt: dayToDate(shiftDays(today, -2)), loanApproverId: p.id, loanReason: '출장',
          carryOutAt: dayToDate(shiftDays(today, -5)), carryInDueAt: dayToDate(shiftDays(today, -1)), carryOutReason: 'TRIP', carryOutApproverId: p.id,
        },
      })
    }
    await lose(lost.id)
    await report(sus.id)
    await prisma.asset.update({ where: { id: inv.id }, data: { incidentStatus: 'INVESTIGATING', incidentKind: 'LOSS' } })
    const keep = [sus.id, inv.id].sort()
    const ids = (xs: { assetId: string }[]) => xs.map((x) => x.assetId).sort()

    expect(ids(await listWarrantyDue(admin, 30))).toEqual(keep)
    expect(ids(await listLoanDue(admin))).toEqual(keep)
    expect(ids(await listCarryDue(admin))).toEqual(keep)
    const v = await listAssetViolationsTx(prisma, today)
    expect(ids(v.carry)).toEqual(keep)
    expect(ids(v.loan)).toEqual(keep)
    expect(ids((await listOsAssets(admin)).rows)).toEqual(keep)
    // 무상 수리 만료 목록(`?due=warranty`)도 같은 건수
    expect((await listAssetPage(admin, { dueWarranty: true })).total).toBe(2)
  })

  it('초기화 필요 — 오늘 할 일 건수 · 알림 · `exceptLost` 목록이 같고, 상태 필터는 운영 상태대로 분실 자산을 포함한다', async () => {
    const p = await person(9)
    const a = await inUse('노트북 J', p.id)
    const b = await inUse('노트북 K', p.id)
    await runAction(admin, { id: a.id, action: 'RETURN' })
    await runAction(admin, { id: b.id, action: 'RETURN' })
    await lose(a.id)
    expect((await countWipeRequired(admin)).total).toBe(1)
    expect((await listAssetPage(admin, { statuses: ['WIPE_REQUIRED'], exceptLost: true })).total).toBe(1)
    expect((await listAssetPage(admin, { statuses: ['WIPE_REQUIRED'] })).total).toBe(2)
  })

  it('초기화 필요였던 마지막 자산을 분실로 확정하면 남은 초기화 필요 알림을 처리 완료로 바꾼다', async () => {
    const p = await person(10)
    const a = await inUse('노트북 L', p.id)
    await runAction(admin, { id: a.id, action: 'RETURN' })
    const now = new Date()
    const even = dayIndex(kstToday(now)) % 2 === 0 ? now : new Date(now.getTime() + 86_400_000)
    await runWipeRequiredReminder(even)
    const open = () => prisma.notificationLog.count({ where: { kind: 'WIPE_REQUIRED', resolvedAt: null } })
    expect(await open()).toBe(1)
    await report(a.id)
    expect(await open()).toBe(1)
    await confirm(a.id)
    expect(await open()).toBe(0)
  })
})

describe('실사', () => {
  it('회차를 시작할 때 분실 자산을 빼고, 도중에 확정하면 확인 전 항목을 제외 수로 옮기며 마감해도 미확인이 아니다. 되찾으면 다시 대상이다', async () => {
    const p = await person(11)
    const before = await inUse('먼저 분실', p.id)
    const mid = await inUse('도중 분실', p.id)
    const back = await inUse('되찾을 노트북', p.id)
    await lose(before.id)
    expect((await listAuditTargetIds(admin)).sort()).toEqual([mid.id, back.id].sort())

    await createAuditRound(admin, { name: '연간 실사' })
    const r0 = (await findOpenAuditRound(admin))!
    expect([r0.total, r0.excluded, r0.excludedLost]).toEqual([2, 0, 0])
    await lose(mid.id)
    await lose(back.id)
    const r1 = (await findOpenAuditRound(admin))!
    expect([r1.total, r1.pending, r1.excluded, r1.excludedLost]).toEqual([0, 0, 0, 2])
    expect(await checkAuditByAssetNo(admin, { assetNo: (await row(mid.id)).assetNo })).toEqual({ result: 'NOT_TARGET' })

    await recover(back.id)
    const r2 = (await findOpenAuditRound(admin))!
    expect([r2.total, r2.pending, r2.excludedLost]).toEqual([1, 1, 1])

    expect(await closeAuditRound(su, { roundId: r2.id, version: r2.version })).toEqual({ missing: 1 })
    expect((await row(mid.id)).auditUnchecked).toBe(false)
    expect((await row(back.id)).auditUnchecked).toBe(true)
  })
})
