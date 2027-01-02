// 회수한 기기의 수리(docs/flows/lifecycle "회수한 기기의 수리", 03-decisions 13-435 · 리뷰 R-394).
// 회수 접수한 뒤 수리 입고한 기기는 수리를 마쳐도 초기화 필요로만 가고, 수리 중이어도 퇴사를 막지 않는다.
// 자산 목록의 일괄 처리는 자산마다 같은 동작 api(`runAction`)를 부르므로 여기의 거절이 그대로 실패 줄이 된다.
// DB 를 쓰는 테스트다. npm run test:db 로 돌린다. 이름 · 이메일은 지어낸 값만.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict } from '@/core/domain/errors'
import { kstToday, shiftDays } from '@/core/domain/day'
import { toCsv } from '@/core/domain/csv/write'
import { changePersonStatus, countLeaveBlockingAssets, createOrg, createPerson } from '@/modules/directory/service'
import { createClass, updateClass } from '@/modules/classification/service'
import { applyImport, createImport, getImportPreview } from '@/modules/integrity/service'
import { OLD_ADMIN, asCtx, asSuper } from '@/tests/ctx'
import { getAsset, listLeaveAssets, registerAsset, runAction } from '../service'

const admin: Ctx = asCtx('u-rr-admin', OLD_ADMIN)
const su: Ctx = asSuper('u-rr-super')
const today = kstToday()
const WIPE_ONLY = '이미 회수했거나 사용자가 없는 자산은 초기화 필요로만 변경할 수 있습니다.'

beforeEach(cleanDb)
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

async function world() {
  const nb = await createClass(admin, { parentId: null, name: '노트북', code: 'NB' })
  const sm = await createClass(admin, { parentId: null, name: '저장매체', code: 'SM' })
  await updateClass(admin, { id: sm.id, version: sm.version, removableMedia: true })
  const holder = await createPerson(admin, { email: 'rr-holder@example.com', name: '윤하람', orgId: null, jobRoleId: null })
  const approver = await createPerson(admin, { email: 'rr-approver@example.com', name: '백서진', orgId: null, jobRoleId: null })
  const reg = (name: string, classId: string, serial: string) => registerAsset(admin, {
    name, classId, serial, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })
  const laptop = await reg('Novabook 14', nb.id, 'RR-NB-1')
  const usb = await reg('보안 USB 64GB', sm.id, 'RR-SM-1')
  return { nb, holder, approver, laptop, usb }
}

const act = (id: string, action: 'RETURN' | 'WIPE_DONE' | 'REPAIR_IN') => runAction(admin, { id, action })
const out = (id: string, repairTo: 'IN_USE' | 'WIPE_REQUIRED') => runAction(admin, { id, action: 'REPAIR_OUT', repairTo })
const row = (id: string) => prisma.asset.findUniqueOrThrow({ where: { id } })
const leave = async (id: string) => changePersonStatus(su, {
  id, version: (await prisma.person.findUniqueOrThrow({ where: { id } })).version, status: 'LEFT', retainUntil: shiftDays(today, 365),
})
const loan = (approverId: string) => ({ approverId, reason: '외부 교육 자료 옮김', dueAt: shiftDays(today, 30) })

describe('회수 접수한 뒤 수리 입고한 기기', () => {
  it('회수 접수 → 퇴사 → 수리 입고 → 수리 완료: 사용 중으로는 거절, 초기화 필요로는 간다(사용자는 초기화 완료까지 유지)', async () => {
    const w = await world()
    await runAction(admin, { id: w.laptop.id, action: 'ASSIGN', holderId: w.holder.id })
    await act(w.laptop.id, 'RETURN')
    await leave(w.holder.id)
    await act(w.laptop.id, 'REPAIR_IN')
    expect(await row(w.laptop.id)).toMatchObject({ opStatus: 'REPAIR', repairAfterReturn: true, holderId: w.holder.id })
    expect((await getAsset(admin, w.laptop.id)).repairAfterReturn).toBe(true)

    await expect(out(w.laptop.id, 'IN_USE')).rejects.toThrow(new Conflict(WIPE_ONLY))
    expect(await row(w.laptop.id)).toMatchObject({ opStatus: 'REPAIR', repairAfterReturn: true })

    await out(w.laptop.id, 'WIPE_REQUIRED')
    expect(await row(w.laptop.id)).toMatchObject({ opStatus: 'WIPE_REQUIRED', repairAfterReturn: false, holderId: w.holder.id })
    const ev = await prisma.assetEvent.findFirstOrThrow({ where: { assetId: w.laptop.id, type: 'REPAIR_OUT' } })
    expect(ev.before).toMatchObject({ repairAfterReturn: true })
    expect(ev.after).toMatchObject({ repairAfterReturn: false })
  })

  it('재직자의 회수한 기기가 수리 중이어도 퇴사를 막지 않고 "회수할 자산" 에도 보이지 않는다', async () => {
    const w = await world()
    await runAction(admin, { id: w.laptop.id, action: 'ASSIGN', holderId: w.holder.id })
    await act(w.laptop.id, 'RETURN')
    await act(w.laptop.id, 'REPAIR_IN')
    expect(await countLeaveBlockingAssets(su, w.holder.id)).toBe(0)
    expect(await listLeaveAssets(su, w.holder.id)).toEqual([])
    await leave(w.holder.id)
    expect((await prisma.person.findUniqueOrThrow({ where: { id: w.holder.id } })).status).toBe('LEFT')
  })

  it('회수하지 않고 수리 입고한 자산은 지금처럼 퇴사를 막고, 수리 완료 · 반납으로 사용자에게 돌아간다', async () => {
    const w = await world()
    await runAction(admin, { id: w.laptop.id, action: 'ASSIGN', holderId: w.holder.id })
    await act(w.laptop.id, 'REPAIR_IN')
    expect(await row(w.laptop.id)).toMatchObject({ repairAfterReturn: false })
    expect(await countLeaveBlockingAssets(su, w.holder.id)).toBe(1)
    expect((await listLeaveAssets(su, w.holder.id))?.map((a) => a.send)).toEqual([{ action: 'REPAIR_OUT', repairTo: 'WIPE_REQUIRED' }])
    await expect(leave(w.holder.id)).rejects.toThrow(Conflict)
    await out(w.laptop.id, 'IN_USE')
    expect(await row(w.laptop.id)).toMatchObject({ opStatus: 'IN_USE', holderId: w.holder.id })
  })

  it('공용 자산도 수리 완료 · 반납으로 사용 조직에 돌아가고, 사용자가 없는 재고는 같은 문장으로 거절한다', async () => {
    const w = await world()
    const org = await createOrg(admin, { parentId: null, name: '재무팀' })
    await runAction(admin, { id: w.laptop.id, action: 'ASSIGN', sharedOrgId: org.id })
    await act(w.laptop.id, 'REPAIR_IN')
    await out(w.laptop.id, 'IN_USE')
    expect(await row(w.laptop.id)).toMatchObject({ opStatus: 'IN_USE', sharedOrgId: org.id })

    await act(w.usb.id, 'REPAIR_IN')
    await expect(out(w.usb.id, 'IN_USE')).rejects.toThrow(new Conflict(WIPE_ONLY))
  })
})

describe('보조저장매체 대여', () => {
  it('대여 → 회수 접수 → 수리 → 수리 완료: 승인자 · 반납 예정일 없이 사용 중이 되지 않는다', async () => {
    const w = await world()
    await runAction(admin, { id: w.usb.id, action: 'ASSIGN', holderId: w.holder.id, loan: loan(w.approver.id) })
    await act(w.usb.id, 'RETURN')
    await act(w.usb.id, 'REPAIR_IN')
    await expect(out(w.usb.id, 'IN_USE')).rejects.toThrow(new Conflict(WIPE_ONLY))
    expect(await row(w.usb.id)).toMatchObject({ opStatus: 'REPAIR', loanApproverId: null, loanDueAt: null })
  })

  it('대여 → 수리 입고 → 수리 완료 · 회수 → 초기화 완료: 대여 정보가 남지 않는다', async () => {
    const w = await world()
    await runAction(admin, { id: w.usb.id, action: 'ASSIGN', holderId: w.holder.id, loan: loan(w.approver.id) })
    await act(w.usb.id, 'REPAIR_IN')
    expect(await row(w.usb.id)).toMatchObject({ repairAfterReturn: false, loanApproverId: w.approver.id })
    await out(w.usb.id, 'WIPE_REQUIRED')
    expect(await row(w.usb.id)).toMatchObject({ opStatus: 'WIPE_REQUIRED', loanApproverId: null, loanReason: null, loanDueAt: null })
    await act(w.usb.id, 'WIPE_DONE')
    expect(await row(w.usb.id)).toMatchObject({ opStatus: 'IN_STOCK', holderId: null, loanApproverId: null, loanReason: null, loanDueAt: null })
  })
})

describe('CSV 가져오기', () => {
  it('회수한 기기를 사용 중으로 적은 행은 미리보기에서 오류이고 적용해도 바뀌지 않는다', async () => {
    const w = await world()
    await runAction(admin, { id: w.laptop.id, action: 'ASSIGN', holderId: w.holder.id })
    await act(w.laptop.id, 'RETURN')
    await act(w.laptop.id, 'REPAIR_IN')
    const a = await row(w.laptop.id)
    const bytes = new TextEncoder().encode(toCsv(['자산번호', '운영 상태'], [[a.assetNo, '사용 중']]))
    const { id } = await createImport(admin, { filename: 'assets.csv', bytes })
    const p = await getImportPreview(admin, id)
    expect(p.rows).toHaveLength(1)
    expect(p.rows[0]).toMatchObject({ kind: 'ERROR', errors: [WIPE_ONLY] })
    await applyImport(admin, { batchId: id, version: p.batch.version }).catch(() => undefined)
    expect(await row(w.laptop.id)).toMatchObject({ opStatus: 'REPAIR', repairAfterReturn: true })
  })
})

describe('DB 검사 제약', () => {
  it('수리 중이 아닌 자산에는 회수한 상태를 저장할 수 없다', async () => {
    const w = await world()
    await expect(prisma.asset.update({ where: { id: w.laptop.id }, data: { repairAfterReturn: true } })).rejects.toThrow()
  })
})
