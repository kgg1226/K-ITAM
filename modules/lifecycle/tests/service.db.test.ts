// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, DuplicateAsset, Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import { createJobRole, createPerson, listJobRoles } from '@/modules/directory/service'
import { createAttrDef, createClass } from '@/modules/classification/service'
import { kstYear } from '@/core/domain/day'
import {
  changePersonStatus, createJobRole as makeRole, deleteJobRole,
  getPendingHolderRegrade, listJobRoles as allRoles, regradeHolderRemaining, updatePerson,
} from '@/modules/directory/service'
import { countAssetsByStatus, getAsset, getDashboard, listAssets, registerAsset, runAction, updateAsset } from '../service'
import { ciaSourceText } from '../rules'
import { OLD_ADMIN, asCtx, asSuper, asUser } from '@/tests/ctx'

/** 폐기 확인(R-35) — 자산번호 · 시리얼을 다시 적고 사유를 붙여 폐기한다 */
async function disposeAsset(ctx: Parameters<typeof runAction>[0], id: string, reason = '테스트 폐기') {
  const a = await prisma.asset.findUniqueOrThrow({ where: { id }, select: { assetNo: true, serial: true } })
  return runAction(ctx, { id, action: 'DISPOSE', confirmAssetNo: a.assetNo, confirmSerial: a.serial, reason })
}


const su: Ctx = asSuper('u-super')
const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const user: Ctx = asUser('u-user')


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
    const { id } = await registerAsset(admin, { name: '노바북', classId: cls.id, ...blank })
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
    await createClass(admin, { parentId: parent.id, name: '노바북', code: 'MB' })
    // 말단이 아닌 분류를 받으면 자산번호의 분류 코드가 어느 분류인지 모호해진다.
    await expect(registerAsset(admin, { name: '노바북', classId: parent.id, ...blank }))
      .rejects.toThrow(Invalid)
    // 조사는 분류 이름이 아니라 고정된 말 "분류" 에(13-171 ④ · 리뷰 R-82 나)
    await expect(registerAsset(admin, { name: '노바북', classId: parent.id, ...blank }))
      .rejects.toThrow('분류(노트북)는 하위 분류가 있어 자산에 붙일 수 없습니다. 최하위 분류를 선택하십시오.')
  })

  it('등록하면 REGISTER 이력이 남는다', async () => {
    const { cls } = await fixture()
    const { id } = await registerAsset(admin, { name: '노바북', classId: cls.id, ...blank })
    const events = await prisma.assetEvent.findMany({ where: { assetId: id } })
    expect(events.map((e) => e.type)).toEqual(['REGISTER'])
  })

  it('같은 시리얼은 두 번 등록되지 않는다', async () => {
    const { cls } = await fixture()
    await registerAsset(admin, { name: '1', classId: cls.id, ...blank, serial: 'SN-1' })
    await expect(registerAsset(admin, { name: '2', classId: cls.id, ...blank, serial: 'SN-1' }))
      .rejects.toThrow(Conflict)
  })

  it('겹친 시리얼 · 자산번호는 그 자산의 id · 자산번호를 싣는다 — 화면이 "기존 자산으로 이동" 을 만든다(R-65 다)', async () => {
    const { cls } = await fixture()
    const first = await registerAsset(admin, { name: '1', classId: cls.id, ...blank, serial: 'SN-1' })
    const firstNo = (await getAsset(admin, first.id)).assetNo
    const err = await registerAsset(admin, { name: '2', classId: cls.id, ...blank, serial: 'SN-1' }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(DuplicateAsset)
    expect((err as DuplicateAsset).duplicate).toEqual({ field: 'serial', id: first.id, assetNo: firstNo })

    // 수정 — 시리얼 · 자산번호 둘 다
    const second = await registerAsset(admin, { name: '2', classId: cls.id, ...blank, serial: 'SN-2' })
    const v = (await getAsset(admin, second.id)).version
    const bySerial = await updateAsset(admin, { id: second.id, version: v, name: '2', classId: cls.id, ...blank, serial: 'SN-1' })
      .catch((e: unknown) => e)
    expect((bySerial as DuplicateAsset).duplicate).toEqual({ field: 'serial', id: first.id, assetNo: firstNo })
    const byNo = await updateAsset(admin, { id: second.id, version: v, name: '2', classId: cls.id, ...blank, serial: 'SN-2', assetNo: firstNo })
      .catch((e: unknown) => e)
    expect((byNo as DuplicateAsset).duplicate).toEqual({ field: 'assetNo', id: first.id, assetNo: firstNo })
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
    await expect(registerAsset(admin, { name: '노바북', classId: cls.id, ...blank }))
      .rejects.toThrow(Invalid)
    const ok = await registerAsset(admin, {
      name: '노바북', classId: cls.id, ...blank, attrs: { ram: 16 },
    })
    expect((await getAsset(admin, ok.id)).attrs).toEqual({ ram: 16 })
  })
})

describe('배정 · 회수 · 초기화', () => {
  async function registered() {
    const f = await fixture()
    const { id } = await registerAsset(admin, { name: '노바북', classId: f.cls.id, ...blank })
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
    expect(a.opStatus).toBe('WIPE_REQUIRED')
    expect(a.cia).toEqual({ c: 3, i: 2, a: 3 })
    expect(a.holderName).toBe('홍길동')
  })

  it('초기화를 완료한 시점에 등급이 떨어지고 사용자가 비워진다', async () => {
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

  it('폐기는 시스템 운영자만 한다', async () => {
    const { id } = await registered()
    await expect(runAction(admin, { id, action: 'DISPOSE' })).rejects.toThrow(Forbidden)
    await disposeAsset(su, id)
    expect((await getAsset(admin, id)).opStatus).toBe('DISPOSED')
  })

  it('수리 중에도 사용자와 등급이 그대로다', async () => {
    const { id, person } = await registered()
    await runAction(admin, { id, action: 'ASSIGN', holderId: person.id })
    await runAction(admin, { id, action: 'REPAIR_IN' })
    const a = await getAsset(admin, id)
    expect(a.opStatus).toBe('REPAIR')
    expect(a.holderName).toBe('홍길동')
    expect(a.cia).toEqual({ c: 3, i: 2, a: 3 })
  })

  it('수리 완료는 사용 중이나 초기화 필요로만 간다', async () => {
    const { id, person } = await registered()
    await runAction(admin, { id, action: 'ASSIGN', holderId: person.id })
    await runAction(admin, { id, action: 'REPAIR_IN' })
    await runAction(admin, { id, action: 'REPAIR_OUT', repairTo: 'WIPE_REQUIRED' })
    expect((await getAsset(admin, id)).opStatus).toBe('WIPE_REQUIRED')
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

describe('등급 출처 문구 (리뷰 R-33)', () => {
  it('새 자산 · 배정 뒤 · 회수 뒤 · 초기화 뒤 — 물려준 직무가 없으면 재고 기본 등급', async () => {
    const { cls, person } = await fixture()
    const { id } = await registerAsset(admin, { name: '노바북', classId: cls.id, ...blank })
    const text = async (ctx: Ctx = admin) => ciaSourceText(await getAsset(ctx, id))

    // 새 자산 — 등록 기본값은 INHERITED 지만 물려준 직무가 없다
    const fresh = await getAsset(admin, id)
    expect(fresh.ciaSource).toBe('INHERITED')
    expect(fresh.ciaFrom).toBeNull()
    expect(await text()).toBe('재고 — 기본 등급')

    await runAction(admin, { id, action: 'ASSIGN', holderId: person.id })
    expect((await getAsset(admin, id)).ciaFrom).toEqual({ jobName: '개발' })
    expect(await text()).toBe('직무 개발에서 물려받음')
    // 사용자의 직무가 숨김인 사람에게는 직무 이름을 빼고 출처만 — 본인은 늘 보인다(07-permissions "정보 공개 범위")
    expect((await getAsset(user, id)).ciaFrom).toEqual({ jobName: null })
    expect(await text(user)).toBe('직무에서 물려받음')
    expect(await text(asUser('u-holder', person.id))).toBe('직무 개발에서 물려받음')

    // 회수 접수 — 초기화 전까지 등급도 출처도 그대로
    await runAction(admin, { id, action: 'RETURN' })
    expect(await text()).toBe('직무 개발에서 물려받음')
    // 초기화 완료 — 재고 기본 등급으로 돌아간다
    await runAction(admin, { id, action: 'WIPE_DONE' })
    expect((await getAsset(admin, id)).ciaFrom).toBeNull()
    expect(await text()).toBe('재고 — 기본 등급')
  })

  it('직접 지정 — 사용자의 직무를 비우면 등급은 그대로 두고 출처가 직접 지정이 된다', async () => {
    const { cls, person } = await fixture()
    const { id } = await registerAsset(admin, { name: '노바북', classId: cls.id, ...blank })
    await runAction(admin, { id, action: 'ASSIGN', holderId: person.id })
    const version = (await prisma.person.findUniqueOrThrow({ where: { id: person.id } })).version
    await updatePerson(admin, { id: person.id, version, jobRoleId: null })
    const a = await getAsset(admin, id)
    expect(a.ciaSource).toBe('MANUAL')
    expect(a.ciaFrom).toBeNull()
    expect(ciaSourceText(a)).toBe('직접 지정')
  })
})

describe('자산 목록 필터 버튼 (03-decisions 13-2)', () => {
  it('"전체" 는 폐기를 포함하고, 분실은 의심 단계부터 세며, 건수는 목록과 같은 조건을 쓴다', async () => {
    const { cls, person } = await fixture()
    const mon = await createClass(admin, { parentId: null, name: '모니터', code: 'MON' })
    const used = await registerAsset(admin, { name: '쓰는 것', classId: cls.id, ...blank })
    await runAction(admin, { id: used.id, action: 'ASSIGN', holderId: person.id })
    const suspect = await registerAsset(admin, { name: '의심', classId: cls.id, ...blank })
    await prisma.asset.update({ where: { id: suspect.id }, data: { incidentStatus: 'SUSPECT_LOST' } })
    const gone = await registerAsset(admin, { name: '폐기', classId: cls.id, ...blank })
    await disposeAsset(su, gone.id)
    await registerAsset(admin, { name: '모니터', classId: mon.id, ...blank })

    const all = await countAssetsByStatus(admin)
    expect(all).toEqual({ total: 4, IN_USE: 1, IN_STOCK: 2, WIPE_REQUIRED: 0, REPAIR: 0, DISPOSED: 1, LOST: 1 })
    // 전체 목록에 폐기가 있다 — 숨기지 않는다
    expect((await listAssets(admin)).map((r) => r.name)).toContain('폐기')
    // 분실 버튼은 사고 상태가 NONE 이 아닌 자산 — 재고이면서 분실 의심인 자산이 든다
    expect((await listAssets(admin, { lost: true })).map((r) => r.id)).toEqual([suspect.id])

    // 다른 조건(분류)은 목록과 건수에 똑같이 걸린다. 버튼 조건은 건수에 걸리지 않는다
    const nb = await countAssetsByStatus(admin, { classId: cls.id, opStatus: 'IN_USE' })
    expect(nb.total).toBe(3)
    expect(nb.IN_STOCK).toBe((await listAssets(admin, { classId: cls.id, opStatus: 'IN_STOCK' })).length)
    expect(nb.DISPOSED).toBe(1)
  })
})

describe('수정', () => {
  it('속성이 바뀌면 ATTR_CHANGE, 그 밖은 FIELD_CHANGE 로 남는다', async () => {
    const f = await fixture()
    await createAttrDef(admin, {
      classId: f.cls.id, key: 'ram', label: '램', type: 'number', required: false, options: null,
    })
    const { id } = await registerAsset(admin, { name: '노바북', classId: f.cls.id, ...blank })
    const a = await getAsset(admin, id)

    await updateAsset(admin, {
      id, version: a.version, name: '노바북 프로', classId: f.cls.id, ...blank,
    })
    const b = await getAsset(admin, id)
    await updateAsset(admin, {
      id, version: b.version, name: '노바북 프로', classId: f.cls.id, ...blank, attrs: { ram: 32 },
    })

    const types = (await prisma.assetEvent.findMany({ orderBy: { occurredAt: 'asc' } }))
      .map((e) => e.type)
    expect(types).toEqual(['REGISTER', 'FIELD_CHANGE', 'ATTR_CHANGE'])
  })

  it('폐기된 자산은 고칠 수 없다', async () => {
    const f = await fixture()
    const { id } = await registerAsset(admin, { name: '노바북', classId: f.cls.id, ...blank })
    await disposeAsset(su, id)
    const a = await getAsset(admin, id)
    await expect(updateAsset(admin, { id, version: a.version, name: 'x', classId: null, ...blank }))
      .rejects.toThrow(Conflict)
  })

  it('낙관적 잠금이 걸린다', async () => {
    const f = await fixture()
    const { id } = await registerAsset(admin, { name: '노바북', classId: f.cls.id, ...blank })
    await updateAsset(admin, { id, version: 0, name: '먼저', classId: f.cls.id, ...blank })
    await expect(updateAsset(admin, { id, version: 0, name: '나중', classId: f.cls.id, ...blank }))
      .rejects.toThrow(Conflict)
  })
})

describe('자산번호를 바꿀 때 (03-flows, 03-decisions 6-1)', () => {
  /** 분류 없이 먼저 등록해 GEN 번호를 받은 자산 — 2026-11-18 에 실제로 겪은 모양. */
  async function genAsset() {
    const f = await fixture()
    const { id } = await registerAsset(admin, { name: '노바북', classId: null, ...blank })
    return { f, id, a: await getAsset(admin, id) }
  }
  const lastEvent = async (assetId: string) =>
    prisma.assetEvent.findFirstOrThrow({ where: { assetId }, orderBy: [{ occurredAt: 'desc' }, { seq: 'desc' }] })
  const noOf = (snap: unknown) => (snap as { assetNo: string }).assetNo

  it('분류를 바꿔도 기본은 번호를 받지 않는다 — 라벨과 어긋나지 않게', async () => {
    const { f, id, a } = await genAsset()
    expect(a.assetNo).toMatch(/^GEN-/)
    await updateAsset(admin, { id, version: a.version, name: '노바북', classId: f.cls.id, ...blank })
    expect((await getAsset(admin, id)).assetNo).toBe(a.assetNo)
    expect((await lastEvent(id)).type).toBe('FIELD_CHANGE')
  })

  it('분류를 바꾸며 새 번호를 받으면 새 분류의 코드로 발급하고, 바뀌기 전·후 번호가 이력에 남는다', async () => {
    const { f, id, a } = await genAsset()
    await updateAsset(admin, { id, version: a.version, name: '노바북', classId: f.cls.id, ...blank, reissueAssetNo: true })
    const b = await getAsset(admin, id)
    expect(b.assetNo).toMatch(new RegExp(`^NB-${kstYear()}-\\d{4}$`))
    expect(b.assetNo).not.toBe(a.assetNo)
    const e = await lastEvent(id)
    expect(e.type).toBe('ASSET_NO_CHANGE')
    expect([noOf(e.before), noOf(e.after)]).toEqual([a.assetNo, b.assetNo])
    expect(e.actorId).toBe(admin.userId)
  })

  it('분류가 그대로면 새 번호를 받을 수 없다', async () => {
    const { f } = await genAsset()
    const { id } = await registerAsset(admin, { name: '모니터', classId: f.cls.id, ...blank })
    const a = await getAsset(admin, id)
    await expect(updateAsset(admin, { id, version: a.version, name: '모니터', classId: f.cls.id, ...blank, reissueAssetNo: true }))
      .rejects.toThrow(Invalid)
    expect((await getAsset(admin, id)).assetNo).toBe(a.assetNo)
  })

  it('자산 담당자는 번호를 직접 고친다 — 앞뒤 빈칸은 뗀다', async () => {
    const { id, a } = await genAsset()
    await updateAsset(admin, { id, version: a.version, name: '노바북', classId: null, ...blank, assetNo: '  OLD-LABEL-0007 ' })
    expect((await getAsset(admin, id)).assetNo).toBe('OLD-LABEL-0007')
    const e = await lastEvent(id)
    expect([e.type, noOf(e.before), noOf(e.after)]).toEqual(['ASSET_NO_CHANGE', a.assetNo, 'OLD-LABEL-0007'])
  })

  it('다른 자산이 쓰는 번호는 막는다 — 폐기된 자산의 번호도', async () => {
    const { f, id, a } = await genAsset()
    const other = await registerAsset(admin, { name: '버린 것', classId: f.cls.id, ...blank })
    const otherNo = (await getAsset(admin, other.id)).assetNo
    await disposeAsset(su, other.id)
    await expect(updateAsset(admin, { id, version: a.version, name: '노바북', classId: null, ...blank, assetNo: otherNo }))
      .rejects.toThrow(Conflict)
    expect((await getAsset(admin, id)).assetNo).toBe(a.assetNo)
    expect((await lastEvent(id)).type).toBe('REGISTER')
  })

  it('번호를 직접 고치면서 새 번호를 함께 받을 수 없다', async () => {
    const { f, id, a } = await genAsset()
    await expect(updateAsset(admin, {
      id, version: a.version, name: '노바북', classId: f.cls.id, ...blank, assetNo: 'X-1', reissueAssetNo: true,
    })).rejects.toThrow(Invalid)
    expect((await getAsset(admin, id)).assetNo).toBe(a.assetNo)
  })

  it('비우거나 60자를 넘기면 막는다. 같은 번호를 보내면 바뀐 것이 아니다', async () => {
    const { id, a } = await genAsset()
    await expect(updateAsset(admin, { id, version: a.version, name: '노바북', classId: null, ...blank, assetNo: '   ' }))
      .rejects.toThrow(Invalid)
    await expect(updateAsset(admin, { id, version: a.version, name: '노바북', classId: null, ...blank, assetNo: 'A'.repeat(61) }))
      .rejects.toThrow(Invalid)
    await updateAsset(admin, { id, version: a.version, name: '노바북 새 이름', classId: null, ...blank, assetNo: a.assetNo })
    expect((await lastEvent(id)).type).toBe('FIELD_CHANGE')
  })

  it('일반 임직원은 번호를 고칠 수 없다', async () => {
    const { id, a } = await genAsset()
    // 맡지 않은 자산을 고치면 없는 것과 같다 — 404(step-U U-5b)
    await expect(updateAsset(user, { id, version: a.version, name: '노바북', classId: null, ...blank, assetNo: 'X-2' }))
      .rejects.toThrow(NotFound)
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

  it('분류 경로와 사용자 이름이 목록에 들어온다', async () => {
    const f = await fixture()
    const { id } = await registerAsset(admin, { name: '노바북', classId: f.cls.id, ...blank })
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
    expect(d.byStatus.find((s) => s.status === 'WIPE_REQUIRED')!.count).toBe(1)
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
    const { id } = await registerAsset(admin, { name: '노바북', classId: cls.id, ...blank })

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
    const { id } = await registerAsset(admin, { name: '노바북', classId: cls.id, ...blank })
    await runAction(admin, { id, action: 'REPAIR_IN' })

    const a = await getAsset(admin, id)
    expect(a.opStatus).toBe('REPAIR')
    // 사용자가 없어도 버튼이 남아야 한다. 빈 배열이면 화면에서 자산이 갇힌다.
    expect(a.allowed).toContain('REPAIR_OUT')

    await runAction(admin, { id, action: 'REPAIR_OUT', repairTo: 'WIPE_REQUIRED' })
    expect((await getAsset(admin, id)).opStatus).toBe('WIPE_REQUIRED')
  })

  it('사용자 없는 수리 건을 사용 중으로 돌리지 않는다', async () => {
    const { cls } = await fixture()
    const { id } = await registerAsset(admin, { name: '노바북', classId: cls.id, ...blank })
    await runAction(admin, { id, action: 'REPAIR_IN' })
    await expect(runAction(admin, { id, action: 'REPAIR_OUT', repairTo: 'IN_USE' }))
      .rejects.toThrow(Conflict)
  })
})

describe('목록 필터', () => {
  it('점검 표시와 사용자로 좁힌다', async () => {
    const { cls, person } = await fixture()
    const { id } = await registerAsset(admin, { name: '노바북', classId: cls.id, ...blank })
    await registerAsset(admin, { name: '델', classId: cls.id, ...blank })
    await runAction(admin, { id, action: 'ASSIGN', holderId: person.id })

    expect((await listAssets(admin, { holderId: person.id })).map((r) => r.name)).toEqual(['노바북'])
    expect(await listAssets(admin, { auditUnchecked: true })).toEqual([])

    await prisma.asset.update({ where: { id }, data: { auditUnchecked: true } })
    expect((await listAssets(admin, { auditUnchecked: true })).map((r) => r.name)).toEqual(['노바북'])
  })
})

describe('직무 삭제와 물려받은 등급', () => {
  it('등급을 물려받은 자산이 남아 있으면 직무를 지울 수 없다', async () => {
    const { cls, role, person } = await fixture()
    const { id } = await registerAsset(admin, { name: '노바북', classId: cls.id, ...blank })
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
    const { id } = await registerAsset(admin, { name: '노바북', classId: cls.id, ...blank })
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

  // 리뷰 R-78 · 03-decisions 13-172 ① — 직무 없는 사람이 든 자산은 직무 비움의 "남은 건" 이 아니다
  it('직무 없는 사람이 든 자산은 남은 건이 아니고, 뒤에 직무를 주면 새 등급을 받는다', async () => {
    const { cls } = await fixture()
    const noRole = await createPerson(admin, {
      email: 'none@example.com', name: '문무직', orgId: null, jobRoleId: null,
    })
    const { id } = await registerAsset(admin, { name: '노바북', classId: cls.id, ...blank })
    await runAction(admin, { id, action: 'ASSIGN', holderId: noRole.id })
    // 배정 규칙은 그대로 — 재고 등급 · INHERITED · 물려준 직무 없음
    const held = await prisma.asset.findUniqueOrThrow({ where: { id } })
    expect([held.ciaSource, held.inheritedFrom]).toEqual(['INHERITED', null])

    expect((await getPendingHolderRegrade(admin, noRole.id)).affected).toBe(0)
    // "남은 건 이어 갱신" 을 불러도 손대지 않는다 — MANUAL 로 돌리지 않는다
    expect(await regradeHolderRemaining(admin, noRole.id)).toEqual({ regraded: 0, skipped: 0 })
    expect((await prisma.asset.findUniqueOrThrow({ where: { id } })).ciaSource).toBe('INHERITED')
    expect(await prisma.assetEvent.count({ where: { assetId: id, type: 'GRADE_CHANGE' } })).toBe(0)

    // 직무를 주면 그 자산도 새 직무의 등급을 받는다(직무를 줄 때의 갱신은 그대로)
    const role = (await allRoles(admin)).find((r) => r.name === '개발')!
    const out = await updatePerson(admin, {
      id: noRole.id, version: await versionOf(noRole.id), jobRoleId: role.id,
    })
    expect(out.regraded).toBe(1)
    const after = await prisma.asset.findUniqueOrThrow({ where: { id } })
    expect([after.ciaC, after.ciaI, after.ciaA]).toEqual([3, 2, 3])
    expect([after.ciaSource, after.inheritedFrom]).toEqual(['INHERITED', role.id])
  })

  it('직무를 비운 뒤 갱신이 끊겨 물려준 직무가 남은 자산은 남은 건 하나다', async () => {
    const { id, role, person } = await assigned()
    // 사람의 직무만 비워지고 자산 갱신은 아직 돌지 않은 상태(끊긴 일괄 갱신)
    await prisma.person.update({ where: { id: person.id }, data: { jobRoleId: null } })
    expect((await prisma.asset.findUniqueOrThrow({ where: { id } })).inheritedFrom).toBe(role.id)

    expect((await getPendingHolderRegrade(admin, person.id)).affected).toBe(1)
    expect(await regradeHolderRemaining(admin, person.id)).toEqual({ regraded: 1, skipped: 0 })
    const a = await prisma.asset.findUniqueOrThrow({ where: { id } })
    expect([a.ciaSource, a.inheritedFrom]).toEqual(['MANUAL', null])
    expect((await getPendingHolderRegrade(admin, person.id)).affected).toBe(0)
  })

  it('직무를 비우면 물려준 직무가 있는 자산만 직접 지정으로 바뀐다', async () => {
    const { id, person } = await assigned()
    // 같은 사람이 든 또 하나 — 물려준 직무가 없는 INHERITED(직무 없던 때 배정된 것과 같은 모양)
    const { id: bare } = await registerAsset(admin, { name: '모니터', classId: null, ...blank })
    await prisma.asset.update({ where: { id: bare }, data: { holderId: person.id, opStatus: 'IN_USE' } })

    const out = await updatePerson(admin, {
      id: person.id, version: await versionOf(person.id), jobRoleId: null,
    })
    expect(out.regraded).toBe(1)
    expect((await prisma.asset.findUniqueOrThrow({ where: { id } })).ciaSource).toBe('MANUAL')
    const b = await prisma.asset.findUniqueOrThrow({ where: { id: bare } })
    expect([b.ciaSource, b.inheritedFrom]).toEqual(['INHERITED', null])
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
    const { id } = await registerAsset(admin, { name: '노바북', classId: cls.id, ...blank })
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

describe('이력에 남은 옛 이름을 읽는다 — 이력은 고치지 않는다 (06-glossary "바꾼 이름")', () => {
  it('WIPE_PENDING 은 WIPE_REQUIRED 로, auditFlag 는 auditUnchecked 로 읽힌다', async () => {
    const { listAssetEventsBetween, listAssetsAsOf } = await import('../reads')
    const a = await prisma.asset.create({ data: { assetNo: 'T-OLD', name: '옛 이력', opStatus: 'IN_STOCK' } })
    // 2026-11-13 이전에 남은 이력의 모양 — 값과 칸의 이름이 옛것이다.
    const old = { id: a.id, assetNo: 'T-OLD', name: '옛 이력', opStatus: 'WIPE_PENDING', incidentStatus: 'NONE', auditFlag: true, ciaC: 1, ciaI: 1, ciaA: 1 }
    const at = new Date('2026-10-01T00:00:00Z')
    await prisma.assetEvent.create({ data: { assetId: a.id, type: 'RETURN', occurredAt: at, before: { ...old, opStatus: 'IN_USE', auditFlag: false }, after: old } })

    const [e] = await listAssetEventsBetween(admin, new Date(at.getTime() - 1000), new Date(at.getTime() + 1000))
    expect([e!.before!.opStatus, e!.before!.auditUnchecked]).toEqual(['IN_USE', false])
    expect([e!.after!.opStatus, e!.after!.auditUnchecked]).toEqual(['WIPE_REQUIRED', true])

    // 말일 시점 되살리기도 같은 길로 읽는다.
    await prisma.asset.update({ where: { id: a.id }, data: { createdAt: new Date('2026-09-01T00:00:00Z') } })
    const asOf = await listAssetsAsOf(admin, new Date('2026-10-15T00:00:00Z'))
    expect(asOf.find((s) => s.id === a.id)?.opStatus).toBe('WIPE_REQUIRED')
  })

  it('지금 이름으로 남은 이력은 그대로 읽힌다', async () => {
    const { listAssetEventsBetween } = await import('../reads')
    const a = await prisma.asset.create({ data: { assetNo: 'T-NEW', name: '새 이력' } })
    const shape = { id: a.id, assetNo: 'T-NEW', name: '새 이력', opStatus: 'WIPE_REQUIRED', incidentStatus: 'NONE', auditUnchecked: true, ciaC: 1, ciaI: 1, ciaA: 1 }
    const at = new Date('2026-12-01T00:00:00Z')
    await prisma.assetEvent.create({ data: { assetId: a.id, type: 'RETURN', occurredAt: at, after: shape } })
    const [e] = await listAssetEventsBetween(admin, new Date(at.getTime() - 1000), new Date(at.getTime() + 1000))
    expect([e!.after!.opStatus, e!.after!.auditUnchecked]).toEqual(['WIPE_REQUIRED', true])
  })
})
