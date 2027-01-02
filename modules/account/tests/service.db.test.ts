// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 테스트는 층 검사의 예외라 다른 모듈의 service 를 직접 불러 밑자료를 만든다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import { changePersonStatus, createJobRole, createPerson } from '@/modules/directory/service'
import {
  assignAccount, countAccountsByView, countReclaimPending, createPlan, createSoftware, deletePlan, deleteSoftware,
  getAssignChoices, getSoftware, listJobRolePeople, listAccessRecords, listAccounts, listReclaimPending, listSoftware, listSoftwareAccountPage,
  listSoftwareNames, recordAccess, releaseAccount, assignSharedResponsible, confirmSharedResponsible,
  updateAccount, updatePlan, updateSoftware,
} from '../service'
import { OLD_ADMIN, asCtx, asSuper, asUser as userCtx, withVisibility } from '@/tests/ctx'

const su: Ctx = asSuper('u-super')
const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const user: Ctx = userCtx('u-user')
/** 임직원과 연결된 USER. "자기 계정만" 을 검증할 때 쓴다. */
const asUser = (personId: string): Ctx => userCtx('u-user', personId)

// user 는 clean 이 지우지 않는다(시드 계정을 남긴다) — maker() 가 만든 계정은 직접 지운다
const MAKER = 't-acct-mk-'
const dropMakers = () => prisma.user.deleteMany({ where: { id: { startsWith: MAKER } } })

beforeEach(async () => { await clean(); await dropMakers() })
afterAll(async () => { await clean(); await dropMakers(); await prisma.$disconnect() })

/** Sketchline 을 예로 쓴다 — 풀 10석, 뷰어는 상한 없음. */
async function sketchline() {
  const sw = await createSoftware(admin, {
    name: 'Sketchline', vendor: 'Sketchline Inc.', type: 'SAAS', note: null,
  })
  const full = await createPlan(admin, {
    softwareId: sw.id, name: '풀', seatTotal: 10, unitPrice: '20000', currency: 'KRW',
  })
  const viewer = await createPlan(admin, {
    softwareId: sw.id, name: '뷰어', seatTotal: null, unitPrice: '0', currency: 'KRW',
  })
  return { sw, full, viewer }
}

let seq = 0
async function person(name: string) {
  seq += 1
  return createPerson(admin, {
    email: `p${seq}@example.com`, name, orgId: null, jobRoleId: null,
  })
}

/**
 * 공용 계정을 만들면서 자기를 책임자로 고르는 담당자 — 만든 사람이 임시 책임자이므로 임직원과 이어진 로그인 계정이어야 한다
 * (03-flows 21 "공용 계정을 만들 때", R-30). 본인을 고르면 곧바로 맡는다.
 */
async function maker(name: string) {
  const p = await person(name)
  const id = `${MAKER}${p.id}`
  await prisma.user.create({ data: { id, name, email: `${id}@example.com`, role: 'USER', personId: p.id } })
  return { ...p, ctx: asCtx(id, OLD_ADMIN, p.id) }
}

async function markLeft(id: string) {
  const row = await prisma.person.findUniqueOrThrow({ where: { id } })
  await changePersonStatus(su, { id, version: row.version, status: 'LEFT' })
}

/** 개인 계정 하나. 기본은 좌석을 쓰는 일반 사용자다. */
function personal(swId: string, planId: string | null, personId: string, over: Partial<{
  isAdmin: boolean; consumesSeat: boolean; loginId: string | null
}> = {}) {
  return {
    softwareId: swId, planId, personId,
    isAdmin: over.isAdmin ?? false,
    consumesSeat: over.consumesSeat ?? true,
    isShared: false, sharedAccountResponsibleId: null,
    loginId: over.loginId ?? null,
  }
}

describe('인가', () => {
  it('USER 는 소프트웨어를 등록할 수 없다', async () => {
    await expect(createSoftware(user, { name: 'X', vendor: null, type: 'SAAS', note: null }))
      .rejects.toThrow(Forbidden)
  })

  it('USER 도 조회는 한다 — 소프트웨어·좌석은 전사 공개', async () => {
    await sketchline()
    expect((await listSoftware(user)).map((s) => s.name)).toEqual(['Sketchline'])
  })

  it('USER 에게는 금액이 오지 않는다', async () => {
    const { sw } = await sketchline()
    const byName = (s: Awaited<ReturnType<typeof getSoftware>>) =>
      s.plans.find((p) => p.name === '풀')!
    expect(byName(await getSoftware(admin, sw.id)).unitPrice).toBe('20000')
    // 없는 것과 0 을 구분할 수 있게 필드를 아예 빼낸다 — 07-permissions 의 dto 표.
    expect('unitPrice' in byName(await getSoftware(user, sw.id))).toBe(false)
  })
})

describe('좌석 집계', () => {
  it('consumesSeat 가 켜진 활성 계정만 센다', async () => {
    const { sw, full } = await sketchline()
    const a = await person('가')
    const b = await person('나')
    await assignAccount(admin, personal(sw.id, full.id, a.id))
    await assignAccount(admin, personal(sw.id, full.id, b.id, { consumesSeat: false }))

    const plan = (await getSoftware(admin, sw.id)).plans.find((p) => p.name === '풀')!
    expect(plan.used).toBe(1)
    expect(plan.over).toBe(0)
  })

  it('관리자 토글은 좌석 수를 바꾸지 않는다', async () => {
    const { sw, full } = await sketchline()
    const a = await person('가')
    const { id } = await assignAccount(admin, personal(sw.id, full.id, a.id))

    const before = (await getSoftware(admin, sw.id)).plans.find((p) => p.name === '풀')!.used
    const row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id } })
    await updateAccount(admin, { id, version: row.version, isAdmin: true })
    const after = (await getSoftware(admin, sw.id)).plans.find((p) => p.name === '풀')!.used
    expect(after).toBe(before)
  })

  it('상한이 없는 플랜은 넘길 수가 없다', async () => {
    const { sw, viewer } = await sketchline()
    for (const n of ['가', '나', '다']) {
      const p = await person(n)
      await assignAccount(admin, personal(sw.id, viewer.id, p.id))
    }
    const plan = (await getSoftware(admin, sw.id)).plans.find((p) => p.name === '뷰어')!
    expect(plan.seatTotal).toBeNull()
    expect(plan.used).toBe(3)
    expect(plan.over).toBe(0)
  })

  it('시트 상한을 넘는 할당은 막는다 — 딱 채움은 되고 1 넘김은 거절, 막히면 계정 · 이력이 생기지 않는다(13-223)', async () => {
    const { sw, full } = await sketchline()
    await prisma.licensePlan.update({ where: { id: full.id }, data: { seatTotal: 1 } })
    const a = await person('가')
    const b = await person('나')

    await assignAccount(admin, personal(sw.id, full.id, a.id))
    await expect(assignAccount(admin, personal(sw.id, full.id, b.id))).rejects.toThrow(new Conflict('풀 시트 1/1, 상한 초과로 할당 불가'))
    expect(await prisma.softwareAccount.count({ where: { planId: full.id } })).toBe(1)
    expect(await prisma.changeLog.count({ where: { type: 'ACCOUNT_ASSIGN', after: { path: ['personId'], equals: b.id } } })).toBe(0)

    // 시트를 쓰지 않는 할당(관리 전용)은 막지 않는다
    await assignAccount(admin, personal(sw.id, full.id, b.id, { isAdmin: true, consumesSeat: false }))
    // 시트 수가 숨김인 할당자도 서버가 같은 판정으로 막는다 — 거절 문구에 숨긴 수가 실리지 않는다. 플랜 이름이 숨김이면 이름도 없다
    const c = await person('다')
    const m = await person('관리 책임자')
    await prisma.software.update({ where: { id: sw.id }, data: { managerId: m.id } })
    const hidden = withVisibility(asUser(m.id), { 'software.seats': { general: false, manager: false } })
    await expect(assignAccount(hidden, personal(sw.id, full.id, c.id))).rejects.toThrow(new Conflict('시트 상한 초과로 할당 불가'))
    const noName = withVisibility(asUser(m.id), { 'software.seats': { general: true, manager: true }, 'software.plan': { general: false, manager: false } })
    await expect(assignAccount(noName, personal(sw.id, full.id, c.id))).rejects.toThrow(new Conflict('플랜 시트 1/1, 상한 초과로 할당 불가'))

    const plan = (await getSoftware(admin, sw.id)).plans.find((p) => p.name === '풀')!
    expect(plan.used).toBe(1)
    expect(plan.over).toBe(0)
  })

  it('상한이 없는 플랜은 그대로 할당한다', async () => {
    const { sw, viewer } = await sketchline()
    for (const n of ['가', '나', '다']) await assignAccount(admin, personal(sw.id, viewer.id, (await person(n)).id))
    expect(await prisma.softwareAccount.count({ where: { planId: viewer.id, consumesSeat: true } })).toBe(3)
  })

  it('이미 넘겨 쓰는 플랜 — 새 할당은 상한 아래가 될 때까지 거절, 해제는 된다(상한을 줄인 기존 데이터)', async () => {
    const { sw, full } = await sketchline()
    const ids: string[] = []
    for (const n of ['가', '나', '다']) ids.push((await assignAccount(admin, personal(sw.id, full.id, (await person(n)).id))).id)
    // 상한을 줄여 이미 넘긴 상태를 만든다 — 3/2
    await prisma.licensePlan.update({ where: { id: full.id }, data: { seatTotal: 2 } })
    const d = await person('라')
    await expect(assignAccount(admin, personal(sw.id, full.id, d.id))).rejects.toThrow(new Conflict('풀 시트 3/2, 상한 초과로 할당 불가'))

    // 해제는 막지 않는다 — 2/2 가 되어도 딱 채움이라 새 할당은 아직 넘는다
    const row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id: ids[0]! } })
    await releaseAccount(admin, { id: row.id, version: row.version })
    await expect(assignAccount(admin, personal(sw.id, full.id, d.id))).rejects.toThrow(Conflict)
    const row2 = await prisma.softwareAccount.findUniqueOrThrow({ where: { id: ids[1]! } })
    await releaseAccount(admin, { id: row2.id, version: row2.version })
    await assignAccount(admin, personal(sw.id, full.id, d.id))
  })

  it('같은 플랜의 마지막 시트에 두 요청이 같은 때 오면 하나만 들어간다', async () => {
    const { sw, full } = await sketchline()
    await prisma.licensePlan.update({ where: { id: full.id }, data: { seatTotal: 1 } })
    const [a, b] = [await person('가'), await person('나')]
    const res = await Promise.allSettled([
      assignAccount(admin, personal(sw.id, full.id, a.id)),
      assignAccount(admin, personal(sw.id, full.id, b.id)),
    ])
    expect(res.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const rejected = res.find((r) => r.status === 'rejected') as PromiseRejectedResult
    expect(rejected.reason).toBeInstanceOf(Conflict)
    expect(await prisma.softwareAccount.count({ where: { planId: full.id, consumesSeat: true } })).toBe(1)
  })

  it('계정을 고쳐 시트를 새로 차지하면(플랜 옮김 · 시트 소비 켬) 할당과 같이 막고, 이미 차지한 계정의 다른 칸은 고친다', async () => {
    const { sw, full, viewer } = await sketchline()
    await prisma.licensePlan.update({ where: { id: full.id }, data: { seatTotal: 1 } })
    await assignAccount(admin, personal(sw.id, full.id, (await person('가')).id))
    const { id } = await assignAccount(admin, personal(sw.id, viewer.id, (await person('나')).id))
    let row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id } })
    await expect(updateAccount(admin, { id, version: row.version, planId: full.id })).rejects.toThrow(Conflict)
    const free = await assignAccount(admin, personal(sw.id, full.id, (await person('다')).id, { consumesSeat: false, isAdmin: true }))
    row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id: free.id } })
    await expect(updateAccount(admin, { id: free.id, version: row.version, consumesSeat: true })).rejects.toThrow(Conflict)

    // 상한을 줄여 이미 넘긴 플랜 — 시트를 차지한 계정의 관리자 여부는 고칠 수 있다
    await prisma.licensePlan.update({ where: { id: full.id }, data: { seatTotal: 0 } })
    const held = await prisma.softwareAccount.findFirstOrThrow({ where: { planId: full.id, consumesSeat: true } })
    await updateAccount(admin, { id: held.id, version: held.version, isAdmin: true })
  })

  it('해제하면 좌석이 돌아온다', async () => {
    const { sw, full } = await sketchline()
    const a = await person('가')
    const { id } = await assignAccount(admin, personal(sw.id, full.id, a.id))
    const row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id } })
    await releaseAccount(admin, { id, version: row.version })

    const plan = (await getSoftware(admin, sw.id)).plans.find((p) => p.name === '풀')!
    expect(plan.used).toBe(0)
  })
})

describe('계정의 모양', () => {
  it('플랜 없이 좌석을 쓴다고 적을 수 없다', async () => {
    const { sw } = await sketchline()
    const a = await person('가')
    // 묶을 플랜이 없으면 어느 좌석 막대에도 나타나지 않는 계정이 된다.
    await expect(assignAccount(admin, personal(sw.id, null, a.id))).rejects.toThrow(Invalid)
  })

  it('플랜이 없어도 좌석을 쓰지 않으면 받는다 — 관리 전용 계정', async () => {
    const { sw } = await sketchline()
    const a = await person('가')
    const { id } = await assignAccount(
      admin,
      personal(sw.id, null, a.id, { isAdmin: true, consumesSeat: false }),
    )
    expect(id).toBeTruthy()
  })

  it('다른 소프트웨어의 플랜을 고를 수 없다', async () => {
    const { full } = await sketchline()
    const other = await createSoftware(admin, {
      name: 'Talkbase', vendor: null, type: 'SAAS', note: null,
    })
    const a = await person('가')
    await expect(assignAccount(admin, personal(other.id, full.id, a.id)))
      .rejects.toThrow(Invalid)
  })

  it('개인 계정에는 사용자가 있어야 하고 책임자는 없어야 한다', async () => {
    const { sw, full } = await sketchline()
    const a = await person('가')
    await expect(assignAccount(admin, {
      ...personal(sw.id, full.id, a.id), personId: null,
    })).rejects.toThrow(Invalid)
    await expect(assignAccount(admin, {
      ...personal(sw.id, full.id, a.id), sharedAccountResponsibleId: a.id,
    })).rejects.toThrow(Invalid)
  })

  it('퇴사자에게 계정을 새로 주지 않는다', async () => {
    const { sw, full } = await sketchline()
    const a = await person('가')
    await markLeft(a.id)
    // 퇴사 처리 자체는 막지 않지만(계정 해제는 SaaS 쪽 일이다) 새로 주는 것은 막는다.
    await expect(assignAccount(admin, personal(sw.id, full.id, a.id))).rejects.toThrow(Conflict)
  })
})

describe('중복 보유', () => {
  it('같은 사람이 같은 플랜을 두 번 갖지 못한다', async () => {
    const { sw, full } = await sketchline()
    const a = await person('가')
    await assignAccount(admin, personal(sw.id, full.id, a.id))
    // 라이선스 수량을 한 사람이 둘 차지하는 일을 막는다.
    await expect(assignAccount(admin, personal(sw.id, full.id, a.id))).rejects.toThrow(Conflict)
  })

  it('다른 플랜 둘은 가질 수 있다 — 풀 + 뷰어', async () => {
    const { sw, full, viewer } = await sketchline()
    const a = await person('가')
    await assignAccount(admin, personal(sw.id, full.id, a.id))
    await assignAccount(admin, personal(sw.id, viewer.id, a.id))
    expect((await listAccounts(admin, { personId: a.id })).length).toBe(2)
  })

  it('해제한 뒤에는 같은 플랜을 다시 받을 수 있다', async () => {
    const { sw, full } = await sketchline()
    const a = await person('가')
    const { id } = await assignAccount(admin, personal(sw.id, full.id, a.id))
    const row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id } })
    await releaseAccount(admin, { id, version: row.version })
    // 부분 유니크가 RELEASED 를 비껴간다.
    await assignAccount(admin, personal(sw.id, full.id, a.id))
    expect((await listAccounts(admin, { personId: a.id })).length).toBe(1)
    expect((await listAccounts(admin, { personId: a.id, includeReleased: true })).length).toBe(2)
  })
})

describe('공용계정', () => {
  async function shared() {
    const { sw, full } = await sketchline()
    const responsible = await maker('책임자')
    const member = await person('구성원')
    const { id } = await assignAccount(responsible.ctx, {
      softwareId: sw.id, planId: full.id, personId: null,
      isAdmin: true, consumesSeat: true, isShared: true,
      sharedAccountResponsibleId: responsible.id, loginId: 'ops@example.com',
      access: [responsible.id, member.id],
    })
    return { sw, full, id, responsible, member }
  }

  it('책임자 없이 만들 수 없다', async () => {
    const { sw, full } = await sketchline()
    await expect(assignAccount(admin, {
      softwareId: sw.id, planId: full.id, personId: null,
      isAdmin: true, consumesSeat: true, isShared: true,
      sharedAccountResponsibleId: null, loginId: null, access: [],
    })).rejects.toThrow(Invalid)
  })

  it('명단 없이 만들 수 없다', async () => {
    const { sw, full } = await sketchline()
    const responsible = await person('책임자')
    await expect(assignAccount(admin, {
      softwareId: sw.id, planId: full.id, personId: null,
      isAdmin: true, consumesSeat: true, isShared: true,
      sharedAccountResponsibleId: responsible.id, loginId: null, access: [],
    })).rejects.toThrow(Invalid)
  })

  it('만들 때 명단이 기록된다', async () => {
    const { id } = await shared()
    expect(await listAccessRecords(admin, id)).toHaveLength(2)
  })

  it('책임자가 바뀔 때 맡는 사람이 명단을 함께 적어야 확인한다(05-questions U5-9 (ㄱ))', async () => {
    const { id, member } = await shared()
    await expect(confirmSharedResponsible(asUser(member.id), { accountId: id, access: [] })).rejects.toThrow(Invalid)
  })

  it('명단은 덮어쓰지 않고 시점마다 쌓인다', async () => {
    const { id, member } = await shared()
    await recordAccess(admin, { accountId: id, personIds: [member.id] })
    await recordAccess(admin, { accountId: id, personIds: [member.id] })

    // 2(생성) + 1 + 1(실사 기록) = 4. 같은 사람이 여러 번 나온다.
    expect(await listAccessRecords(admin, id)).toHaveLength(4)
  })

  it('퇴사자를 책임자로 지정할 수 없다 — 지정은 최고 관리자, 받을 수 있는 사람만(03-decisions 8-3)', async () => {
    const { id, member } = await shared()
    await markLeft(member.id)
    await expect(assignSharedResponsible(su, { accountId: id, personId: member.id, reason: '교체' })).rejects.toThrow(Conflict)
  })
})

describe('계정 목록의 회수 필요 표시 — reclaim(U-12d, S-6)', () => {
  it('회수 대기와 같은 기준 — 사용자 퇴사는 HOLDER_LEFT, 공용 계정 책임자 퇴사는 RESPONSIBLE_LEFT, 해제하면 null', async () => {
    const { sw, full } = await sketchline()
    const a = await person('가')
    const b = await person('나')
    const { id } = await assignAccount(admin, personal(sw.id, full.id, a.id))
    await assignAccount(admin, personal(sw.id, full.id, b.id))
    const responsible = await maker('책임자')
    const shared = await assignAccount(responsible.ctx, {
      softwareId: sw.id, planId: full.id, personId: null,
      isAdmin: true, consumesSeat: true, isShared: true,
      sharedAccountResponsibleId: responsible.id, loginId: null, access: [responsible.id],
    })
    const reclaimOf = async () => new Map((await listAccounts(admin, { softwareId: sw.id, includeReleased: true })).map((r) => [r.id, r.reclaim]))
    expect([...(await reclaimOf()).values()].every((v) => v === null)).toBe(true)

    await markLeft(a.id)
    await markLeft(responsible.id)
    const after = await reclaimOf()
    expect(after.get(id)).toBe('HOLDER_LEFT')
    expect(after.get(shared.id)).toBe('RESPONSIBLE_LEFT')
    // 회수 대기 목록과 건수가 같다 — 상태 칸 · 필터 버튼 · 회수 대기가 한 기준
    expect([...after.values()].filter((v) => v !== null).length).toBe((await listReclaimPending(admin)).length)

    const row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id } })
    await releaseAccount(admin, { id, version: row.version })
    expect((await reclaimOf()).get(id)).toBeNull()
  })

  it('관리 책임자는 맡은 소프트웨어의 계정 표를 보지만 퇴사 여부(reclaim)는 받지 않는다 — 회수 대기와 같은 범위', async () => {
    const { sw, full } = await sketchline()
    const a = await person('가')
    const mgr = await person('책임')
    await assignAccount(admin, personal(sw.id, full.id, a.id))
    await prisma.software.update({ where: { id: sw.id }, data: { managerId: mgr.id } })
    await markLeft(a.id)
    const mine = await listAccounts(asUser(mgr.id), { softwareId: sw.id })
    expect(mine.length).toBe(1)
    expect(mine[0].reclaim).toBeNull()
    expect((await listAccounts(admin, { softwareId: sw.id }))[0].reclaim).toBe('HOLDER_LEFT')
  })
})

describe('회수 대기', () => {
  it('사용자가 퇴사하면 올라온다', async () => {
    const { sw, full } = await sketchline()
    const a = await person('가')
    await assignAccount(admin, personal(sw.id, full.id, a.id))
    expect(await listReclaimPending(admin)).toEqual([])

    await markLeft(a.id)
    const rows = await listReclaimPending(admin)
    expect(rows.length).toBe(1)
    expect(rows[0].reason).toBe('HOLDER_LEFT')
    expect(rows[0].personName).toBe('가')
  })

  it('공용계정 책임자가 퇴사해도 올라온다 — 이유가 다르다', async () => {
    const { sw, full } = await sketchline()
    const responsible = await maker('책임자')
    await assignAccount(responsible.ctx, {
      softwareId: sw.id, planId: full.id, personId: null,
      isAdmin: true, consumesSeat: true, isShared: true,
      sharedAccountResponsibleId: responsible.id, loginId: null, access: [responsible.id],
    })
    await markLeft(responsible.id)

    const rows = await listReclaimPending(admin)
    expect(rows.length).toBe(1)
    expect(rows[0].reason).toBe('RESPONSIBLE_LEFT')
  })

  it('해제하면 목록에서 빠진다', async () => {
    const { sw, full } = await sketchline()
    const a = await person('가')
    const { id } = await assignAccount(admin, personal(sw.id, full.id, a.id))
    await markLeft(a.id)
    expect((await listReclaimPending(admin)).length).toBe(1)

    const row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id } })
    await releaseAccount(admin, { id, version: row.version })
    expect(await listReclaimPending(admin)).toEqual([])
  })
})

describe('삭제', () => {
  it('플랜이 있는 소프트웨어는 지울 수 없다', async () => {
    const { sw } = await sketchline()
    await expect(deleteSoftware(admin, sw.id)).rejects.toThrow(Conflict)
  })

  it('계정이 있는 플랜은 지울 수 없다', async () => {
    const { sw, full } = await sketchline()
    const a = await person('가')
    await assignAccount(admin, personal(sw.id, full.id, a.id))
    await expect(deletePlan(admin, full.id)).rejects.toThrow(Conflict)
  })

  it('비우면 지울 수 있다', async () => {
    const { sw, full, viewer } = await sketchline()
    await deletePlan(admin, full.id)
    await deletePlan(admin, viewer.id)
    await expect(deleteSoftware(admin, sw.id)).resolves.toBeUndefined()
  })
})

describe('변경 이력', () => {
  it('소프트웨어·플랜·계정 변경이 change_log 에 남는다', async () => {
    const { sw, full } = await sketchline()
    const a = await person('가')
    const { id } = await assignAccount(admin, personal(sw.id, full.id, a.id))
    const row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id } })
    await releaseAccount(admin, { id, version: row.version })

    const types = (await prisma.changeLog.findMany({ orderBy: { at: 'asc' } })).map((r) => r.type)
    // 자산이 아니므로 asset_event 가 아니라 change_log 에 남는다.
    expect(types).toContain('SW_CREATE')
    expect(types).toContain('PLAN_CREATE')
    expect(types).toContain('ACCOUNT_ASSIGN')
    expect(types).toContain('ACCOUNT_RELEASE')
  })
})

describe('계정 조회 범위', () => {
  it('USER 는 자기 계정만 본다', async () => {
    const { sw, full, viewer } = await sketchline()
    const me = await person('나')
    const other = await person('남')
    await assignAccount(admin, personal(sw.id, full.id, me.id))
    await assignAccount(admin, personal(sw.id, viewer.id, other.id))

    expect((await listAccounts(admin)).length).toBe(2)
    const mine = await listAccounts(asUser(me.id))
    expect(mine.length).toBe(1)
    expect(mine[0].personId).toBe(me.id)
  })

  it('USER 가 남의 id 로 질의해도 자기 것만 온다', async () => {
    const { sw, full, viewer } = await sketchline()
    const me = await person('나')
    const other = await person('남')
    await assignAccount(admin, personal(sw.id, full.id, me.id))
    await assignAccount(admin, personal(sw.id, viewer.id, other.id))
    // 화면의 필터는 인가가 아니다 — 질의에서 좁힌다 (함정 27).
    const rows = await listAccounts(asUser(me.id), { personId: other.id })
    expect(rows.map((r) => r.personId)).toEqual([me.id])
  })

  it('임직원과 연결되지 않은 USER 에게는 빈 목록이 간다', async () => {
    const { sw, full } = await sketchline()
    const a = await person('가')
    await assignAccount(admin, personal(sw.id, full.id, a.id))
    expect(await listAccounts(user)).toEqual([])
  })

  it('USER 에게는 남의 계정 식별자가 가지 않는다', async () => {
    const { sw, full } = await sketchline()
    const me = await person('나')
    await assignAccount(admin, personal(sw.id, full.id, me.id, { loginId: 'me@corp' }))
    // 자기 계정의 식별자는 본인이 아는 값이므로 보낸다.
    expect((await listAccounts(asUser(me.id)))[0].loginId).toBe('me@corp')
  })

  it('접근자 명단과 회수 대기는 담당자만 본다', async () => {
    const { sw, full } = await sketchline()
    const responsible = await maker('책임자')
    const { id } = await assignAccount(responsible.ctx, {
      softwareId: sw.id, planId: full.id, personId: null,
      isAdmin: true, consumesSeat: true, isShared: true,
      sharedAccountResponsibleId: responsible.id, loginId: 'ops', access: [responsible.id],
    })
    // 그 계정의 관리 책임자가 아니면 없는 것과 같다 — 객체 단위 판정(단계 U-5b)
    await expect(listAccessRecords(user, id)).rejects.toThrow(NotFound)
    await expect(listReclaimPending(user)).rejects.toThrow(Forbidden)
    await expect(countReclaimPending(user)).rejects.toThrow(Forbidden)
  })
})

describe('정지 상태', () => {
  it('정지하면 좌석에서 빠진다', async () => {
    const { sw, full } = await sketchline()
    const a = await person('가')
    const { id } = await assignAccount(admin, personal(sw.id, full.id, a.id))
    const row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id } })
    await updateAccount(admin, { id, version: row.version, status: 'SUSPENDED' })
    // 쓰지 못하게 막아 둔 계정이므로 이용자로 세지 않는다 — 03-flows 10.
    expect((await getSoftware(admin, sw.id)).plans.find((p) => p.name === '풀')!.used).toBe(0)
  })

  it('정지된 계정도 퇴사하면 회수 대기에 올라온다', async () => {
    const { sw, full } = await sketchline()
    const a = await person('가')
    const { id } = await assignAccount(admin, personal(sw.id, full.id, a.id))
    const row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id } })
    await updateAccount(admin, { id, version: row.version, status: 'SUSPENDED' })
    await markLeft(a.id)
    // 정지는 원장 안의 표시일 뿐 SaaS 쪽 계정은 남아 있다.
    expect((await listReclaimPending(admin)).length).toBe(1)
  })

  it('해제된 계정은 회수 대기에서 빠진다', async () => {
    const { sw, full } = await sketchline()
    const a = await person('가')
    const { id } = await assignAccount(admin, personal(sw.id, full.id, a.id))
    await markLeft(a.id)
    const row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id } })
    await releaseAccount(admin, { id, version: row.version })
    expect(await countReclaimPending(admin)).toBe(0)
  })
})

describe('좌석 상한 0', () => {
  it('0 은 "좌석을 다 뺐다" 다 — null 과 다르다. 시트를 쓰는 할당은 모두 막는다', async () => {
    const { sw, full } = await sketchline()
    await prisma.licensePlan.update({ where: { id: full.id }, data: { seatTotal: 0 } })
    const a = await person('가')
    await expect(assignAccount(admin, personal(sw.id, full.id, a.id))).rejects.toThrow(new Conflict('풀 시트 0/0, 상한 초과로 할당 불가'))

    const plan = (await getSoftware(admin, sw.id)).plans.find((p) => p.name === '풀')!
    expect(plan.seatTotal).toBe(0)
    expect(plan.over).toBe(0)
  })

})

describe('낙관적 잠금', () => {
  it('낡은 version 으로 저장하면 거부된다', async () => {
    const { sw, full } = await sketchline()
    const a = await person('가')
    const { id } = await assignAccount(admin, personal(sw.id, full.id, a.id))

    const swRow = await prisma.software.findUniqueOrThrow({ where: { id: sw.id } })
    await expect(updateSoftware(admin, { id: sw.id, version: swRow.version + 5, name: 'X' }))
      .rejects.toThrow(Conflict)
    await expect(updatePlan(admin, { id: full.id, version: 99, name: 'X' })).rejects.toThrow(Conflict)
    await expect(updateAccount(admin, { id, version: 99, isAdmin: true })).rejects.toThrow(Conflict)
    await expect(releaseAccount(admin, { id, version: 99 })).rejects.toThrow(Conflict)
  })
})

describe('끝난 계정', () => {
  it('해제된 계정은 고칠 수도, 책임자를 바꿀 수도, 명단을 쌓을 수도 없다', async () => {
    const { sw, full } = await sketchline()
    const responsible = await maker('책임자')
    const next = await person('다음')
    const { id } = await assignAccount(responsible.ctx, {
      softwareId: sw.id, planId: full.id, personId: null,
      isAdmin: true, consumesSeat: true, isShared: true,
      sharedAccountResponsibleId: responsible.id, loginId: 'ops', access: [responsible.id],
    })
    const row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id } })
    await releaseAccount(admin, { id, version: row.version })
    const released = await prisma.softwareAccount.findUniqueOrThrow({ where: { id } })

    await expect(updateAccount(admin, { id, version: released.version, isAdmin: false }))
      .rejects.toThrow(Conflict)
    await expect(assignSharedResponsible(su, { accountId: id, personId: next.id, reason: '교체' })).rejects.toThrow(Conflict)
    await expect(recordAccess(admin, { accountId: id, personIds: [next.id] }))
      .rejects.toThrow(Conflict)
  })
})

describe('명단의 주인', () => {
  it('개인 계정에는 명단을 적지 않는다', async () => {
    const { sw, full } = await sketchline()
    const a = await person('가')
    const b = await person('나')
    // 접근자 표는 공용계정 전용이다. 개인 계정 행이 섞이면 증적에 주인 없는 줄이 생긴다.
    await expect(assignAccount(admin, { ...personal(sw.id, full.id, a.id), access: [b.id] }))
      .rejects.toThrow(Invalid)
    expect(await prisma.sharedAccountAccess.count()).toBe(0)
  })

  it('명단에 없는 임직원이 섞이면 거부한다', async () => {
    const { sw, full } = await sketchline()
    const responsible = await maker('책임자')
    await expect(assignAccount(responsible.ctx, {
      softwareId: sw.id, planId: full.id, personId: null,
      isAdmin: true, consumesSeat: true, isShared: true,
      sharedAccountResponsibleId: responsible.id, loginId: null,
      access: [responsible.id, '00000000-0000-0000-0000-000000000000'],
    })).rejects.toThrow(Invalid)
    // 계정도 함께 롤백되어야 한다 — 절대 규칙 6.
    expect(await prisma.softwareAccount.count()).toBe(0)
  })
})

describe('플랜 없는 계정', () => {
  it('한 사람에게 하나만 둔다', async () => {
    const { sw } = await sketchline()
    const a = await person('가')
    const mk = () => assignAccount(
      admin, personal(sw.id, null, a.id, { isAdmin: true, consumesSeat: false }),
    )
    await mk()
    // 부분 유니크가 plan_id NULL 을 비껴가 둘이 생기던 자리다.
    await expect(mk()).rejects.toThrow(Conflict)
  })
})

describe('금액 자리', () => {
  it('단가가 Decimal 자리를 넘으면 400 쪽 오류로 막는다', async () => {
    const { sw } = await sketchline()
    // 상한을 보지 않으면 DB 까지 내려가 500 이 나간다.
    await expect(createPlan(admin, {
      softwareId: sw.id, name: '큰돈', seatTotal: null,
      unitPrice: '9999999999999', currency: 'KRW',
    })).rejects.toThrow(Invalid)
  })
})

describe('플랜 단가 기준 — 단가와 짝, 비우면 월(03-flows 10 "플랜 단가와 단가 기준", 03-decisions 13-66)', () => {
  const planOf = async (softwareId: string, id: string) => (await getSoftware(admin, softwareId)).plans.find((p) => p.id === id)!

  it('단가를 적고 기준을 보내지 않으면 월(1)이고, 단가가 없으면 기준도 없다', async () => {
    const { sw, full } = await sketchline()
    expect(await planOf(sw.id, full.id)).toMatchObject({ unitPrice: '20000', unitPriceMonths: 1 })
    const free = await createPlan(admin, { softwareId: sw.id, name: '단가 없음', seatTotal: 3, unitPrice: null, unitPriceMonths: 12, currency: null })
    // 단가 없이 보낸 기준은 버린다 — 짝이 없다
    expect(await planOf(sw.id, free.id)).toMatchObject({ unitPrice: null, unitPriceMonths: null })
  })

  it('분기 단가로 만들고, 연으로 고치고, 단가를 지우면 기준도 지워진다 — 이력에 기준이 남는다', async () => {
    const { sw } = await sketchline()
    const q = await createPlan(admin, { softwareId: sw.id, name: '분기', seatTotal: 5, unitPrice: '270000', unitPriceMonths: 3, currency: 'KRW' })
    let p = await planOf(sw.id, q.id)
    expect(p).toMatchObject({ unitPrice: '270000', unitPriceMonths: 3 })
    await updatePlan(admin, { id: q.id, version: p.version, unitPriceMonths: 12 })
    p = await planOf(sw.id, q.id)
    expect(p).toMatchObject({ unitPrice: '270000', unitPriceMonths: 12 })
    // 단가만 고치면 기준은 그대로다
    await updatePlan(admin, { id: q.id, version: p.version, unitPrice: '300000' })
    p = await planOf(sw.id, q.id)
    expect(p).toMatchObject({ unitPrice: '300000', unitPriceMonths: 12 })
    await updatePlan(admin, { id: q.id, version: p.version, unitPrice: null })
    p = await planOf(sw.id, q.id)
    expect(p).toMatchObject({ unitPrice: null, unitPriceMonths: null })
    // 단가를 다시 적으면 기준은 월부터
    await updatePlan(admin, { id: q.id, version: p.version, unitPrice: '1000' })
    expect(await planOf(sw.id, q.id)).toMatchObject({ unitPrice: '1000', unitPriceMonths: 1 })
    const logs = await prisma.changeLog.findMany({ where: { entityId: q.id, type: 'PLAN_UPDATE' }, orderBy: { at: 'asc' } })
    expect((logs[0]!.after as { unitPriceMonths: number }).unitPriceMonths).toBe(12)
  })

  it('고를 수 없는 기준(2개월 · 18개월)은 400 쪽 오류로 막는다 — DB 까지 내려가지 않는다', async () => {
    const { sw, full } = await sketchline()
    await expect(createPlan(admin, { softwareId: sw.id, name: '두 달', seatTotal: 1, unitPrice: '1000', unitPriceMonths: 2, currency: 'KRW' }))
      .rejects.toThrow(Invalid)
    const p = await planOf(sw.id, full.id)
    await expect(updatePlan(admin, { id: full.id, version: p.version, unitPriceMonths: 18 })).rejects.toThrow(Invalid)
  })

  it('단가가 숨김인 사람에게는 단가 기준도 오지 않는다(software.planPrice)', async () => {
    const { sw } = await sketchline()
    const plan = (await getSoftware(user, sw.id)).plans[0]!
    expect('unitPrice' in plan).toBe(false)
    expect('unitPriceMonths' in plan).toBe(false)
  })})

describe('숨긴 칸은 쓰지도 못한다 — 플랜 단가(07-permissions, 03-decisions 13-85, 리뷰 R-37)', () => {
  // 소프트웨어를 고칠 수 있지만(software 수정) 비용 조회가 없어 플랜 단가가 숨김인 사람
  const editor: Ctx = asCtx('u-editor', { software: 2 })
  const row = (id: string) => prisma.licensePlan.findUniqueOrThrow({ where: { id } })
  const priced = async () => {
    const { sw, full } = await sketchline()
    const p = await row(full.id)
    await updatePlan(admin, { id: full.id, version: p.version, unitPrice: '15000', unitPriceMonths: 12, currency: 'KRW' })
    return { sw, full, before: await row(full.id) }
  }

  it('전제 — 이 사람은 플랜을 고칠 수 있고 단가는 보이지 않는다', async () => {
    const { sw } = await sketchline()
    const dto = await getSoftware(editor, sw.id)
    expect(dto.can.seePlanPrice).toBe(false)
    expect(dto.plans.every((p) => !('unitPrice' in p))).toBe(true)
  })

  it('① 숨김인 사람이 단가를 실어 고치면 거절한다 — 플랜도 이력도 그대로', async () => {
    const { full, before } = await priced()
    const logs = await prisma.changeLog.count({ where: { entityId: full.id } })
    await expect(updatePlan(editor, { id: full.id, version: before.version, unitPrice: '1' })).rejects.toThrow(Forbidden)
    // 단가 기준만, 통화만 실어도 같다 — 셋 가운데 하나라도 있으면 쓰기다
    await expect(updatePlan(editor, { id: full.id, version: before.version, unitPriceMonths: 1 })).rejects.toThrow(Forbidden)
    await expect(updatePlan(editor, { id: full.id, version: before.version, currency: 'USD' })).rejects.toThrow(Forbidden)
    // 다른 칸과 함께 실어도 통째로 거절한다 — 이름만 바뀌고 넘어가지 않는다
    await expect(updatePlan(editor, { id: full.id, version: before.version, name: '새 이름', unitPrice: '1' })).rejects.toThrow(Forbidden)
    expect(await row(full.id)).toEqual(before)
    expect(await prisma.changeLog.count({ where: { entityId: full.id } })).toBe(logs)
  })

  it('빈 값을 실어 단가를 지우는 것도 쓰기다 — 볼 수 없는 단가를 지우지 못한다', async () => {
    const { full, before } = await priced()
    await expect(updatePlan(editor, { id: full.id, version: before.version, unitPrice: null })).rejects.toThrow(Forbidden)
    await expect(updatePlan(editor, { id: full.id, version: before.version, name: '새 이름', unitPrice: null, currency: null })).rejects.toThrow(Forbidden)
    expect(await row(full.id)).toEqual(before)
  })

  it('② 같은 사람이 이름 · 좌석 상한만 고치면 받아들이고 단가는 그대로다', async () => {
    const { full, before } = await priced()
    await updatePlan(editor, { id: full.id, version: before.version, name: '풀 좌석', seatTotal: 12 })
    const after = await row(full.id)
    expect(after).toMatchObject({ name: '풀 좌석', seatTotal: 12, unitPriceMonths: 12, currency: 'KRW' })
    expect(after.unitPrice?.toString()).toBe(before.unitPrice?.toString())
  })

  it('③ 단가가 보이는 사람은 단가를 고친다', async () => {
    const { full, before } = await priced()
    await updatePlan(admin, { id: full.id, version: before.version, unitPrice: '20000', unitPriceMonths: 1 })
    expect(await row(full.id)).toMatchObject({ unitPriceMonths: 1 })
    expect(Number((await row(full.id)).unitPrice)).toBe(20000)
    // 공개 범위에서 단가를 공개로 바꾸면 비용 권한이 없어도 고친다 — 판정은 "보이는가" 하나다
    const opened = withVisibility(editor, { 'software.planPrice': { general: true, manager: true } })
    const now = await row(full.id)
    await updatePlan(opened, { id: full.id, version: now.version, unitPrice: '21000' })
    expect(Number((await row(full.id)).unitPrice)).toBe(21000)
  })

  it('④ 숨김인 사람이 단가를 실어 만들면 거절한다 — 플랜이 생기지 않는다', async () => {
    const { sw } = await sketchline()
    const n = await prisma.licensePlan.count({ where: { softwareId: sw.id } })
    await expect(createPlan(editor, { softwareId: sw.id, name: '값 있음', seatTotal: 1, unitPrice: '1000', currency: 'KRW' })).rejects.toThrow(Forbidden)
    await expect(createPlan(editor, { softwareId: sw.id, name: '기준만', seatTotal: 1, unitPrice: null, unitPriceMonths: 12, currency: null })).rejects.toThrow(Forbidden)
    await expect(createPlan(editor, { softwareId: sw.id, name: '통화만', seatTotal: 1, unitPrice: null, currency: 'USD' })).rejects.toThrow(Forbidden)
    expect(await prisma.licensePlan.count({ where: { softwareId: sw.id } })).toBe(n)
  })

  it('숨김인 사람도 단가 없는 플랜은 만든다 — 화면의 플랜 추가 칸이 보내는 모양(빈 단가 · 빈 통화)', async () => {
    const { sw } = await sketchline()
    const made = await createPlan(editor, { softwareId: sw.id, name: '단가 없음', seatTotal: null, unitPrice: null, currency: null })
    expect(await row(made.id)).toMatchObject({ name: '단가 없음', unitPrice: null, unitPriceMonths: null, currency: null })
  })
})

describe('계정 수', () => {
  it('해제된 계정은 세지 않는다', async () => {
    const { sw, full } = await sketchline()
    const a = await person('가')
    const { id } = await assignAccount(admin, personal(sw.id, full.id, a.id))
    expect((await getSoftware(admin, sw.id)).accountCount).toBe(1)

    const row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id } })
    await releaseAccount(admin, { id, version: row.version })
    // listAccounts 기본 조회와 숫자가 맞아야 한다.
    expect((await getSoftware(admin, sw.id)).accountCount).toBe(0)
    expect((await listAccounts(admin)).length).toBe(0)
  })
})

describe('이름 bulk 조회', () => {
  it('여러 소프트웨어의 이름을 한 번에 돌려준다', async () => {
    const { sw } = await sketchline()
    const other = await createSoftware(admin, {
      name: 'Talkbase', vendor: null, type: 'SAAS', note: null,
    })
    const names = await listSoftwareNames(admin, [sw.id, other.id, sw.id])
    expect(names.get(sw.id)).toBe('Sketchline')
    expect(names.get(other.id)).toBe('Talkbase')
    expect(names.size).toBe(2)
  })
})

describe('USER 의 쓰기는 전부 막힌다', () => {
  it('할당·해제·책임자 변경·명단 기록', async () => {
    const { sw, full } = await sketchline()
    const a = await person('가')
    const { id } = await assignAccount(admin, personal(sw.id, full.id, a.id))
    const row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id } })

    await expect(assignAccount(user, personal(sw.id, full.id, a.id))).rejects.toThrow(Forbidden)
    await expect(updateAccount(user, { id, version: row.version, isAdmin: true }))
      .rejects.toThrow(Forbidden)
    await expect(releaseAccount(user, { id, version: row.version })).rejects.toThrow(Forbidden)
    // 책임자 지정은 최고 관리자만 — 없는 화면처럼 404(03-decisions 8-3, 단계 U-5b)
    await expect(assignSharedResponsible(user, { accountId: id, personId: a.id, reason: '교체' })).rejects.toThrow(NotFound)
    // 명단 기록은 그 공용 계정의 관리 책임자도 한다 — 맡지 않은 계정은 없는 것과 같다(단계 U-5b)
    await expect(recordAccess(user, { accountId: id, personIds: [a.id] })).rejects.toThrow(NotFound)
    await expect(deletePlan(user, full.id)).rejects.toThrow(Forbidden)
    await expect(deleteSoftware(user, sw.id)).rejects.toThrow(Forbidden)
  })
})

describe('할당 묶음이 고를 것 — 직무를 그룹으로 쓴다(03-flows 10 "여러 건을 한 번에")', () => {
  /** 직무 하나를 만들고 id 를 돌려준다. 새 표 없이 directory 의 직무를 쓴다. */
  async function role(name: string) {
    await createJobRole(admin, { name, cia: { c: 1, i: 1, a: 1 } })
    return (await prisma.jobRole.findUniqueOrThrow({ where: { name } })).id
  }
  async function personIn(name: string, jobRoleId: string | null) {
    seq += 1
    const p = await createPerson(admin, { email: `r${seq}@example.com`, name, orgId: null, jobRoleId })
    return p.id
  }
  async function setStatus(id: string, status: 'ON_LEAVE' | 'LEFT') {
    const row = await prisma.person.findUniqueOrThrow({ where: { id } })
    await changePersonStatus(su, { id, version: row.version, status })
  }

  it('directory 의 직무와 재직자를 묶어 돌려준다 — 휴직·퇴사·직무 없음은 직무로 들어오지 않는다', async () => {
    const dev = await role('개발')
    const design = await role('디자인')
    await role('빈 직무')
    const a = await personIn('가', dev)
    const b = await personIn('나', dev)
    const c = await personIn('다', design)
    const onLeave = await personIn('라', dev)
    const left = await personIn('마', dev)
    const noRole = await personIn('바', null)
    await setStatus(onLeave, 'ON_LEAVE')
    await setStatus(left, 'LEFT')

    const choices = await getAssignChoices(admin)
    expect(choices.jobRoles.map((r) => [r.name, [...r.activePersonIds].sort()])).toEqual([
      ['개발', [a, b].sort()],
      ['디자인', [c]],
    ])
    expect(choices.activeWithoutJobRole).toBe(1)
    expect(choices.onLeave).toBe(1)
    // 사람 목록은 싣지 않는다 — 할당 칸이 검색으로 찾는다(13-367 ⑤). 휴직자 · 직무 없는 사람은 검색 후보(assignable)로 고른다
    expect(choices).not.toHaveProperty('people')
    void noRole
    // 직무로 선택 — 그 직무의 재직자 이름 · 조직만(휴직 · 퇴사 · 다른 직무 없음), 이메일 없음
    const rows = (await listJobRolePeople(admin, dev)).rows
    expect(rows.map((p) => p.id).sort()).toEqual([a, b].sort())
    expect(rows.every((p) => Object.keys(p).sort().join() === 'id,name,orgName,status')).toBe(true)
  })

  it('직무로 선택의 재직자도 할당 권한과 같다 — USER 는 못 받고, 그 소프트웨어의 관리 책임자는 받는다', async () => {
    const { sw } = await sketchline()
    const dev = await role('개발')
    await personIn('가', dev)
    await expect(listJobRolePeople(user, dev)).rejects.toThrow(Forbidden)
    const mgr = await person('맡은 사람')
    await prisma.software.update({ where: { id: sw.id }, data: { managerId: mgr.id } })
    // 관리 책임자는 받는다 — 범위는 같은 사람의 할당 묶음 직무 목록과 같다(그 사람에게 보이는 임직원 범위)
    const asMgr = asUser(mgr.id)
    const same = (await getAssignChoices(asMgr, sw.id)).jobRoles.find((r) => r.jobRoleId === dev)?.activePersonIds ?? []
    expect((await listJobRolePeople(asMgr, dev, sw.id)).rows.map((p) => p.id).sort()).toEqual([...same].sort())
    await expect(listJobRolePeople(asUser(mgr.id), dev)).rejects.toThrow(Forbidden)
  })

  it('USER 는 받지 못한다 — 할당 권한과 같다(07-permissions)', async () => {
    await expect(getAssignChoices(user)).rejects.toThrow(Forbidden)
  })

  it('[시트 추가] 는 플랜을 고칠 수 있는 사람에게만 — 관리 책임자 자격만으로는 아니다(03-decisions 13-223, 리뷰 R-48 · R-123)', async () => {
    const { sw } = await sketchline()
    expect((await getAssignChoices(admin)).canEditPlan).toBe(true)
    expect((await getAssignChoices(admin, sw.id)).canEditPlan).toBe(true)
    // 그 소프트웨어의 관리 책임자인 일반 임직원 — 할당은 하지만 플랜은 고치지 못한다
    const mgr = await person('맡은 사람')
    await prisma.software.update({ where: { id: sw.id }, data: { managerId: mgr.id } })
    const asManager = asUser(mgr.id)
    const choices = await getAssignChoices(asManager, sw.id)
    expect(choices.canEditPlan).toBe(false)
    await expect(updatePlan(asManager, { id: (await getSoftware(admin, sw.id)).plans[0]!.id, version: 0, seatTotal: 99 })).rejects.toThrow(Forbidden)
  })

  it('직무로 고른 사람에게 한 건씩 할당한다 — 한 건이 막혀도 나머지는 들어간다', async () => {
    const { sw, full } = await sketchline()
    const dev = await role('개발')
    const a = await personIn('가', dev)
    const b = await personIn('나', dev)
    // b 는 이미 같은 플랜을 갖고 있다 — 그 한 건만 막힌다
    await assignAccount(admin, personal(sw.id, full.id, b))

    const picked = (await getAssignChoices(admin)).jobRoles.find((r) => r.name === '개발')!.activePersonIds
    const results = await Promise.allSettled(picked.map((id) => assignAccount(admin, personal(sw.id, full.id, id))))
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1)

    const rows = await listAccounts(admin, { softwareId: sw.id })
    expect(rows.map((r) => r.personId).sort()).toEqual([a, b].sort())
    // 이력도 한 건씩 남는다
    const logs = await prisma.changeLog.count({ where: { entity: 'software_account', type: 'ACCOUNT_ASSIGN' } })
    expect(logs).toBe(2)
  })
})

describe('계정 목록 필터 버튼 (03-decisions 13-4)', () => {
  it('확인 필요 · 전체 · 관리 전용을 목록과 같은 조건으로 세고, 상태 고르기의 기본은 해제됨을 뺀다', async () => {
    const { sw, full } = await sketchline()
    const a = await person('가')
    const b = await person('나')
    const c = await person('다')
    const d = await person('라')
    await assignAccount(admin, personal(sw.id, full.id, a.id))
    const left = await assignAccount(admin, personal(sw.id, full.id, b.id))
    // 관리 전용 — 플랜 없이 좌석을 쓰지 않는 계정(03-flows 10)
    const adminOnly = await assignAccount(admin, personal(sw.id, null, c.id, { consumesSeat: false, isAdmin: true }))
    const released = await assignAccount(admin, personal(sw.id, full.id, d.id))
    const r = await prisma.softwareAccount.findUniqueOrThrow({ where: { id: released.id } })
    await releaseAccount(admin, { id: released.id, version: r.version })
    await markLeft(b.id)

    // 기본(상태 고르기 비움) — 해제됨 제외
    expect(await countAccountsByView(admin)).toEqual({ check: 1, all: 3, admin: 1 })
    // 확인 필요는 회수 대기와 같은 기준이다
    expect((await listAccounts(admin, { needsCheck: true })).map((x) => x.id)).toEqual([left.id])
    expect(await countReclaimPending(admin)).toBe(1)
    expect((await listAccounts(admin, { adminOnly: true })).map((x) => x.id)).toEqual([adminOnly.id])
    // "전체 (해제됨 포함)" 과 "해제됨" 고르기
    expect((await countAccountsByView(admin, { includeReleased: true })).all).toBe(4)
    expect((await countAccountsByView(admin, { status: 'RELEASED' }))).toEqual({ check: 0, all: 1, admin: 0 })
    // 같은 권한 — 모든 계정을 볼 수 없는 임직원은 자기 계정만 센다
    expect(await countAccountsByView(asUser(a.id))).toEqual({ check: 0, all: 1, admin: 0 })
  })
})

describe('계정 목록 여러 개 고르기 (03-decisions 13-7, R-36)', () => {
  it('할 일 줄은 OR · AND, 상태 · 소프트웨어는 여럿 고르면 OR, 줄과 줄 사이는 AND', async () => {
    const { sw, full } = await sketchline()
    const notewell = await createSoftware(admin, { name: 'Notewell', vendor: null, type: 'SAAS', note: null })
    const a = await person('가')
    const b = await person('나')
    const c = await person('다')
    const d = await person('라')
    const plain = await assignAccount(admin, personal(sw.id, full.id, a.id))
    // 퇴사자가 쓰던 계정 — 확인 필요
    const left = await assignAccount(admin, personal(sw.id, full.id, b.id))
    // 퇴사자가 쓰던 관리 전용 계정 — 확인 필요이면서 관리 전용(두 값이 겹친다)
    const leftAdmin = await assignAccount(admin, personal(notewell.id, null, b.id, { consumesSeat: false, isAdmin: true }))
    // 관리 전용
    const adminOnly = await assignAccount(admin, personal(sw.id, null, c.id, { consumesSeat: false, isAdmin: true }))
    const released = await assignAccount(admin, personal(notewell.id, null, d.id, { consumesSeat: false }))
    const r = await prisma.softwareAccount.findUniqueOrThrow({ where: { id: released.id } })
    await releaseAccount(admin, { id: released.id, version: r.version })
    await markLeft(b.id)
    const ids = async (f: Parameters<typeof listAccounts>[1]) => (await listAccounts(admin, f)).map((x) => x.id).sort()

    // 할 일 줄 — OR(기본)는 하나라도, AND 는 둘 다
    expect(await ids({ needsCheck: true, adminOnly: true })).toEqual([left.id, leftAdmin.id, adminOnly.id].sort())
    expect(await ids({ needsCheck: true, adminOnly: true, viewOp: 'or' })).toEqual([left.id, leftAdmin.id, adminOnly.id].sort())
    expect(await ids({ needsCheck: true, adminOnly: true, viewOp: 'and' })).toEqual([leftAdmin.id])
    // 하나만 고른 줄은 묶음이 뜻이 없다
    expect(await ids({ needsCheck: true, viewOp: 'and' })).toEqual([left.id, leftAdmin.id].sort())

    // 상태 여럿 — 해제됨을 고르면 해제된 계정까지(기본은 해제됨 제외)
    expect(await ids({ statuses: ['ACTIVE', 'SUSPENDED'] })).toEqual([plain.id, left.id, leftAdmin.id, adminOnly.id].sort())
    expect(await ids({ statuses: ['ACTIVE', 'SUSPENDED', 'RELEASED'] })).toHaveLength(5)
    expect(await ids({ statuses: ['RELEASED'] })).toEqual([released.id])

    // 소프트웨어 여럿 — OR. 줄 사이 AND — 관리 전용 · AND 소프트웨어가 Notewell
    expect(await ids({ softwareIds: [sw.id, notewell.id] })).toHaveLength(4)
    expect(await ids({ adminOnly: true, softwareIds: [notewell.id] })).toEqual([leftAdmin.id])

    // 건수 — 버튼마다 그 버튼 하나만 골랐을 때, 다른 줄(소프트웨어)은 걸린 채
    expect(await countAccountsByView(admin, { softwareIds: [notewell.id] })).toEqual({ check: 1, all: 1, admin: 1 })
    expect(await countAccountsByView(admin, { softwareIds: [sw.id], statuses: ['ACTIVE', 'SUSPENDED'] })).toEqual({ check: 1, all: 3, admin: 1 })
  })
})

describe('소프트웨어 상세 계정 표 — 사용자 이메일 · 직무 · 할당일(03-decisions 13-36)', () => {
  it('withPerson 이면 directory 가 공개 범위로 거른 이메일 · 직무를 싣고, 할당일은 늘 싣는다', async () => {
    const { sw, full } = await sketchline()
    await createJobRole(admin, { name: '디자이너', cia: { c: 1, i: 1, a: 1 } })
    const roleId = (await prisma.jobRole.findUniqueOrThrow({ where: { name: '디자이너' } })).id
    const p = await createPerson(admin, { email: 'designer@example.com', name: '김디자', orgId: null, jobRoleId: roleId })
    const q = await person('이직무없음')
    await assignAccount(admin, personal(sw.id, full.id, p.id))
    await assignAccount(admin, personal(sw.id, full.id, q.id))

    // 자산 담당자(directory · job_grade 조회)는 둘 다 본다. 직무가 없는 사람은 null
    const rows = await listAccounts(admin, { softwareId: sw.id }, { withPerson: true })
    const a = rows.find((r) => r.personId === p.id)!
    const b = rows.find((r) => r.personId === q.id)!
    expect(a.personEmail).toBe('designer@example.com')
    expect(a.personJob).toBe('디자이너')
    expect(b.personJob).toBeNull()
    expect(a.assignedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/)

    // 계정 관리 목록(withPerson 없음)에는 싣지 않는다 — 할당일만
    const plain = (await listAccounts(admin, { softwareId: sw.id })).find((r) => r.personId === p.id)!
    expect('personEmail' in plain).toBe(false)
    expect('personJob' in plain).toBe(false)
    expect(plain.assignedOn).toBe(a.assignedOn)

    // `software` 조회만 가진 사람 — 이메일 · 직무는 기본 숨김이라 필드째 없다(dto 가 거른다, 07-permissions)
    const swOnly = asCtx('u-sw', { software: 1 })
    const hidden = (await listAccounts(swOnly, { softwareId: sw.id }, { withPerson: true })).find((r) => r.personId === p.id)!
    expect('personEmail' in hidden).toBe(false)
    expect('personJob' in hidden).toBe(false)

    // 최고 관리자가 이메일만 공개로 바꾸면 이메일만 온다
    const opened = withVisibility(swOnly, { 'person.email': { general: true, manager: true } })
    const shown = (await listAccounts(opened, { softwareId: sw.id }, { withPerson: true })).find((r) => r.personId === p.id)!
    expect(shown.personEmail).toBe('designer@example.com')
    expect('personJob' in shown).toBe(false)
  })

  it('자기 계정만 보는 사람에게는 싣지 않는다 — 사용자 칸이 없는 표다', async () => {
    const { sw, full } = await sketchline()
    const p = await person('본인')
    await assignAccount(admin, personal(sw.id, full.id, p.id))
    const mine = await listAccounts(asUser(p.id), { softwareId: sw.id }, { withPerson: true })
    expect(mine).toHaveLength(1)
    expect('personEmail' in mine[0]!).toBe(false)
  })
})

describe('소프트웨어 상세의 계정 목록 한 쪽 — 플랜 칩 · 검색 · 20명씩(03-decisions 13-64, 리뷰 R-37)', () => {
  /** 풀 23명 · 뷰어 1명 · 플랜 없는 관리 전용 1명 · 풀을 쓰는 공용 계정 1 · 해제된 계정 1 */
  async function crowd() {
    const { sw, full, viewer } = await sketchline()
    // 상한을 넘는 할당은 막힌다(13-223) — 풀 24시트(23명 + 공용 1)가 들어가게 상한을 넉넉히
    await prisma.licensePlan.update({ where: { id: full.id }, data: { seatTotal: 30 } })
    const people = []
    for (let i = 0; i < 23; i++) people.push(await person(`사람 ${String(i + 1).padStart(2, '0')}`))
    for (const [i, p] of people.entries()) {
      await assignAccount(admin, personal(sw.id, full.id, p.id, { loginId: `user${String(i + 1).padStart(2, '0')}@example.com` }))
    }
    const v = await person('뷰어 사람')
    await assignAccount(admin, personal(sw.id, viewer.id, v.id, { consumesSeat: false }))
    const root = await person('관리 전용')
    await assignAccount(admin, personal(sw.id, null, root.id, { consumesSeat: false, isAdmin: true, loginId: 'ROOT' }))
    const owner = await maker('공용 책임자')
    await assignAccount(owner.ctx, {
      softwareId: sw.id, planId: full.id, personId: null, isAdmin: false, consumesSeat: true, isShared: true,
      sharedAccountResponsibleId: owner.id, loginId: 'shared@example.com', access: [owner.id],
    })
    const gone = await person('해제된 사람')
    const g = await assignAccount(admin, personal(sw.id, viewer.id, gone.id, { consumesSeat: false }))
    const row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id: g.id } })
    await releaseAccount(admin, { id: g.id, version: row.version })
    return { sw, full, viewer, people, v }
  }

  it('칩의 건수는 겹치지 않고 합이 전체다 — 해제된 계정은 세지 않고, 검색 · 쪽과 관계없다', async () => {
    const { sw, full, viewer } = await crowd()
    const first = await listSoftwareAccountPage(admin, sw.id)
    expect(first.counts).toEqual({ all: 26, shared: 1, noPlan: 1, byPlan: { [full.id]: 23, [viewer.id]: 1 } })
    expect(first).toMatchObject({ chip: 'all', q: '', page: 1, total: 26 })
    expect(first.rows).toHaveLength(20)
    const searched = await listSoftwareAccountPage(admin, sw.id, { q: '사람 01', page: 1 })
    expect(searched.counts).toEqual(first.counts)
  })

  it('20명씩 — 둘째 쪽은 나머지, 넘친 쪽 번호는 마지막 쪽으로, 두 쪽에 같은 계정이 없다', async () => {
    const { sw } = await crowd()
    const p1 = await listSoftwareAccountPage(admin, sw.id, { page: 1 })
    const p2 = await listSoftwareAccountPage(admin, sw.id, { page: 2 })
    expect(p2.rows).toHaveLength(6)
    expect(new Set([...p1.rows, ...p2.rows].map((r) => r.id)).size).toBe(26)
    expect(await listSoftwareAccountPage(admin, sw.id, { page: 99 })).toMatchObject({ page: 2 })
    expect((await listSoftwareAccountPage(admin, sw.id, { page: 99 })).rows.map((r) => r.id)).toEqual(p2.rows.map((r) => r.id))
  })

  it('플랜 칩 · 공용 · 플랜 없음으로 거르고, 모르는 칩은 전체로 읽는다', async () => {
    const { sw, full, viewer } = await crowd()
    const by = async (chip: string) => listSoftwareAccountPage(admin, sw.id, { chip })
    expect(await by(full.id)).toMatchObject({ chip: full.id, total: 23 })
    expect((await by(full.id)).rows.every((r) => !r.isShared && r.planId === full.id)).toBe(true)
    expect(await by(viewer.id)).toMatchObject({ total: 1 })
    expect((await by('shared')).rows.map((r) => r.loginId)).toEqual(['shared@example.com'])
    expect((await by('none')).rows.map((r) => r.personName)).toEqual(['관리 전용'])
    expect(await by('00000000-0000-0000-0000-000000000000')).toMatchObject({ chip: 'all', total: 26 })
  })

  it('검색 — 이름 · 로그인 아이디(대소문자 없이), 칩과 함께 걸린다', async () => {
    const { sw, viewer } = await crowd()
    expect((await listSoftwareAccountPage(admin, sw.id, { q: '사람 0' })).total).toBe(9)
    expect((await listSoftwareAccountPage(admin, sw.id, { q: 'root' })).rows.map((r) => r.personName)).toEqual(['관리 전용'])
    expect((await listSoftwareAccountPage(admin, sw.id, { q: 'USER23@' })).total).toBe(1)
    expect((await listSoftwareAccountPage(admin, sw.id, { chip: viewer.id, q: '사람 01' })).total).toBe(0)
    expect((await listSoftwareAccountPage(admin, sw.id, { q: '공용 책임자' })).rows.map((r) => r.isShared)).toEqual([true])
  })

  it('남의 계정을 볼 수 없는 임직원에게는 자기 계정만 — 건수도 자기 것만 센다', async () => {
    const { sw, v } = await crowd()
    const mine = await listSoftwareAccountPage(asUser(v.id), sw.id)
    expect(mine.total).toBe(1)
    expect(mine.counts.all).toBe(1)
    expect(mine.rows.map((r) => r.personId)).toEqual([v.id])
    // 남의 이름으로 찾아도 나오지 않는다
    expect((await listSoftwareAccountPage(asUser(v.id), sw.id, { q: '사람 01' })).total).toBe(0)
  })

  it('가벼운 목록(13-82) — 쪽과 관계없이 거른 목록 전체의 고를 수 있는 계정, 어느 쪽에서 불러도 같다', async () => {
    const { sw, full, people } = await crowd()
    const p1 = await listSoftwareAccountPage(admin, sw.id, { page: 1 })
    const p2 = await listSoftwareAccountPage(admin, sw.id, { page: 2 })
    // 26건 가운데 공용 계정 하나만 빠진다(해제된 계정은 목록에도 없다) — 20명을 넘어 둘째 쪽의 계정까지 든다
    expect(p1.pool).toHaveLength(25)
    expect(p2.pool).toEqual(p1.pool)
    const shown = new Set([...p1.rows, ...p2.rows].filter((r) => !r.isShared).map((r) => r.id))
    expect(new Set(p1.pool.map((a) => a.id))).toEqual(shown)
    expect(p1.pool.some((a) => !p1.rows.some((r) => r.id === a.id))).toBe(true)
    // 칩 · 검색으로 좁히면 그 목록 안에서만
    const byPlan = await listSoftwareAccountPage(admin, sw.id, { chip: full.id })
    expect(byPlan.pool).toHaveLength(23)
    expect(byPlan.pool.every((a) => a.planId === full.id)).toBe(true)
    expect(new Set(byPlan.pool.map((a) => a.personId))).toEqual(new Set(people.map((p) => p.id)))
    expect((await listSoftwareAccountPage(admin, sw.id, { q: '사람 0' })).pool).toHaveLength(9)
    expect((await listSoftwareAccountPage(admin, sw.id, { chip: 'shared' })).pool).toEqual([])
  })

  it('가벼운 목록의 dto — 계정 id · 사람 id · 플랜 id · version 뿐이고 이름 · 로그인 아이디 · 이메일이 없다', async () => {
    const { sw } = await crowd()
    const { pool, rows } = await listSoftwareAccountPage(admin, sw.id)
    for (const a of pool) expect(Object.keys(a).sort()).toEqual(['id', 'personId', 'planId', 'version'])
    expect(JSON.stringify(pool)).not.toMatch(/사람 \d|example\.com|ROOT|관리 전용/)
    // version 은 그 계정의 지금 값이다 — 다른 쪽의 계정도 이 값으로 해제된다
    const far = pool.find((a) => !rows.some((r) => r.id === a.id))!
    const row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id: far.id } })
    expect(far.version).toBe(row.version)
    await releaseAccount(admin, { id: far.id, version: far.version })
    expect((await listSoftwareAccountPage(admin, sw.id)).pool.some((a) => a.id === far.id)).toBe(false)
  })

  it('가벼운 목록도 계정 표와 같은 판정 — 남의 계정을 볼 수 없는 임직원에게는 자기 계정만', async () => {
    const { sw, v } = await crowd()
    const mine = await listSoftwareAccountPage(asUser(v.id), sw.id)
    expect(mine.pool.map((a) => a.personId)).toEqual([v.id])
    expect(mine.pool.map((a) => a.id)).toEqual(mine.rows.map((r) => r.id))
  })
})

describe('기본 플랜 계정 이동 — 대량(리뷰 R-380)', () => {
  it('계정 1,000개를 처음 더한 플랜으로 옮기고 계정마다 ACCOUNT_UPDATE 한 줄 · version 증가, 빈 기본 플랜은 지운다', async () => {
    const sw = await createSoftware(admin, { name: 'Bulkline', vendor: 'Bulkline Inc.', type: 'SAAS', note: null })
    const def = await prisma.licensePlan.findFirstOrThrow({ where: { softwareId: sw.id, isDefault: true } })
    const n = 1000
    await prisma.person.createMany({ data: Array.from({ length: n }, (_, i) => ({ name: `대량 ${i + 1}`, email: `bulk-r380-${i + 1}@example.com` })) })
    const people = await prisma.person.findMany({ where: { email: { startsWith: 'bulk-r380-' } }, select: { id: true } })
    await prisma.softwareAccount.createMany({ data: people.map((p) => ({ softwareId: sw.id, planId: def.id, personId: p.id })) })
    const plan = await createPlan(admin, { softwareId: sw.id, name: '팀', seatTotal: null, unitPrice: null, currency: null, moveDefaultAccounts: true })
    expect(await prisma.softwareAccount.count({ where: { planId: plan.id, version: 1 } })).toBe(n)
    expect(await prisma.changeLog.count({ where: { type: 'ACCOUNT_UPDATE', entity: 'software_account' } })).toBe(n)
    expect(await prisma.licensePlan.count({ where: { id: def.id } })).toBe(0)
  }, 120_000)
})
