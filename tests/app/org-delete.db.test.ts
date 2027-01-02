// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 퇴사자만 남은 조직과 직무를 삭제한다 — docs/flows/lifecycle.md 6 "조직 · 직무 · 분류 · 설치 위치를 삭제할 때", 03-decisions 13-456 · 리뷰 R-424.
// 퇴사자(파기한 사람 포함)는 상위 조직으로 이동하거나(최상위면 비움) 직무를 비우고 사람마다 PERSON_UPDATE 를 남긴다. 확인 없는 요청은 409 와
// 영향 줄, 재직자 · 휴직자가 있으면 거절, 팀별 비용 합계는 삭제 전후가 같다. 폐기한 자산만 있는 분류 · 설치 위치는 폐기 대수를 적어 거절한다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, NeedsConfirm } from '@/core/domain/errors'
import { toResponse } from '@/core/http/respond'
import { deleteJobRole, deleteOrg } from '@/modules/directory/service'
import { deleteClass, createClass } from '@/modules/classification/service'
import { deleteInstallLocation, registerAsset } from '@/modules/lifecycle/service'
import { listOrgCosts } from '@/modules/cost/service'
import { OLD_ADMIN, asCtx } from '@/tests/ctx'

const admin: Ctx = asCtx('u-org-delete-admin', OLD_ADMIN)
const TODAY = '2026-11-24'

beforeEach(cleanDb)
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

/** 본사 > 개발팀. 개발팀에는 퇴사자 한 명과 파기한 사람 한 명, 본사에는 단가 플랜 계정을 가진 재직자 한 명 */
async function world() {
  const top = await prisma.org.create({ data: { name: '예시 본사' } })
  const dev = await prisma.org.create({ data: { name: '예시 개발팀', parentId: top.id } })
  const role = await prisma.jobRole.create({ data: { name: '예시 개발자', ciaC: 2, ciaI: 2, ciaA: 2 } })
  const left = await prisma.person.create({
    data: { name: '퇴사 가', email: 'left-a@example.com', orgId: dev.id, jobRoleId: role.id, status: 'LEFT' },
  })
  const purged = await prisma.person.create({
    data: { name: '파기됨', email: 'purged@example.invalid', orgId: dev.id, jobRoleId: role.id, status: 'LEFT' },
  })
  await prisma.personDisposal.create({ data: { personId: purged.id, retainedUntil: new Date('2026-01-01'), disposedAt: new Date('2026-02-01'), disposedBy: 'u-org-delete-admin', method: 'MASK' } })
  const active = await prisma.person.create({ data: { name: '재직 나', email: 'active@example.com', orgId: top.id } })
  const sw = await prisma.software.create({ data: { name: '예시 도구', type: 'SAAS' } })
  const plan = await prisma.licensePlan.create({
    data: { softwareId: sw.id, name: 'Pro', seatTotal: 2, unitPrice: '30000', unitPriceMonths: 1, currency: 'KRW' },
  })
  await prisma.softwareAccount.create({ data: { softwareId: sw.id, planId: plan.id, personId: active.id, consumesSeat: true } })
  await prisma.softwareAccount.create({ data: { softwareId: sw.id, planId: plan.id, personId: left.id, consumesSeat: true } })
  return { top, dev, role, left, purged, active }
}

const totalCost = async () => (await listOrgCosts(admin, TODAY)).filter((r) => r.depth === 0).reduce((s, r) => s + BigInt(r.amountKrw), 0n)
const personLogs = (id: string) => prisma.changeLog.findMany({ where: { entity: 'person', entityId: id, type: 'PERSON_UPDATE' } })

describe('퇴사자만 남은 조직', () => {
  it('확인 없는 요청은 409 와 영향 줄을 돌려주고 아무것도 바꾸지 않는다', async () => {
    const w = await world()
    const err = await deleteOrg(admin, w.dev.id).catch((e) => e)
    expect(err).toBeInstanceOf(NeedsConfirm)
    const res = toResponse(err)
    expect(res.status).toBe(409)
    expect((err as NeedsConfirm).lines).toEqual(["퇴사자 2명은 '예시 본사' 조직으로 이동합니다."])
    expect(await prisma.org.count({ where: { id: w.dev.id } })).toBe(1)
    expect(await personLogs(w.left.id)).toHaveLength(0)
  })

  it('확인하면 퇴사자 · 파기한 사람을 상위 조직으로 옮기고 사람마다 변경 이력 한 줄, 팀별 비용 합계는 같다', async () => {
    const w = await world()
    const before = await totalCost()
    expect(before).toBeGreaterThan(0n)
    await deleteOrg(admin, w.dev.id, { confirmed: true })
    expect(await prisma.org.count({ where: { id: w.dev.id } })).toBe(0)
    for (const p of [w.left, w.purged]) {
      expect((await prisma.person.findUniqueOrThrow({ where: { id: p.id } })).orgId).toBe(w.top.id)
      const logs = await personLogs(p.id)
      expect(logs).toHaveLength(1)
      expect(logs[0]!.before).toMatchObject({ orgId: w.dev.id })
      expect(logs[0]!.after).toMatchObject({ orgId: w.top.id })
    }
    expect(await prisma.changeLog.count({ where: { type: 'ORG_DELETE', entityId: w.dev.id } })).toBe(1)
    expect(await totalCost()).toBe(before)
  })

  it('최상위 조직이면 조직 정보를 비운다', async () => {
    const w = await world()
    await prisma.person.update({ where: { id: w.active.id }, data: { status: 'LEFT' } })
    await prisma.person.updateMany({ where: { orgId: w.dev.id }, data: { orgId: w.top.id } })
    await prisma.org.delete({ where: { id: w.dev.id } })
    const err = await deleteOrg(admin, w.top.id).catch((e) => e)
    expect((err as NeedsConfirm).lines).toEqual(['퇴사자 3명의 조직 정보도 삭제됩니다.'])
    await deleteOrg(admin, w.top.id, { confirmed: true })
    expect(await prisma.person.count({ where: { orgId: null } })).toBe(3)
  })

  it('휴직자가 있으면 확인보다 먼저 거절한다', async () => {
    const w = await world()
    await prisma.person.create({ data: { name: '휴직 다', email: 'leave@example.com', orgId: w.dev.id, status: 'ON_LEAVE' } })
    const err = await deleteOrg(admin, w.dev.id, { confirmed: true }).catch((e) => e)
    expect(err).toBeInstanceOf(Conflict)
    expect(err).not.toBeInstanceOf(NeedsConfirm)
    expect((err as Error).message).toBe('소속 임직원이 1명 있어 삭제할 수 없습니다.')
    expect((await prisma.person.findUniqueOrThrow({ where: { id: w.left.id } })).orgId).toBe(w.dev.id)
  })

  it('외래 키가 RESTRICT 라 남은 사람이 있는 조직은 DB 에서도 삭제되지 않는다', async () => {
    const w = await world()
    await expect(prisma.org.delete({ where: { id: w.dev.id } })).rejects.toThrow()
  })
})

describe('퇴사자만 남은 직무', () => {
  it('확인 없는 요청은 영향 줄, 확인하면 직무를 비우고 사람마다 변경 이력 한 줄', async () => {
    const w = await world()
    const err = await deleteJobRole(admin, w.role.id).catch((e) => e)
    expect((err as NeedsConfirm).lines).toEqual(['퇴사자 2명의 직무 정보도 삭제됩니다.'])
    await deleteJobRole(admin, w.role.id, { confirmed: true })
    expect(await prisma.jobRole.count({ where: { id: w.role.id } })).toBe(0)
    for (const p of [w.left, w.purged]) {
      expect((await prisma.person.findUniqueOrThrow({ where: { id: p.id } })).jobRoleId).toBeNull()
      expect(await personLogs(p.id)).toHaveLength(1)
    }
  })

  it('휴직자가 있으면 거절한다', async () => {
    const w = await world()
    await prisma.person.create({ data: { name: '휴직 라', email: 'leave2@example.com', jobRoleId: w.role.id, status: 'ON_LEAVE' } })
    await expect(deleteJobRole(admin, w.role.id, { confirmed: true })).rejects.toThrow('이 직무인 임직원이 1명 있어 삭제할 수 없습니다.')
  })
})

describe('폐기한 자산만 있는 분류 · 설치 위치', () => {
  it('폐기 대수를 적어 거절한다', async () => {
    const it0 = await createClass(admin, { parentId: null, name: '예시 장비', code: 'EQ' })
    const a = await registerAsset(admin, {
      name: '폐기 노트북', serial: null, classId: it0.id, attrs: {}, model: null,
      osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    })
    // 설치 위치 값은 속성 칸에 저장된다 — 폐기한 자산도 그 이름을 가리킨다
    await prisma.asset.update({ where: { id: a.id }, data: { opStatus: 'DISPOSED', attrs: { install_location: '예시 창고' } } })
    await expect(deleteClass(admin, it0.id)).rejects.toThrow('이 분류를 쓰는 자산이 1대(폐기 1대 포함) 있어 삭제할 수 없습니다.')
    const loc = await prisma.installLocation.upsert({ where: { name: '예시 창고' }, create: { name: '예시 창고' }, update: {} })
    await expect(deleteInstallLocation(admin, { id: loc.id })).rejects.toThrow('이 위치를 쓰는 자산이 1대(폐기 1대 포함) 있어 삭제할 수 없습니다.')
  })
})
