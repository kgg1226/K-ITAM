// 핵심 자산 복구 계획 · 복구 테스트 기록 · 재해 복구 테스트 건수(03-flows 40 · 26, 03-decisions 13-302, 리뷰 R-256).
// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { DEFAULT_ON, type FeatureId } from '@/core/domain/features'
import { kstToday, shiftDays } from '@/core/domain/day'
import { createPerson } from '@/modules/directory/service'
import { OLD_ADMIN, asCtx } from '@/tests/ctx'
import {
  countCoreAssets, countRecoveryTx, createRecoveryTest, getAsset, listAssetPage, listAssetQueryChoices, listRecoveryPlansNow, registerAsset,
  updateRecoveryPlan,
} from '../service'

const on = (c: Ctx): Ctx => ({ ...c, features: new Set<FeatureId>([...DEFAULT_ON, 'recovery-plan']) })
const off = (c: Ctx): Ctx => ({ ...c, features: new Set<FeatureId>(DEFAULT_ON) })
const admin: Ctx = on(asCtx('u-admin', OLD_ADMIN))
const viewer: Ctx = on(asCtx('u-viewer', { asset: 1 }))
const blank = { attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null, serial: null }
const today = kstToday()

beforeEach(cleanDb)
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

async function core(name: string, managerId: string | null = null) {
  const a = await registerAsset(admin, { name, classId: null, ...blank })
  await prisma.asset.update({ where: { id: a.id }, data: { ciaA: 3, managerId } })
  return a
}

const plan = (id: string, p: Partial<Parameters<typeof updateRecoveryPlan>[1]> = {}) => ({
  id, version: null, rto: 'H4', rpo: 'D1', alternative: '예비 서버로 수동 전환', ownerId: null, attachmentId: null, ...p,
})

describe('복구 계획 수정 — recovery_plan 과 RECOVERY_PLAN 이 한 트랜잭션', () => {
  it('처음 저장 · 다시 저장(판 확인) · 이력 둘, 상세 구획에 줄 다섯', async () => {
    const mgr = await createPerson(admin, { email: 'mgr@example.com', name: '한서진', orgId: null, jobRoleId: null })
    const a = await core('결제 서버', mgr.id)
    expect((await getAsset(admin, a.id)).recovery).toMatchObject({ rto: null, goal: null, owner: { name: '한서진', left: false }, last: null, can: true })

    await updateRecoveryPlan(admin, plan(a.id))
    let d = (await getAsset(admin, a.id)).recovery!
    expect(d).toMatchObject({ version: 0, goal: '4시간 · 데이터 1일', alternative: '예비 서버로 수동 전환', ownerId: null, owner: { name: '한서진' } })
    // 낡은 판은 거절 — 아무것도 남지 않는다
    await expect(updateRecoveryPlan(admin, plan(a.id, { version: null, rto: 'D1' }))).rejects.toBeInstanceOf(Conflict)
    await updateRecoveryPlan(admin, plan(a.id, { version: 0, rto: 'W1', rpo: 'NONE' }))
    d = (await getAsset(admin, a.id)).recovery!
    expect([d.version, d.goal]).toEqual([1, '1주'])
    const ev = await prisma.assetEvent.findMany({ where: { assetId: a.id, type: 'RECOVERY_PLAN' }, orderBy: { seq: 'asc' } })
    expect(ev).toHaveLength(2)
    expect(ev[0]!.before).toBeNull()
    expect(ev[1]!.before).toMatchObject({ rto: 'H4', rpo: 'D1' })
    expect(ev[1]!.after).toMatchObject({ rto: 'W1', rpo: 'NONE' })
  })

  it('복구 담당 — 따로 정한 사람, 퇴사하면 "재지정 필요", 퇴사자는 새로 고를 수 없다', async () => {
    const mgr = await createPerson(admin, { email: 'mgr@example.com', name: '한서진', orgId: null, jobRoleId: null })
    const owner = await createPerson(admin, { email: 'owner@example.com', name: '오다은', orgId: null, jobRoleId: null })
    const a = await core('주문 DB', mgr.id)
    await updateRecoveryPlan(admin, plan(a.id, { ownerId: owner.id }))
    expect((await getAsset(admin, a.id)).recovery!.owner).toEqual({ name: '오다은', left: false })
    await prisma.person.update({ where: { id: owner.id }, data: { status: 'LEFT' } })
    expect((await getAsset(admin, a.id)).recovery!.owner).toEqual({ name: '오다은', left: true })
    await expect(updateRecoveryPlan(admin, plan(a.id, { version: 0, ownerId: owner.id }))).rejects.toBeInstanceOf(Invalid)
  })

  it('절차 문서는 이 자산의 첨부만 — 첨부를 지우면 줄이 빈다', async () => {
    const a = await core('결제 서버')
    const b = await core('다른 서버')
    const mine = await prisma.attachment.create({ data: { assetId: a.id, fileKey: 'k1', filename: '복구 절차.pdf', size: 1, uploadedBy: 'u-admin' } })
    const other = await prisma.attachment.create({ data: { assetId: b.id, fileKey: 'k2', filename: '남의 문서.pdf', size: 1, uploadedBy: 'u-admin' } })
    await expect(updateRecoveryPlan(admin, plan(a.id, { attachmentId: other.id }))).rejects.toBeInstanceOf(Invalid)
    await updateRecoveryPlan(admin, plan(a.id, { attachmentId: mine.id }))
    const d = (await getAsset(admin, a.id)).recovery!
    expect(d.doc?.id).toBe(mine.id)
    expect(d.docChoices.map((x) => x.filename)).toEqual(['복구 절차.pdf'])
    await prisma.attachment.delete({ where: { id: mine.id } })
    expect((await getAsset(admin, a.id)).recovery!.doc).toBeNull()
  })

  it('핵심 자산이 아니면 거절 · 구획 없음, 기능이 꺼지면 404 · 구획 없음, 수정 권한이 없으면 404', async () => {
    const plain = await registerAsset(admin, { name: '모니터', classId: null, ...blank })
    expect((await getAsset(admin, plain.id)).recovery).toBeNull()
    await expect(updateRecoveryPlan(admin, plan(plain.id))).rejects.toBeInstanceOf(Invalid)
    const a = await core('결제 서버')
    expect((await getAsset(off(admin), a.id)).recovery).toBeNull()
    await expect(updateRecoveryPlan(off(admin), plan(a.id))).rejects.toThrow(NotFound)
    await expect(updateRecoveryPlan(viewer, plan(a.id))).rejects.toThrow(NotFound)
    expect((await getAsset(viewer, a.id)).recovery).toMatchObject({ can: false, docChoices: [] })
    await prisma.asset.update({ where: { id: a.id }, data: { opStatus: 'DISPOSED' } })
    expect((await getAsset(admin, a.id)).recovery).toBeNull()
    expect(await prisma.recoveryPlan.count()).toBe(0)
  })
})

describe('복구 테스트 기록 — 계획이 있어야 하고, 목표 밖이면 개선 사항 필수', () => {
  it('계획 없음 · 미래 · 목표 밖 개선 사항 없음은 거절, 기록은 recovery_test + RECOVERY_TEST', async () => {
    const a = await core('결제 서버')
    const t = (p: Partial<{ testedOn: string; hours: number; minutes: number; note: string | null }>) =>
      ({ id: a.id, testedOn: today, hours: 3, minutes: 0, note: null, ...p })
    await expect(createRecoveryTest(admin, t({}))).rejects.toBeInstanceOf(Invalid)
    await updateRecoveryPlan(admin, plan(a.id))
    await expect(createRecoveryTest(admin, t({ testedOn: shiftDays(today, 1) }))).rejects.toBeInstanceOf(Invalid)
    await expect(createRecoveryTest(admin, t({ hours: 5, minutes: 10 }))).rejects.toBeInstanceOf(Invalid)
    await expect(createRecoveryTest(admin, t({ minutes: 15 }))).rejects.toBeInstanceOf(Invalid)
    await createRecoveryTest(admin, t({ testedOn: shiftDays(today, -400) }))
    await createRecoveryTest(admin, t({ testedOn: shiftDays(today, -10), hours: 5, minutes: 10, note: '전환 절차 보완' }))
    const d = (await getAsset(admin, a.id)).recovery!
    expect(d.last).toMatchObject({ testedOn: shiftDays(today, -10), took: '5시간 10분', over: true, stale: false, note: '전환 절차 보완' })
    expect(d.tests.map((x) => x.over)).toEqual([true, false])
    const ev = await prisma.assetEvent.findMany({ where: { assetId: a.id, type: 'RECOVERY_TEST' } })
    expect(ev).toHaveLength(2)
    expect(ev.map((e) => (e.after as { minutes: number }).minutes).sort()).toEqual([180, 310])
    await expect(createRecoveryTest(viewer, t({}))).rejects.toThrow(NotFound)
    await expect(createRecoveryTest(off(admin), t({}))).rejects.toThrow(NotFound)
  })
})

describe('목록 선택 칸 · 재해 복구 테스트 건수 · 내보내기 행', () => {
  async function world() {
    const none = await core('A-계획 없음')
    const untested = await core('B-테스트 없음')
    const stale = await core('C-1년 지남')
    const fresh = await core('D-최근 테스트')
    await registerAsset(admin, { name: 'E-가용성 1', classId: null, ...blank })
    for (const x of [untested, stale, fresh]) await updateRecoveryPlan(admin, plan(x.id))
    await createRecoveryTest(admin, { id: stale.id, testedOn: shiftDays(today, -366), hours: 2, minutes: 0 })
    await createRecoveryTest(admin, { id: fresh.id, testedOn: shiftDays(today, -30), hours: 6, minutes: 0, note: '복제 지연' })
    return { none, untested, stale, fresh }
  }

  it('칸은 기능 켜짐 · 핵심 자산 1대 이상일 때만, 값마다 핵심 자산 안에서 거른다', async () => {
    expect((await listAssetQueryChoices(admin)).recovery).toBe(false)
    await world()
    expect((await listAssetQueryChoices(admin)).recovery).toBe(true)
    expect((await listAssetQueryChoices(off(admin))).recovery).toBe(false)
    const names = async (recovery: 'core' | 'none' | 'untested' | 'stale') =>
      (await listAssetPage(admin, { recovery })).rows.map((r) => r.name)
    expect(await names('core')).toEqual(['A-계획 없음', 'B-테스트 없음', 'C-1년 지남', 'D-최근 테스트'])
    expect(await names('none')).toEqual(['A-계획 없음'])
    expect(await names('untested')).toEqual(['A-계획 없음', 'B-테스트 없음'])
    expect(await names('stale')).toEqual(['C-1년 지남'])
  })

  it('건수 다섯 — 받은 tx 로 센다 · 대상 = 핵심 자산 수', async () => {
    await world()
    expect(await countCoreAssets()).toBe(4)
    expect(await prisma.$transaction((tx) => countRecoveryTx(tx, today))).toEqual({ core: 4, none: 1, untested: 2, stale: 1, over: 1 })
  })

  it('내보내기 행 — 핵심 자산 전부, 자산번호 순 · 화면의 말 · 기능을 다시 본다', async () => {
    await world()
    const rows = await listRecoveryPlansNow(admin, 100)
    expect(rows).toHaveLength(4)
    const d = rows.find((r) => r.name === 'D-최근 테스트')!
    expect(d).toMatchObject({ rto: '4시간', rpo: '1일', alternative: '예비 서버로 수동 전환', testedOn: shiftDays(today, -30), took: '6시간', result: '목표 밖', tests: 1 })
    expect(rows.find((r) => r.name === 'A-계획 없음')).toMatchObject({ rto: '', testedOn: '', result: '', tests: 0 })
    await expect(listRecoveryPlansNow(off(admin), 100)).rejects.toThrow(NotFound)
  })
})
