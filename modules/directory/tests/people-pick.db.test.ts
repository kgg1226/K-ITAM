// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 검색형 사람 선택 후보(03-decisions 13-362 · 리뷰 R-280) — 대상 20명 이하면 전원, 넘으면 입력한 글자로 최대 20명.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import { PICK_LIMIT, listPeopleByIds, listPeopleToPick } from '../service'
import { asUser } from '@/tests/ctx'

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
