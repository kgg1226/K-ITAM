// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Forbidden, Invalid } from '@/core/domain/errors'
import {
  changePersonStatus, createJobRole, createOrg, createPerson, deleteJobRole, deleteOrg,
  getGradeImpact, listJobRoles, listOrgTree, listPeople, updateJobRole, updateOrg, updatePerson,
} from '../service'
import { getPersonGrade, listAssignablePeople } from '../reads'

const su: Ctx = { userId: 'u-super', role: 'SUPERADMIN', personId: null }
const admin: Ctx = { userId: 'u-admin', role: 'ADMIN', personId: null }
const user: Ctx = { userId: 'u-user', role: 'USER', personId: null }

async function clean() {
  await prisma.assetEvent.deleteMany()
  await prisma.asset.deleteMany()
  await prisma.changeLog.deleteMany()
  await prisma.person.deleteMany()
  await prisma.org.deleteMany()
  await prisma.jobRole.deleteMany()
  // 분류·속성·설정까지 지운다. 앞 파일이 남긴 자산번호 카운터가 다음 파일에 섞이지 않게 한다.
  await prisma.attrDef.deleteMany()
  await prisma.classification.deleteMany()
  await prisma.appSetting.deleteMany()
}

beforeEach(clean)
afterAll(async () => {
  await clean()
  await prisma.$disconnect()
})

describe('인가', () => {
  it('USER 는 임직원을 등록할 수 없다', async () => {
    await expect(createPerson(user, { email: 'a@b.com', name: '가', orgId: null, jobRoleId: null }))
      .rejects.toThrow(Forbidden)
  })

  it('USER 도 목록은 볼 수 있다 — 배정 화면이 읽어야 한다', async () => {
    await createPerson(admin, { email: 'a@b.com', name: '가', orgId: null, jobRoleId: null })
    expect(await listPeople(user)).toHaveLength(1)
  })

  it('퇴사 처리는 최고관리자만 한다', async () => {
    const p = await createPerson(admin, { email: 'a@b.com', name: '가', orgId: null, jobRoleId: null })
    await expect(changePersonStatus(admin, { id: p.id, version: 0, status: 'LEFT', retainUntil: '2027-01-01' }))
      .rejects.toThrow(Forbidden)
  })
})

describe('임직원', () => {
  it('같은 메일로 두 번 등록되지 않는다', async () => {
    await createPerson(admin, { email: 'a@b.com', name: '가', orgId: null, jobRoleId: null })
    await expect(createPerson(admin, { email: 'a@b.com', name: '나', orgId: null, jobRoleId: null }))
      .rejects.toThrow(Conflict)
  })

  it('보유 자산이 있으면 퇴사 처리가 막힌다', async () => {
    const p = await createPerson(admin, { email: 'a@b.com', name: '가', orgId: null, jobRoleId: null })
    await prisma.asset.create({
      data: { assetNo: 'T-1', name: '노트북', holderId: p.id, opStatus: 'IN_USE' },
    })
    await expect(changePersonStatus(su, { id: p.id, version: 0, status: 'LEFT', retainUntil: '2027-01-01' }))
      .rejects.toThrow(Conflict)
  })

  it('폐기된 자산은 보유로 세지 않는다', async () => {
    const p = await createPerson(admin, { email: 'a@b.com', name: '가', orgId: null, jobRoleId: null })
    await prisma.asset.create({
      data: { assetNo: 'T-2', name: '노트북', holderId: p.id, opStatus: 'DISPOSED' },
    })
    await changePersonStatus(su, { id: p.id, version: 0, status: 'LEFT', retainUntil: '2027-01-01' })
    const after = (await listPeople(su)).find((x) => x.id === p.id)!
    expect(after.status).toBe('LEFT')
    expect(after.retainUntil).toBe('2027-01-01')
  })

  it('퇴사에서 되돌아오지 못한다', async () => {
    const p = await createPerson(admin, { email: 'a@b.com', name: '가', orgId: null, jobRoleId: null })
    await changePersonStatus(su, { id: p.id, version: 0, status: 'LEFT', retainUntil: '2027-01-01' })
    await expect(changePersonStatus(su, { id: p.id, version: 1, status: 'ACTIVE' }))
      .rejects.toThrow(Conflict)
  })

  it('퇴사자는 배정 대상에서 빠진다', async () => {
    const a = await createPerson(admin, { email: 'a@b.com', name: '가', orgId: null, jobRoleId: null })
    await createPerson(admin, { email: 'b@b.com', name: '나', orgId: null, jobRoleId: null })
    await changePersonStatus(su, { id: a.id, version: 0, status: 'LEFT', retainUntil: '2027-01-01' })
    const list = await listAssignablePeople(admin)
    expect(list.map((p) => p.name)).toEqual(['나'])
  })
})

describe('조직', () => {
  it('소속 임직원이 있으면 지울 수 없다', async () => {
    await createOrg(admin, { parentId: null, name: '본사' })
    const org = (await listOrgTree(admin))[0]
    await createPerson(admin, { email: 'a@b.com', name: '가', orgId: org.id, jobRoleId: null })
    await expect(deleteOrg(admin, org.id)).rejects.toThrow(Conflict)
  })

  it('하위 조직이 있으면 지울 수 없다', async () => {
    await createOrg(admin, { parentId: null, name: '본사' })
    const root = (await listOrgTree(admin))[0]
    await createOrg(admin, { parentId: root.id, name: '보안팀' })
    await expect(deleteOrg(admin, root.id)).rejects.toThrow(Conflict)
  })

  it('하위 조직을 상위로 둘 수 없다 — 순환 방지', async () => {
    await createOrg(admin, { parentId: null, name: '본사' })
    const root = (await listOrgTree(admin))[0]
    await createOrg(admin, { parentId: root.id, name: '보안팀' })
    const child = (await listOrgTree(admin))[0].children[0]
    await expect(updateOrg(admin, { id: root.id, version: root.version, parentId: child.id }))
      .rejects.toThrow(Conflict)
  })

  it('자기 자신을 상위로 둘 수 없다', async () => {
    await createOrg(admin, { parentId: null, name: '본사' })
    const root = (await listOrgTree(admin))[0]
    await expect(updateOrg(admin, { id: root.id, version: root.version, parentId: root.id }))
      .rejects.toThrow(Conflict)
  })
})

describe('직무와 등급', () => {
  it('등급은 1~3 만 받는다', async () => {
    await expect(createJobRole(admin, { name: '개발', cia: { c: 9, i: 1, a: 1 } as never }))
      .rejects.toThrow(Invalid)
  })

  it('이 직무인 임직원이 있으면 지울 수 없다', async () => {
    await createJobRole(admin, { name: '개발', cia: { c: 2, i: 2, a: 2 } })
    const role = (await listJobRoles(admin))[0]
    await createPerson(admin, { email: 'a@b.com', name: '가', orgId: null, jobRoleId: role.id })
    await expect(deleteJobRole(admin, role.id)).rejects.toThrow(Conflict)
  })

  it('배정용 등급은 직무에서 가져온다', async () => {
    await createJobRole(admin, { name: '개발', cia: { c: 3, i: 2, a: 3 } })
    const role = (await listJobRoles(admin))[0]
    const p = await createPerson(admin, { email: 'a@b.com', name: '가', orgId: null, jobRoleId: role.id })
    const grade = await getPersonGrade(admin, p.id)
    expect(grade).toEqual({ cia: { c: 3, i: 2, a: 3 }, jobRoleId: role.id })
  })

  it('직무가 없으면 물려줄 등급이 없다', async () => {
    const p = await createPerson(admin, { email: 'a@b.com', name: '가', orgId: null, jobRoleId: null })
    expect(await getPersonGrade(admin, p.id)).toBeNull()
  })
})

describe('등급 변경이 자산에 퍼지는 것', () => {
  async function setup() {
    await createJobRole(admin, { name: '개발', cia: { c: 2, i: 2, a: 2 } })
    const role = (await listJobRoles(admin))[0]
    // 물려받은 자산 두 건, 직접 지정한 자산 한 건
    await prisma.asset.createMany({
      data: [
        { assetNo: 'A-1', name: '노트북1', ciaC: 2, ciaI: 2, ciaA: 2, ciaSource: 'INHERITED', inheritedFrom: role.id },
        { assetNo: 'A-2', name: '노트북2', ciaC: 2, ciaI: 2, ciaA: 2, ciaSource: 'INHERITED', inheritedFrom: role.id },
        { assetNo: 'A-3', name: '서버', ciaC: 3, ciaI: 3, ciaA: 3, ciaSource: 'MANUAL', inheritedFrom: role.id },
      ],
    })
    return role
  }

  it('영향 건수를 미리 세어 준다 — MANUAL 은 빠진다', async () => {
    const role = await setup()
    expect((await getGradeImpact(admin, role.id)).affected).toBe(2)
  })

  it('INHERITED 자산만 갱신되고 MANUAL 은 그대로다', async () => {
    const role = await setup()
    const out = await updateJobRole(admin, { id: role.id, version: role.version, cia: { c: 3, i: 1, a: 1 } })
    expect(out.regraded).toBe(2)

    const a1 = await prisma.asset.findFirst({ where: { assetNo: 'A-1' } })
    expect([a1!.ciaC, a1!.ciaI, a1!.ciaA]).toEqual([3, 1, 1])
    const a3 = await prisma.asset.findFirst({ where: { assetNo: 'A-3' } })
    expect([a3!.ciaC, a3!.ciaI, a3!.ciaA]).toEqual([3, 3, 3])
  })

  it('갱신한 자산마다 GRADE_CHANGE 이력이 남는다', async () => {
    const role = await setup()
    await updateJobRole(admin, { id: role.id, version: role.version, cia: { c: 3, i: 1, a: 1 } })
    const events = await prisma.assetEvent.findMany({ where: { type: 'GRADE_CHANGE' } })
    expect(events).toHaveLength(2)
    expect((events[0].after as { cia: { c: number } }).cia.c).toBe(3)
  })

  it('이름만 바꾸면 자산은 건드리지 않는다', async () => {
    const role = await setup()
    const out = await updateJobRole(admin, { id: role.id, version: role.version, name: '개발자' })
    expect(out.regraded).toBe(0)
    expect(await prisma.assetEvent.count()).toBe(0)
  })
})

describe('변경 이력', () => {
  it('임직원·조직·직무 변경이 change_log 에 남는다', async () => {
    await createOrg(admin, { parentId: null, name: '본사' })
    await createJobRole(admin, { name: '개발', cia: { c: 1, i: 1, a: 1 } })
    await createPerson(admin, { email: 'a@b.com', name: '가', orgId: null, jobRoleId: null })
    const types = (await prisma.changeLog.findMany({ orderBy: { at: 'asc' } })).map((l) => l.type)
    expect(types).toEqual(['ORG_CREATE', 'ROLE_CREATE', 'PERSON_CREATE'])
  })

  it('퇴사 이력은 PERSON_LEAVE 로 남는다', async () => {
    const p = await createPerson(admin, { email: 'a@b.com', name: '가', orgId: null, jobRoleId: null })
    await changePersonStatus(su, { id: p.id, version: 0, status: 'LEFT', retainUntil: '2027-01-01' })
    const log = await prisma.changeLog.findFirst({ where: { type: 'PERSON_LEAVE' } })
    expect(log).not.toBeNull()
    expect((log!.after as { status: string }).status).toBe('LEFT')
  })

  it('막힌 변경은 이력도 남지 않는다', async () => {
    const p = await createPerson(admin, { email: 'a@b.com', name: '가', orgId: null, jobRoleId: null })
    await expect(updatePerson(admin, { id: p.id, version: 99, name: '다' })).rejects.toThrow(Conflict)
    expect(await prisma.changeLog.count({ where: { type: 'PERSON_UPDATE' } })).toBe(0)
  })
})
