// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 테스트는 층 검사의 예외라 다른 모듈의 service 를 직접 불러 밑자료를 만든다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Forbidden, Invalid } from '@/core/domain/errors'
import { changePersonStatus, createPerson } from '@/modules/directory/service'
import {
  assignAccount, createPlan, createSoftware, deletePlan, deleteSoftware,
  getSoftware, listAccessRecords, listAccounts, listReclaimPending, listSoftware,
  recordAccess, releaseAccount, setSharedOwner, updateAccount,
} from '../service'

const su: Ctx = { userId: 'u-super', role: 'SUPERADMIN', personId: null }
const admin: Ctx = { userId: 'u-admin', role: 'ADMIN', personId: null }
const user: Ctx = { userId: 'u-user', role: 'USER', personId: null }

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

/** Figma 를 예로 쓴다 — 풀 10석, 뷰어는 상한 없음. */
async function figma() {
  const sw = await createSoftware(admin, {
    name: 'Figma', vendor: 'Figma Inc.', type: 'SAAS', note: null,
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
    isShared: false, ownerId: null,
    loginId: over.loginId ?? null,
  }
}

describe('인가', () => {
  it('USER 는 소프트웨어를 등록할 수 없다', async () => {
    await expect(createSoftware(user, { name: 'X', vendor: null, type: 'SAAS', note: null }))
      .rejects.toThrow(Forbidden)
  })

  it('USER 도 조회는 한다 — 소프트웨어·좌석은 전사 공개', async () => {
    await figma()
    expect((await listSoftware(user)).map((s) => s.name)).toEqual(['Figma'])
  })

  it('USER 에게는 금액이 오지 않는다', async () => {
    const { sw } = await figma()
    const byName = (s: Awaited<ReturnType<typeof getSoftware>>) =>
      s.plans.find((p) => p.name === '풀')!
    expect(byName(await getSoftware(admin, sw.id)).unitPrice).toBe('20000')
    // 없는 것과 0 을 구분할 수 있게 필드를 아예 빼낸다 — 07-permissions 의 dto 표.
    expect('unitPrice' in byName(await getSoftware(user, sw.id))).toBe(false)
  })
})

describe('좌석 집계', () => {
  it('consumesSeat 가 켜진 활성 계정만 센다', async () => {
    const { sw, full } = await figma()
    const a = await person('가')
    const b = await person('나')
    await assignAccount(admin, personal(sw.id, full.id, a.id))
    await assignAccount(admin, personal(sw.id, full.id, b.id, { consumesSeat: false }))

    const plan = (await getSoftware(admin, sw.id)).plans.find((p) => p.name === '풀')!
    expect(plan.used).toBe(1)
    expect(plan.over).toBe(0)
  })

  it('관리자 토글은 좌석 수를 바꾸지 않는다', async () => {
    const { sw, full } = await figma()
    const a = await person('가')
    const { id } = await assignAccount(admin, personal(sw.id, full.id, a.id))

    const before = (await getSoftware(admin, sw.id)).plans.find((p) => p.name === '풀')!.used
    const row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id } })
    await updateAccount(admin, { id, version: row.version, isAdmin: true })
    const after = (await getSoftware(admin, sw.id)).plans.find((p) => p.name === '풀')!.used
    expect(after).toBe(before)
  })

  it('상한이 없는 플랜은 넘길 수가 없다', async () => {
    const { sw, viewer } = await figma()
    for (const n of ['가', '나', '다']) {
      const p = await person(n)
      await assignAccount(admin, personal(sw.id, viewer.id, p.id))
    }
    const plan = (await getSoftware(admin, sw.id)).plans.find((p) => p.name === '뷰어')!
    expect(plan.seatTotal).toBeNull()
    expect(plan.used).toBe(3)
    expect(plan.over).toBe(0)
  })

  it('좌석을 넘겨도 막지 않고 알려준다', async () => {
    const { sw, full } = await figma()
    await prisma.licensePlan.update({ where: { id: full.id }, data: { seatTotal: 1 } })
    const a = await person('가')
    const b = await person('나')

    expect((await assignAccount(admin, personal(sw.id, full.id, a.id))).over).toBe(0)
    // 막으면 원장을 거치지 않고 SaaS 에서만 추가한다 — 03-flows 10.
    expect((await assignAccount(admin, personal(sw.id, full.id, b.id))).over).toBe(1)

    const plan = (await getSoftware(admin, sw.id)).plans.find((p) => p.name === '풀')!
    expect(plan.over).toBe(1)
  })

  it('해제하면 좌석이 돌아온다', async () => {
    const { sw, full } = await figma()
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
    const { sw } = await figma()
    const a = await person('가')
    // 묶을 플랜이 없으면 어느 좌석 막대에도 나타나지 않는 계정이 된다.
    await expect(assignAccount(admin, personal(sw.id, null, a.id))).rejects.toThrow(Invalid)
  })

  it('플랜이 없어도 좌석을 쓰지 않으면 받는다 — 관리 전용 계정', async () => {
    const { sw } = await figma()
    const a = await person('가')
    const { id } = await assignAccount(
      admin,
      personal(sw.id, null, a.id, { isAdmin: true, consumesSeat: false }),
    )
    expect(id).toBeTruthy()
  })

  it('다른 소프트웨어의 플랜을 고를 수 없다', async () => {
    const { full } = await figma()
    const other = await createSoftware(admin, {
      name: 'Slack', vendor: null, type: 'SAAS', note: null,
    })
    const a = await person('가')
    await expect(assignAccount(admin, personal(other.id, full.id, a.id)))
      .rejects.toThrow(Invalid)
  })

  it('개인 계정에는 보유자가 있어야 하고 책임자는 없어야 한다', async () => {
    const { sw, full } = await figma()
    const a = await person('가')
    await expect(assignAccount(admin, {
      ...personal(sw.id, full.id, a.id), personId: null,
    })).rejects.toThrow(Invalid)
    await expect(assignAccount(admin, {
      ...personal(sw.id, full.id, a.id), ownerId: a.id,
    })).rejects.toThrow(Invalid)
  })

  it('퇴사자에게 계정을 새로 주지 않는다', async () => {
    const { sw, full } = await figma()
    const a = await person('가')
    await markLeft(a.id)
    // 퇴사 처리 자체는 막지 않지만(계정 해제는 SaaS 쪽 일이다) 새로 주는 것은 막는다.
    await expect(assignAccount(admin, personal(sw.id, full.id, a.id))).rejects.toThrow(Conflict)
  })
})

describe('중복 보유', () => {
  it('같은 사람이 같은 플랜을 두 번 갖지 못한다', async () => {
    const { sw, full } = await figma()
    const a = await person('가')
    await assignAccount(admin, personal(sw.id, full.id, a.id))
    // 라이선스 수량을 한 사람이 둘 차지하는 일을 막는다.
    await expect(assignAccount(admin, personal(sw.id, full.id, a.id))).rejects.toThrow(Conflict)
  })

  it('다른 플랜 둘은 가질 수 있다 — 풀 + 뷰어', async () => {
    const { sw, full, viewer } = await figma()
    const a = await person('가')
    await assignAccount(admin, personal(sw.id, full.id, a.id))
    await assignAccount(admin, personal(sw.id, viewer.id, a.id))
    expect((await listAccounts(admin, { personId: a.id })).length).toBe(2)
  })

  it('해제한 뒤에는 같은 플랜을 다시 받을 수 있다', async () => {
    const { sw, full } = await figma()
    const a = await person('가')
    const { id } = await assignAccount(admin, personal(sw.id, full.id, a.id))
    const row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id } })
    await releaseAccount(admin, { id, version: row.version })
    // 부분 유니크가 CLOSED 를 비껴간다.
    await assignAccount(admin, personal(sw.id, full.id, a.id))
    expect((await listAccounts(admin, { personId: a.id })).length).toBe(1)
    expect((await listAccounts(admin, { personId: a.id, includeClosed: true })).length).toBe(2)
  })
})

describe('공용계정', () => {
  async function shared() {
    const { sw, full } = await figma()
    const owner = await person('책임자')
    const member = await person('구성원')
    const { id } = await assignAccount(admin, {
      softwareId: sw.id, planId: full.id, personId: null,
      isAdmin: true, consumesSeat: true, isShared: true,
      ownerId: owner.id, loginId: 'ops@example.com',
      access: [owner.id, member.id],
    })
    return { sw, full, id, owner, member }
  }

  it('책임자 없이 만들 수 없다', async () => {
    const { sw, full } = await figma()
    await expect(assignAccount(admin, {
      softwareId: sw.id, planId: full.id, personId: null,
      isAdmin: true, consumesSeat: true, isShared: true,
      ownerId: null, loginId: null, access: [],
    })).rejects.toThrow(Invalid)
  })

  it('명단 없이 만들 수 없다', async () => {
    const { sw, full } = await figma()
    const owner = await person('책임자')
    await expect(assignAccount(admin, {
      softwareId: sw.id, planId: full.id, personId: null,
      isAdmin: true, consumesSeat: true, isShared: true,
      ownerId: owner.id, loginId: null, access: [],
    })).rejects.toThrow(Invalid)
  })

  it('만들 때 명단이 기록된다', async () => {
    const { id } = await shared()
    expect((await listAccessRecords(admin, id)).length).toBe(2)
  })

  it('책임자를 바꿀 때 명단을 함께 요구한다', async () => {
    const { id, member } = await shared()
    const row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id } })
    await expect(setSharedOwner(admin, { id, version: row.version, ownerId: member.id, access: [] }))
      .rejects.toThrow(Invalid)
  })

  it('명단은 덮어쓰지 않고 시점마다 쌓인다', async () => {
    const { id, member } = await shared()
    const row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id } })
    await setSharedOwner(admin, {
      id, version: row.version, ownerId: member.id, access: [member.id],
    })
    await recordAccess(admin, { accountId: id, personIds: [member.id] })

    // 2(생성) + 1(책임자 변경) + 1(실사 기록) = 4. 같은 사람이 여러 번 나온다.
    expect((await listAccessRecords(admin, id)).length).toBe(4)
  })

  it('퇴사자를 책임자로 지정할 수 없다', async () => {
    const { id, member } = await shared()
    await markLeft(member.id)
    const row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id } })
    await expect(setSharedOwner(admin, {
      id, version: row.version, ownerId: member.id, access: [member.id],
    })).rejects.toThrow(Conflict)
  })
})

describe('회수 대기', () => {
  it('보유자가 퇴사하면 올라온다', async () => {
    const { sw, full } = await figma()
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
    const { sw, full } = await figma()
    const owner = await person('책임자')
    await assignAccount(admin, {
      softwareId: sw.id, planId: full.id, personId: null,
      isAdmin: true, consumesSeat: true, isShared: true,
      ownerId: owner.id, loginId: null, access: [owner.id],
    })
    await markLeft(owner.id)

    const rows = await listReclaimPending(admin)
    expect(rows.length).toBe(1)
    expect(rows[0].reason).toBe('OWNER_LEFT')
  })

  it('해제하면 목록에서 빠진다', async () => {
    const { sw, full } = await figma()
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
    const { sw } = await figma()
    await expect(deleteSoftware(admin, sw.id)).rejects.toThrow(Conflict)
  })

  it('계정이 있는 플랜은 지울 수 없다', async () => {
    const { sw, full } = await figma()
    const a = await person('가')
    await assignAccount(admin, personal(sw.id, full.id, a.id))
    await expect(deletePlan(admin, full.id)).rejects.toThrow(Conflict)
  })

  it('비우면 지울 수 있다', async () => {
    const { sw, full, viewer } = await figma()
    await deletePlan(admin, full.id)
    await deletePlan(admin, viewer.id)
    await expect(deleteSoftware(admin, sw.id)).resolves.toBeUndefined()
  })
})

describe('변경 이력', () => {
  it('소프트웨어·플랜·계정 변경이 change_log 에 남는다', async () => {
    const { sw, full } = await figma()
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
