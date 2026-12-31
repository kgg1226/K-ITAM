// 보조저장매체 대여 · 연장(03-flows 28, 03-decisions 13-255, 리뷰 R-193).
// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Invalid, NotFound, TransitionDenied } from '@/core/domain/errors'
import { kstToday, shiftDays } from '@/core/domain/day'
import { createPerson } from '@/modules/directory/service'
import { createClass, updateClass } from '@/modules/classification/service'
import { listDueSoon } from '@/modules/expiry/service'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'
import { extendAssetLoan, getAsset, listAssetPage, registerAsset, runAction } from '../service'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const viewer: Ctx = asUser('u-viewer')
const blank = { attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null, serial: null }
const today = kstToday()

beforeEach(cleanDb)
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

/** 대분류 "저장매체"(표시) 아래 소분류 "USB 메모리" — 하위가 물려받는다. 따로 "노트북" 대분류(표시 없음) */
async function setup() {
  const top = await createClass(admin, { parentId: null, name: '저장매체', code: 'SM' })
  await updateClass(admin, { id: top.id, version: top.version, removableMedia: true })
  const usb = await createClass(admin, { parentId: top.id, name: 'USB 메모리', code: 'USB' })
  const nb = await createClass(admin, { parentId: null, name: '노트북', code: 'NB' })
  const holder = await createPerson(admin, { email: 'holder@example.com', name: '한지우', orgId: null, jobRoleId: null })
  const approver = await createPerson(admin, { email: 'approver@example.com', name: '서도윤', orgId: null, jobRoleId: null })
  const media = await registerAsset(admin, { name: '보안 USB 32GB', classId: usb.id, ...blank })
  const laptop = await registerAsset(admin, { name: 'Novabook 14', classId: nb.id, ...blank })
  return { usb, holder, approver, media, laptop }
}

const loanOf = (approverId: string, dueAt = shiftDays(today, 40)) => ({ approverId, reason: '외부 교육 자료 옮김', dueAt })

describe('배정 — 보조저장매체 표시 분류(물려받은 것까지)만 대여 세 칸을 받는다', () => {
  it('그 분류면 세 칸이 필수이고, 빠지거나 날짜가 오늘이면 막는다(자산은 그대로)', async () => {
    const s = await setup()
    await expect(runAction(admin, { id: s.media.id, action: 'ASSIGN', holderId: s.holder.id })).rejects.toThrow(new Invalid('승인자를 선택해야 합니다.'))
    await expect(runAction(admin, { id: s.media.id, action: 'ASSIGN', holderId: s.holder.id, loan: { ...loanOf(s.approver.id), reason: ' ' } }))
      .rejects.toThrow(new Invalid('사유를 입력해야 합니다.'))
    await expect(runAction(admin, { id: s.media.id, action: 'ASSIGN', holderId: s.holder.id, loan: loanOf(s.approver.id, today) }))
      .rejects.toThrow(new Invalid('오늘보다 뒤여야 합니다'))
    expect((await getAsset(admin, s.media.id)).opStatus).toBe('IN_STOCK')
  })

  it('맞으면 세 칸을 채우고 ASSIGN after 에 함께 남긴다 — 다른 분류는 칸을 받지 않는다', async () => {
    const s = await setup()
    const due = shiftDays(today, 40)
    await runAction(admin, { id: s.media.id, action: 'ASSIGN', holderId: s.holder.id, loan: loanOf(s.approver.id, due) })
    const row = await prisma.asset.findUniqueOrThrow({ where: { id: s.media.id } })
    expect([row.loanApproverId, row.loanReason]).toEqual([s.approver.id, '외부 교육 자료 옮김'])
    const ev = await prisma.assetEvent.findFirstOrThrow({ where: { assetId: s.media.id, type: 'ASSIGN' } })
    expect(ev.after).toMatchObject({ loanApproverId: s.approver.id, loanReason: '외부 교육 자료 옮김', loanDueAt: due })
    const d = await getAsset(admin, s.media.id)
    expect(d.removable).toBe(true)
    expect(d.loan).toEqual({ dueAt: due, extendCount: 0 })

    // 표시 없는 분류 — 칸을 보내도 무시하고 비운다
    await runAction(admin, { id: s.laptop.id, action: 'ASSIGN', holderId: s.holder.id, loan: loanOf(s.approver.id) })
    const lap = await prisma.asset.findUniqueOrThrow({ where: { id: s.laptop.id } })
    expect([lap.loanApproverId, lap.loanReason, lap.loanDueAt]).toEqual([null, null, null])
    expect((await getAsset(admin, s.laptop.id)).loan).toBeNull()
  })

  it('회수하면 대여 세 칸을 비운다', async () => {
    const s = await setup()
    await runAction(admin, { id: s.media.id, action: 'ASSIGN', holderId: s.holder.id, loan: loanOf(s.approver.id) })
    await runAction(admin, { id: s.media.id, action: 'RETURN' })
    const row = await prisma.asset.findUniqueOrThrow({ where: { id: s.media.id } })
    expect([row.loanApproverId, row.loanReason, row.loanDueAt]).toEqual([null, null, null])
  })
})

describe('대여 연장 — 반납 예정일만 바꾸고 LOAN_EXTEND 를 같은 트랜잭션에 남긴다', () => {
  it('두 번 연장하면 이력 둘 · 연장 2회, 승인자 · 사유는 그대로', async () => {
    const s = await setup()
    const due = shiftDays(today, 10)
    await runAction(admin, { id: s.media.id, action: 'ASSIGN', holderId: s.holder.id, loan: loanOf(s.approver.id, due) })
    const d1 = shiftDays(today, 60)
    const d2 = shiftDays(today, 90)
    await extendAssetLoan(admin, { id: s.media.id, dueAt: d1, reason: '교육 일정 늘어남' })
    await extendAssetLoan(admin, { id: s.media.id, dueAt: d2, reason: '추가 과정' })
    const evs = await prisma.assetEvent.findMany({ where: { assetId: s.media.id, type: 'LOAN_EXTEND' }, orderBy: { seq: 'asc' } })
    expect(evs.map((e) => [e.before, e.after, e.note])).toEqual([
      [{ loanDueAt: due }, { loanDueAt: d1 }, '교육 일정 늘어남'],
      [{ loanDueAt: d1 }, { loanDueAt: d2 }, '추가 과정'],
    ])
    const d = await getAsset(admin, s.media.id)
    expect(d.loan).toEqual({ dueAt: d2, extendCount: 2 })
    expect(d.events.find((e) => e.type === 'LOAN_EXTEND')?.loanExtend).toEqual({ from: d1, to: d2, reason: '추가 과정' })
    const row = await prisma.asset.findUniqueOrThrow({ where: { id: s.media.id } })
    expect([row.loanApproverId, row.loanReason]).toEqual([s.approver.id, '외부 교육 자료 옮김'])
  })

  it('새 날짜가 지금 예정일보다 뒤가 아니거나 사유가 없으면 막고, 아무것도 남기지 않는다', async () => {
    const s = await setup()
    const due = shiftDays(today, 10)
    await runAction(admin, { id: s.media.id, action: 'ASSIGN', holderId: s.holder.id, loan: loanOf(s.approver.id, due) })
    await expect(extendAssetLoan(admin, { id: s.media.id, dueAt: due, reason: '연장' })).rejects.toThrow(new Invalid('지금 예정일보다 뒤여야 합니다'))
    await expect(extendAssetLoan(admin, { id: s.media.id, dueAt: shiftDays(today, 30), reason: '' })).rejects.toThrow(Invalid)
    expect(await prisma.assetEvent.count({ where: { assetId: s.media.id, type: 'LOAN_EXTEND' } })).toBe(0)
  })

  it('대여 중이 아니면 막는다 — 회수한 매체 · 표시 없는 자산', async () => {
    const s = await setup()
    await runAction(admin, { id: s.media.id, action: 'ASSIGN', holderId: s.holder.id, loan: loanOf(s.approver.id) })
    await runAction(admin, { id: s.media.id, action: 'RETURN' })
    await expect(extendAssetLoan(admin, { id: s.media.id, dueAt: shiftDays(today, 90), reason: '연장' })).rejects.toThrow(TransitionDenied)
    await runAction(admin, { id: s.laptop.id, action: 'ASSIGN', holderId: s.holder.id })
    await expect(extendAssetLoan(admin, { id: s.laptop.id, dueAt: shiftDays(today, 90), reason: '연장' })).rejects.toThrow(TransitionDenied)
  })

  it('권한은 배정과 같다 — 수정 권한이 없으면 없는 자산처럼 404', async () => {
    const s = await setup()
    await runAction(admin, { id: s.media.id, action: 'ASSIGN', holderId: s.holder.id, loan: loanOf(s.approver.id) })
    await expect(extendAssetLoan(viewer, { id: s.media.id, dueAt: shiftDays(today, 90), reason: '연장' })).rejects.toThrow(NotFound)
    expect(await prisma.assetEvent.count({ where: { assetId: s.media.id, type: 'LOAN_EXTEND' } })).toBe(0)
  })
})

describe('반납 알림 · 관리대장', () => {
  it('곧 만료 "반납" — 30일 안이거나 지난 대여만, 회수하면 빠진다', async () => {
    const s = await setup()
    await runAction(admin, { id: s.media.id, action: 'ASSIGN', holderId: s.holder.id, loan: loanOf(s.approver.id, shiftDays(today, 5)) })
    expect((await listDueSoon(admin)).filter((r) => r.kind === 'LOAN').map((r) => [r.id, r.days])).toEqual([[s.media.id, 5]])
    await runAction(admin, { id: s.media.id, action: 'RETURN' })
    expect((await listDueSoon(admin)).filter((r) => r.kind === 'LOAN')).toEqual([])
  })

  it('?media=1 — 보조저장매체 표시 분류(하위 포함)의 자산만', async () => {
    const s = await setup()
    const page = await listAssetPage(admin, { media: true })
    expect(page.rows.map((r) => r.id)).toEqual([s.media.id])
  })

  it('없는 자산 연장은 404', async () => {
    await expect(extendAssetLoan(admin, { id: '00000000-0000-4000-8000-000000000000', dueAt: shiftDays(today, 9), reason: 'x' })).rejects.toThrow(NotFound)
  })
})
