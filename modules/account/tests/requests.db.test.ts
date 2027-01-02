// 관리 책임자와 할당 · 해제 요청(단계 U-5, 03-flows 21, 03-decisions 8-3 · 8-4). DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 완료 조건 — 맡지 않은 소프트웨어의 요청 처리는 404, 관리 책임자가 처리하면 최고 관리자 알림함에 한 건 · `software` 권한자가
// 처리하면 없음, 요청 · 계정 · 이력 가운데 하나가 실패하면 셋 다 되돌아간다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import { ctxOfUser } from '@/core/app/access/perms'
import { listLoginAccounts } from '@/core/app/access/login-accounts'
import { listLedgerUsersForExport } from '@/core/app/access/ledger-users'
import { asCtx, asSuper, withVisibility } from '@/tests/ctx'
import { tabsOf } from '@/core/slots'
import {
  assignSoftwareManager, cancelAccountRequest, cancelSoftwareManagerTransfer, confirmSoftwareManager, createAccountRequest, getRequestBox,
  getSoftware, handleAccountRequest, listAccessRecords, listSoftware, recordAccess, rejectSoftwareManager, releaseAccount,
  assignSharedResponsible, cancelSharedResponsibleTransfer, confirmSharedResponsible, listAccounts, rejectSharedResponsible,
  assignAccount,
} from '../service'
import { createAttachment, deleteAttachment } from '@/modules/lifecycle/service'

const tag = `req-${Date.now().toString(36)}`
const SU = `${tag}-su`
const MG = `${tag}-mg`
const US = `${tag}-us`

let mgr: { id: string }
let user: { id: string }
let nobody: { id: string }
let sw: { id: string; plans: { id: string }[] }
let su: Ctx
let mgCtx: Ctx
let usCtx: Ctx

async function account(id: string, role: 'USER' | 'SUPERADMIN', personId: string | null) {
  await prisma.user.upsert({
    where: { id },
    create: { id, name: id, email: `${id}@example.com`, role, personId },
    update: { role, personId },
  })
}

const ctxOf = (id: string, personId: string | null, role: 'USER' | 'SUPERADMIN' = 'USER') =>
  ctxOfUser(prisma, { id, role, personId, email: `${id}@example.com` })

/** 그 계정의 알림함에 들어온 종류 */
const inbox = async (userId: string) =>
  (await prisma.notificationInbox.findMany({ where: { userId }, include: { notification: { select: { kind: true, body: true } } } }))
    .map((r) => r.notification)

// user 는 cleanDb 가 지우지 않는다(시드 계정을 남긴다) — 이 파일이 만든 계정은 직접 지운다
const dropMine = () => prisma.user.deleteMany({ where: { id: { startsWith: tag } } })

/** 그 종류 · 대상 알림의 처리 완료 여부(03-decisions 13-28) — 만든 순서대로 */
const resolvedOf = async (kind: string, targetId: string) =>
  (await prisma.notificationLog.findMany({ where: { kind, targetId }, orderBy: { createdAt: 'asc' }, select: { resolvedAt: true } }))
    .map((n) => n.resolvedAt !== null)

beforeEach(async () => {
  await cleanDb()
  await dropMine()
  mgr = await prisma.person.create({ data: { email: `${tag}-mgp@example.com`, name: '맡은사람' }, select: { id: true } })
  user = await prisma.person.create({ data: { email: `${tag}-usp@example.com`, name: '요청한사람' }, select: { id: true } })
  nobody = await prisma.person.create({ data: { email: `${tag}-nop@example.com`, name: '계정없음' }, select: { id: true } })
  await account(SU, 'SUPERADMIN', null)
  await account(MG, 'USER', mgr.id)
  await account(US, 'USER', user.id)
  sw = await prisma.software.create({
    data: { name: `${tag}-sw`, type: 'SAAS', plans: { create: [{ name: '표준', seatTotal: 5 }] } },
    select: { id: true, plans: { select: { id: true } } },
  })
  su = asSuper(SU)
  mgCtx = await ctxOf(MG, mgr.id)
  usCtx = await ctxOf(US, user.id)
})

afterAll(async () => {
  await cleanDb()
  await dropMine()
  await prisma.$disconnect()
})

/** 최고 관리자가 지정하고 받는 사람이 확인한 상태로 만든다 */
async function makeManager() {
  await assignSoftwareManager(su, { softwareId: sw.id, personId: mgr.id, reason: '테스트 — 지정' })
  await confirmSoftwareManager(mgCtx, { softwareId: sw.id })
}

describe('관리 책임자 지정과 이관 확인(03-decisions 8-3)', () => {
  it('지정은 이관 대기에 넣고 받는 사람에게 알린다 — 확인해야 맡고, 기록은 permission_change 와 객체 이력에 남는다', async () => {
    await assignSoftwareManager(su, { softwareId: sw.id, personId: mgr.id, reason: '디자인팀 도구 담당' })
    let row = await prisma.software.findUniqueOrThrow({ where: { id: sw.id } })
    expect([row.managerId, row.managerPendingId]).toEqual([null, mgr.id])
    expect((await inbox(MG)).map((n) => n.kind)).toEqual(['MANAGER_TRANSFER'])
    expect((await inbox(SU)).map((n) => n.kind)).toEqual([])
    // 확인 전에는 맡지 않는다
    // `seePlanPrice` 는 플랜 단가 공개 범위(`software.planPrice`)다 — 맡기 전의 일반 임직원에게는 숨김이다(리뷰 R-37 에서 더한 칸)
    expect((await getSoftware(mgCtx, sw.id)).can).toEqual({ manage: false, assignManager: false, acceptManager: true, seePlanPrice: false })
    expect(await resolvedOf('MANAGER_TRANSFER', sw.id)).toEqual([false])
    // 누르면 그 소프트웨어 상세로(03-decisions 13-29)
    expect((await prisma.notificationLog.findFirstOrThrow({ where: { kind: 'MANAGER_TRANSFER' } })).href).toBe(`/software/${sw.id}`)

    await confirmSoftwareManager(mgCtx, { softwareId: sw.id })
    // 이관 확인이 같은 트랜잭션에서 이관 요청 알림을 처리 완료로(03-decisions 13-28)
    expect(await resolvedOf('MANAGER_TRANSFER', sw.id)).toEqual([true])
    row = await prisma.software.findUniqueOrThrow({ where: { id: sw.id } })
    expect([row.managerId, row.managerPendingId]).toEqual([mgr.id, null])
    const steps = await prisma.permissionChange.findMany({ where: { kind: 'MANAGER' }, orderBy: { at: 'asc' } })
    expect(steps.map((s) => [(s.after as { step: string }).step, s.changedBy])).toEqual([['요청', SU], ['확인', MG]])
    expect(await prisma.changeLog.count({ where: { type: 'SOFTWARE_MANAGER_CHANGE', entityId: sw.id } })).toBe(1)
    expect((await getSoftware(mgCtx, sw.id)).can.manage).toBe(true)
  })

  it('막는 것 — 최고 관리자만 지정, 로그인 계정이 없는 사람은 지정 못 함, 지정된 본인만 확인', async () => {
    await expect(assignSoftwareManager(asCtx('x', { software: 3 }), { softwareId: sw.id, personId: mgr.id, reason: 'r' }))
      .rejects.toBeInstanceOf(NotFound)
    await expect(assignSoftwareManager(su, { softwareId: sw.id, personId: nobody.id, reason: 'r' })).rejects.toBeInstanceOf(Conflict)
    await expect(assignSoftwareManager(su, { softwareId: sw.id, personId: mgr.id, reason: '  ' })).rejects.toBeInstanceOf(Invalid)
    await assignSoftwareManager(su, { softwareId: sw.id, personId: mgr.id, reason: 'r' })
    await expect(confirmSoftwareManager(usCtx, { softwareId: sw.id })).rejects.toBeInstanceOf(NotFound)
  })

  it('거절하면 대기를 비우고 최고 관리자에게 알린다 — 최고 관리자는 대기 중인 지정을 거둘 수 있다', async () => {
    await assignSoftwareManager(su, { softwareId: sw.id, personId: mgr.id, reason: 'r' })
    await rejectSoftwareManager(mgCtx, { softwareId: sw.id, note: '업무 과다' })
    expect((await prisma.software.findUniqueOrThrow({ where: { id: sw.id } })).managerPendingId).toBeNull()
    expect((await inbox(SU)).map((n) => n.kind)).toEqual(['MANAGER_ACTION'])

    await assignSoftwareManager(su, { softwareId: sw.id, personId: user.id, reason: 'r2' })
    await cancelSoftwareManagerTransfer(su, { softwareId: sw.id, reason: '잘못 지정' })
    expect((await prisma.software.findUniqueOrThrow({ where: { id: sw.id } })).managerPendingId).toBeNull()
    const steps = (await prisma.permissionChange.findMany({ where: { kind: 'MANAGER' }, orderBy: { at: 'asc' } }))
      .map((s) => (s.after as { step: string }).step)
    expect(steps).toEqual(['요청', '거절', '요청', '취소'])
  })

  it('최고 관리자 설정 — 관리 책임자만 맡은 사람이 관리 권한이 있는 사람 목록에 "{소프트웨어} 관리 책임자" 로 오른다', async () => {
    await makeManager()
    const row = (await listLoginAccounts(su)).rows.find((h) => h.userId === MG)
    expect(row?.tags).toEqual([`${tag}-sw 관리 책임자`])
    // "K-ITAM 사용자 · 권한" 의 근거 칸에도 맡은 객체가 오른다(13-390 ③)
    expect((await listLedgerUsersForExport(su, 1000)).find((r) => r.basis.some((b) => b.kind === 'manager' && b.label === `${tag}-sw`))).toBeTruthy()
  })

  it('맡은 사람이 퇴사하면 목록의 "재지정 필요" 거르기에 걸린다(05-questions U5-7 (나))', async () => {
    await makeManager()
    const editor = asCtx('editor', { software: 1 })
    expect(await listSoftware(editor, { managerLeft: true })).toEqual([])
    await prisma.person.update({ where: { id: mgr.id }, data: { status: 'LEFT' } })
    expect((await listSoftware(editor, { managerLeft: true })).map((s) => s.id)).toEqual([sw.id])
  })
})

describe('할당 · 해제 요청(03-flows 21)', () => {
  it('요청은 그 소프트웨어의 관리 책임자에게 간다 — 관리 책임자가 없으면 최고 관리자에게', async () => {
    await createAccountRequest(usCtx, { softwareId: sw.id, kind: 'ASSIGN', planId: sw.plans[0]!.id, reason: '신규 프로젝트' })
    expect((await inbox(SU)).map((n) => n.kind)).toEqual(['ACCOUNT_REQUEST'])
    await prisma.accountRequest.deleteMany()

    await makeManager()
    await prisma.notificationInbox.deleteMany()
    await createAccountRequest(usCtx, { softwareId: sw.id, kind: 'ASSIGN', reason: '신규 프로젝트' })
    expect((await inbox(MG)).map((n) => n.kind)).toEqual(['ACCOUNT_REQUEST'])
    expect((await inbox(SU)).map((n) => n.kind)).toEqual([])
    // 같은 요청은 대기 중에 하나뿐이다
    await expect(createAccountRequest(usCtx, { softwareId: sw.id, kind: 'ASSIGN' })).rejects.toBeInstanceOf(Conflict)
  })

  it('맡지 않은 소프트웨어의 요청을 처리하려 하면 404 다', async () => {
    const other = await prisma.person.create({ data: { email: `${tag}-op@example.com`, name: '남' }, select: { id: true } })
    await prisma.software.update({ where: { id: sw.id }, data: { managerId: other.id } })
    const { id } = await createAccountRequest(usCtx, { softwareId: sw.id, kind: 'ASSIGN', planId: sw.plans[0]!.id })
    await expect(handleAccountRequest(mgCtx, { id, action: 'APPROVE' })).rejects.toBeInstanceOf(NotFound)
    expect((await prisma.accountRequest.findUniqueOrThrow({ where: { id } })).status).toBe('PENDING')
  })

  it('관리 책임자가 처리하면 계정 · 요청 · 이력이 함께 바뀌고 최고 관리자 알림함에 한 건 — software 권한자는 0건', async () => {
    await makeManager()
    const { id } = await createAccountRequest(usCtx, { softwareId: sw.id, kind: 'ASSIGN', planId: sw.plans[0]!.id })
    await prisma.notificationInbox.deleteMany()

    expect(await resolvedOf('ACCOUNT_REQUEST', sw.id)).toEqual([false])
    await handleAccountRequest(mgCtx, { id, action: 'APPROVE' })
    const req = await prisma.accountRequest.findUniqueOrThrow({ where: { id } })
    expect([req.status, req.handledBy]).toEqual(['DONE', MG])
    // 열린 요청이 0건 — 할당·해제 요청 알림이 처리 완료(03-decisions 13-28)
    expect(await resolvedOf('ACCOUNT_REQUEST', sw.id)).toEqual([true])
    const acc = await prisma.softwareAccount.findFirstOrThrow({ where: { personId: user.id, softwareId: sw.id } })
    // 로그인 아이디의 기본값은 그 사람의 이메일이다(05-questions U5-5)
    expect([acc.loginId, acc.consumesSeat, acc.isAdmin]).toEqual([`${tag}-usp@example.com`, true, false])
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'ACCOUNT_ASSIGN', entityId: acc.id } })
    expect(log.after).toMatchObject({ byManager: true, requestId: id, path: '소프트웨어 상세 › 할당·해제 요청' })
    expect((await inbox(SU)).map((n) => n.kind)).toEqual(['MANAGER_ACTION'])

    // software 수정 권한으로 처리하면 보고하지 않는다 — 이미 위임받은 사람이다
    await prisma.notificationInbox.deleteMany()
    const { id: id2 } = await createAccountRequest(usCtx, { softwareId: sw.id, kind: 'RELEASE', accountId: acc.id })
    await prisma.notificationInbox.deleteMany()
    await handleAccountRequest(asCtx('editor', { software: 2 }), { id: id2, action: 'APPROVE' })
    expect((await prisma.softwareAccount.findUniqueOrThrow({ where: { id: acc.id } })).status).toBe('RELEASED')
    expect((await inbox(SU)).map((n) => n.kind)).toEqual([])
  })

  it('요청 · 계정 · 이력 가운데 하나가 실패하면 셋 다 되돌아간다 — 같은 플랜 계정이 이미 있는 사람', async () => {
    await makeManager()
    const { id } = await createAccountRequest(usCtx, { softwareId: sw.id, kind: 'ASSIGN', planId: sw.plans[0]!.id })
    // 요청 뒤에 누군가 같은 플랜 계정을 먼저 만들었다 — 부분 유니크가 처리의 계정 만들기를 막는다
    await prisma.softwareAccount.create({ data: { softwareId: sw.id, planId: sw.plans[0]!.id, personId: user.id } })
    const logsBefore = await prisma.changeLog.count()
    await prisma.notificationInbox.deleteMany()

    await expect(handleAccountRequest(mgCtx, { id, action: 'APPROVE' })).rejects.toBeInstanceOf(Conflict)
    expect((await prisma.accountRequest.findUniqueOrThrow({ where: { id } })).status).toBe('PENDING')
    expect(await prisma.softwareAccount.count({ where: { personId: user.id } })).toBe(1)
    expect(await prisma.changeLog.count()).toBe(logsBefore)
    expect((await inbox(SU)).map((n) => n.kind)).toEqual([])
    // 처리 완료 표시도 함께 되돌아간다 — 같은 트랜잭션(03-decisions 13-28, 절대 규칙 6)
    expect(await resolvedOf('ACCOUNT_REQUEST', sw.id)).toEqual([false])
  })

  it('할당·해제 요청 알림은 그 소프트웨어의 열린 요청이 0건일 때 처리 완료 — 한 건을 닫았다고 남은 요청이 숨지 않는다(03-flows 17)', async () => {
    await makeManager()
    const other = await prisma.person.create({ data: { email: `${tag}-us2p@example.com`, name: '둘째' }, select: { id: true } })
    await account(`${tag}-us2`, 'USER', other.id)
    const us2 = await ctxOf(`${tag}-us2`, other.id)
    const { id: first } = await createAccountRequest(usCtx, { softwareId: sw.id, kind: 'ASSIGN', planId: sw.plans[0]!.id })
    const { id: second } = await createAccountRequest(us2, { softwareId: sw.id, kind: 'ASSIGN', planId: sw.plans[0]!.id })
    expect(await resolvedOf('ACCOUNT_REQUEST', sw.id)).toEqual([false, false])

    await handleAccountRequest(mgCtx, { id: first, action: 'REJECT', note: '이번 분기 좌석 없음' })
    expect(await resolvedOf('ACCOUNT_REQUEST', sw.id)).toEqual([false, false])
    await cancelAccountRequest(us2, { id: second })
    expect(await resolvedOf('ACCOUNT_REQUEST', sw.id)).toEqual([true, true])
  })

  it('자기 요청은 처리 사유가 있어야 하고, 처리 내역 알림에 "자기 요청 처리" 와 사유가 함께 간다(03-decisions 8-4)', async () => {
    await makeManager()
    const { id } = await createAccountRequest(mgCtx, { softwareId: sw.id, kind: 'ASSIGN', planId: sw.plans[0]!.id })
    await expect(handleAccountRequest(mgCtx, { id, action: 'APPROVE' })).rejects.toBeInstanceOf(Invalid)
    await prisma.notificationInbox.deleteMany()
    await handleAccountRequest(mgCtx, { id, action: 'APPROVE', note: '본인 업무 — 팀장 승인' })
    const [n] = await inbox(SU)
    expect(n!.kind).toBe('MANAGER_ACTION')
    expect(n!.body).toContain('자기 요청 처리 — 사유: 본인 업무 — 팀장 승인')
  })

  it('거절하면 요청이 끝나고 이력이 남는다 — 상자에는 처리하는 사람에게만 대기 요청이, 요청한 사람에게는 상태가 보인다', async () => {
    await makeManager()
    const { id } = await createAccountRequest(usCtx, { softwareId: sw.id, kind: 'ASSIGN' })
    const box = await getRequestBox(mgCtx, sw.id)
    expect([box.canManage, box.pending.map((p) => p.personName)]).toEqual([true, ['요청한사람']])
    const mine = await getRequestBox(usCtx, sw.id)
    expect([mine.canManage, mine.pending, mine.mine.map((m) => m.status)]).toEqual([false, [], ['PENDING']])

    await handleAccountRequest(mgCtx, { id, action: 'REJECT', note: '좌석 부족' })
    expect((await prisma.accountRequest.findUniqueOrThrow({ where: { id } })).status).toBe('REJECTED')
    expect(await prisma.changeLog.count({ where: { type: 'ACCOUNT_REQUEST_REJECT', entityId: id } })).toBe(1)
    expect((await getRequestBox(usCtx, sw.id)).mine.map((m) => [m.status, m.handleNote])).toEqual([['REJECTED', '좌석 부족']])
  })

  it('자기 대기 요청만 취소한다 — 남의 것 · 끝난 것은 404, 사람과 이어지지 않은 계정은 보내지 못한다(05-questions U5-8)', async () => {
    await makeManager()
    const { id } = await createAccountRequest(usCtx, { softwareId: sw.id, kind: 'ASSIGN' })
    await expect(cancelAccountRequest(mgCtx, { id })).rejects.toBeInstanceOf(NotFound)
    await expect(cancelAccountRequest(asSuper(SU, null), { id })).rejects.toBeInstanceOf(NotFound)
    await cancelAccountRequest(usCtx, { id })
    expect((await prisma.accountRequest.findUniqueOrThrow({ where: { id } })).status).toBe('CANCELLED')
    expect(await prisma.changeLog.count({ where: { type: 'ACCOUNT_REQUEST_CANCEL', entityId: id } })).toBe(1)
    await expect(cancelAccountRequest(usCtx, { id })).rejects.toBeInstanceOf(NotFound)
    // 취소한 뒤에는 같은 요청을 다시 보낼 수 있다 — 대기 요청 하나 제약은 대기 중일 때만이다
    await createAccountRequest(usCtx, { softwareId: sw.id, kind: 'ASSIGN' })
    await expect(createAccountRequest(asSuper(SU, null), { softwareId: sw.id, kind: 'ASSIGN' })).rejects.toBeInstanceOf(Conflict)
  })

  it('반납 요청은 자기 계정만 가리킨다 — 남의 계정은 없는 것과 같다', async () => {
    const theirs = await prisma.softwareAccount.create({ data: { softwareId: sw.id, planId: sw.plans[0]!.id, personId: mgr.id } })
    await expect(createAccountRequest(usCtx, { softwareId: sw.id, kind: 'RELEASE', accountId: theirs.id })).rejects.toBeInstanceOf(NotFound)
  })

  it('관리 책임자가 요청 없이 직접 해제해도 최고 관리자에게 알린다', async () => {
    await makeManager()
    const acc = await prisma.softwareAccount.create({ data: { softwareId: sw.id, planId: sw.plans[0]!.id, personId: user.id } })
    await prisma.notificationInbox.deleteMany()
    await releaseAccount(mgCtx, { id: acc.id, version: acc.version })
    expect((await inbox(SU)).map((n) => n.kind)).toEqual(['MANAGER_ACTION'])
    // 맡지 않은 사람은 해제하지 못한다
    const acc2 = await prisma.softwareAccount.create({ data: { softwareId: sw.id, planId: sw.plans[0]!.id, personId: mgr.id } })
    await expect(releaseAccount(usCtx, { id: acc2.id, version: acc2.version })).rejects.toBeInstanceOf(Forbidden)
  })
})

describe('첨부 올리기와 지우기를 가른다(05-questions U5-3)', () => {
  it('자산의 관리 책임자는 올리되 지우지 못한다 — 지우기는 asset 삭제', async () => {
    const asset = await prisma.asset.create({ data: { assetNo: `${tag}-A`, name: '노트북', managerId: mgr.id }, select: { id: true } })
    const { id } = await createAttachment(mgCtx, { target: { assetId: asset.id }, filename: 'a.csv', bytes: new TextEncoder().encode('x') })
    await expect(deleteAttachment(mgCtx, { id })).rejects.toBeInstanceOf(NotFound)
    await expect(deleteAttachment(asCtx('e', { asset: 2 }), { id })).rejects.toBeInstanceOf(NotFound)
    await deleteAttachment(asCtx('d', { asset: 3 }), { id })
    // 맡지 않은 사람은 올리지 못한다
    await expect(createAttachment(usCtx, { target: { assetId: asset.id }, filename: 'b.csv', bytes: new TextEncoder().encode('y') }))
      .rejects.toBeInstanceOf(NotFound)
  })
})

describe('공용 계정의 관리 책임자(step-U U-5b — `{ managerId: sharedAccountResponsibleId }`)', () => {
  it('책임자는 맡은 공용 계정의 접근자 명단을 기록 · 보고, 기록하면 최고 관리자 알림함에 한 건 — 맡지 않은 계정은 404', async () => {
    const shared = await prisma.softwareAccount.create({
      data: { softwareId: sw.id, isShared: true, sharedAccountResponsibleId: mgr.id, consumesSeat: false, loginId: 'ops' },
    })
    const others = await prisma.softwareAccount.create({
      data: { softwareId: sw.id, isShared: true, sharedAccountResponsibleId: user.id, consumesSeat: false, loginId: 'ops2' },
    })
    await prisma.notificationInbox.deleteMany()

    await recordAccess(mgCtx, { accountId: shared.id, personIds: [mgr.id, user.id] })
    expect((await inbox(SU)).map((n) => n.kind)).toEqual(['MANAGER_ACTION'])
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'SHARED_ACCESS_RECORD', entityId: shared.id } })
    expect(log.after).toMatchObject({ byManager: true, path: '공용 계정' })
    expect((await listAccessRecords(mgCtx, shared.id))!.map((r) => r.personName).sort()).toEqual(['맡은사람', '요청한사람'])

    await expect(recordAccess(mgCtx, { accountId: others.id, personIds: [mgr.id] })).rejects.toBeInstanceOf(NotFound)
    await expect(listAccessRecords(mgCtx, others.id)).rejects.toBeInstanceOf(NotFound)
    // `software` 수정 권한으로 기록하면 보고하지 않는다
    await prisma.notificationInbox.deleteMany()
    await recordAccess(asCtx('editor', { software: 2 }), { accountId: others.id, personIds: [user.id] })
    expect((await inbox(SU)).map((n) => n.kind)).toEqual([])
  })
})

describe('공용계정 책임자의 지정과 이관 확인(03-decisions 8-3, 05-questions U5-9 (ㄱ), 단계 U-5b)', () => {
  it('최고 관리자가 지정하면 이관 대기 — 받는 사람은 명단과 함께 확인해야 맡고, 기록이 셋 모두에 남는다', async () => {
    const shared = await prisma.softwareAccount.create({
      data: { softwareId: sw.id, isShared: true, sharedAccountResponsibleId: user.id, consumesSeat: false, loginId: 'ops' },
    })
    await assignSharedResponsible(su, { accountId: shared.id, personId: mgr.id, reason: '운영 계정 담당 교체' })
    expect((await inbox(MG)).map((n) => n.kind)).toEqual(['MANAGER_TRANSFER'])
    // 받는 사람은 공용 계정 목록에서 그 계정을 보고 확인 상자를 받는다 — 아직 맡지 않았으니 기록은 못 한다
    const [row] = await listAccounts(mgCtx, { isShared: true })
    expect([row?.id, row?.shared]).toEqual([shared.id, {
      pending: { name: '맡은사람', byCreator: false }, can: { record: false, assignManager: false, acceptManager: true },
    }])

    await expect(confirmSharedResponsible(mgCtx, { accountId: shared.id, access: [] })).rejects.toBeInstanceOf(Invalid)
    await expect(confirmSharedResponsible(usCtx, { accountId: shared.id, access: [mgr.id] })).rejects.toBeInstanceOf(NotFound)
    await confirmSharedResponsible(mgCtx, { accountId: shared.id, access: [mgr.id, user.id] })

    const after = await prisma.softwareAccount.findUniqueOrThrow({ where: { id: shared.id } })
    expect([after.sharedAccountResponsibleId, after.sharedAccountResponsiblePendingId]).toEqual([mgr.id, null])
    expect(await prisma.sharedAccountAccess.count({ where: { accountId: shared.id } })).toBe(2)
    const steps = await prisma.permissionChange.findMany({ where: { kind: 'MANAGER' }, orderBy: { at: 'asc' } })
    expect(steps.map((x) => [(x.after as { step: string }).step, (x.after as { object: string }).object]))
      .toEqual([['요청', 'shared'], ['확인', 'shared']])
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'SHARED_RESPONSIBLE_CHANGE', entityId: shared.id } })
    expect(log.after).toMatchObject({ sharedAccountResponsibleId: mgr.id, access: [mgr.id, user.id] })
    // 맡은 뒤에는 명단을 기록한다
    expect((await listAccounts(mgCtx, { isShared: true }))[0]?.shared?.can.record).toBe(true)
  })

  it('막는 것 · 거절 · 취소 — 지정은 최고 관리자만, 받을 수 없는 사람은 지정 못 함, 거절하면 최고 관리자에게 알림', async () => {
    const shared = await prisma.softwareAccount.create({
      data: { softwareId: sw.id, isShared: true, sharedAccountResponsibleId: user.id, consumesSeat: false, loginId: 'ops' },
    })
    await expect(assignSharedResponsible(asCtx('e', { software: 3 }), { accountId: shared.id, personId: mgr.id, reason: 'r' }))
      .rejects.toBeInstanceOf(NotFound)
    await expect(assignSharedResponsible(su, { accountId: shared.id, personId: nobody.id, reason: 'r' })).rejects.toBeInstanceOf(Conflict)

    await assignSharedResponsible(su, { accountId: shared.id, personId: mgr.id, reason: 'r' })
    await prisma.notificationInbox.deleteMany()
    await rejectSharedResponsible(mgCtx, { accountId: shared.id, note: '담당 아님' })
    expect((await inbox(SU)).map((n) => n.kind)).toEqual(['MANAGER_ACTION'])

    await assignSharedResponsible(su, { accountId: shared.id, personId: mgr.id, reason: 'r2' })
    await cancelSharedResponsibleTransfer(su, { accountId: shared.id, reason: '잘못 지정' })
    const row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id: shared.id } })
    expect([row.sharedAccountResponsibleId, row.sharedAccountResponsiblePendingId]).toEqual([user.id, null])
    const steps = (await prisma.permissionChange.findMany({ where: { kind: 'MANAGER' }, orderBy: { at: 'asc' } }))
      .map((x) => (x.after as { step: string }).step)
    expect(steps).toEqual(['요청', '거절', '요청', '취소'])
  })

  it('권한 그룹이 없는 책임자도 "공용 계정" 탭으로 들어가 자기 계정만 보고 명단을 기록한다 — 맡은 계정이 없으면 빈 목록(01-structure R-25)', async () => {
    const mine = await prisma.softwareAccount.create({
      data: { softwareId: sw.id, isShared: true, sharedAccountResponsibleId: mgr.id, consumesSeat: false, loginId: 'ops' },
    })
    await prisma.softwareAccount.create({
      data: { softwareId: sw.id, isShared: true, sharedAccountResponsibleId: user.id, consumesSeat: false, loginId: 'ops2' },
    })
    // 권한 그룹이 없는 계정에게도 탭이 보인다
    expect(tabsOf(mgCtx, '/accounts/shared').map((t) => t.href)).toContain('/accounts/shared')
    expect(mgCtx.perms.software).toBe(0)
    // 자기가 맡은 계정만 온다 — 남의 공용 계정은 없다
    expect((await listAccounts(mgCtx, { isShared: true })).map((r) => r.id)).toEqual([mine.id])
    await recordAccess(mgCtx, { accountId: mine.id, personIds: [mgr.id] })
    expect(await prisma.sharedAccountAccess.count({ where: { accountId: mine.id } })).toBe(1)
    // 맡거나 기다리는 계정이 없는 사람은 빈 목록 — 화면은 404 가 아니라 "맡은 공용 계정이 없습니다"
    expect(await listAccounts(asCtx('none', {}, nobody.id), { isShared: true })).toEqual([])
  })

  it('최고 관리자 설정 — 공용 계정 책임자만 맡은 사람도 "{소프트웨어} 공용 계정 관리 책임자" 로 오른다', async () => {
    await prisma.softwareAccount.create({
      data: { softwareId: sw.id, isShared: true, sharedAccountResponsibleId: mgr.id, consumesSeat: false, loginId: 'ops' },
    })
    const row = (await listLoginAccounts(su)).rows.find((h) => h.userId === MG)
    expect(row?.tags).toEqual([`${tag}-sw 공용 계정 관리 책임자`])
  })
})

describe('공용 계정을 만들 때의 책임자(03-flows 21 "공용 계정을 만들 때", 03-decisions 9-2 — 01-structure R-30)', () => {
  /** 공용 계정을 만드는 담당자 — `software` 수정 권한에 임직원(요청한사람)이 이어진 계정 */
  const makerCtx = () => asCtx(US, { software: 3 }, user.id)
  const sharedInput = (responsibleId: string) => ({
    softwareId: sw.id, planId: null, personId: null, isAdmin: true, consumesSeat: false, isShared: true,
    sharedAccountResponsibleId: responsibleId, loginId: 'ops', access: [user.id],
  })
  const managerSteps = async () => (await prisma.permissionChange.findMany({ where: { kind: 'MANAGER' }, orderBy: { at: 'asc' } }))
    .map((x) => [(x.after as { step: string }).step, x.reason])

  it('본인을 고르면 곧바로 맡는다 — permission_change(MANAGER · 확인 · "공용 계정 만들기") 를 같은 트랜잭션에, 알림은 없다', async () => {
    const { id } = await assignAccount(makerCtx(), sharedInput(user.id))
    const row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id } })
    expect([row.sharedAccountResponsibleId, row.sharedAccountResponsiblePendingId]).toEqual([user.id, null])
    expect(await managerSteps()).toEqual([['확인', '공용 계정 등록']])
    const change = await prisma.permissionChange.findFirstOrThrow({ where: { kind: 'MANAGER' } })
    expect(change.after).toMatchObject({ object: 'shared', id, managerId: user.id, pendingId: null })
    expect(await inbox(US)).toEqual([])
  })

  it('다른 사람을 고르면 만든 사람이 임시 책임자이고 대기 칸에 고른 사람 — 요청을 남기고 커밋 뒤 MANAGER_TRANSFER', async () => {
    const { id } = await assignAccount(makerCtx(), sharedInput(mgr.id))
    const row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id } })
    expect([row.sharedAccountResponsibleId, row.sharedAccountResponsiblePendingId]).toEqual([user.id, mgr.id])
    expect(await managerSteps()).toEqual([['요청', '공용 계정 등록']])
    const sent = await inbox(MG)
    expect(sent.map((n) => n.kind)).toEqual(['MANAGER_TRANSFER'])
    expect(sent[0]?.body).toContain('공용 계정을 등록한 사람이 회원님을')
    // 받는 사람은 이관 확인 상자를 받고, 만든 사람은 맡은 사람으로서 명단을 기록한다
    expect((await listAccounts(mgCtx, { isShared: true }))[0]?.shared?.can).toMatchObject({ acceptManager: true, record: false })
    await recordAccess(makerCtx(), { accountId: id, personIds: [user.id] })

    // 이관 확인은 바꿀 때와 같다 — 명단과 함께 확인하면 맡는다
    await confirmSharedResponsible(mgCtx, { accountId: id, access: [mgr.id] })
    const after = await prisma.softwareAccount.findUniqueOrThrow({ where: { id } })
    expect([after.sharedAccountResponsibleId, after.sharedAccountResponsiblePendingId]).toEqual([mgr.id, null])
  })

  it('고른 사람이 거절하면 만든 사람이 계속 맡는다', async () => {
    const { id } = await assignAccount(makerCtx(), sharedInput(mgr.id))
    await rejectSharedResponsible(mgCtx, { accountId: id, note: '담당 아님' })
    const row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id } })
    expect([row.sharedAccountResponsibleId, row.sharedAccountResponsiblePendingId]).toEqual([user.id, null])
    expect((await managerSteps()).map(([step]) => step)).toEqual(['요청', '거절'])
  })

  it('임직원과 이어지지 않은 최고 관리자가 만들면 고른 사람이 바로 맡는다 — 대기 없이 기록은 "지정", 알림은 처리 완료인 채로 간다', async () => {
    const { id } = await assignAccount(su, sharedInput(mgr.id))
    const row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id } })
    expect([row.sharedAccountResponsibleId, row.sharedAccountResponsiblePendingId]).toEqual([mgr.id, null])
    expect(await managerSteps()).toEqual([['지정', '공용 계정 등록']])
    const change = await prisma.permissionChange.findFirstOrThrow({ where: { kind: 'MANAGER' } })
    expect(change.after).toMatchObject({ object: 'shared', id, managerId: mgr.id, pendingId: null })
    const sent = await inbox(MG)
    expect(sent.map((n) => n.kind)).toEqual(['MANAGER_TRANSFER'])
    expect(sent[0]?.body).toContain('관리 책임자로 지정했습니다')
    // 확인할 것이 없으므로 할 일로 남지 않는다
    expect(await resolvedOf('MANAGER_TRANSFER', id)).toEqual([true])
    // 바로 맡은 사람이므로 이관 확인 상자가 없고 명단을 기록할 수 있다
    expect((await listAccounts(mgCtx, { isShared: true }))[0]?.shared?.can).toMatchObject({ acceptManager: false, record: true })

    // 지정할 수 없는 사람(로그인 계정이 없는 임직원)을 고르면 계정도 남지 않는다
    await expect(assignAccount(su, { ...sharedInput(nobody.id), loginId: 'ops2' })).rejects.toBeInstanceOf(Conflict)
    expect(await prisma.softwareAccount.count({ where: { isShared: true } })).toBe(1)
  })

  it('막는 것 — 임직원과 이어지지 않은 계정은 최고 관리자가 아니면 만들지 못하고, 지정할 수 없는 사람을 고르면 계정도 남지 않는다', async () => {
    // 설치 때의 기본 계정처럼 personId 가 없으면 임시 책임자가 될 수 없고, 책임자를 바로 지정하는 것은 최고 관리자만 한다
    await expect(assignAccount(asCtx(SU, { software: 3 }), sharedInput(mgr.id)))
      .rejects.toThrow('임직원과 연결된 계정만 공용 계정을 등록할 수 있습니다.')
    // 로그인 계정이 없는 사람은 고를 수 없다(03-flows 21 "받을 수 없는 사람") — 만들기와 같은 트랜잭션이라 함께 되돌아간다
    await expect(assignAccount(makerCtx(), sharedInput(nobody.id))).rejects.toBeInstanceOf(Conflict)
    // 만든 사람도 지정할 수 있는 사람이어야 한다 — 이어진 임직원이 로그인 계정이 없는 경우
    await expect(assignAccount(asCtx(`${tag}-x`, { software: 3 }, nobody.id), sharedInput(mgr.id))).rejects.toBeInstanceOf(Conflict)
    expect(await prisma.softwareAccount.count({ where: { isShared: true } })).toBe(0)
    expect(await prisma.permissionChange.count({ where: { kind: 'MANAGER' } })).toBe(0)
  })
})

describe('공용계정 화면의 어긋남(리뷰 R-76)', () => {
  const makerCtx = () => asCtx(US, { software: 3 }, user.id)
  const sharedInput = (responsibleId: string) => ({
    softwareId: sw.id, planId: null, personId: null, isAdmin: true, consumesSeat: false, isShared: true,
    sharedAccountResponsibleId: responsibleId, loginId: 'ops', access: [user.id],
  })
  const pendingOf = async (ctx: Ctx, id: string) => (await listAccounts(ctx, { isShared: true })).find((a) => a.id === id)?.shared?.pending

  it('나 — 대기 중인 지정이 공용 계정을 만들며 고른 것인지 dto 에 싣는다(사유 원문은 싣지 않는다) · 새 지정이 덮으면 최고 관리자의 지정', async () => {
    const { id } = await assignAccount(makerCtx(), sharedInput(mgr.id))
    const made = await pendingOf(mgCtx, id)
    expect(made).toEqual({ name: '맡은사람', byCreator: true })
    expect(JSON.stringify(made)).not.toContain('공용 계정 등록')

    // 최고 관리자가 대기를 다른 사람으로 바꾸면 가장 최근 요청이 대기 칸을 채운 것이다
    await account(`${tag}-n`, 'USER', nobody.id)
    await assignSharedResponsible(su, { accountId: id, personId: nobody.id, reason: '담당 교체' })
    expect(await pendingOf(su, id)).toEqual({ name: '계정없음', byCreator: false })
    // 처음부터 최고 관리자가 지정한 대기도 거짓
    const other = await prisma.softwareAccount.create({
      data: { softwareId: sw.id, isShared: true, sharedAccountResponsibleId: user.id, consumesSeat: false, loginId: 'ops2' },
    })
    await assignSharedResponsible(su, { accountId: other.id, personId: mgr.id, reason: '운영 계정 담당 교체' })
    expect(await pendingOf(mgCtx, other.id)).toEqual({ name: '맡은사람', byCreator: false })
  })

  it('다 — 접근자 명단이 숨김이면 null, 볼 수 있고 기록이 없으면 빈 목록 — 숨긴 사람의 명단은 싣지 않는다(13-171 ②)', async () => {
    const shared = await prisma.softwareAccount.create({
      data: { softwareId: sw.id, isShared: true, sharedAccountResponsibleId: mgr.id, consumesSeat: false, loginId: 'ops' },
    })
    // 볼 수 있고(책임자 — 기본 공개) 기록이 없다
    expect(await listAccessRecords(mgCtx, shared.id)).toEqual([])
    await recordAccess(mgCtx, { accountId: shared.id, personIds: [user.id] })
    expect((await listAccessRecords(mgCtx, shared.id))!.map((r) => r.personName)).toEqual(['요청한사람'])
    // 최고 관리자가 책임자에게 명단을 숨기면 — 기록이 있어도 빈 목록이 아니라 null
    const hidden = withVisibility(mgCtx, { 'shared.access': { general: false, manager: false } })
    expect(await listAccessRecords(hidden, shared.id)).toBeNull()
    // `software` 조회는 공개 범위와 관계없이 본다
    expect(await listAccessRecords(asCtx('viewer', { software: 1 }), shared.id)).toHaveLength(1)
  })
})
