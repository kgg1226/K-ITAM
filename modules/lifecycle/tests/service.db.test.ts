// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Forbidden, Invalid } from '@/core/domain/errors'
import { createJobRole, createPerson, listJobRoles } from '@/modules/directory/service'
import { createAttrDef, createClass } from '@/modules/classification/service'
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
    expect(a.assetNo).toBe(`NB-${new Date().getUTCFullYear()}-0001`)
    expect(a.opStatus).toBe('IN_STOCK')
    expect(a.cia).toEqual({ c: 1, i: 1, a: 1 })
  })

  it('일련번호가 이어진다', async () => {
    const { cls } = await fixture()
    await registerAsset(admin, { name: '1', classId: cls.id, ...blank })
    const { id } = await registerAsset(admin, { name: '2', classId: cls.id, ...blank })
    expect((await getAsset(admin, id)).assetNo).toMatch(/-0002$/)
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
