// 같은 이름일 때만 붙이는 "조직 · 직책"(03-decisions 13-135 · 리뷰 R-54) — 자산 목록(사용자 · 관리 책임자) · 계정 관리 목록(사용자) ·
// 변경 이력 수행자. 판정은 core 의 한 함수(`sameNameSubs`)이고 dto 에는 같은 이름인 사람의 재료만 실린다. 이름이 가려진 줄에는 없다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { listChanges } from '@/core/app/record/change-log'
import { OLD_ADMIN, asCtx, asSuper, asUser } from '@/tests/ctx'
import { createOrg, createPerson, updatePerson } from '@/modules/directory/service'
import { listAssets, registerAsset, runAction } from '@/modules/lifecycle/service'
import { listAccounts } from '@/modules/account/service'

const tag = `same-${Date.now().toString(36)}`
const admin = asCtx(`${tag}-admin`, OLD_ADMIN)
const su = asSuper(`${tag}-su`)
const blank = { serial: null, classId: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

beforeEach(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
})
afterAll(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
  await prisma.$disconnect()
})

async function twoJiwon() {
  const dev = await createOrg(admin, { name: '개발팀', parentId: null })
  const ops = await createOrg(admin, { name: '운영팀', parentId: null })
  const a = await createPerson(admin, { email: 'a@example.com', name: '김지원', orgId: dev.id, jobRoleId: null, title: '선임' })
  const b = await createPerson(admin, { email: 'b@example.com', name: '김지원', orgId: ops.id, jobRoleId: null, title: null })
  const c = await createPerson(admin, { email: 'c@example.com', name: '박서연', orgId: dev.id, jobRoleId: null, title: '팀장' })
  return { dev, ops, a, b, c }
}

describe('같은 이름일 때만 붙이는 자리 셋(13-135)', () => {
  it('자산 목록 — 같은 이름인 사용자에게만, 이름이 가려진 줄에는 없다', async () => {
    const { dev, a, c } = await twoJiwon()
    const x = await registerAsset(admin, { name: '노트북 1', ...blank })
    const y = await registerAsset(admin, { name: '노트북 2', ...blank })
    await runAction(admin, { id: x.id, action: 'ASSIGN', holderId: a.id })
    await runAction(admin, { id: y.id, action: 'ASSIGN', holderId: c.id })
    const rows = new Map((await listAssets(admin)).map((r) => [r.id, r]))
    expect(rows.get(x.id)!.holderSub).toEqual({ orgId: dev.id, orgName: '개발팀', title: '선임' })
    // 박서연은 한 명뿐 — 붙지 않는다
    expect(rows.get(y.id)).not.toHaveProperty('holderSub')
    // 사용자 이름이 숨김인 일반 사용자 — 이름도 보조 글도 없다(절대 규칙 2)
    const plain = new Map((await listAssets(asUser(`${tag}-u`))).map((r) => [r.id, r]))
    expect(plain.get(x.id)).not.toHaveProperty('holderName')
    expect(plain.get(x.id)).not.toHaveProperty('holderSub')
  })

  it('계정 관리 목록 — 같은 이름인 사용자에게만. 켜지 않은 자리는 싣지 않는다(소프트웨어 상세의 계정 표는 R-57 — same-name-software)', async () => {
    const { ops, b } = await twoJiwon()
    const sw = await prisma.software.create({ data: { name: 'Sketchline', type: 'SAAS' } })
    await prisma.softwareAccount.create({ data: { softwareId: sw.id, personId: b.id, loginId: 'b-sketchline', consumesSeat: false } })
    const [row] = await listAccounts(admin, {}, { withSameName: true })
    expect(row!.personSub).toEqual({ orgId: ops.id, orgName: '운영팀', title: null })
    const [plain] = await listAccounts(admin, {})
    expect(plain).not.toHaveProperty('personSub')
  })

  it('변경 이력 수행자 — 계정과 이어진 임직원이 같은 이름일 때만', async () => {
    const { dev, a, c } = await twoJiwon()
    await prisma.user.create({ data: { id: `${tag}-ja`, name: '김지원', email: 'ja@example.com', role: 'USER', personId: a.id } })
    await prisma.user.create({ data: { id: `${tag}-pc`, name: '박서연', email: 'pc@example.com', role: 'USER', personId: c.id } })
    await updatePerson(asCtx(`${tag}-ja`, OLD_ADMIN, a.id), { id: c.id, version: 0, title: '수석' })
    await updatePerson(asCtx(`${tag}-pc`, OLD_ADMIN, c.id), { id: a.id, version: 0, title: '책임' })
    const rows = await listChanges(su, { limit: 10 })
    const byJiwon = rows.find((r) => r.actorPersonId === a.id)!
    const byPark = rows.find((r) => r.actorPersonId === c.id)!
    // 김지원의 직책은 방금 "책임" 으로 바뀌었다 — 지금 값이 보인다
    expect(byJiwon.actorSub).toEqual({ orgId: dev.id, orgName: '개발팀', title: '책임' })
    expect(byPark).not.toHaveProperty('actorSub')
  })
})
