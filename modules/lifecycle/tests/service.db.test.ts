// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Forbidden, Invalid } from '@/core/domain/errors'
import { createJobRole, createPerson, listJobRoles } from '@/modules/directory/service'
import { createAttrDef, createClass } from '@/modules/classification/service'
import { kstYear } from '@/core/domain/day'
import {
  changePersonStatus, createJobRole as makeRole, deleteJobRole,
  listJobRoles as allRoles, updatePerson,
} from '@/modules/directory/service'
import { getAsset, getDashboard, listAssets, registerAsset, runAction, updateAsset } from '../service'

const su: Ctx = { userId: 'u-super', role: 'SUPERADMIN', personId: null }
const admin: Ctx = { userId: 'u-admin', role: 'ADMIN', personId: null }
const user: Ctx = { userId: 'u-user', role: 'USER', personId: null }

async function clean() {
  await prisma.assetEvent.deleteMany()
  await prisma.asset.deleteMany()
  await prisma.changeLog.deleteMany()
  await prisma.person.deleteMany()
  await prisma.jobRole.deleteMany()
  await prisma.attrDef.deleteMany()
  await prisma.classification.deleteMany()
  await prisma.appSetting.deleteMany()
}

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

/** 분류 · 직무 · 사람을 갖춘 기본 상태. */
async function fixture() {
  const cls = await createClass(admin, { parentId: null, name: '노트북', code: 'NB' })
  await createJobRole(admin, { name: '개발', cia: { c: 3, i: 2, a: 3 } })
  const role = (await listJobRoles(admin))[0]
  const person = await createPerson(admin, {
    email: 'a@b.com', name: '홍길동', orgId: null, jobRoleId: role.id,
  })
  return { cls, role, person }
}

const blank = {
  serial: null, attrs: {}, model: null, osProduct: null,
  osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
}

describe('등록', () => {
  it('USER 는 등록할 수 없다', async () => {
    await expect(registerAsset(user, { name: '노트북', classId: null, ...blank }))
      .rejects.toThrow(Forbidden)
  })

  it('자산번호가 양식대로 붙는다', async () => {
    const { cls } = await fixture()
    const { id } = await registerAsset(admin, { name: '맥북', classId: cls.id, ...blank })
    const a = await getAsset(admin, id)
    // 연도는 한국 달력 기준이다 — UTC 로 세면 1월 1일 오전에 작년이 붙는다.
    expect(a.assetNo).toBe(`NB-${kstYear()}-0001`)
    expect(a.opStatus).toBe('IN_STOCK')
    expect(a.cia).toEqual({ c: 1, i: 1, a: 1 })
  })

  it('일련번호가 이어진다', async () => {
    const { cls } = await fixture()
    await registerAsset(admin, { name: '1', classId: cls.id, ...blank })
    const { id } = await registerAsset(admin, { name: '2', classId: cls.id, ...blank })
    expect((await getAsset(admin, id)).assetNo).toMatch(/-0002$/)
  })

  it('하위 분류가 있는 분류에는 붙일 수 없다', async () => {
    const parent = await createClass(admin, { parentId: null, name: '노트북', code: 'NBP' })
    await createClass(admin, { parentId: parent.id, name: '맥북', code: 'MB' })
    // 말단이 아닌 분류를 받으면 자산번호의 분류 코드가 어느 분류인지 모호해진다.
    await expect(registerAsset(admin, { name: '맥북', classId: parent.id, ...blank }))
      .rejects.toThrow(Invalid)
  })

  it('등록하면 REGISTER 이력이 남는다', async () => {
    const { cls } = await fixture()
    const { id } = await registerAsset(admin, { name: '맥북', classId: cls.id, ...blank })
    const events = await prisma.assetEvent.findMany({ where: { assetId: id } })
    expect(events.map((e) => e.type)).toEqual(['REGISTER'])
  })

  it('같은 시리얼은 두 번 등록되지 않는다', async () => {
    const { cls } = await fixture()
    await registerAsset(admin, { name: '1', classId: cls.id, ...blank, serial: 'SN-1' })
    await expect(registerAsset(admin, { name: '2', classId: cls.id, ...blank, serial: 'SN-1' }))
      .rejects.toThrow(Conflict)
  })

  it('시리얼이 없는 자산은 여러 건 등록된다', async () => {
    const { cls } = await fixture()
    await registerAsset(admin, { name: '1', classId: cls.id, ...blank })
    await registerAsset(admin, { name: '2', classId: cls.id, ...blank })
    expect(await listAssets(admin)).toHaveLength(2)
  })

  it('분류의 필수 속성이 비면 거부된다', async () => {
    const { cls } = await fixture()
    await createAttrDef(admin, {
      classId: cls.id, key: 'ram', label: '램', type: 'number', required: true, options: null,
    })
    await expect(registerAsset(admin, { name: '맥북', classId: cls.id, ...blank }))
      .rejects.toThrow(Invalid)
    const ok = await registerAsset(admin, {
      name: '맥북', classId: cls.id, ...blank, attrs: { ram: 16 },
    })
    expect((await getAsset(admin, ok.id)).attrs).toEqual({ ram: 16 })
  })
})

describe('배정 · 회수 · 초기화', () => {
  async function registered() {
    const f = await fixture()
    const { id } = await registerAsset(admin, { name: '맥북', classId: f.cls.id, ...blank })
    return { ...f, id }
  }

  it('배정하면 직무 등급을 물려받는다', async () => {
    const { id, person, role } = await registered()
    await runAction(admin, { id, action: 'ASSIGN', holderId: person.id })
    const a = await getAsset(admin, id)
    expect(a.opStatus).toBe('IN_USE')
    expect(a.holderName).toBe('홍길동')
    expect(a.cia).toEqual({ c: 3, i: 2, a: 3 })
    expect(a.ciaSource).toBe('INHERITED')
    const row = await prisma.asset.findUnique({ where: { id } })
    expect(row!.inheritedFrom).toBe(role.id)
  })

  it('회수 접수 시점에는 등급이 유지된다', async () => {
    const { id, person } = await registered()
    await runAction(admin, { id, action: 'ASSIGN', holderId: person.id })
    await runAction(admin, { id, action: 'RETURN' })
    const a = await getAsset(admin, id)
    expect(a.opStatus).toBe('WIPE_PENDING')
    expect(a.cia).toEqual({ c: 3, i: 2, a: 3 })
    expect(a.holderName).toBe('홍길동')
  })

  it('초기화를 완료한 시점에 등급이 떨어지고 보유자가 비워진다', async () => {
    const { id, person } = await registered()
    await runAction(admin, { id, action: 'ASSIGN', holderId: person.id })
    await runAction(admin, { id, action: 'RETURN' })
    await runAction(admin, { id, action: 'WIPE_DONE' })
    const a = await getAsset(admin, id)
    expect(a.opStatus).toBe('IN_STOCK')
    expect(a.cia).toEqual({ c: 1, i: 1, a: 1 })
    expect(a.holderId).toBeNull()
    const row = await prisma.asset.findUnique({ where: { id } })
    expect(row!.inheritedFrom).toBeNull()
  })

  it('사용 중에서 초기화 완료로 건너뛸 수 없다', async () => {
    const { id, person } = await registered()
    await runAction(admin, { id, action: 'ASSIGN', holderId: person.id })
    await expect(runAction(admin, { id, action: 'WIPE_DONE' })).rejects.toThrow(Conflict)
  })

  it('사용 중 자산은 폐기할 수 없다', async () => {
    const { id, person } = await registered()
    await runAction(admin, { id, action: 'ASSIGN', holderId: person.id })
    await expect(runAction(su, { id, action: 'DISPOSE' })).rejects.toThrow(Conflict)
  })

  it('폐기는 최고관리자만 한다', async () => {
    const { id } = await registered()
    await expect(runAction(admin, { id, action: 'DISPOSE' })).rejects.toThrow(Forbidden)
    await runAction(su, { id, action: 'DISPOSE' })
    expect((await getAsset(admin, id)).opStatus).toBe('DISPOSED')
  })

  it('수리 중에도 보유자와 등급이 그대로다', async () => {
    const { id, person } = await registered()
    await runAction(admin, { id, action: 'ASSIGN', holderId: person.id })
    await runAction(admin, { id, action: 'REPAIR_IN' })
    const a = await getAsset(admin, id)
    expect(a.opStatus).toBe('REPAIR')
    expect(a.holderName).toBe('홍길동')
    expect(a.cia).toEqual({ c: 3, i: 2, a: 3 })
  })

  it('수리 완료는 사용 중이나 초기화 대기로만 간다', async () => {
    const { id, person } = await registered()
    await runAction(admin, { id, action: 'ASSIGN', holderId: person.id })
    await runAction(admin, { id, action: 'REPAIR_IN' })
    await runAction(admin, { id, action: 'REPAIR_OUT', repairTo: 'WIPE_PENDING' })
    expect((await getAsset(admin, id)).opStatus).toBe('WIPE_PENDING')
  })

  it('직무가 없는 사람에게 배정하면 재고 등급이 유지된다', async () => {
    const { id, cls } = await registered()
    const noRole = await createPerson(admin, {
      email: 'c@d.com', name: '김무직', orgId: null, jobRoleId: null,
    })
    expect(cls).toBeTruthy()
    await runAction(admin, { id, action: 'ASSIGN', holderId: noRole.id })
    expect((await getAsset(admin, id)).cia).toEqual({ c: 1, i: 1, a: 1 })
  })

  it('모든 전이가 asset_event 에 남는다', async () => {
    const { id, person } = await registered()
    await runAction(admin, { id, action: 'ASSIGN', holderId: person.id })
    await runAction(admin, { id, action: 'RETURN' })
    await runAction(admin, { id, action: 'WIPE_DONE' })
    const events = await prisma.assetEvent.findMany({
      where: { assetId: id }, orderBy: { occurredAt: 'asc' },
    })
    expect(events.map((e) => e.type)).toEqual(['REGISTER', 'ASSIGN', 'RETURN', 'WIPE_DONE'])
  })

  it('막힌 전이는 이력도 남기지 않는다', async () => {
    const { id, person } = await registered()
    await runAction(admin, { id, action: 'ASSIGN', holderId: person.id })
    const before = await prisma.assetEvent.count()
    await expect(runAction(admin, { id, action: 'WIPE_DONE' })).rejects.toThrow(Conflict)
    expect(await prisma.assetEvent.count()).toBe(before)
  })
})

describe('수정', () => {
  it('속성이 바뀌면 ATTR_CHANGE, 그 밖은 FIELD_CHANGE 로 남는다', async () => {
    const f = await fixture()
    await createAttrDef(admin, {
      classId: f.cls.id, key: 'ram', label: '램', type: 'number', required: false, options: null,
    })
    const { id } = await registerAsset(admin, { name: '맥북', classId: f.cls.id, ...blank })
    const a = await getAsset(admin, id)

    await updateAsset(admin, {
      id, version: a.version, name: '맥북 프로', classId: f.cls.id, ...blank,
    })
    const b = await getAsset(admin, id)
    await updateAsset(admin, {
      id, version: b.version, name: '맥북 프로', classId: f.cls.id, ...blank, attrs: { ram: 32 },
    })

    const types = (await prisma.assetEvent.findMany({ orderBy: { occurredAt: 'asc' } }))
      .map((e) => e.type)
    expect(types).toEqual(['REGISTER', 'FIELD_CHANGE', 'ATTR_CHANGE'])
  })

  it('폐기된 자산은 고칠 수 없다', async () => {
    const f = await fixture()
    const { id } = await registerAsset(admin, { name: '맥북', classId: f.cls.id, ...blank })
    await runAction(su, { id, action: 'DISPOSE' })
    const a = await getAsset(admin, id)
    await expect(updateAsset(admin, { id, version: a.version, name: 'x', classId: null, ...blank }))
      .rejects.toThrow(Conflict)
  })

  it('낙관적 잠금이 걸린다', async () => {
    const f = await fixture()
    const { id } = await registerAsset(admin, { name: '맥북', classId: f.cls.id, ...blank })
    await updateAsset(admin, { id, version: 0, name: '먼저', classId: f.cls.id, ...blank })
    await expect(updateAsset(admin, { id, version: 0, name: '나중', classId: f.cls.id, ...blank }))
      .rejects.toThrow(Conflict)
  })
})

describe('목록과 대시보드', () => {
  it('상태로 걸러진다', async () => {
    const f = await fixture()
    const one = await registerAsset(admin, { name: '1', classId: f.cls.id, ...blank })
    await registerAsset(admin, { name: '2', classId: f.cls.id, ...blank })
    await runAction(admin, { id: one.id, action: 'ASSIGN', holderId: f.person.id })

    expect(await listAssets(admin, { opStatus: 'IN_USE' })).toHaveLength(1)
    expect(await listAssets(admin, { opStatus: 'IN_STOCK' })).toHaveLength(1)
  })

  it('분류 경로와 보유자 이름이 목록에 들어온다', async () => {
    const f = await fixture()
    const { id } = await registerAsset(admin, { name: '맥북', classId: f.cls.id, ...blank })
    await runAction(admin, { id, action: 'ASSIGN', holderId: f.person.id })
    const row = (await listAssets(admin))[0]
    expect(row.classPath).toBe('노트북')
    expect(row.holderName).toBe('홍길동')
  })

  it('대시보드가 상태별로 센다', async () => {
    const f = await fixture()
    const one = await registerAsset(admin, { name: '1', classId: f.cls.id, ...blank })
    await registerAsset(admin, { name: '2', classId: f.cls.id, ...blank })
    await runAction(admin, { id: one.id, action: 'ASSIGN', holderId: f.person.id })
    await runAction(admin, { id: one.id, action: 'RETURN' })

    const d = await getDashboard(admin)
    expect(d.total).toBe(2)
    expect(d.wipePending).toBe(1)
    expect(d.byStatus.find((s) => s.status === 'IN_STOCK')!.count).toBe(1)
  })

  it('USER 도 목록을 본다 — 조회는 전사 공개', async () => {
    const f = await fixture()
    await registerAsset(admin, { name: '1', classId: f.cls.id, ...blank })
    expect(await listAssets(user)).toHaveLength(1)
  })
})

describe('배정 대상', () => {
  it('퇴사자에게는 배정하지 않는다', async () => {
    const { cls, person } = await fixture()
    const { id } = await registerAsset(admin, { name: '맥북', classId: cls.id, ...blank })

    const before = await prisma.person.findUniqueOrThrow({ where: { id: person.id } })
    await changePersonStatus(su, { id: person.id, version: before.version, status: 'LEFT' })

    // 화면 목록은 퇴사자를 걸러내지만 api 를 직접 부르면 통과한다. service 가 막아야 한다.
    await expect(runAction(admin, { id, action: 'ASSIGN', holderId: person.id }))
      .rejects.toThrow(Conflict)
  })
})

describe('수리 전이', () => {
  it('재고 자산을 수리 입고해도 꺼낼 길이 있다', async () => {
    const { cls } = await fixture()
    const { id } = await registerAsset(admin, { name: '맥북', classId: cls.id, ...blank })
    await runAction(admin, { id, action: 'REPAIR_IN' })

    const a = await getAsset(admin, id)
    expect(a.opStatus).toBe('REPAIR')
    // 보유자가 없어도 버튼이 남아야 한다. 빈 배열이면 화면에서 자산이 갇힌다.
    expect(a.allowed).toContain('REPAIR_OUT')

    await runAction(admin, { id, action: 'REPAIR_OUT', repairTo: 'WIPE_PENDING' })
    expect((await getAsset(admin, id)).opStatus).toBe('WIPE_PENDING')
  })

  it('보유자 없는 수리 건을 사용 중으로 돌리지 않는다', async () => {
    const { cls } = await fixture()
    const { id } = await registerAsset(admin, { name: '맥북', classId: cls.id, ...blank })
    await runAction(admin, { id, action: 'REPAIR_IN' })
    await expect(runAction(admin, { id, action: 'REPAIR_OUT', repairTo: 'IN_USE' }))
      .rejects.toThrow(Conflict)
  })
})

describe('목록 필터', () => {
  it('점검 표시와 보유자로 좁힌다', async () => {
    const { cls, person } = await fixture()
    const { id } = await registerAsset(admin, { name: '맥북', classId: cls.id, ...blank })
    await registerAsset(admin, { name: '델', classId: cls.id, ...blank })
    await runAction(admin, { id, action: 'ASSIGN', holderId: person.id })

    expect((await listAssets(admin, { holderId: person.id })).map((r) => r.name)).toEqual(['맥북'])
    expect(await listAssets(admin, { auditFlag: true })).toEqual([])

    await prisma.asset.update({ where: { id }, data: { auditFlag: true } })
    expect((await listAssets(admin, { auditFlag: true })).map((r) => r.name)).toEqual(['맥북'])
  })
})

describe('직무 삭제와 물려받은 등급', () => {
  it('등급을 물려받은 자산이 남아 있으면 직무를 지울 수 없다', async () => {
    const { cls, role, person } = await fixture()
    const { id } = await registerAsset(admin, { name: '맥북', classId: cls.id, ...blank })
    await runAction(admin, { id, action: 'ASSIGN', holderId: person.id })

    // "임직원이 있어 못 지운다" 검사를 비껴가되 자산은 그대로 직무를 가리키게 둔다.
    // service 로 직무를 비우면 자산 등급까지 함께 정리되므로 여기서는 DB 를 직접 고친다.
    await prisma.person.update({ where: { id: person.id }, data: { jobRoleId: null } })

    // 지우면 asset.inheritedFrom 이 없는 직무를 가리켜 그 자산의 등급을 더는 갱신할 수 없다.
    await expect(deleteJobRole(admin, role.id)).rejects.toThrow(Conflict)

    // 자산을 재고로 되돌리면 inheritedFrom 이 비워지고 그때는 지울 수 있다.
    await runAction(admin, { id, action: 'RETURN' })
    await runAction(admin, { id, action: 'WIPE_DONE' })
    await expect(deleteJobRole(admin, role.id)).resolves.toBeUndefined()
  })
})

describe('임직원의 직무가 바뀔 때', () => {
  /** 개발(3/2/3) 자산을 하나 들고 있는 사람을 만든다. */
  async function assigned() {
    const { cls, role, person } = await fixture()
    const { id } = await registerAsset(admin, { name: '맥북', classId: cls.id, ...blank })
    await runAction(admin, { id, action: 'ASSIGN', holderId: person.id })
    expect((await getAsset(admin, id)).cia).toEqual({ c: 3, i: 2, a: 3 })
    return { id, role, person }
  }

  async function versionOf(personId: string) {
    return (await prisma.person.findUniqueOrThrow({ where: { id: personId } })).version
  }

  it('보유 자산 등급이 새 직무를 따라간다', async () => {
    const { id, person } = await assigned()
    await makeRole(admin, { name: '영업', cia: { c: 1, i: 1, a: 2 } })
    const sales = (await allRoles(admin)).find((r) => r.name === '영업')!

    const out = await updatePerson(admin, {
      id: person.id, version: await versionOf(person.id), jobRoleId: sales.id,
    })
    expect(out.regraded).toBe(1)

    const a = await getAsset(admin, id)
    expect(a.cia).toEqual({ c: 1, i: 1, a: 2 })
    expect(a.ciaSource).toBe('INHERITED')
    // 등급을 물려준 직무도 새 직무로 바뀌어야 한다. 그대로 두면 옛 직무를 지울 수 없다.
    expect((await prisma.asset.findUniqueOrThrow({ where: { id } })).inheritedFrom).toBe(sales.id)

    const types = (await prisma.assetEvent.findMany({ where: { assetId: id } })).map((e) => e.type)
    expect(types).toContain('GRADE_CHANGE')
  })

  it('직무를 비우면 등급은 그대로 두고 출처만 직접 지정으로 바꾼다', async () => {
    const { id, person } = await assigned()

    const out = await updatePerson(admin, {
      id: person.id, version: await versionOf(person.id), jobRoleId: null,
    })
    expect(out.regraded).toBe(1)

    const a = await getAsset(admin, id)
    // 직무를 비웠다고 기기에 든 데이터가 사라지지는 않는다. 1/1/1 로 떨어뜨리지 않는다.
    expect(a.cia).toEqual({ c: 3, i: 2, a: 3 })
    expect(a.ciaSource).toBe('MANUAL')
    expect((await prisma.asset.findUniqueOrThrow({ where: { id } })).inheritedFrom).toBeNull()
  })

  it('손수 지정한 등급은 직무를 옮겨도 건드리지 않는다', async () => {
    const { id, person } = await assigned()
    await prisma.asset.update({ where: { id }, data: { ciaSource: 'MANUAL' } })

    await makeRole(admin, { name: '영업', cia: { c: 1, i: 1, a: 2 } })
    const sales = (await allRoles(admin)).find((r) => r.name === '영업')!
    const out = await updatePerson(admin, {
      id: person.id, version: await versionOf(person.id), jobRoleId: sales.id,
    })
    expect(out.regraded).toBe(0)
    expect((await getAsset(admin, id)).cia).toEqual({ c: 3, i: 2, a: 3 })
  })

  it('이름만 고치면 자산을 건드리지 않는다', async () => {
    const { id, person } = await assigned()
    const out = await updatePerson(admin, {
      id: person.id, version: await versionOf(person.id), name: '홍길순',
    })
    expect(out.regraded).toBe(0)
    expect((await getAsset(admin, id)).cia).toEqual({ c: 3, i: 2, a: 3 })
  })

  it('배정은 손수 지정한 등급도 덮는다', async () => {
    const { cls, person } = await fixture()
    const { id } = await registerAsset(admin, { name: '맥북', classId: cls.id, ...blank })
    // 임원용으로 3/3/3 을 지정해 둔 자산.
    await prisma.asset.update({
      where: { id }, data: { ciaC: 3, ciaI: 3, ciaA: 3, ciaSource: 'MANUAL' },
    })

    await runAction(admin, { id, action: 'ASSIGN', holderId: person.id })
    // 등급은 그 기기를 지금 쓰는 사람 기준이다 — 03-flows 6.
    const a = await getAsset(admin, id)
    expect(a.cia).toEqual({ c: 3, i: 2, a: 3 })
    expect(a.ciaSource).toBe('INHERITED')
  })
})
