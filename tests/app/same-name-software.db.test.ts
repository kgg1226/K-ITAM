// 같은 이름일 때만 붙이는 "조직 · 직책"의 남은 자리 — 소프트웨어 쪽(03-decisions 13-135, 리뷰 R-57). 소프트웨어 현황 · 상세의
// 관리 책임자(이관 대기 포함) · 상세 계정 줄 · 요청 상자(요청 · 회수 줄의 사람, 상자 아래 문장의 관리 책임자) · 좌석 사용자 · 공용 계정
// 카드(책임자 · 이관 대기 · 접근자). 판정은 R-54 의 한 함수(`sameNameSubs`)이고, 이름이 가려진 자리에는 보조 글도 없다(절대 규칙 2).
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { OLD_ADMIN, asCtx, asUser, withVisibility } from '@/tests/ctx'
import { createOrg, createPerson } from '@/modules/directory/service'
import {
  getRequestBox, getSoftware, listAccessRecords, listAccounts, listSeatHolders, listSoftware, listSoftwareAccountPage,
} from '@/modules/account/service'

const tag = `same57s-${Date.now().toString(36)}`
const admin = asCtx(`${tag}-admin`, OLD_ADMIN)
const hide = (key: string) => ({ [key]: { general: false, manager: false } })
const show = (key: string) => ({ [key]: { general: true, manager: true } })

beforeEach(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
})
afterAll(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
  await prisma.$disconnect()
})

/** 김지원 둘(개발팀 · 선임 / 운영팀 · 직책 없음)과 한 명뿐인 박서연, 그리고 소프트웨어 하나 */
async function setup() {
  const dev = await createOrg(admin, { name: '개발팀', parentId: null })
  const ops = await createOrg(admin, { name: '운영팀', parentId: null })
  const a = await createPerson(admin, { email: 'a@example.com', name: '김지원', orgId: dev.id, jobRoleId: null, title: '선임' })
  const b = await createPerson(admin, { email: 'b@example.com', name: '김지원', orgId: ops.id, jobRoleId: null, title: null })
  const c = await createPerson(admin, { email: 'c@example.com', name: '박서연', orgId: dev.id, jobRoleId: null, title: '팀장' })
  const sw = await prisma.software.create({ data: { name: 'Sketchline', type: 'SAAS' } })
  const subA = { orgId: dev.id, orgName: '개발팀', title: '선임' }
  const subB = { orgId: ops.id, orgName: '운영팀', title: null }
  return { dev, ops, a, b, c, sw, subA, subB }
}

const personal = (softwareId: string, personId: string, loginId: string) =>
  prisma.softwareAccount.create({ data: { softwareId, personId, loginId, consumesSeat: false } })

describe('관리 책임자 — 소프트웨어 현황 · 상세 머리(리뷰 R-57)', () => {
  it('같은 이름인 관리 책임자 · 이관 대기에게만, 이름이 숨김이면 칸째 없다', async () => {
    const { a, b, c, sw, subA, subB } = await setup()
    const other = await prisma.software.create({ data: { name: 'Talkbase', type: 'SAAS', managerId: c.id } })
    await prisma.software.update({ where: { id: sw.id }, data: { managerId: a.id, managerPendingId: b.id } })

    const list = new Map((await listSoftware(admin)).map((s) => [s.id, s]))
    expect(list.get(sw.id)!.manager).toEqual({ id: a.id, name: '김지원', orgName: '개발팀', left: false, sub: subA })
    expect(list.get(sw.id)!.managerPending).toEqual({ name: '김지원', sub: subB })
    expect(list.get(other.id)!.manager).toEqual({ id: c.id, name: '박서연', orgName: '개발팀', left: false })
    const one = await getSoftware(admin, sw.id)
    expect([one.manager?.sub, one.managerPending?.sub]).toEqual([subA, subB])

    // `software.manager` 를 가린 일반 사용자 — 이름 · 보조 글이 다 없다
    const hidden = await getSoftware(withVisibility(asUser(`${tag}-u`), hide('software.manager')), sw.id)
    expect(hidden).not.toHaveProperty('manager')
    expect(hidden).not.toHaveProperty('managerPending')
  })
})

describe('소프트웨어 상세 — 계정 줄 · 좌석 사용자(리뷰 R-57)', () => {
  it('계정 줄 — 같은 이름인 사용자에게만', async () => {
    const { a, c, sw, subA } = await setup()
    await personal(sw.id, a.id, 'a-sketchline')
    await personal(sw.id, c.id, 'c-sketchline')
    const rows = new Map((await listSoftwareAccountPage(admin, sw.id)).rows.map((r) => [r.personId, r]))
    expect(rows.get(a.id)!.personSub).toEqual(subA)
    expect(rows.get(c.id)).not.toHaveProperty('personSub')
  })

  it('좌석 사용자 — `software.holder` 를 공개했을 때 같은 이름인 사람에게만, 숨김이면 목록째 없다', async () => {
    const { a, c, sw, subA } = await setup()
    await personal(sw.id, a.id, 'a-sketchline')
    await personal(sw.id, c.id, 'c-sketchline')
    const open = await listSeatHolders(withVisibility(asUser(`${tag}-u`), show('software.holder')), sw.id)
    const rows = new Map(open.map((r) => [r.personId, r]))
    expect(rows.get(a.id)!.personSub).toEqual(subA)
    expect(rows.get(c.id)).not.toHaveProperty('personSub')
    expect(await listSeatHolders(asUser(`${tag}-u`), sw.id)).toEqual([])
  })
})

describe('소프트웨어 상세 — 요청 상자(리뷰 R-57)', () => {
  it('요청 · 회수 줄의 사람과 상자 아래 문장의 관리 책임자 — 같은 이름일 때만, 이름이 가려진 줄에는 없다', async () => {
    const { a, b, c, sw, subA, subB } = await setup()
    await prisma.software.update({ where: { id: sw.id }, data: { managerId: b.id } })
    await prisma.accountRequest.create({ data: { softwareId: sw.id, personId: a.id, kind: 'ASSIGN', requestedBy: `${tag}-ja` } })
    await prisma.accountRequest.create({ data: { softwareId: sw.id, personId: c.id, kind: 'ASSIGN', requestedBy: `${tag}-pc` } })
    // 퇴사자 김지원(b)의 활성 계정 — 회수 줄
    await prisma.person.update({ where: { id: b.id }, data: { status: 'LEFT' } })
    await personal(sw.id, b.id, 'b-sketchline')

    const box = await getRequestBox(admin, sw.id)
    const pending = new Map(box.pending.map((r) => [r.personId, r]))
    expect(pending.get(a.id)!.personSub).toEqual(subA)
    expect(pending.get(c.id)).not.toHaveProperty('personSub')
    expect(box.reclaims.map((r) => r.personSub)).toEqual([subB])
    // 문장 안이라 글자로 — 퇴사한 관리 책임자 김지원(운영팀)
    expect([box.managerName, box.managerSubText]).toEqual(['김지원', '운영팀'])

    // 사용자 이름을 가린 처리자(그 소프트웨어의 관리 책임자, 공개 범위 관리 책임자 칸 숨김) — 요청 · 회수 줄은 "—" 이고 보조 글도 없다
    const m = await createPerson(admin, { email: 'm@example.com', name: '한소윤', orgId: null, jobRoleId: null })
    await prisma.software.update({ where: { id: sw.id }, data: { managerId: m.id } })
    const blind = await getRequestBox(withVisibility(asUser(`${tag}-m`, m.id), hide('software.holder')), sw.id)
    expect(blind.canManage).toBe(true)
    expect(blind.pending.length).toBe(2)
    for (const r of [...blind.pending, ...blind.reclaims]) {
      expect(r.personName).toBe('—')
      expect(r).not.toHaveProperty('personSub')
    }
  })

  it('관리 책임자가 한 명뿐인 이름이면 문장에 붙이지 않는다', async () => {
    const { c, sw } = await setup()
    await prisma.software.update({ where: { id: sw.id }, data: { managerId: c.id } })
    const box = await getRequestBox(admin, sw.id)
    expect(box.managerName).toBe('박서연')
    expect(box).not.toHaveProperty('managerSubText')
  })
})

describe('공용 계정 카드 — 책임자 · 이관 대기 · 접근자(리뷰 R-57)', () => {
  it('같은 이름인 사람에게만 — 카드가 켤 때만 싣는다', async () => {
    const { a, b, c, sw, subA, subB } = await setup()
    const acc = await prisma.softwareAccount.create({
      data: { softwareId: sw.id, isShared: true, sharedAccountResponsibleId: a.id, sharedAccountResponsiblePendingId: b.id, loginId: 'shared', consumesSeat: false },
    })
    const solo = await prisma.softwareAccount.create({
      data: { softwareId: sw.id, isShared: true, sharedAccountResponsibleId: c.id, loginId: 'shared-2', consumesSeat: false },
    })
    await prisma.sharedAccountAccess.createMany({ data: [a.id, c.id].map((personId) => ({ accountId: acc.id, personId, recordedBy: 'test' })) })

    const cards = new Map((await listAccounts(admin, { isShared: true }, { withResponsibleSub: true })).map((r) => [r.id, r]))
    expect(cards.get(acc.id)!.responsibleSub).toEqual(subA)
    expect(cards.get(acc.id)!.shared!.pending).toEqual({ name: '김지원', sub: subB, byCreator: false })
    expect(cards.get(solo.id)).not.toHaveProperty('responsibleSub')
    // 켜지 않은 자리(계정 관리 목록)는 싣지 않는다
    const [plain] = (await listAccounts(admin, { isShared: true })).filter((r) => r.id === acc.id)
    expect(plain).not.toHaveProperty('responsibleSub')
    expect(plain!.shared!.pending).toEqual({ name: '김지원', byCreator: false })

    const records = new Map((await listAccessRecords(admin, acc.id))!.map((r) => [r.personId, r]))
    expect(records.get(a.id)!.personSub).toEqual(subA)
    expect(records.get(c.id)).not.toHaveProperty('personSub')
  })
})
