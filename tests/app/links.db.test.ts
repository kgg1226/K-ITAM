// 연결 이동(step-U U-12k 완료 조건 3) — 가려진 이름에는 링크도 id 도 없다. DB 를 쓰는 테스트다(npm run test:db).
// 이름에 싣는 id 는 이름을 싣는 같은 판정이 함께 싣는다(rulebook 04-ui "연결 이동"). 관리 책임자로 거르기는 이름을 볼 수 없으면
// 무시하고, 변경 이력의 대상은 상세가 있고 지워지지 않았을 때만 링크 id 를 준다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { asSuper, asUser, withVisibility } from '@/tests/ctx'
import { getAsset, listAssets } from '@/modules/lifecycle/service'
import { listAssetBriefs } from '@/modules/lifecycle/reads'
import { listSoftware } from '@/modules/account/service'
import { countOrgAssets, listJobRoles, listOrgTree, listPeople } from '@/modules/directory/service'
import { listChanges } from '@/core/app/record/change-log'
import { managedByOf } from '@/core/slots'

const tag = `lnk-${Date.now().toString(36)}`
const su: Ctx = asSuper(`${tag}-su`)
/** 수행자 계정 둘 — 사람에 이어진 것 · 이어지지 않은 것(03-decisions 13-51) */
const LINKED = `${tag}-linked`
const LONE = `${tag}-lone`

let me: { id: string }
let other: { id: string }
let parent: { id: string }
let child: { id: string }
let job: { id: string }
let theirs: { id: string }
let sw: { id: string }
let general: Ctx
/** 관리 책임자 이름(`software.manager`)을 일반 사용자에게 가린 사람 */
let hiddenManager: Ctx

beforeEach(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: { in: [LINKED, LONE] } } })
  parent = await prisma.org.create({ data: { name: `${tag}-본부` }, select: { id: true } })
  child = await prisma.org.create({ data: { name: `${tag}-팀`, parentId: parent.id }, select: { id: true } })
  job = await prisma.jobRole.create({ data: { name: `${tag}-개발자`, ciaC: 2, ciaI: 2, ciaA: 2 }, select: { id: true } })
  me = await prisma.person.create({ data: { email: `${tag}-me@example.com`, name: '나본인' }, select: { id: true } })
  other = await prisma.person.create({
    data: { email: `${tag}-other@example.com`, name: '남의사람', orgId: child.id, jobRoleId: job.id }, select: { id: true },
  })
  theirs = await prisma.asset.create({
    data: {
      assetNo: 'L-0001', name: '남의 노트북', opStatus: 'IN_USE', holderId: other.id, managerId: other.id,
      osProduct: 'windows', osRelease: '11',
    },
    select: { id: true },
  })
  sw = await prisma.software.create({ data: { name: `${tag}-sw`, type: 'SAAS', managerId: other.id }, select: { id: true } })
  await prisma.software.create({ data: { name: `${tag}-sw2`, type: 'SAAS' } })
  general = asUser(`${tag}-gen`, me.id)
  hiddenManager = withVisibility(general, { 'software.manager': { general: false, manager: true } })
})

afterAll(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: { in: [LINKED, LONE] } } })
  await prisma.$disconnect()
})

describe('자산 — 사용자 id 는 이름과 같은 판정(asset.holder)', () => {
  it('일반 사용자: 남의 자산 줄 · 상세 · 실사용 요약에 사용자 이름도 id 도 없다', async () => {
    const row = (await listAssets(general)).find((r) => r.id === theirs.id)!
    expect('holderName' in row).toBe(false)
    expect('holderId' in row).toBe(false)
    // 분류 링크의 id 는 분류 경로처럼 늘 온다(분류는 공개 범위 표에 없다)
    expect('classId' in row).toBe(true)
    const detail = await getAsset(general, theirs.id)
    expect('holderId' in detail).toBe(false)
    const brief = (await listAssetBriefs(general, [theirs.id])).get(theirs.id)!
    expect('holderId' in brief).toBe(false)
  })

  it('최고 관리자: 이름과 id 가 함께 온다 — 링크가 그 사람으로 간다', async () => {
    const row = (await listAssets(su)).find((r) => r.id === theirs.id)!
    expect([row.holderId, row.holderName]).toEqual([other.id, '남의사람'])
    expect((await listAssetBriefs(su, [theirs.id])).get(theirs.id)).toMatchObject({ holderId: other.id, holderName: '남의사람' })
  })

  it('관리 책임자 이름은 공개 범위 표에 없어 늘 보인다 — 상세의 관리 책임자에 그 사람 id', async () => {
    expect((await getAsset(general, theirs.id)).manager).toMatchObject({ id: other.id, name: '남의사람' })
  })
})

describe('소프트웨어 관리 책임자 — 가리면 이름 · id · 거르기 · 맡음 숫자가 모두 없다(software.manager)', () => {
  it('보이는 사람: 줄에 관리 책임자 id, ?managerId= 로 그 사람의 소프트웨어만', async () => {
    const all = await listSoftware(general)
    expect(all.find((s) => s.id === sw.id)!.manager).toMatchObject({ id: other.id, name: '남의사람' })
    const mine = await listSoftware(general, { managerId: other.id })
    expect(mine.map((s) => s.id)).toEqual([sw.id])
  })

  it('가린 사람: 관리 책임자 칸이 없고, ?managerId= 는 무시된다(거른 결과로 맡음을 알아내지 못하게)', async () => {
    const row = (await listSoftware(hiddenManager)).find((s) => s.id === sw.id)!
    expect('manager' in row).toBe(false)
    const filtered = await listSoftware(hiddenManager, { managerId: other.id })
    expect(filtered.map((s) => s.id).sort()).toEqual((await listSoftware(hiddenManager)).map((s) => s.id).sort())
    expect(filtered.length).toBe(2)
  })

  it('임직원 상세의 "관리하는 n개" 재료(managedByOf) — 가린 사람에게는 소프트웨어 맡음이 없고 자산 맡음은 남는다', async () => {
    const seen = (await managedByOf(general, [other.id])).get(other.id) ?? []
    expect(seen.map((m) => m.kind).sort()).toEqual(['asset', 'software'])
    const hidden = (await managedByOf(hiddenManager, [other.id])).get(other.id) ?? []
    expect(hidden.map((m) => m.kind)).toEqual(['asset'])
  })
})

describe('임직원 목록 — 조직은 하위 조직까지(13-44), 직무는 직무가 보일 때만', () => {
  it('상위 조직으로 거르면 하위 조직의 사람도 나온다 — 직속 거르기(orgId)는 그대로 직속만', async () => {
    expect((await listPeople(su, { orgTreeId: parent.id })).map((p) => p.id)).toEqual([other.id])
    expect(await listPeople(su, { orgId: parent.id })).toEqual([])
  })

  it('직무 거르기 — 보이는 사람은 걸리고, person.job 을 가린 사람에게는 무시된다', async () => {
    expect((await listPeople(su, { jobRoleId: job.id })).map((p) => p.id)).toEqual([other.id])
    const hidden = await listPeople(general, { jobRoleId: job.id })
    expect(hidden.map((p) => p.id).sort()).toEqual([me.id, other.id].sort())
  })
})

describe('변경 이력의 대상 — 상세가 있고 지워지지 않은 대상만 링크 id', () => {
  it('임직원은 targetId, 플랜(상세 없음)은 없음, 지운 소프트웨어는 앞선 기록까지 없음', async () => {
    const goneSw = '00000000-0000-4000-8000-00000000abcd'
    await prisma.changeLog.createMany({
      data: [
        { entity: 'person', entityId: other.id, type: 'PERSON_UPDATE', label: '남의사람', action: 'UPDATE' },
        { entity: 'license_plan', entityId: sw.id, type: 'PLAN_UPDATE', label: '플랜', action: 'UPDATE' },
        { entity: 'software', entityId: goneSw, type: 'SOFTWARE_UPDATE', label: '삭제한 것', action: 'UPDATE' },
        { entity: 'software', entityId: goneSw, type: 'SOFTWARE_DELETE', label: '삭제한 것', action: 'DELETE' },
      ],
    })
    const rows = await listChanges(su)
    const by = (entity: string, type: string) => rows.find((r) => r.entity === entity && r.type === type)!
    expect(by('person', 'PERSON_UPDATE').targetId).toBe(other.id)
    expect('targetId' in by('license_plan', 'PLAN_UPDATE')).toBe(false)
    expect('targetId' in by('software', 'SOFTWARE_UPDATE')).toBe(false)
    expect('targetId' in by('software', 'SOFTWARE_DELETE')).toBe(false)
  })
})

describe('수행자 → 임직원 상세(13-51) — 사람 id 만, 계정 id 는 없다', () => {
  it('변경 이력 · 자산 상세 이력: 이어진 사람이 있으면 actorPersonId, 없으면 칸이 없고 계정 id 는 어디에도 없다', async () => {
    await prisma.user.create({ data: { id: LINKED, name: '수행자', email: `${tag}-a1@example.com`, personId: other.id } })
    await prisma.user.create({ data: { id: LONE, name: '외톨이', email: `${tag}-a2@example.com` } })
    await prisma.changeLog.createMany({
      data: [
        { entity: 'org', entityId: parent.id, type: 'ORG_UPDATE', label: '본부', action: 'UPDATE', actorId: LINKED },
        { entity: 'org', entityId: child.id, type: 'ORG_UPDATE', label: '팀', action: 'UPDATE', actorId: LONE },
        { entity: 'org', entityId: child.id, type: 'ORG_CREATE', label: '팀', action: 'CREATE', actorId: null },
      ],
    })
    const rows = await listChanges(su)
    const by = (id: string | null) => rows.find((r) => (id === null ? r.type === 'ORG_CREATE' : r.actor.startsWith(id === LINKED ? '수행자' : '외톨이')))!
    expect(by(LINKED).actorPersonId).toBe(other.id)
    expect('actorPersonId' in by(LONE)).toBe(false)
    expect('actorPersonId' in by(null)).toBe(false)
    for (const r of rows) expect(JSON.stringify(r)).not.toContain(LINKED)

    await prisma.assetEvent.createMany({
      data: [
        { assetId: theirs.id, type: 'ASSIGN', actorId: LINKED, source: 'ui' },
        { assetId: theirs.id, type: 'RETURN', actorId: LONE, source: 'ui' },
      ],
    })
    const events = (await getAsset(su, theirs.id)).events
    expect(events.find((e) => e.type === 'ASSIGN')!.actorPersonId).toBe(other.id)
    expect('actorPersonId' in events.find((e) => e.type === 'RETURN')!).toBe(false)
    expect(JSON.stringify(events)).not.toContain(LINKED)
    expect(JSON.stringify(events)).not.toContain(LONE)
  })
})

describe('숫자 = 링크한 목록의 건수(13-53) — 사람 수는 퇴사 제외, 조직 보유 자산은 퇴사한 사용자의 것도', () => {
  it('조직 구성원 · 직무 인원은 퇴사자를 빼고, 퇴사 제외로 거른 임직원 목록과 건수가 같다', async () => {
    const left = await prisma.person.create({
      data: { email: `${tag}-left@example.com`, name: '퇴사자', orgId: child.id, jobRoleId: job.id, status: 'LEFT', retainUntil: new Date('2999-01-01') },
      select: { id: true },
    })
    const node = (await listOrgTree(su)).find((n) => n.id === parent.id)!
    const members = await listPeople(su, { orgTreeId: parent.id, current: true })
    expect(node.peopleCount).toBe(1)
    expect(members.map((p) => p.id)).toEqual([other.id])
    // 퇴사 제외 없이 거르면 퇴사자까지 — 링크가 "퇴사 제외" 를 함께 실어야 하는 까닭
    expect((await listPeople(su, { orgTreeId: parent.id })).map((p) => p.id).sort()).toEqual([other.id, left.id].sort())

    const role = (await listJobRoles(su)).find((r) => r.id === job.id)!
    expect(role.peopleCount).toBe((await listPeople(su, { jobRoleId: job.id, current: true })).length)
    expect(role.peopleCount).toBe(1)
  })

  it('조직 보유 자산은 퇴사한 사용자의 자산도 세어, 조직으로 거른 자산 목록과 건수가 같다(폐기 제외)', async () => {
    const left = await prisma.person.create({
      data: { email: `${tag}-left2@example.com`, name: '퇴사자2', orgId: child.id, status: 'LEFT', retainUntil: new Date('2999-01-01') },
      select: { id: true },
    })
    await prisma.asset.create({ data: { assetNo: 'L-0002', name: '회수할 노트북', opStatus: 'IN_USE', holderId: left.id } })
    await prisma.asset.create({ data: { assetNo: 'L-0003', name: '폐기한 것', opStatus: 'DISPOSED' } })
    const count = await countOrgAssets(su, parent.id)
    const listed = await listAssets(su, { orgId: parent.id })
    expect(count).toBe(2)
    expect(listed.length).toBe(count)
  })
})
