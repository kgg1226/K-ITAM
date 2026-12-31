// 같은 이름일 때만 붙이는 "조직 · 직책"의 남은 자리 — 사람 쪽(03-decisions 13-135, 리뷰 R-57). 조직 상세 구성원 · 변경 이력 대상
// (대상이 사람일 때 — 지금의 조직 · 직책) · 의견함 상세(적은 사람) · 권한 화면(사용자별 권한 목록 · 편집 머리). 판정은 R-54 의 한 함수
// (`sameNameSubs`)이고, 로그인 계정 이름 자리는 계정에 이어진 임직원으로 판정한다 — 이어지지 않은 계정에는 없다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { OLD_ADMIN, asCtx, asSuper } from '@/tests/ctx'
import { listChanges } from '@/core/app/record/change-log'
import { getUserPermissions } from '@/core/app/access/admin'
import { listLoginAccounts } from '@/core/app/access/login-accounts'
import { createOrg, createPerson, listOrgMembers, updatePerson } from '@/modules/directory/service'
import { getFeedback } from '@/modules/feedback/service'

const tag = `same57p-${Date.now().toString(36)}`
const admin = asCtx(`${tag}-admin`, OLD_ADMIN)
const su = asSuper(`${tag}-su`)

beforeEach(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
})
afterAll(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
  await prisma.$disconnect()
})

/** 김지원 둘(개발팀 · 선임 / 운영팀 · 직책 없음)과 한 명뿐인 박서연. 김지원(개발팀) · 박서연은 로그인 계정과 이어져 있다 */
async function people() {
  const dev = await createOrg(admin, { name: '개발팀', parentId: null })
  const ops = await createOrg(admin, { name: '운영팀', parentId: null })
  const a = await createPerson(admin, { email: 'a@example.com', name: '김지원', orgId: dev.id, jobRoleId: null, title: '선임' })
  const b = await createPerson(admin, { email: 'b@example.com', name: '김지원', orgId: ops.id, jobRoleId: null, title: null })
  const c = await createPerson(admin, { email: 'c@example.com', name: '박서연', orgId: dev.id, jobRoleId: null, title: '팀장' })
  await prisma.user.create({ data: { id: `${tag}-ja`, name: '김지원', email: `${tag}-ja@example.com`, role: 'USER', personId: a.id } })
  await prisma.user.create({ data: { id: `${tag}-pc`, name: '박서연', email: `${tag}-pc@example.com`, role: 'USER', personId: c.id } })
  // 임직원과 이어지지 않은 로그인 계정 — 이름이 같아도 보조 글이 없다
  await prisma.user.create({ data: { id: `${tag}-jx`, name: '김지원', email: `${tag}-jx@example.com`, role: 'USER', personId: null } })
  const subA = { orgId: dev.id, orgName: '개발팀', title: '선임' }
  const subB = { orgId: ops.id, orgName: '운영팀', title: null }
  return { dev, ops, a, b, c, subA, subB }
}

describe('조직 상세 구성원(리뷰 R-57)', () => {
  it('같은 이름인 사람에게만 — 다른 조직의 같은 이름도 센다', async () => {
    const { dev, ops, a, b, c, subA, subB } = await people()
    const devRows = new Map((await listOrgMembers(admin, dev.id)).map((r) => [r.id, r]))
    expect(devRows.get(a.id)!.sub).toEqual(subA)
    expect(devRows.get(c.id)).not.toHaveProperty('sub')
    const [opsRow] = await listOrgMembers(admin, ops.id)
    expect([opsRow!.id, opsRow!.sub]).toEqual([b.id, subB])
  })
})

describe('변경 이력 대상 — 대상이 사람일 때(리뷰 R-57)', () => {
  it('대상 이름은 그때 적은 글, 보조 글은 지금의 조직 · 직책 — 같은 이름일 때만', async () => {
    const { a, c, dev } = await people()
    await updatePerson(admin, { id: a.id, version: 0, title: '수석' })
    await updatePerson(admin, { id: c.id, version: 0, title: '책임' })
    const rows = await listChanges(su, { entity: 'person', limit: 50 })
    const ofA = rows.filter((r) => r.targetId === a.id)
    expect(ofA.length).toBeGreaterThanOrEqual(2)
    // 대상 글자는 적은 그대로("이름 <메일>") — 보조 글만 지금 값이다
    for (const r of ofA) expect([r.label, r.targetSub]).toEqual(['김지원 <a@example.com>', { orgId: dev.id, orgName: '개발팀', title: '수석' }])
    for (const r of rows.filter((x) => x.targetId === c.id)) expect(r).not.toHaveProperty('targetSub')
    // 사람이 아닌 대상(조직)에는 없다
    for (const r of await listChanges(su, { entity: 'org' })) expect(r).not.toHaveProperty('targetSub')
  })
})

describe('의견함 상세 — 적은 사람(리뷰 R-57)', () => {
  it('계정에 이어진 임직원이 같은 이름일 때만', async () => {
    const { subA } = await people()
    const write = (writerUserId: string) =>
      prisma.feedback.create({ data: { kind: 'BUG', title: '월 환산이 ₩0', happened: '계약을 넣었는데 ₩0', writerUserId }, select: { id: true } })
    const [ja, pc, jx] = await Promise.all([write(`${tag}-ja`), write(`${tag}-pc`), write(`${tag}-jx`)])
    expect(await getFeedback(su, ja.id)).toMatchObject({ writerName: '김지원', writerSub: subA })
    expect(await getFeedback(su, pc.id)).not.toHaveProperty('writerSub')
    const unlinked = await getFeedback(su, jx.id)
    expect(unlinked.writerName).toBe('김지원')
    expect(unlinked).not.toHaveProperty('writerSub')
  })
})

describe('권한 화면 — 사용자별 권한 목록 · 편집 머리(리뷰 R-57)', () => {
  it('이어진 임직원이 같은 이름일 때만 — 조직은 그대로 두고 화면이 그 자리에 "조직 · 직책" 을 그린다', async () => {
    const { subA } = await people()
    await prisma.userPermGrant.createMany({
      data: [`${tag}-ja`, `${tag}-pc`, `${tag}-jx`].map((userId) => ({ userId, area: 'asset', level: 1, grantedBy: 'test' })),
    })
    const rows = new Map((await listLoginAccounts(su)).rows.map((r) => [r.userId, r]))
    expect(rows.get(`${tag}-ja`)).toMatchObject({ name: '김지원', sub: subA })
    expect(rows.get(`${tag}-pc`)).not.toHaveProperty('sub')
    expect(rows.get(`${tag}-jx`)).not.toHaveProperty('sub')
    expect((await getUserPermissions(su, `${tag}-ja`)).sub).toEqual(subA)
    expect(await getUserPermissions(su, `${tag}-pc`)).not.toHaveProperty('sub')
    expect(await getUserPermissions(su, `${tag}-jx`)).not.toHaveProperty('sub')
  })
})
