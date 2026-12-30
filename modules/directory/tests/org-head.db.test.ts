// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 조직장 · 조직의 숫자 · 구성원 표의 계정 수(03-decisions 13-18 · 13-43 · 13-44, 03-flows 6 "임직원의 조직이 바뀔 때" · "조직과 분류의 숫자").
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { kstToday, shiftDays } from '@/core/domain/day'
import { cleanDb as clean } from '@/tests/db/clean'
import { Conflict, Forbidden } from '@/core/domain/errors'
import {
  changePersonStatus, countOrgAssets, createOrg, createPerson, listOrgMembers, listOrgTree, updateOrg, updatePerson,
} from '../service'
import { listOrgSubtreeIds } from '../reads'
import { OLD_ADMIN, asCtx, asSuper, asUser, withVisibility } from '@/tests/ctx'

/** 파기 예정일 — 실행하는 날부터 1년 뒤(05-test "날짜", 리뷰 R-350) */
const RETAIN = shiftDays(kstToday(), 365)

const su = asSuper('u-super')
const admin = asCtx('u-admin', OLD_ADMIN)
const user = asUser('u-user')

beforeEach(clean)
afterAll(async () => {
  await clean()
  await prisma.$disconnect()
})

/** 본부 > 팀 > 파트 세 단계와 옆 조직 하나. */
async function orgs() {
  const hq = await createOrg(admin, { parentId: null, name: '본부' })
  const team = await createOrg(admin, { parentId: hq.id, name: '팀' })
  const part = await createOrg(admin, { parentId: team.id, name: '파트' })
  const other = await createOrg(admin, { parentId: null, name: '옆 본부' })
  return { hq, team, part, other }
}

const person = (email: string, name: string, orgId: string | null) =>
  createPerson(admin, { email, name, orgId, jobRoleId: null })

const orgRow = (id: string) => prisma.org.findUniqueOrThrow({ where: { id } })
const orgLogs = (id: string) => prisma.changeLog.findMany({ where: { entity: 'org', entityId: id, type: 'ORG_UPDATE' }, orderBy: [{ at: 'asc' }, { id: 'asc' }] })

describe('조직장 고르기(03-decisions 13-43)', () => {
  it('그 조직에 바로 속한 재직자를 고르면 저장되고, ORG_UPDATE 이력의 전 · 후 값에 남는다', async () => {
    const { team } = await orgs()
    const p = await person('a@ex.invalid', '가', team.id)
    const before = await orgRow(team.id)
    await updateOrg(admin, { id: team.id, version: before.version, headId: p.id })
    expect((await orgRow(team.id)).headId).toBe(p.id)
    const [log] = await orgLogs(team.id)
    expect((log!.before as { headId: string | null }).headId).toBeNull()
    expect((log!.after as { headId: string | null }).headId).toBe(p.id)
    // 조직도에 이름이 실린다 — 이름은 목록 그 자체라 공개 범위로 숨기지 않는다
    const node = (await listOrgTree(user))[0]!.children[0]!
    expect([node.headId, node.headName]).toEqual([p.id, '가'])
  })

  it('하위 조직 · 다른 조직 사람, 휴직자 · 퇴사자는 고를 수 없다', async () => {
    const { team, part, other } = await orgs()
    const sub = await person('sub@ex.invalid', '하위', part.id)
    const out = await person('out@ex.invalid', '옆', other.id)
    const leave = await person('leave@ex.invalid', '휴직', team.id)
    await changePersonStatus(admin, { id: leave.id, version: 0, status: 'ON_LEAVE' })
    const left = await person('left@ex.invalid', '퇴사', team.id)
    await changePersonStatus(su, { id: left.id, version: 0, status: 'LEFT', retainUntil: RETAIN })
    const v = (await orgRow(team.id)).version
    for (const id of [sub.id, out.id]) {
      await expect(updateOrg(admin, { id: team.id, version: v, headId: id })).rejects.toThrow('바로 속한')
    }
    for (const id of [leave.id, left.id]) {
      await expect(updateOrg(admin, { id: team.id, version: v, headId: id })).rejects.toThrow('재직 중인')
    }
    expect((await orgRow(team.id)).headId).toBeNull()
  })

  it('비울 수 있고, 조직 수정 권한이 없으면 막힌다', async () => {
    const { team } = await orgs()
    const p = await person('a@ex.invalid', '가', team.id)
    await updateOrg(admin, { id: team.id, version: (await orgRow(team.id)).version, headId: p.id })
    await expect(updateOrg(user, { id: team.id, version: (await orgRow(team.id)).version, headId: null })).rejects.toThrow(Forbidden)
    await updateOrg(admin, { id: team.id, version: (await orgRow(team.id)).version, headId: null })
    expect((await orgRow(team.id)).headId).toBeNull()
  })

  it('휴직한 조직장은 그대로 두고 이름만 고칠 수 있다 — 바꾸지 않은 조직장은 다시 검사하지 않는다', async () => {
    const { team } = await orgs()
    const p = await person('a@ex.invalid', '가', team.id)
    await updateOrg(admin, { id: team.id, version: (await orgRow(team.id)).version, headId: p.id })
    await changePersonStatus(admin, { id: p.id, version: 0, status: 'ON_LEAVE' })
    expect((await orgRow(team.id)).headId).toBe(p.id)
    await updateOrg(admin, { id: team.id, version: (await orgRow(team.id)).version, name: '팀 고침', headId: p.id })
    expect(await orgRow(team.id)).toMatchObject({ name: '팀 고침', headId: p.id })
  })
})

describe('조직장이 떠나면 같은 트랜잭션에서 비운다(03-flows 6 · 18)', () => {
  it('퇴사 — 조직장을 비우고 ORG_UPDATE 에 사유 PERSON_LEFT, 조직 version 이 오른다', async () => {
    const { team } = await orgs()
    const p = await person('a@ex.invalid', '가', team.id)
    await updateOrg(admin, { id: team.id, version: (await orgRow(team.id)).version, headId: p.id })
    const v = (await orgRow(team.id)).version
    await changePersonStatus(su, { id: p.id, version: 0, status: 'LEFT', retainUntil: RETAIN })
    const after = await orgRow(team.id)
    expect(after.headId).toBeNull()
    expect(after.version).toBe(v + 1)
    const logs = await orgLogs(team.id)
    expect(logs).toHaveLength(2)
    expect(logs[1]!.after).toMatchObject({ headId: null, reason: 'PERSON_LEFT' })
    expect(logs[1]!.actorId).toBe('u-super')
  })

  it('다른 조직으로 옮김 — 비우고 사유 PERSON_MOVED. 이름만 고치거나 같은 조직으로 저장하면 그대로', async () => {
    const { team, other } = await orgs()
    const p = await person('a@ex.invalid', '가', team.id)
    await updateOrg(admin, { id: team.id, version: (await orgRow(team.id)).version, headId: p.id })
    await updatePerson(admin, { id: p.id, version: 0, name: '가 고침' })
    await updatePerson(admin, { id: p.id, version: 1, orgId: team.id })
    expect((await orgRow(team.id)).headId).toBe(p.id)
    await updatePerson(admin, { id: p.id, version: 2, orgId: other.id })
    expect((await orgRow(team.id)).headId).toBeNull()
    expect((await orgLogs(team.id)).at(-1)!.after).toMatchObject({ headId: null, reason: 'PERSON_MOVED' })
  })

  it('사람 저장이 막히면 조직장도 그대로다 — 한 트랜잭션', async () => {
    const { team, other } = await orgs()
    const p = await person('a@ex.invalid', '가', team.id)
    await updateOrg(admin, { id: team.id, version: (await orgRow(team.id)).version, headId: p.id })
    // version 이 어긋난 저장 — 사람이 옮겨지지 않으므로 조직장도 비지 않는다
    await expect(updatePerson(admin, { id: p.id, version: 9, orgId: other.id })).rejects.toThrow(Conflict)
    expect((await orgRow(team.id)).headId).toBe(p.id)
    // 보유 자산이 남아 퇴사가 막혀도 그대로
    await prisma.asset.create({ data: { assetNo: 'H-1', name: '노트북', holderId: p.id, opStatus: 'IN_USE' } })
    await expect(changePersonStatus(su, { id: p.id, version: 0, status: 'LEFT', retainUntil: RETAIN })).rejects.toThrow(Conflict)
    expect((await orgRow(team.id)).headId).toBe(p.id)
  })
})

describe('조직의 숫자 — 하위 조직 포함, 퇴사자 제외(03-decisions 13-44)', () => {
  it('조직도의 인원은 하위 조직을 더하고 퇴사자만 뺀다(휴직자는 센다)', async () => {
    const { hq, team, part, other } = await orgs()
    await person('h@ex.invalid', '본부원', hq.id)
    await person('t@ex.invalid', '팀원', team.id)
    const leave = await person('l@ex.invalid', '휴직', part.id)
    await changePersonStatus(admin, { id: leave.id, version: 0, status: 'ON_LEAVE' })
    const left = await person('x@ex.invalid', '퇴사', part.id)
    await changePersonStatus(su, { id: left.id, version: 0, status: 'LEFT', retainUntil: RETAIN })
    await person('o@ex.invalid', '옆', other.id)
    const tree = await listOrgTree(user)
    const top = tree.find((n) => n.id === hq.id)!
    expect(top.peopleCount).toBe(3)
    expect(top.children[0]!.peopleCount).toBe(2)
    expect(top.children[0]!.children[0]!.peopleCount).toBe(1)
    expect(tree.find((n) => n.id === other.id)!.peopleCount).toBe(1)
  })

  it('보유 자산은 같은 사람들의 자산(폐기 제외), asset.holder 가 숨김이면 null', async () => {
    const { hq, part, other } = await orgs()
    const a = await person('a@ex.invalid', '가', hq.id)
    const b = await person('b@ex.invalid', '나', part.id)
    const c = await person('c@ex.invalid', '다', other.id)
    await prisma.asset.createMany({
      data: [
        { assetNo: 'O-1', name: '노트북', holderId: a.id, opStatus: 'IN_USE' },
        { assetNo: 'O-2', name: '모니터', holderId: b.id, opStatus: 'IN_USE' },
        { assetNo: 'O-3', name: '폐기', holderId: b.id, opStatus: 'DISPOSED' },
        { assetNo: 'O-4', name: '옆', holderId: c.id, opStatus: 'IN_USE' },
      ],
    })
    expect(await countOrgAssets(admin, hq.id)).toBe(2)
    expect(await countOrgAssets(admin, part.id)).toBe(1)
    // 일반 사용자는 asset.holder 기본값이 숨김 — 칸째 없다. 공개로 바꾸면 보인다
    expect(await countOrgAssets(user, hq.id)).toBeNull()
    expect(await countOrgAssets(withVisibility(user, { 'asset.holder': { general: true, manager: true } }), hq.id)).toBe(2)
  })

  it('하위 조직 id — 고른 조직과 그 아래 전부, 없는 id 는 빠진다(다른 모듈의 조직 거르기)', async () => {
    const { hq, team, part, other } = await orgs()
    expect((await listOrgSubtreeIds(user, [team.id])).sort()).toEqual([team.id, part.id].sort())
    expect((await listOrgSubtreeIds(user, [hq.id, other.id])).sort()).toEqual([hq.id, team.id, part.id, other.id].sort())
    expect(await listOrgSubtreeIds(user, ['00000000-0000-0000-0000-000000000001'])).toEqual([])
  })
})

describe('구성원 표 — 바로 속한 사람 · 조직장 표시 · 활성 계정 수(03-decisions 13-18)', () => {
  async function seed() {
    const { team, part } = await orgs()
    const a = await person('a@ex.invalid', '가', team.id)
    const b = await person('b@ex.invalid', '나', team.id)
    await person('c@ex.invalid', '하위', part.id)
    await updateOrg(admin, { id: team.id, version: (await orgRow(team.id)).version, headId: a.id })
    const sw = await prisma.software.create({ data: { name: 'Org Test SaaS', type: 'SAAS' } })
    const sw2 = await prisma.software.create({ data: { name: 'Org Test Tool', type: 'SAAS' } })
    await prisma.softwareAccount.createMany({
      data: [
        { softwareId: sw.id, personId: a.id, status: 'ACTIVE', consumesSeat: false },
        { softwareId: sw2.id, personId: a.id, status: 'SUSPENDED', consumesSeat: false },
        { softwareId: sw2.id, personId: b.id, status: 'RELEASED', consumesSeat: false },
      ],
    })
    return { team, a, b }
  }

  it('바로 속한 사람만, 조직장 표시, 계정은 활성만 센다(비활성 · 해제는 빼고 없으면 0)', async () => {
    const { team, a, b } = await seed()
    const rows = await listOrgMembers(admin, team.id)
    expect(rows.map((r) => r.name).sort()).toEqual(['가', '나'])
    const byId = new Map(rows.map((r) => [r.id, r]))
    expect(byId.get(a.id)).toMatchObject({ isHead: true, accountCount: 1 })
    expect(byId.get(b.id)).toMatchObject({ isHead: false, accountCount: 0 })
  })

  it('software.holder 가 숨김이면 계정 수 칸이 없다 — 본인 줄은 늘 온다', async () => {
    const { team, a, b } = await seed()
    const rows = await listOrgMembers(asUser('u-a', a.id), team.id)
    const byId = new Map(rows.map((r) => [r.id, r]))
    expect(byId.get(a.id)!.accountCount).toBe(1)
    expect('accountCount' in byId.get(b.id)!).toBe(false)
    const open = withVisibility(user, { 'software.holder': { general: true, manager: true } })
    expect((await listOrgMembers(open, team.id)).every((r) => 'accountCount' in r)).toBe(true)
  })
})
