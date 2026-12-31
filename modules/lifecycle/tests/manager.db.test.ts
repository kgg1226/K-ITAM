// 하드웨어 자산의 관리 책임자(단계 U-5b, 03-flows 21, 03-decisions 8-3). DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 완료 조건 — 맡지 않은 자산을 고치면 404, 맡은 자산의 첨부는 올리되 지우지 못한다, 처리하면 최고 관리자 알림함에 한 건.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, NotFound } from '@/core/domain/errors'
import { ctxOfUser } from '@/core/app/access/perms'
import { listLoginAccounts } from '@/core/app/access/login-accounts'
import { asCtx, asSuper } from '@/tests/ctx'
import {
  assignAssetManager, cancelAssetManagerTransfer, confirmAssetManager, createAttachment, deleteAttachment, getAsset,
  listAssets, registerAsset, rejectAssetManager, runAction, updateAsset,
} from '../service'
import { listAssetsAsOf } from '../reads'
import { Invalid } from '@/core/domain/errors'

const tag = `amgr-${Date.now().toString(36)}`
const SU = `${tag}-su`
const MG = `${tag}-mg`
const US = `${tag}-us`

let mgr: { id: string }
let holder: { id: string }
let mine: { id: string; version: number }
let other: { id: string; version: number }
let su: Ctx
let mgCtx: Ctx
let usCtx: Ctx
const editor = asCtx('editor', { asset: 2 })

const blank = {
  serial: null, attrs: {}, model: null, osProduct: null,
  osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
}

async function account(id: string, role: 'USER' | 'SUPERADMIN', personId: string | null) {
  await prisma.user.upsert({
    where: { id },
    create: { id, name: id, email: `${id}@example.com`, role, personId },
    update: { role, personId },
  })
}

const ctxOf = (id: string, personId: string | null) =>
  ctxOfUser(prisma, { id, role: 'USER', personId, email: `${id}@example.com` })

/** 그 계정의 알림함에 들어온 종류 */
const inbox = async (userId: string) =>
  (await prisma.notificationInbox.findMany({ where: { userId }, include: { notification: { select: { kind: true, body: true } } } }))
    .map((r) => r.notification)

// user 는 cleanDb 가 지우지 않는다(시드 계정을 남긴다) — 이 파일이 만든 계정은 직접 지운다
const dropMine = () => prisma.user.deleteMany({ where: { id: { startsWith: tag } } })

beforeEach(async () => {
  await cleanDb()
  await dropMine()
  const role = await prisma.jobRole.create({ data: { name: `${tag}-개발`, ciaC: 2, ciaI: 2, ciaA: 2 }, select: { id: true } })
  mgr = await prisma.person.create({ data: { email: `${tag}-mgp@example.com`, name: '맡은사람', jobRoleId: role.id }, select: { id: true } })
  holder = await prisma.person.create({ data: { email: `${tag}-hp@example.com`, name: '쓰는사람', jobRoleId: role.id }, select: { id: true } })
  await account(SU, 'SUPERADMIN', null)
  await account(MG, 'USER', mgr.id)
  await account(US, 'USER', null)
  const a = await registerAsset(editor, { name: '노트북', classId: null, ...blank })
  const b = await registerAsset(editor, { name: '모니터', classId: null, ...blank })
  mine = await prisma.asset.findUniqueOrThrow({ where: { id: a.id }, select: { id: true, version: true } })
  other = await prisma.asset.findUniqueOrThrow({ where: { id: b.id }, select: { id: true, version: true } })
  su = asSuper(SU)
  mgCtx = await ctxOf(MG, mgr.id)
  usCtx = await ctxOf(US, null)
})

afterAll(async () => {
  await cleanDb()
  await dropMine()
  await prisma.$disconnect()
})

/** 최고 관리자가 지정하고 받는 사람이 확인한 상태로 만든다 */
async function makeManager() {
  await assignAssetManager(su, { assetId: mine.id, personId: mgr.id, reason: '테스트 — 지정' })
  await confirmAssetManager(mgCtx, { assetId: mine.id })
  mine = await prisma.asset.findUniqueOrThrow({ where: { id: mine.id }, select: { id: true, version: true } })
}

describe('관리 책임자 지정과 이관 확인(03-decisions 8-3)', () => {
  it('지정은 이관 대기에 넣고 받는 사람에게 알린다 — 확인하면 맡고, 자산 이력에 자산 전체와 함께 MANAGER_CHANGE 가 남는다', async () => {
    await assignAssetManager(su, { assetId: mine.id, personId: mgr.id, reason: '개발팀 장비 담당' })
    let row = await prisma.asset.findUniqueOrThrow({ where: { id: mine.id } })
    expect([row.managerId, row.managerPendingId]).toEqual([null, mgr.id])
    expect((await inbox(MG)).map((n) => n.kind)).toEqual(['MANAGER_TRANSFER'])
    // 확인 전에는 맡지 않는다 — 머리에 이관 대기가 보이고 받는 사람에게 확인 상자가 열린다
    const before = await getAsset(mgCtx, mine.id)
    expect([before.can, before.managerPending]).toEqual([{ write: false, assignManager: false, acceptManager: true }, { id: mgr.id, name: '맡은사람' }])

    await confirmAssetManager(mgCtx, { assetId: mine.id })
    row = await prisma.asset.findUniqueOrThrow({ where: { id: mine.id } })
    expect([row.managerId, row.managerPendingId]).toEqual([mgr.id, null])
    const steps = await prisma.permissionChange.findMany({ where: { kind: 'MANAGER' }, orderBy: { at: 'asc' } })
    expect(steps.map((s) => [(s.after as { step: string; object: string }).step, (s.after as { object: string }).object]))
      .toEqual([['요청', 'asset'], ['확인', 'asset']])
    const ev = await prisma.assetEvent.findFirstOrThrow({ where: { assetId: mine.id, type: 'MANAGER_CHANGE' } })
    // 증적 내보내기는 이벤트의 after 로 그 시점의 자산을 되살린다 — 자산 전체가 있어야 한다(03-flows 6)
    expect(ev.after).toMatchObject({ assetNo: row.assetNo, name: '노트북', managerId: mgr.id, version: row.version })
    expect(ev.before).toMatchObject({ managerId: null })
    const after = await getAsset(mgCtx, mine.id)
    expect([after.can.write, after.manager]).toEqual([true, { id: mgr.id, name: '맡은사람', orgName: null, left: false }])
  })

  it('막는 것 — 최고 관리자만 지정, 로그인 계정이 없는 사람은 지정 못 함, 지정된 본인만 확인', async () => {
    await expect(assignAssetManager(asCtx('x', { asset: 3 }), { assetId: mine.id, personId: mgr.id, reason: 'r' }))
      .rejects.toBeInstanceOf(NotFound)
    await expect(assignAssetManager(su, { assetId: mine.id, personId: holder.id, reason: 'r' })).rejects.toBeInstanceOf(Conflict)
    await assignAssetManager(su, { assetId: mine.id, personId: mgr.id, reason: 'r' })
    await expect(confirmAssetManager(usCtx, { assetId: mine.id })).rejects.toBeInstanceOf(NotFound)
  })

  it('거절하면 대기를 비우고 최고 관리자에게 알린다 — 최고 관리자는 대기 중인 지정을 거둘 수 있다', async () => {
    await assignAssetManager(su, { assetId: mine.id, personId: mgr.id, reason: 'r' })
    await rejectAssetManager(mgCtx, { assetId: mine.id, note: '장비 담당 아님' })
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: mine.id } })).managerPendingId).toBeNull()
    expect((await inbox(SU)).map((n) => n.kind)).toEqual(['MANAGER_ACTION'])
    expect((await inbox(SU))[0]!.body).toMatch(/거절했습니다\. 사유: 장비 담당 아님\n시각: \d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/)

    await assignAssetManager(su, { assetId: mine.id, personId: mgr.id, reason: 'r2' })
    await cancelAssetManagerTransfer(su, { assetId: mine.id, reason: '잘못 지정' })
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: mine.id } })).managerPendingId).toBeNull()
    const steps = (await prisma.permissionChange.findMany({ where: { kind: 'MANAGER' }, orderBy: { at: 'asc' } }))
      .map((s) => (s.after as { step: string }).step)
    expect(steps).toEqual(['요청', '거절', '요청', '취소'])
    // 이관이 일어나지 않았으니 자산 이력에는 남지 않는다
    expect(await prisma.assetEvent.count({ where: { type: 'MANAGER_CHANGE' } })).toBe(0)
  })

  it('최고 관리자 설정 — 관리 책임자만 맡은 사람이 관리 권한이 있는 사람 목록에 "{자산} 관리 책임자" 로 오른다', async () => {
    await makeManager()
    const asset = await prisma.asset.findUniqueOrThrow({ where: { id: mine.id } })
    const row = (await listLoginAccounts(su)).rows.find((h) => h.userId === MG)
    expect(row?.tags).toEqual([`${asset.assetNo} 노트북 관리 책임자`])
  })
})

describe('등록 · 수정 칸에서 지정(03-flows 21 "자산 등록 · 수정 칸에서 지정할 때", 03-decisions 13-98 · 리뷰 R-53)', () => {
  const steps = async () => (await prisma.permissionChange.findMany({ where: { kind: 'MANAGER' }, orderBy: { at: 'asc' } }))
    .map((s) => [(s.after as { step: string }).step, s.reason])

  it('최고 관리자가 등록 칸에서 고르면 — 자산 등록과 같은 트랜잭션에 이관 대기 · permission_change("자산 등록"), 커밋 뒤 받는 사람에게 알림', async () => {
    const { id } = await registerAsset(su, { name: '새 노트북', classId: null, ...blank, manager: { personId: mgr.id } })
    const row = await prisma.asset.findUniqueOrThrow({ where: { id } })
    // 받는 사람이 확인하기 전에는 맡지 않는다 — 이관 확인을 건너뛰지 않는다
    expect([row.managerId, row.managerPendingId]).toEqual([null, mgr.id])
    expect(await steps()).toEqual([['요청', '자산 등록']])
    expect((await inbox(MG)).map((n) => n.kind)).toEqual(['MANAGER_TRANSFER'])
    expect(await prisma.assetEvent.count({ where: { assetId: id, type: 'REGISTER' } })).toBe(1)
    await confirmAssetManager(mgCtx, { assetId: id })
    expect((await prisma.asset.findUniqueOrThrow({ where: { id } })).managerId).toBe(mgr.id)
  })

  it('최고 관리자가 아닌 사람이 값을 실어 보내면 거절 — 지정 api 와 같은 404, 자산도 만들어지지 · 고쳐지지 않는다', async () => {
    const before = await prisma.asset.count()
    await expect(registerAsset(editor, { name: '몰래', classId: null, ...blank, manager: { personId: mgr.id } })).rejects.toBeInstanceOf(NotFound)
    expect(await prisma.asset.count()).toBe(before)
    // 그 자산의 관리 책임자도 수정은 하지만 지정은 못 한다
    await makeManager()
    await expect(updateAsset(mgCtx, { id: mine.id, version: mine.version, name: '바꿈', classId: null, ...blank, manager: { personId: holder.id, reason: 'r' } }))
      .rejects.toBeInstanceOf(NotFound)
    await expect(updateAsset(editor, { id: mine.id, version: mine.version, name: '바꿈', classId: null, ...blank, manager: { personId: mgr.id, reason: 'r' } }))
      .rejects.toBeInstanceOf(NotFound)
    const row = await prisma.asset.findUniqueOrThrow({ where: { id: mine.id } })
    expect([row.name, row.managerPendingId]).toEqual(['노트북', null])
    expect(await steps()).toEqual([['요청', '테스트 — 지정'], ['확인', '이관 확인']])
  })

  it('받을 수 없는 사람(로그인 계정 없음)을 고르면 — 자산도 만들어지지 않고 permission_change 도 남지 않는다(한 트랜잭션)', async () => {
    const before = await prisma.asset.count()
    await expect(registerAsset(su, { name: '안 됨', classId: null, ...blank, manager: { personId: holder.id } })).rejects.toBeInstanceOf(Conflict)
    expect(await prisma.asset.count()).toBe(before)
    expect(await steps()).toEqual([])
    expect(await prisma.assetEvent.count({ where: { type: 'REGISTER' } })).toBe(2)
  })

  it('수정 칸 — 사유가 필수이고, 자산 수정과 같은 트랜잭션에 이관 대기를 넣는다. 받을 수 없는 사람이면 수정도 남지 않는다', async () => {
    await expect(updateAsset(su, { id: mine.id, version: mine.version, name: '바꿈', classId: null, ...blank, manager: { personId: mgr.id, reason: ' ' } }))
      .rejects.toBeInstanceOf(Invalid)
    await expect(updateAsset(su, { id: mine.id, version: mine.version, name: '바꿈', classId: null, ...blank, manager: { personId: holder.id, reason: '맡김' } }))
      .rejects.toBeInstanceOf(Conflict)
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: mine.id } })).name).toBe('노트북')
    await updateAsset(su, { id: mine.id, version: mine.version, name: '바꿈', classId: null, ...blank, manager: { personId: mgr.id, reason: '개발팀 장비 담당' } })
    const row = await prisma.asset.findUniqueOrThrow({ where: { id: mine.id } })
    expect([row.name, row.managerPendingId]).toEqual(['바꿈', mgr.id])
    expect(await steps()).toEqual([['요청', '개발팀 장비 담당']])
    expect((await inbox(MG)).map((n) => n.kind)).toEqual(['MANAGER_TRANSFER'])
  })

  it('수정 칸에서 지금 맡은 사람이나 대기 중인 사람을 고르면 바꾸는 것이 없다 — 수정만 남는다', async () => {
    await makeManager()
    await updateAsset(su, { id: mine.id, version: mine.version, name: '바꿈', classId: null, ...blank, manager: { personId: mgr.id, reason: '같은 사람' } })
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: mine.id } })).name).toBe('바꿈')
    expect((await steps()).map(([step]) => step)).toEqual(['요청', '확인'])
  })

  it('목록 열 — 관리 책임자 · 이관 대기는 사용자 이름이 숨김인 일반 사용자에게도 온다(상세 머리와 같은 판정)', async () => {
    await makeManager()
    await assignAssetManager(su, { assetId: other.id, personId: mgr.id, reason: '대기' })
    const rows = await listAssets(usCtx)
    const byId = new Map(rows.map((r) => [r.id, r]))
    expect(byId.get(mine.id)!.manager).toEqual({ id: mgr.id, name: '맡은사람', orgName: null, left: false })
    expect(byId.get(mine.id)!.managerPending).toBeNull()
    expect([byId.get(other.id)!.manager, byId.get(other.id)!.managerPending]).toEqual([null, { id: mgr.id, name: '맡은사람' }])
    // 같은 자산의 상세 머리와 같은 값이다
    const detail = await getAsset(usCtx, mine.id)
    expect([detail.manager, detail.managerPending]).toEqual([byId.get(mine.id)!.manager, byId.get(mine.id)!.managerPending])
    // 사용자 이름은 공개 범위를 따른다 — 일반 사용자에게 숨김(칸 없음)
    expect('holderName' in byId.get(mine.id)!).toBe(false)
  })

  it('월간 자산 현황의 관리 책임자는 그달 말일 시점 — 이관 확인 이력으로 되살린다(이관 대기는 넣지 않는다)', async () => {
    await assignAssetManager(su, { assetId: mine.id, personId: mgr.id, reason: '대기만' })
    const pendingOnly = await listAssetsAsOf(su, new Date(Date.now() + 60_000))
    expect(pendingOnly.find((a) => a.id === mine.id)!.managerId).toBeNull()
    await confirmAssetManager(mgCtx, { assetId: mine.id })
    const cutoff = new Date(Date.now() + 1)
    await new Promise((r) => setTimeout(r, 5))
    // 기준 시각 뒤에 다른 사람에게 넘어가도 그달 파일은 그때의 관리 책임자다
    const other2 = await prisma.person.create({ data: { email: `${tag}-p2@example.com`, name: '다음사람' }, select: { id: true } })
    await account(`${tag}-p2`, 'USER', other2.id)
    await assignAssetManager(su, { assetId: mine.id, personId: other2.id, reason: '넘김' })
    await confirmAssetManager(await ctxOf(`${tag}-p2`, other2.id), { assetId: mine.id })
    expect((await listAssetsAsOf(su, cutoff)).find((a) => a.id === mine.id)!.managerId).toBe(mgr.id)
    expect((await listAssetsAsOf(su, new Date(Date.now() + 60_000))).find((a) => a.id === mine.id)!.managerId).toBe(other2.id)
  })
})

describe('관리 책임자가 맡은 자산에 하는 일(07-permissions, step-U U-5b)', () => {
  it('맡지 않은 자산을 고치면 404 다 — 수정 · 할당 모두', async () => {
    await makeManager()
    await expect(updateAsset(mgCtx, { id: other.id, version: other.version, name: '바꿈', classId: null, ...blank }))
      .rejects.toBeInstanceOf(NotFound)
    await expect(runAction(mgCtx, { id: other.id, action: 'ASSIGN', holderId: holder.id })).rejects.toBeInstanceOf(NotFound)
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: other.id } })).name).toBe('모니터')
  })

  it('맡은 자산의 수정 · 할당 · 회수 · 초기화 완료를 하고, 건마다 최고 관리자 알림함에 한 건 — 이력에 관리 책임자 표시', async () => {
    await makeManager()
    await prisma.notificationInbox.deleteMany()

    await updateAsset(mgCtx, { id: mine.id, version: mine.version, name: '노트북 15', classId: null, ...blank })
    expect((await inbox(SU)).map((n) => n.kind)).toEqual(['MANAGER_ACTION'])
    await runAction(mgCtx, { id: mine.id, action: 'ASSIGN', holderId: holder.id })
    await runAction(mgCtx, { id: mine.id, action: 'RETURN' })
    await runAction(mgCtx, { id: mine.id, action: 'WIPE_DONE' })
    const got = await inbox(SU)
    expect(got.map((n) => n.kind)).toEqual(['MANAGER_ACTION', 'MANAGER_ACTION', 'MANAGER_ACTION', 'MANAGER_ACTION'])
    expect(got.some((n) => n.body.includes('경로: 자산 상세 › 수정'))).toBe(true)
    // 시각은 화면 꼴 yyyy/mm/dd HH:mm(03-decisions 13-48)
    for (const n of got) {
      expect(n.body).toMatch(/시각: \d{4}\/\d{2}\/\d{2} \d{2}:\d{2}/)
      expect(n.body).not.toMatch(/\d{4}-\d{2}-\d{2}/)
    }

    const events = (await getAsset(su, mine.id)).events.filter((e) => e.type !== 'MANAGER_CHANGE' && e.type !== 'REGISTER')
    expect(events.map((e) => [e.type, e.byManager])).toEqual([
      ['WIPE_DONE', true], ['RETURN', true], ['ASSIGN', true], ['FIELD_CHANGE', true],
    ])
  })

  it('`asset` 수정 권한으로 하면 보고하지 않는다 — 이미 위임받은 사람이다', async () => {
    await makeManager()
    await prisma.notificationInbox.deleteMany()
    await updateAsset(editor, { id: mine.id, version: mine.version, name: '노트북 15', classId: null, ...blank })
    await runAction(editor, { id: mine.id, action: 'ASSIGN', holderId: holder.id })
    expect((await inbox(SU)).map((n) => n.kind)).toEqual([])
    const last = (await getAsset(su, mine.id)).events[0]!
    expect([last.type, last.byManager]).toEqual(['ASSIGN', false])
  })

  it('수리 입고 · 출고도 맡은 자산이면 한다 — 수정의 한 갈래(05-questions U5-10 (가)), 맡지 않은 자산은 404', async () => {
    await makeManager()
    expect((await getAsset(mgCtx, mine.id)).allowed).toContain('REPAIR_IN')
    await prisma.notificationInbox.deleteMany()
    await runAction(mgCtx, { id: mine.id, action: 'REPAIR_IN' })
    await runAction(mgCtx, { id: mine.id, action: 'REPAIR_OUT', repairTo: 'WIPE_REQUIRED' })
    expect((await inbox(SU)).map((n) => n.kind)).toEqual(['MANAGER_ACTION', 'MANAGER_ACTION'])
    await expect(runAction(mgCtx, { id: other.id, action: 'REPAIR_IN' })).rejects.toBeInstanceOf(NotFound)
  })

  it('맡은 자산의 첨부는 올리되 지우지 못한다 — 올리면 최고 관리자 알림함에 한 건', async () => {
    await makeManager()
    await prisma.notificationInbox.deleteMany()
    const { id } = await createAttachment(mgCtx, { target: { assetId: mine.id }, filename: '보증서.pdf', bytes: new TextEncoder().encode('%PDF-1.7') })
    expect((await inbox(SU)).map((n) => n.kind)).toEqual(['MANAGER_ACTION'])
    await expect(deleteAttachment(mgCtx, { id })).rejects.toBeInstanceOf(NotFound)
    await expect(createAttachment(mgCtx, { target: { assetId: other.id }, filename: 'b.csv', bytes: new TextEncoder().encode('y') }))
      .rejects.toBeInstanceOf(NotFound)
  })

  it('맡은 자산의 사용자 이름은 "관리 책임자" 열을 따른다 — 기본값이 보임이다(05-questions X-7)', async () => {
    await makeManager()
    await runAction(editor, { id: mine.id, action: 'ASSIGN', holderId: holder.id })
    await runAction(editor, { id: other.id, action: 'ASSIGN', holderId: holder.id })
    expect((await getAsset(mgCtx, mine.id)).holderName).toBe('쓰는사람')
    expect('holderName' in (await getAsset(mgCtx, other.id))).toBe(false)
    const rows = await listAssets(mgCtx)
    expect(rows.find((r) => r.id === mine.id)?.holderName).toBe('쓰는사람')
    expect(rows.find((r) => r.id === other.id)).not.toHaveProperty('holderName')
  })

  it('목록의 행 선택(canAct, step-U U-12c) — 관리 책임자는 맡은 자산만 참, 권한 없는 사람은 모두 거짓', async () => {
    await makeManager()
    const rows = await listAssets(mgCtx)
    expect(rows.find((r) => r.id === mine.id)?.canAct).toBe(true)
    expect(rows.find((r) => r.id === other.id)?.canAct).toBe(false)
    expect((await listAssets(usCtx)).some((r) => r.canAct)).toBe(false)
    // 막대가 건마다 부르는 동작 api 와 같은 판정이다 — 맡지 않은 자산의 할당은 api 가 막는다
    await expect(runAction(mgCtx, { id: other.id, action: 'ASSIGN', holderId: holder.id })).rejects.toBeInstanceOf(NotFound)
    await runAction(mgCtx, { id: mine.id, action: 'ASSIGN', holderId: holder.id })
  })

  it('맡은 사람이 퇴사하면 목록의 "관리 책임자 재지정 필요" 거르기에 걸린다 — 칸은 비우지 않는다', async () => {
    await makeManager()
    expect(await listAssets(editor, { managerLeft: true })).toEqual([])
    await prisma.person.update({ where: { id: mgr.id }, data: { status: 'LEFT' } })
    expect((await listAssets(editor, { managerLeft: true })).map((r) => r.id)).toEqual([mine.id])
    expect((await getAsset(su, mine.id)).manager).toEqual({ id: mgr.id, name: '맡은사람', orgName: null, left: true })
  })
})
