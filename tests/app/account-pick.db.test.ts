// 남은 사람 선택 칸의 후보(03-decisions 13-367 · 리뷰 R-280) — 로그인 계정 발급 · 권한 그룹 구성원 · 조직장.
// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { listGrantPick, listGroupMemberPick } from '@/core/app/access/admin'
import { listPeopleToPick } from '@/modules/directory/reads'
import { asCtx, asSuper, asUser } from '@/tests/ctx'

// cleanDb 는 user 를 지우지 않는다 — 이 파일이 만든 계정은 직접 지운다
const tag = `apick-${Date.now().toString(36)}`
const su = asSuper(`${tag}-su`)
const dropUsers = async () => {
  await prisma.loginLock.deleteMany({ where: { userId: { startsWith: tag } } })
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
}

beforeEach(async () => { await dropUsers(); await cleanDb() })
afterAll(async () => {
  await dropUsers()
  await cleanDb()
  await prisma.$disconnect()
})

describe('listGrantPick — 권한 부여 칸의 임직원 후보(13-367 ①)', () => {
  async function world() {
    const org = await prisma.org.create({ data: { name: '발급지원팀' } })
    const mk = (name: string, email: string, status: 'ACTIVE' | 'ON_LEAVE' | 'LEFT' = 'ACTIVE') =>
      prisma.person.create({ data: { name, email, status, orgId: org.id } })
    const [first, second, linked, byEmail, left] = await Promise.all([
      mk('같은이름', `${tag}-first@example.com`), mk('같은이름', `${tag}-second@example.com`, 'ON_LEAVE'),
      mk('계정이음', `${tag}-linked@example.com`), mk('메일이음', `${tag}-mail@example.com`), mk('퇴사자', `${tag}-left@example.com`, 'LEFT'),
    ])
    // 로그인 계정은 사람 id 로 잇거나(personId) 같은 이메일로 이어진다 — 둘 다 "계정 있음"
    await prisma.user.create({ data: { id: `${tag}-a`, name: linked.name, email: `${tag}-other@example.com`, personId: linked.id } })
    await prisma.user.create({ data: { id: `${tag}-b`, name: byEmail.name, email: byEmail.email.toUpperCase() } })
    return { first, second, linked, byEmail, left }
  }

  it('둘째 줄은 "조직 · 이메일" 이고 이메일의 일부로도 찾는다 — 같은 이름을 이메일로 가린다', async () => {
    const w = await world()
    const r = await listGrantPick(su, `${tag}-second`)
    expect(r.rows.map((p) => p.id)).toEqual([w.second.id])
    expect(r.rows[0]).toMatchObject({ name: '같은이름', orgName: `발급지원팀 · ${tag}-second@example.com`, status: 'ON_LEAVE', blocked: false })
    // 이름 · 조직 이름으로도 찾는다
    expect((await listGrantPick(su, '같은이름')).rows).toHaveLength(2)
    expect((await listGrantPick(su, '발급지원')).rows).toHaveLength(4)
  })

  it('이미 로그인 계정이 있는 사람은 후보에 남되 선택할 수 없다(blocked) · 퇴사자는 없다', async () => {
    const w = await world()
    const all = await listGrantPick(su, null)
    expect(all.all).toBe(true)
    const blocked = Object.fromEntries(all.rows.map((p) => [p.id, p.blocked]))
    expect(blocked).toEqual({ [w.first.id]: false, [w.second.id]: false, [w.linked.id]: true, [w.byEmail.id]: true })
  })

  it('최고 관리자만 읽는다', async () => {
    await world()
    await expect(listGrantPick(asUser(`${tag}-u`), null)).rejects.toThrow()
    await expect(listGrantPick(asCtx(`${tag}-d`, { directory: 3 }), null)).rejects.toThrow()
  })
})

describe('listGroupMemberPick — 권한 그룹 구성원 후보(13-367 ②)', () => {
  async function world() {
    const org = await prisma.org.create({ data: { name: '그룹지원팀' } })
    const p = await prisma.person.create({ data: { name: '구성가람', email: `${tag}-p@example.com`, orgId: org.id, status: 'ON_LEAVE' } })
    await prisma.user.createMany({
      data: [
        { id: `${tag}-m1`, name: `${tag}구성가람`, email: `${tag}-m1@example.com`, personId: p.id },
        { id: `${tag}-m2`, name: `${tag}구성나래`, email: `${tag}-m2@example.com` },
        { id: `${tag}-sa`, name: `${tag}구성관리`, email: `${tag}-sa@example.com`, role: 'SUPERADMIN' },
        { id: `${tag}-lk`, name: `${tag}구성잠김`, email: `${tag}-lk@example.com` },
      ],
    })
    await prisma.loginLock.create({ data: { userId: `${tag}-lk`, reason: 'PERSON_LEFT' } })
  }

  it('후보는 로그인 계정 — 최고 관리자 · 로그인이 막힌 계정은 빼고, 둘째 줄은 이어진 임직원의 조직', async () => {
    await world()
    const r = await listGroupMemberPick(su, tag)
    expect(r.rows.map((u) => u.id)).toEqual([`${tag}-m1`, `${tag}-m2`])
    expect(r.rows[0]).toMatchObject({ name: `${tag}구성가람`, orgName: '그룹지원팀', status: 'ON_LEAVE' })
    expect(r.rows[1]).toMatchObject({ orgName: null, status: 'ACTIVE' })
    // 이어진 임직원의 조직 이름으로도 찾는다
    expect((await listGroupMemberPick(su, '그룹지원')).rows.map((u) => u.id)).toEqual([`${tag}-m1`])
  })

  it('이메일로는 찾지 않는다(13-362 — 이메일 검색은 발급 칸만)', async () => {
    await world()
    expect((await listGroupMemberPick(su, `${tag}-m2@`)).rows).toEqual([])
  })

  it('최고 관리자만 읽는다', async () => {
    await world()
    await expect(listGroupMemberPick(asUser(`${tag}-u`), tag)).rejects.toThrow()
  })
})

describe("listPeopleToPick — 조직장 후보(범위 'orgHead', 13-367 ③)", () => {
  it('그 조직에 바로 속한 재직자와 지금 조직장(휴직이어도)만 — 다른 조직 · 휴직 · 퇴사는 없다', async () => {
    const [org, other] = await Promise.all([
      prisma.org.create({ data: { name: '조직장팀' } }), prisma.org.create({ data: { name: '다른팀' } }),
    ])
    const mk = (name: string, orgId: string, status: 'ACTIVE' | 'ON_LEAVE' | 'LEFT' = 'ACTIVE') =>
      prisma.person.create({ data: { name, email: `${tag}-${name}@example.com`, status, orgId } })
    const [active, head, leave, left, elsewhere] = await Promise.all([
      mk('조직가람', org.id), mk('조직나래', org.id, 'ON_LEAVE'), mk('조직다온', org.id, 'ON_LEAVE'),
      mk('조직라희', org.id, 'LEFT'), mk('조직마루', other.id),
    ])
    await prisma.org.update({ where: { id: org.id }, data: { headId: head.id } })
    const user = asUser(`${tag}-u`)
    const r = await listPeopleToPick(user, 'orgHead', null, { orgId: org.id })
    expect(r.all).toBe(true)
    expect(r.rows.map((p) => p.id).sort()).toEqual([active.id, head.id].sort())
    expect(r.rows.map((p) => p.id)).not.toContain(leave.id)
    expect(r.rows.map((p) => p.id)).not.toContain(left.id)
    expect(r.rows.map((p) => p.id)).not.toContain(elsewhere.id)
    // 이메일로는 찾지 않는다
    expect((await listPeopleToPick(user, 'orgHead', `${tag}-조직가람@`, { orgId: org.id })).rows).toEqual([])
    expect((await listPeopleToPick(user, 'orgHead', '가람', { orgId: org.id })).rows.map((p) => p.id)).toEqual([active.id])
  })

  it('조직을 정하지 않으면 거절한다', async () => {
    await expect(listPeopleToPick(asUser(`${tag}-u`), 'orgHead', null)).rejects.toThrow()
  })
})
