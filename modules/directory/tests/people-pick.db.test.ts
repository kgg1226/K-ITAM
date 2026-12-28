// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 검색형 사람 선택 후보(03-decisions 13-362 · 리뷰 R-280) — 대상 20명 이하면 전원, 넘으면 입력한 글자로 최대 20명.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import { PICK_LIMIT, listPeopleByIds, listPeopleToPick } from '../service'
import { ASSET_MANAGER, asCtx, asSuper, asUser } from '@/tests/ctx'

const user = asUser('u-user')

beforeEach(clean)
afterAll(async () => {
  await clean()
  await prisma.$disconnect()
})

async function seed(n: number, left = 0) {
  const org = await prisma.org.create({ data: { name: '가람지원팀' } })
  await prisma.person.createMany({
    data: Array.from({ length: n + left }, (_, i) => ({
      email: `pick${String(i).padStart(2, '0')}@example.com`,
      name: `후보${String(i).padStart(2, '0')}`,
      status: i >= n ? 'LEFT' as const : i % 5 === 4 ? 'ON_LEAVE' as const : 'ACTIVE' as const,
      orgId: i % 3 === 0 ? org.id : null,
    })),
  })
}

describe('listPeopleToPick — 지정할 수 있는 사람 후보', () => {
  it('대상이 20명 이하면 입력 전에도 전원(퇴사자 빼고)을 준다', async () => {
    await seed(PICK_LIMIT, 3)
    const r = await listPeopleToPick(user, 'assignable', null)
    expect(r.all).toBe(true)
    expect(r.rows).toHaveLength(PICK_LIMIT)
    expect(r.rows.some((p) => p.status === 'LEFT')).toBe(false)
    expect(r.rows.some((p) => p.status === 'ON_LEAVE')).toBe(true)
  })

  it('20명을 넘으면 입력 전에는 아무도 싣지 않는다', async () => {
    await seed(PICK_LIMIT + 1)
    const r = await listPeopleToPick(user, 'assignable', '  ')
    expect(r).toEqual({ rows: [], all: false })
  })

  it('이름 · 조직 이름의 일부로 찾고, 최대 20명까지만 준다', async () => {
    await seed(40)
    // 순서는 상태(재직 → 휴직) → 이름 — 휴직인 후보14 · 후보19 가 뒤로
    expect((await listPeopleToPick(user, 'assignable', '후보1')).rows.map((p) => p.name)).toEqual(
      ['후보10', '후보11', '후보12', '후보13', '후보15', '후보16', '후보17', '후보18', '후보14', '후보19'],
    )
    const byOrg = await listPeopleToPick(user, 'assignable', '지원팀')
    expect(byOrg.rows.length).toBe(14)
    expect(byOrg.rows.every((p) => p.orgName === '가람지원팀')).toBe(true)
    expect((await listPeopleToPick(user, 'assignable', '후보')).rows).toHaveLength(PICK_LIMIT)
    expect((await listPeopleToPick(user, 'assignable', '없는이름')).rows).toEqual([])
  })

  it('후보 줄에 이메일을 싣지 않는다', async () => {
    await seed(2)
    const [row] = (await listPeopleToPick(user, 'assignable', null)).rows
    expect(Object.keys(row!).sort()).toEqual(['id', 'name', 'noPledge', 'orgName', 'status'])
  })
})

describe('서약 기록 없음 표시 — 배정하는 사람에게만(리뷰 396)', () => {
  it('임직원 조회만 있는 사용자는 noPledge 가 모두 false, 자산 수정 권한이 있으면 서약 없는 사람이 보인다', async () => {
    await seed(3)
    const viewer = asCtx('u-viewer', { directory: 1 })
    const plain = await listPeopleToPick(viewer, 'assignable', null)
    expect(plain.rows).toHaveLength(3)
    expect(plain.rows.every((p) => p.noPledge === false)).toBe(true)
    expect((await listPeopleByIds(viewer, plain.rows.map((p) => p.id))).every((p) => p.noPledge === false)).toBe(true)
    const assigner = asCtx('u-assigner', ASSET_MANAGER)
    expect((await listPeopleToPick(assigner, 'assignable', null)).rows.every((p) => p.noPledge === true)).toBe(true)
  })
})

describe('listPeopleByIds — 주소가 가리키는 사람만', () => {
  it('넘긴 순서대로, 없는 id 는 빼고 준다', async () => {
    await seed(5)
    const all = await prisma.person.findMany({ orderBy: { email: 'asc' }, select: { id: true, name: true } })
    const want = [all[3]!, all[0]!]
    const got = await listPeopleByIds(user, [want[0]!.id, '00000000-0000-4000-8000-000000000000', want[1]!.id])
    expect(got.map((p) => p.name)).toEqual(want.map((p) => p.name))
    expect(await listPeopleByIds(user, [])).toEqual([])
  })
})

describe("listPeopleToPick — 관리 책임자 후보(범위 'manager')", () => {
  const tag = `pick-mgr-${Date.now().toString(36)}`
  // cleanDb 는 user 를 지우지 않는다 — 테스트마다 이 테스트의 user 를 직접 지운다
  const dropUsers = () => prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
  beforeEach(dropUsers)
  afterAll(dropUsers)

  async function world() {
    const mk = (name: string, status: 'ACTIVE' | 'ON_LEAVE' | 'LEFT') =>
      prisma.person.create({ data: { email: `${tag}-${name}@example.com`, name, status } })
    const [linked, onLeave, left, noLogin] = await Promise.all([
      mk('책임가람', 'ACTIVE'), mk('책임나래', 'ON_LEAVE'), mk('책임다온', 'LEFT'), mk('책임라희', 'ACTIVE'),
    ])
    // 로그인 계정은 사람 id 로 잇거나(personId) 같은 이메일로 이어진다
    await prisma.user.create({ data: { id: `${tag}-a`, name: linked.name, email: linked.email, role: 'USER', personId: linked.id } })
    await prisma.user.create({ data: { id: `${tag}-b`, name: onLeave.name, email: onLeave.email, role: 'USER' } })
    await prisma.user.create({ data: { id: `${tag}-c`, name: left.name, email: left.email, role: 'USER', personId: left.id } })
    return { linked, onLeave, left, noLogin }
  }

  it('로그인 계정이 이어진 재직 · 휴직자만 — 계정 없는 사람 · 퇴사자는 없다(관리 책임자 지정 칸과 같은 범위)', async () => {
    const w = await world()
    const r = await listPeopleToPick(asSuper('u-su'), 'manager', '책임')
    expect(r.rows.map((p) => p.id).sort()).toEqual([w.linked.id, w.onLeave.id].sort())
    // 입력 전에도 20명 이하면 같은 범위 전원
    const all = await listPeopleToPick(asSuper('u-su'), 'manager', null)
    expect(all.all).toBe(true)
    expect(all.rows.map((p) => p.id)).not.toContain(w.noLogin.id)
  })

  it('누가 로그인 계정을 가졌는지 드러나므로 관리 책임자 지정(최고 관리자) · 공용 계정 등록(software 수정)만 읽는다', async () => {
    await world()
    await expect(listPeopleToPick(user, 'manager', '책임')).rejects.toThrow()
    await expect(listPeopleToPick(asCtx('u-asset', { asset: 3, directory: 3 }), 'manager', '책임')).rejects.toThrow()
    expect((await listPeopleToPick(asCtx('u-sw', { software: 2 }), 'manager', '책임')).rows).toHaveLength(2)
  })
})
