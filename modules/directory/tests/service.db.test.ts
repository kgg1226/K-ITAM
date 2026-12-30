// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Forbidden, Invalid } from '@/core/domain/errors'
import {
  changePersonStatus, createJobRole, createOrg, createPerson, deleteJobRole, deleteOrg,
  getGradeImpact, listJobRoles, listOrgTree, listPeople, updateJobRole, updateOrg, updatePerson,
} from '../service'
import { getPersonGrade, listAssignablePeople, sameNameSubs } from '../reads'
import { OLD_ADMIN, asCtx, asSuper, asUser } from '@/tests/ctx'
import { personSubText } from '@/core/domain/person-sub'
import { kstToday, shiftDays } from '@/core/domain/day'
import { toResponse } from '@/core/http/respond'
import { defaultRetainUntil } from '../rules'

/** 파기 예정일 — "내일 이후" 규칙에 맞게 실행하는 날부터 1년 뒤(05-test "날짜", 리뷰 R-350) */
const RETAIN = shiftDays(kstToday(), 365)

const su: Ctx = asSuper('u-super')
const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const user: Ctx = asUser('u-user')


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

  it('퇴사 처리는 시스템 운영자만 한다', async () => {
    const p = await createPerson(admin, { email: 'a@b.com', name: '가', orgId: null, jobRoleId: null })
    await expect(changePersonStatus(admin, { id: p.id, version: 0, status: 'LEFT', retainUntil: RETAIN }))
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
    await expect(changePersonStatus(su, { id: p.id, version: 0, status: 'LEFT', retainUntil: RETAIN }))
      .rejects.toThrow(Conflict)
  })

  it('폐기된 자산은 보유로 세지 않는다', async () => {
    const p = await createPerson(admin, { email: 'a@b.com', name: '가', orgId: null, jobRoleId: null })
    await prisma.asset.create({
      data: { assetNo: 'T-2', name: '노트북', holderId: p.id, opStatus: 'DISPOSED' },
    })
    await changePersonStatus(su, { id: p.id, version: 0, status: 'LEFT', retainUntil: RETAIN })
    const after = (await listPeople(su)).find((x) => x.id === p.id)!
    expect(after.status).toBe('LEFT')
    expect(after.retainUntil).toBe(RETAIN)
  })

  it('지난 날 · 오늘을 파기 예정일로 퇴사 처리하면 400 — 상태 · 판 · 이력이 그대로다(03-decisions 13-172 ②, R-79)', async () => {
    const p = await createPerson(admin, { email: 'a@b.com', name: '가', orgId: null, jobRoleId: null })
    const today = kstToday()
    for (const retainUntil of ['2020-01-01', shiftDays(today, -1), today]) {
      const err = await changePersonStatus(su, { id: p.id, version: 0, status: 'LEFT', retainUntil }).catch((e: unknown) => e)
      expect(err, retainUntil).toBeInstanceOf(Invalid)
      const res = toResponse(err)
      expect(res.status, retainUntil).toBe(400)
      expect(await res.json(), retainUntil).toEqual({ message: '파기 예정일은 내일 이후로 정하십시오.' })
    }
    const row = await prisma.person.findUniqueOrThrow({ where: { id: p.id } })
    expect([row.status, row.retainUntil, row.version]).toEqual(['ACTIVE', null, 0])
    expect(await prisma.changeLog.count({ where: { entityId: p.id, type: { in: ['PERSON_STATUS', 'PERSON_LEFT'] } } })).toBe(0)
  })

  it('파기 예정일은 내일이면 받고, 비우면 오늘(한국 날짜) + 12개월이다', async () => {
    const today = kstToday()
    const a = await createPerson(admin, { email: 'a@b.com', name: '가', orgId: null, jobRoleId: null })
    await changePersonStatus(su, { id: a.id, version: 0, status: 'LEFT', retainUntil: shiftDays(today, 1) })
    const b = await createPerson(admin, { email: 'b@b.com', name: '나', orgId: null, jobRoleId: null })
    await changePersonStatus(su, { id: b.id, version: 0, status: 'LEFT' })
    const left = await listPeople(su, { status: 'LEFT' })
    expect(left.find((x) => x.id === a.id)?.retainUntil).toBe(shiftDays(today, 1))
    expect(left.find((x) => x.id === b.id)?.retainUntil).toBe(defaultRetainUntil(today))
  })

  it('퇴사에서 되돌아오지 못한다', async () => {
    const p = await createPerson(admin, { email: 'a@b.com', name: '가', orgId: null, jobRoleId: null })
    await changePersonStatus(su, { id: p.id, version: 0, status: 'LEFT', retainUntil: RETAIN })
    await expect(changePersonStatus(su, { id: p.id, version: 1, status: 'ACTIVE' }))
      .rejects.toThrow(Conflict)
  })

  it('퇴사자는 배정 대상에서 빠진다', async () => {
    const a = await createPerson(admin, { email: 'a@b.com', name: '가', orgId: null, jobRoleId: null })
    await createPerson(admin, { email: 'b@b.com', name: '나', orgId: null, jobRoleId: null })
    await changePersonStatus(su, { id: a.id, version: 0, status: 'LEFT', retainUntil: RETAIN })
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

  it('퇴사 이력은 PERSON_LEFT 로 남는다', async () => {
    const p = await createPerson(admin, { email: 'a@b.com', name: '가', orgId: null, jobRoleId: null })
    await changePersonStatus(su, { id: p.id, version: 0, status: 'LEFT', retainUntil: RETAIN })
    const log = await prisma.changeLog.findFirst({ where: { type: 'PERSON_LEFT' } })
    expect(log).not.toBeNull()
    expect((log!.after as { status: string }).status).toBe('LEFT')
  })

  it('상태 변경 이력의 대상 글은 화면 말이다 — 영문 상태 코드가 없다(03-decisions 13-159 ④)', async () => {
    const p = await createPerson(admin, { email: 'r66@example.com', name: '윤채아', orgId: null, jobRoleId: null })
    await changePersonStatus(su, { id: p.id, version: 0, status: 'ON_LEAVE' })
    await changePersonStatus(su, { id: p.id, version: 1, status: 'LEFT', retainUntil: RETAIN })
    const labels = (await prisma.changeLog.findMany({ where: { entityId: p.id, type: { in: ['PERSON_STATUS', 'PERSON_LEFT'] } }, orderBy: { at: 'asc' } })).map((l) => l.label)
    expect(labels).toEqual(['윤채아 → 휴직', '윤채아 → 퇴사'])
    expect(labels.join(' ')).not.toMatch(/ON_LEAVE|LEFT/)
  })

  it('막힌 변경은 이력도 남지 않는다', async () => {
    const p = await createPerson(admin, { email: 'a@b.com', name: '가', orgId: null, jobRoleId: null })
    await expect(updatePerson(admin, { id: p.id, version: 99, name: '다' })).rejects.toThrow(Conflict)
    expect(await prisma.changeLog.count({ where: { type: 'PERSON_UPDATE' } })).toBe(0)
  })
})

describe('직책 · 같은 이름 가르기(03-decisions 13-99 · 리뷰 R-54)', () => {
  it('직책은 앞뒤 공백을 빼고 비면 null, 40자를 넘으면 막는다 — 등록 · 수정 · 목록 · 변경 이력', async () => {
    const p = await createPerson(admin, { email: 't@example.com', name: '김지원', orgId: null, jobRoleId: null, title: '  선임 ' })
    expect(p.title).toBe('선임')
    await expect(createPerson(admin, { email: 'u@example.com', name: '박', orgId: null, jobRoleId: null, title: '가'.repeat(41) }))
      .rejects.toBeInstanceOf(Invalid)
    await updatePerson(admin, { id: p.id, version: 0, title: '   ' })
    expect((await prisma.person.findUniqueOrThrow({ where: { id: p.id } })).title).toBeNull()
    await updatePerson(admin, { id: p.id, version: 1, title: '팀장' })
    expect((await listPeople(user)).find((x) => x.id === p.id)!.title).toBe('팀장')
    const log = await prisma.changeLog.findFirstOrThrow({ where: { entityId: p.id, type: 'PERSON_UPDATE' }, orderBy: { at: 'desc' } })
    expect([(log.before as { title: string | null }).title, (log.after as { title: string }).title]).toEqual([null, '팀장'])
  })

  it('같은 이름이 둘 이상인 사람에게만 "조직 · 직책" — 앞뒤 공백을 뺀 이름, 재직 상태와 상관없이(퇴사자도 센다)', async () => {
    const dev = await createOrg(admin, { name: '개발팀', parentId: null })
    const ops = await createOrg(admin, { name: '운영팀', parentId: null })
    const a = await createPerson(admin, { email: 'a@example.com', name: '김지원', orgId: dev.id, jobRoleId: null, title: '선임' })
    const b = await createPerson(admin, { email: 'b@example.com', name: '김지원', orgId: ops.id, jobRoleId: null, title: null })
    const c = await createPerson(admin, { email: 'c@example.com', name: '박서연', orgId: dev.id, jobRoleId: null, title: '팀장' })
    const d = await createPerson(admin, { email: 'd@example.com', name: '이하준', orgId: null, jobRoleId: null, title: null })
    const e = await createPerson(admin, { email: 'e@example.com', name: '이하준', orgId: null, jobRoleId: null, title: null })
    // b 를 퇴사 — 그래도 같은 이름으로 센다
    await changePersonStatus(su, { id: b.id, version: 0, status: 'LEFT', retainUntil: '2099-01-01' })
    // 이름 앞뒤에 공백이 남은 예전 줄도 같은 이름이다
    await prisma.person.update({ where: { id: a.id }, data: { name: ' 김지원 ' } })

    const text = async (ids: string[]) => Object.fromEntries([...(await sameNameSubs(user, ids))].map(([id, p]) => [id, personSubText(p)]))
    const subs = await sameNameSubs(user, [a.id, b.id, c.id, d.id, e.id])
    expect(await text([a.id, b.id, c.id, d.id, e.id])).toEqual({ [a.id]: '개발팀 · 선임', [b.id]: '운영팀' })
    // 조직은 조직 화면 링크 — 조직 id 도 함께 온다
    expect(subs.get(a.id)).toEqual({ orgId: dev.id, orgName: '개발팀', title: '선임' })
    // 이 자리에 한 명만 보여도 원장 전체에서 센다 — 다른 쪽의 같은 이름 때문에 붙는다
    expect(await text([a.id])).toEqual({ [a.id]: '개발팀 · 선임' })
    // 조직 · 직책이 둘 다 없으면 같은 이름이어도 붙일 글이 없다(d · e)
    expect(subs.has(d.id)).toBe(false)
  })

  it('파기한 사람(이름을 가린 사람)은 세지 않는다 — 가려진 사람의 존재가 보조 글로 드러나지 않게', async () => {
    const dev = await createOrg(admin, { name: '개발팀', parentId: null })
    const a = await createPerson(admin, { email: 'a@example.com', name: '김지원', orgId: dev.id, jobRoleId: null, title: '선임' })
    const gone = await createPerson(admin, { email: 'g@example.com', name: '김지원', orgId: null, jobRoleId: null, title: null })
    // 파기 기록 한 줄(03-flows 18) — 이름을 가린 사람으로 본다
    await prisma.personDisposal.create({
      data: { personId: gone.id, retainedUntil: new Date('2026-01-01'), disposedAt: new Date(), disposedBy: 'u-super', method: '테스트' },
    })
    expect((await sameNameSubs(user, [a.id])).size).toBe(0)
  })
})
