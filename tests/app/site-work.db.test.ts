// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 서버 · 네트워크 작업 기록 · 분기 보호구역 작업 기록 검토(03-flows 45 · 26, 03-decisions 13-324 · 리뷰 R-276)
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { createPeriodicCheck, listPeriodicChecks } from '@/core/app/record/periodic-check'
import { countChanges, listChanges } from '@/core/app/record/change-log'
import { DEFAULT_ON, type FeatureId } from '@/core/domain/features'
import { Invalid, NotFound } from '@/core/domain/errors'
import type { Ctx } from '@/core/domain/auth/ctx'
import { getAsset, listAssets, listSiteWorkVendors, recordSiteWork } from '@/modules/lifecycle/service'
import { OLD_ADMIN, asCtx, asSuper } from '@/tests/ctx'
import { cleanDb } from '../db/clean'

const ON = new Set<FeatureId>([...DEFAULT_ON, 'site-work'])
const OFF = new Set<FeatureId>(DEFAULT_ON)
const NOW = new Date('2026-12-24T09:00:00+09:00')
const featuresOn = (ids: readonly string[]) =>
  prisma.appSetting.upsert({ where: { id: 1 }, create: { id: 1, featuresOn: [...ids] }, update: { featuresOn: [...ids] } })

beforeEach(async () => {
  await cleanDb()
  await featuresOn([...ON])
})
afterAll(async () => {
  await cleanDb()
  await prisma.$disconnect()
})

/** 서버 대분류(랙 위치 속성) 아래 랙 서버 둘 · 버린 서버 · 노트북(속성 없음), 임직원 셋 */
async function seed() {
  const srv = await prisma.classification.create({ data: { level: 1, name: '서버', code: 'SRV' } })
  const rack = await prisma.classification.create({ data: { level: 2, name: '랙 서버', code: 'RACK', parentId: srv.id } })
  const nb = await prisma.classification.create({ data: { level: 1, name: '노트북', code: 'NB' } })
  await prisma.attrDef.create({ data: { classId: srv.id, key: 'rack', label: '랙 위치', type: 'text' } })
  const s1 = await prisma.asset.create({ data: { assetNo: 'RACK-0001', name: '웹 서버', classId: rack.id } })
  const s2 = await prisma.asset.create({ data: { assetNo: 'RACK-0002', name: 'DB 서버', classId: rack.id } })
  const gone = await prisma.asset.create({ data: { assetNo: 'RACK-0003', name: '버린 서버', classId: rack.id, opStatus: 'DISPOSED' } })
  const laptop = await prisma.asset.create({ data: { assetNo: 'NB-0001', name: '노트북', classId: nb.id } })
  const me = await prisma.person.create({ data: { email: 'sw-me@example.com', name: '기록 담당', status: 'ACTIVE' } })
  const boss = await prisma.person.create({ data: { email: 'sw-boss@example.com', name: '승인 담당', status: 'ACTIVE' } })
  const worker = await prisma.person.create({ data: { email: 'sw-worker@example.com', name: '작업 담당', status: 'ACTIVE' } })
  const admin: Ctx = { ...asCtx('u-admin', OLD_ADMIN, me.id), features: ON }
  return { s1, s2, gone, laptop, me, boss, worker, admin }
}

const vendorWork = (boss: string) => ({ workedOn: '2026-12-20', kind: 'PART', workerType: 'VENDOR', vendor: ' 가람 서버 정비 ', approverId: boss, content: '전원 장치 교체' })

describe('작업 기록', () => {
  it('서버 한 대 — site_work 한 줄 · 자산 이력 · 변경 이력이 같이 남고 상세 이력 줄에 보인다', async () => {
    const { s1, boss, admin } = await seed()
    expect((await getAsset(admin, s1.id)).siteWork).toBe(true)
    expect(await recordSiteWork(admin, { ids: [s1.id], ...vendorWork(boss.id) }, NOW)).toEqual({ count: 1 })
    const row = await prisma.siteWork.findFirstOrThrow({ where: { assetId: s1.id } })
    expect([row.kind, row.vendor, row.workerId, row.approverId, row.content]).toEqual(['PART', '가람 서버 정비', null, boss.id, '전원 장치 교체'])
    const ev = await prisma.assetEvent.findFirstOrThrow({ where: { assetId: s1.id, type: 'SITE_WORK' } })
    expect(ev.after).toMatchObject({ workedOn: '2026-12-20', kind: 'PART', vendorName: '가람 서버 정비', approverId: boss.id })
    const logs = await prisma.changeLog.findMany({ where: { entity: 'site_work' } })
    expect(logs.map((l) => [l.type, l.entityId])).toEqual([['SITE_WORK', row.id]])
    const line = (await getAsset(admin, s1.id)).events.find((e) => e.type === 'SITE_WORK')!.siteWork
    expect(line).toMatchObject({ kind: 'PART', worker: 'VENDOR', approver: '승인 담당' })
    expect(line!.title).toContain('가람 서버 정비')
  })

  it('일괄 — 여러 대가 한 트랜잭션, 하나라도 대상이 아니면 아무것도 남기지 않는다', async () => {
    const { s1, s2, laptop, gone, boss, worker, admin } = await seed()
    const person = { workedOn: '2026-12-21', kind: 'INSPECT', workerType: 'PERSON', workerId: worker.id, approverId: boss.id }
    await expect(recordSiteWork(admin, { ids: [s1.id, laptop.id], ...person }, NOW)).rejects.toThrow(Invalid)
    await expect(recordSiteWork(admin, { ids: [s1.id, gone.id], ...person }, NOW)).rejects.toThrow(Invalid)
    expect(await prisma.siteWork.count()).toBe(0)
    expect(await recordSiteWork(admin, { ids: [s1.id, s2.id], ...person }, NOW)).toEqual({ count: 2 })
    const rows = await prisma.siteWork.findMany()
    expect(rows.map((r) => r.workerId)).toEqual([worker.id, worker.id])
    expect(new Set(rows.map((r) => r.batchId)).size).toBe(1)
    // 목록 줄의 대상 표시 — 일괄 작업 줄 "작업 기록" 의 활성 판정
    const list = await listAssets(admin, {})
    expect(list.filter((r) => r.siteWork).map((r) => r.assetNo).sort()).toEqual(['RACK-0001', 'RACK-0002'])
  })

  it('승인자는 본인 · 작업자가 아니어야 하고, 미래 날짜 · 퇴사자는 받지 않는다', async () => {
    const { s1, me, boss, worker, admin } = await seed()
    await expect(recordSiteWork(admin, { ids: [s1.id], ...vendorWork(me.id) }, NOW)).rejects.toThrow('승인자는 기록하는 본인')
    await expect(recordSiteWork(admin, { ids: [s1.id], workedOn: '2026-12-20', kind: 'CONFIG', workerType: 'PERSON', workerId: boss.id, approverId: boss.id }, NOW)).rejects.toThrow(Invalid)
    await expect(recordSiteWork(admin, { ids: [s1.id], ...vendorWork(boss.id), workedOn: '2026-12-25' }, NOW)).rejects.toThrow(Invalid)
    await prisma.person.update({ where: { id: worker.id }, data: { status: 'LEFT' } })
    await expect(recordSiteWork(admin, { ids: [s1.id], ...vendorWork(worker.id) }, NOW)).rejects.toThrow(Invalid)
    expect(await prisma.siteWork.count()).toBe(0)
  })

  it('자산 수정 권한이 없으면 없는 자산처럼 거절(404), 기능이 꺼지면 404 · 상세 ⋯ 항목 없음', async () => {
    const { s1, boss, admin } = await seed()
    const reader: Ctx = { ...asCtx('u-reader', { asset: 1 }), features: ON }
    await expect(recordSiteWork(reader, { ids: [s1.id], ...vendorWork(boss.id) }, NOW)).rejects.toThrow(NotFound)
    expect((await getAsset(reader, s1.id)).siteWork).toBe(false)
    const off: Ctx = { ...admin, features: OFF }
    await expect(recordSiteWork(off, { ids: [s1.id], ...vendorWork(boss.id) }, NOW)).rejects.toThrow(NotFound)
    expect((await getAsset(off, s1.id)).siteWork).toBe(false)
    expect(await listSiteWorkVendors(off)).toEqual([])
  })

  it('업체 이름 제안 — 지난 작업 기록의 업체 이름(공백 정리 · 중복 없이)', async () => {
    const { s1, s2, boss, admin } = await seed()
    await recordSiteWork(admin, { ids: [s1.id], ...vendorWork(boss.id) }, NOW)
    await recordSiteWork(admin, { ids: [s2.id], ...vendorWork(boss.id), vendor: '가람 서버 정비' }, NOW)
    expect(await listSiteWorkVendors(admin)).toEqual(['가람 서버 정비'])
  })
})

describe('보호구역 작업 기록 검토(분기)', () => {
  const rowOf = async (c: Ctx) => (await listPeriodicChecks(c, NOW)).rows.find((r) => r.task === 'SITE_WORK_REVIEW')

  it('서버 · 네트워크 분류가 없으면 줄이 없고, 있으면 지난 분기 줄', async () => {
    const su: Ctx = { ...asSuper('u-super'), features: ON }
    expect(await rowOf(su)).toBeUndefined()
    await seed()
    const row = await rowOf(su)
    expect(row?.period).toBe('2026-Q3')
  })

  it('완료하면 작업일 기준 분기의 종류별 건수를 counts 에 남긴다 — 다른 분기 작업은 세지 않는다', async () => {
    const { s1, s2, boss, worker, admin } = await seed()
    // 지난 분기(2026-Q3) 줄 — 7 · 9월 작업만 센다. 10월 1일 작업은 이번 분기
    await recordSiteWork(admin, { ids: [s1.id, s2.id], ...vendorWork(boss.id), workedOn: '2026-07-01' }, NOW)
    await recordSiteWork(admin, { ids: [s1.id], workedOn: '2026-09-30', kind: 'INSPECT', workerType: 'PERSON', workerId: worker.id, approverId: boss.id }, NOW)
    await recordSiteWork(admin, { ids: [s1.id], workedOn: '2026-10-01', kind: 'INSPECT', workerType: 'PERSON', workerId: worker.id, approverId: boss.id }, NOW)
    const su: Ctx = { ...asSuper('u-super'), features: ON }
    const row = (await rowOf(su))!
    expect(row.period).toBe('2026-Q3')
    await createPeriodicCheck(su, { task: 'SITE_WORK_REVIEW', period: row.period, result: 'OK', memo: '' }, NOW)
    const saved = await prisma.periodicCheck.findFirstOrThrow({ where: { task: 'SITE_WORK_REVIEW', period: row.period } })
    expect(saved.counts).toMatchObject({ works: 3, vendor: 2, byKind: { PART: { count: 2, vendor: 2 }, INSPECT: { count: 1, vendor: 0 }, CONFIG: { count: 0, vendor: 0 } } })
  })

  it('변경 이력 작업 기록 조건 — 작업 종류 · 작업일 분기로 거른다', async () => {
    const { s1, s2, boss, worker, admin } = await seed()
    await recordSiteWork(admin, { ids: [s1.id, s2.id], ...vendorWork(boss.id) }, NOW)
    await recordSiteWork(admin, { ids: [s1.id], workedOn: '2026-09-30', kind: 'INSPECT', workerType: 'PERSON', workerId: worker.id, approverId: boss.id }, NOW)
    const su: Ctx = { ...asSuper('u-super'), features: ON }
    const q4 = { from: '2026-10-01', to: '2026-12-31' }
    expect(await countChanges(su, { entity: ['site_work'], site: { kind: 'PART', ...q4 } })).toBe(2)
    expect(await countChanges(su, { entity: ['site_work'], site: { kind: 'INSPECT', ...q4 } })).toBe(0)
    expect(await countChanges(su, { entity: ['site_work'], site: { kind: 'INSPECT' } })).toBe(1)
    expect((await listChanges(su, { entity: ['site_work'], site: q4 })).length).toBe(2)
    // 대상 종류가 작업 기록 하나가 아니면 조건을 쓰지 않는다
    expect(await countChanges(su, { entity: ['site_work', 'asset'], site: { kind: 'INSPECT' } })).toBeGreaterThanOrEqual(3)
  })
})
