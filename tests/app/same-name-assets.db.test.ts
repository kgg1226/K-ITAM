// 같은 이름일 때만 붙이는 "조직 · 직책"의 남은 자리 — 하드웨어 쪽(03-decisions 13-135, 리뷰 R-57). 자산 상세(머리 줄 사용자 ·
// 관리 책임자 · 이관 대기 · 이력 수행자) · 보안 지원 종료 목록 · 분실 처리(사용자 · 최근 기록의 수행자) · 실사(열린 회차 · 지난 회차) ·
// 대시보드 최근 변경. 판정은 R-54 의 한 함수(`sameNameSubs`)이고, 이름이 가려진 자리에는 보조 글도 없다(절대 규칙 2).
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { kstToday } from '@/core/domain/day'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'
import { createOrg, createPerson } from '@/modules/directory/service'
import { getAsset, registerAsset, runAction, type AssetInput } from '@/modules/lifecycle/service'
import { assignAccount } from '@/modules/account/service'
import { listEolAssets } from '@/modules/eol/service'
import { listIncidents, reportLoss } from '@/modules/loss/service'
import { closeAuditRound, createAuditRound, findOpenAuditRound, listAuditRounds } from '@/modules/inventory-audit/service'
import { listRecentChanges } from '@/modules/asset-map/service'

const tag = `same57a-${Date.now().toString(36)}`
const admin = asCtx(`${tag}-admin`, OLD_ADMIN)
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

/** 김지원 둘(개발팀 · 선임 / 운영팀 · 직책 없음)과 한 명뿐인 박서연. 김지원 · 박서연은 로그인 계정과 이어져 있다 */
async function people() {
  const dev = await createOrg(admin, { name: '개발팀', parentId: null })
  const ops = await createOrg(admin, { name: '운영팀', parentId: null })
  const a = await createPerson(admin, { email: 'a@example.com', name: '김지원', orgId: dev.id, jobRoleId: null, title: '선임' })
  const b = await createPerson(admin, { email: 'b@example.com', name: '김지원', orgId: ops.id, jobRoleId: null, title: null })
  const c = await createPerson(admin, { email: 'c@example.com', name: '박서연', orgId: dev.id, jobRoleId: null, title: '팀장' })
  await prisma.user.create({ data: { id: `${tag}-ja`, name: '김지원', email: `${tag}-ja@example.com`, role: 'USER', personId: a.id } })
  await prisma.user.create({ data: { id: `${tag}-pc`, name: '박서연', email: `${tag}-pc@example.com`, role: 'USER', personId: c.id } })
  const subA = { orgId: dev.id, orgName: '개발팀', title: '선임' }
  const subB = { orgId: ops.id, orgName: '운영팀', title: null }
  return { dev, ops, a, b, c, subA, subB }
}

const asset = (name: string, over: Partial<AssetInput> = {}) => registerAsset(admin, { name, ...blank, ...over })

describe('자산 상세 — 머리 줄 사용자 · 관리 책임자 · 이관 대기 · 이력 수행자(리뷰 R-57)', () => {
  it('같은 이름인 사람에게만 — 관리 책임자는 "(조직)" 자리에 그릴 sub 를 함께 싣는다', async () => {
    const { a, b, c, subA, subB } = await people()
    const x = await asset('노트북 1')
    const y = await asset('노트북 2')
    // 김지원(계정과 이어짐)이 할당한 줄 · 박서연이 할당한 줄
    await runAction(asCtx(`${tag}-ja`, OLD_ADMIN, a.id), { id: x.id, action: 'ASSIGN', holderId: a.id })
    await runAction(asCtx(`${tag}-pc`, OLD_ADMIN, c.id), { id: y.id, action: 'ASSIGN', holderId: c.id })
    await prisma.asset.update({ where: { id: x.id }, data: { managerId: c.id, managerPendingId: b.id } })
    await prisma.asset.update({ where: { id: y.id }, data: { managerId: b.id } })

    const dx = await getAsset(admin, x.id)
    expect(dx.holderSub).toEqual(subA)
    // 박서연은 한 명뿐 — 관리 책임자에게 붙지 않는다. 이관 대기의 김지원에게는 붙는다
    expect(dx.manager).toEqual({ id: c.id, name: '박서연', orgName: '개발팀', left: false })
    expect(dx.managerPending).toEqual({ id: b.id, name: '김지원', sub: subB })
    expect(dx.events.find((e) => e.type === 'ASSIGN')!.actorSub).toEqual(subA)

    const dy = await getAsset(admin, y.id)
    expect(dy).not.toHaveProperty('holderSub')
    expect(dy.manager).toEqual({ id: b.id, name: '김지원', orgName: '운영팀', left: false, sub: subB })
    expect(dy.events.find((e) => e.type === 'ASSIGN')).not.toHaveProperty('actorSub')
  })

  it('사용자 이름이 숨김이면 보조 글도 없다 — 관리 책임자 이름은 공개 범위 표에 없어 늘 보인다', async () => {
    const { a, b, subB } = await people()
    const x = await asset('노트북 1')
    await runAction(admin, { id: x.id, action: 'ASSIGN', holderId: a.id })
    await prisma.asset.update({ where: { id: x.id }, data: { managerId: b.id } })
    const plain = await getAsset(asUser(`${tag}-u`), x.id)
    expect(plain).not.toHaveProperty('holderName')
    expect(plain).not.toHaveProperty('holderSub')
    expect(plain.manager?.sub).toEqual(subB)
    // 본인 자산은 늘 보인다 — 보조 글도 함께
    const own = await getAsset(asUser(`${tag}-ja`, a.id), x.id)
    expect(own.holderName).toBe('김지원')
    expect(own).toHaveProperty('holderSub')
  })
})

describe('보안 지원 종료 목록 — 사용자(리뷰 R-57)', () => {
  it('같은 이름인 사용자에게만, 이름이 가려진 사람에게는 없다', async () => {
    const { a, c, subA } = await people()
    const os = { osProduct: 'windows', osRelease: '10-22h2', osEdition: '', model: 'Nova T14' }
    const x = await asset('노트북 1', os)
    const y = await asset('노트북 2', os)
    await runAction(admin, { id: x.id, action: 'ASSIGN', holderId: a.id })
    await runAction(admin, { id: y.id, action: 'ASSIGN', holderId: c.id })
    const past = new Date(`${kstToday()}T00:00:00Z`)
    past.setUTCDate(past.getUTCDate() - 30)
    await prisma.osEol.create({ data: { product: 'windows', release: '10-22h2', edition: '', label: '10 22H2', eolDate: past, policyLink: 'https://learn.microsoft.com/' } })

    const rows = new Map((await listEolAssets(admin)).rows.map((r) => [r.assetId, r]))
    expect(rows.get(x.id)!.holderSub).toEqual(subA)
    expect(rows.get(y.id)).not.toHaveProperty('holderSub')
    const plain = new Map((await listEolAssets(asUser(`${tag}-u`))).rows.map((r) => [r.assetId, r]))
    expect(plain.get(x.id)).not.toHaveProperty('holderName')
    expect(plain.get(x.id)).not.toHaveProperty('holderSub')
  })
})

describe('분실 처리 — 판정을 기다리는 표의 사용자 · 최근 기록의 수행자(리뷰 R-57)', () => {
  it('같은 이름인 사용자 · 수행자에게만. loss 조회만 받은 사람(사용자 이름 숨김)은 사용자 보조 글이 없다', async () => {
    const { a, c, subA } = await people()
    const x = await asset('노트북 1')
    const y = await asset('노트북 2')
    await runAction(admin, { id: x.id, action: 'ASSIGN', holderId: a.id })
    await runAction(admin, { id: y.id, action: 'ASSIGN', holderId: c.id })
    // 김지원 본인(계정과 이어짐)이 신고 · 관리자(임직원과 이어지지 않은 계정)가 신고
    await reportLoss(asUser(`${tag}-ja`, a.id), { assetId: x.id, reason: '지하철' })
    await reportLoss(admin, { assetId: y.id, reason: '연락 두절' })

    const got = await listIncidents(admin)
    const rows = new Map(got.awaiting.map((r) => [r.assetId, r]))
    expect(rows.get(x.id)!.holderSub).toEqual(subA)
    expect(rows.get(y.id)).not.toHaveProperty('holderSub')
    const events = new Map(got.recent.map((e) => [e.assetId, e]))
    expect(events.get(x.id)!.actorSub).toEqual(subA)
    expect(events.get(y.id)).not.toHaveProperty('actorSub')

    const lossOnly = await listIncidents(asCtx(`${tag}-l`, { loss: 1 }))
    const hidden = lossOnly.awaiting.find((r) => r.assetId === x.id)!
    expect(hidden.holderName).toBeNull()
    expect(hidden).not.toHaveProperty('holderId')
    expect(hidden).not.toHaveProperty('holderSub')
  })
})

describe('실사 — 열린 회차 · 지난 회차의 사용자(리뷰 R-57)', () => {
  it('같은 이름인 사용자에게만', async () => {
    const { a, c, subA } = await people()
    const x = await asset('노트북 1')
    const y = await asset('노트북 2')
    await runAction(admin, { id: x.id, action: 'ASSIGN', holderId: a.id })
    await runAction(admin, { id: y.id, action: 'ASSIGN', holderId: c.id })
    await createAuditRound(admin, { name: '2026 실사' })

    const open = await findOpenAuditRound(admin)
    const items = new Map(open!.items.map((i) => [i.assetId, i]))
    expect(items.get(x.id)!.holderSub).toEqual(subA)
    expect(items.get(y.id)).not.toHaveProperty('holderSub')

    // 닫으면 확인하지 않은 줄이 지난 회차의 유예 줄로 남는다 — 같은 판정
    await closeAuditRound(admin, { roundId: open!.id, version: open!.version })
    const past = new Map((await listAuditRounds(admin))[0]!.items.map((i) => [i.assetId, i]))
    expect(past.get(x.id)!.holderSub).toEqual(subA)
    expect(past.get(y.id)).not.toHaveProperty('holderSub')
  })
})

describe('대시보드 최근 변경 — 사람 이름이 하나인 줄만(리뷰 R-57)', () => {
  it('같은 이름인 사용자에게만, "n명" 으로 묶인 줄 · 이름이 가려진 줄에는 없다', async () => {
    const { a, c, subA } = await people()
    const x = await asset('노트북 1')
    const y = await asset('노트북 2')
    await runAction(admin, { id: x.id, action: 'ASSIGN', holderId: a.id })
    await runAction(admin, { id: y.id, action: 'ASSIGN', holderId: c.id })
    // 같은 수행자가 같은 소프트웨어를 둘에게 — "2명" 한 줄로 묶인다
    const sw = await prisma.software.create({ data: { name: 'Sketchline', type: 'SAAS' } })
    const seat = { softwareId: sw.id, planId: null, isAdmin: false, consumesSeat: false, isShared: false, sharedAccountResponsibleId: null }
    await assignAccount(admin, { ...seat, personId: a.id, loginId: 'a-sketchline' })
    await assignAccount(admin, { ...seat, personId: c.id, loginId: 'c-sketchline' })

    const lines = await listRecentChanges(admin)
    const byTarget = (t: string) => lines.find((l) => l.target.includes(t))!
    const assetNo = async (id: string) => (await prisma.asset.findUniqueOrThrow({ where: { id } })).assetNo
    expect(byTarget(await assetNo(x.id))).toMatchObject({ user: '김지원', userSub: subA })
    expect(byTarget(await assetNo(y.id)).user).toBe('박서연')
    expect(byTarget(await assetNo(y.id))).not.toHaveProperty('userSub')
    const grouped = byTarget('Sketchline')
    expect(grouped.count).toBe(2)
    expect(grouped).not.toHaveProperty('userSub')

    // 사용자 이름이 숨김인 일반 사용자 — 이름도 보조 글도 없다
    for (const l of await listRecentChanges(asUser(`${tag}-u`))) {
      expect(l).not.toHaveProperty('user')
      expect(l).not.toHaveProperty('userSub')
    }
  })
})
