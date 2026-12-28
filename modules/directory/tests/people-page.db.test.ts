// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 임직원 목록 쪽 나눔(03-decisions 13-329 ② · 리뷰 R-280) — 자산 목록과 같은 셈 · 같은 한 쪽 건수 목록.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import { listPeople, listPeoplePage } from '../service'
import { asUser } from '@/tests/ctx'

const user = asUser('u-user')

beforeEach(clean)
afterAll(async () => {
  await clean()
  await prisma.$disconnect()
})

/** 같은 이름이 여럿인 30명 — 이름만으로는 순서가 정해지지 않게 */
async function seed30() {
  await prisma.person.createMany({
    data: Array.from({ length: 30 }, (_, i) => ({
      email: `p${String(i).padStart(2, '0')}@example.com`,
      name: `임직원${String(i % 7).padStart(2, '0')}`,
      status: i % 10 === 9 ? 'LEFT' as const : 'ACTIVE' as const,
    })),
  })
}

describe('listPeoplePage — 임직원 목록 한 쪽', () => {
  it('전체 건수 · 쪽 범위를 같은 조건으로 센다', async () => {
    await seed30()
    const p1 = await listPeoplePage(user, {}, 1, 10)
    expect(p1.total).toBe(30)
    expect(p1.size).toBe(10)
    expect(p1.rows).toHaveLength(10)
    expect(p1.range).toMatchObject({ page: 1, pages: 3, from: 1, to: 10 })
    const cur = await listPeoplePage(user, { current: true }, 1, 10)
    expect(cur.total).toBe(27)
  })

  it('쪽을 넘겨도 줄이 겹치거나 빠지지 않고, 이어 붙이면 전체 목록 순서와 같다', async () => {
    await seed30()
    const pages = await Promise.all([1, 2, 3].map((n) => listPeoplePage(user, {}, n, 10)))
    const ids = pages.flatMap((p) => p.rows.map((r) => r.id))
    expect(new Set(ids).size).toBe(30)
    expect(ids).toEqual((await listPeople(user)).map((r) => r.id))
  })

  it('고를 수 없는 한 쪽 건수는 기본 50 으로, 넘친 쪽 번호는 마지막 쪽으로', async () => {
    await seed30()
    const big = await listPeoplePage(user, {}, 1, 100000)
    expect(big.size).toBe(50)
    expect(big.rows).toHaveLength(30)
    const over = await listPeoplePage(user, {}, 9, 25)
    expect(over.range).toMatchObject({ page: 2, from: 26, to: 30 })
    expect(over.rows).toHaveLength(5)
  })
})
