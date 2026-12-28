// 정기 점검 자동 완료(03-flows 26 "자동 완료", 03-decisions 13-385 · 리뷰 R-317). DB 를 쓰는 테스트다.
// 실사 회차 마감 · 구성도 새 버전 저장 · 교육 이수 가져오기가 같은 트랜잭션에서 올해 기록을 남기는지, 남기지 않아야 할 때 남기지 않는지 본다.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { NotFound } from '@/core/domain/errors'
import { kstToday } from '@/core/domain/day'
import { toCsv } from '@/core/domain/csv/write'
import { createPeriodicCheck, listPeriodicChecks, completeCheckAutoIn } from '@/core/app/record/periodic-check'
import { registerAsset } from '@/modules/lifecycle/service'
import { checkAuditItem, closeAuditRound, createAuditRound, findOpenAuditRound } from '@/modules/inventory-audit/service'
import { createNetworkMapVersion } from '@/modules/asset-map/service'
import { applyTrainingImport, createPerson, getTrainingImportPreview } from '@/modules/directory/service'
import { ASSET_MANAGER, OLD_ADMIN, asCtx, asSuper } from '@/tests/ctx'

/** 자동 완료를 일부러 실패시키는 스위치 — 원 작업까지 되돌아가는지 본다(절대 규칙 6) */
const fault = vi.hoisted(() => ({ on: false }))
vi.mock('@/core/app/record/periodic-check', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/core/app/record/periodic-check')>()
  return {
    ...real,
    completeCheckAutoIn: async (...args: Parameters<typeof real.completeCheckAutoIn>) => {
      if (fault.on) throw new Error('자동 완료 실패 (테스트가 일부러 냄)')
      return real.completeCheckAutoIn(...args)
    },
  }
})

const su: Ctx = asSuper('u-super')
/** 회차를 마감할 수 있는(`asset` 수정) 최고 관리자가 아닌 계정 */
const auditor: Ctx = asCtx('u-auditor', ASSET_MANAGER)
const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const year = kstToday().slice(0, 4)
const lastYear = String(Number(year) - 1)

beforeEach(cleanDb)
afterEach(() => { fault.on = false })
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

async function pc(name: string) {
  return registerAsset(admin, {
    name, serial: null, classId: null, attrs: {}, model: null,
    osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })
}

/** 회차를 열고 `check` 개만 확인한 뒤 마감한다 */
async function closeRound(ctx: Ctx, check: number) {
  await createAuditRound(ctx, { name: '연간 실사' })
  const open = (await findOpenAuditRound(ctx))!
  for (const it of open.items.slice(0, check)) await checkAuditItem(ctx, { itemId: it.id })
  const r = (await findOpenAuditRound(ctx))!
  return closeAuditRound(ctx, { roundId: r.id, version: r.version })
}

const checksOf = (task: 'ASSET_AUDIT' | 'NETWORK_MAP_REVIEW' | 'TRAINING_REVIEW') => prisma.periodicCheck.findMany({ where: { task } })

describe('실사 회차 마감 — 정기 점검 "자산 실사"', () => {
  it('미확인 0대 · 대상 1대 이상이면 올해 기록을 남긴다 — 점검자는 마감한 계정, 출처 AUDIT, 변경 이력 after.via', async () => {
    await pc('하나'); await pc('둘')
    expect(await closeRound(auditor, 2)).toEqual({ missing: 0 })
    const rows = await checksOf('ASSET_AUDIT')
    expect(rows.map((r) => [r.period, r.result, r.memo, r.checkedBy, r.via])).toEqual([[year, 'OK', null, 'u-auditor', 'AUDIT']])
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'PERIODIC_CHECK' } })
    expect([log.entityId, (log.after as { via: string }).via, log.actorId]).toEqual([rows[0]!.id, 'AUDIT', 'u-auditor'])
    // 정기 점검 탭(최고 관리자) — 올해 줄이 "자동" 출처를 싣는다. 지난해 줄이 먼저 보이므로 지난해를 직접 마친 뒤 본다
    await createPeriodicCheck(su, { task: 'ASSET_AUDIT', period: lastYear, result: 'OK', memo: '' })
    const row = (await listPeriodicChecks(su)).rows.find((x) => x.task === 'ASSET_AUDIT')!
    expect(row).toMatchObject({ period: year, done: { result: 'OK', via: 'AUDIT' } })
  })

  it('미확인이 있으면 남기지 않는다(직접 기록)', async () => {
    await pc('하나'); await pc('둘')
    expect(await closeRound(auditor, 1)).toEqual({ missing: 1 })
    expect(await checksOf('ASSET_AUDIT')).toEqual([])
    expect(await prisma.changeLog.count({ where: { type: 'PERIODIC_CHECK' } })).toBe(0)
  })

  it('대상 0대인 회차는 실사로 보지 않아 남기지 않는다', async () => {
    expect(await closeRound(auditor, 0)).toEqual({ missing: 0 })
    expect(await checksOf('ASSET_AUDIT')).toEqual([])
  })

  it('올해 기록이 있으면 덮어쓰지 않는다', async () => {
    await pc('하나')
    // 직접 기록은 지난해 줄부터 — 지난해를 마친 뒤 올해 줄을 기록한다
    await createPeriodicCheck(su, { task: 'ASSET_AUDIT', period: lastYear, result: 'OK', memo: '' })
    await createPeriodicCheck(su, { task: 'ASSET_AUDIT', period: year, result: 'ISSUE', memo: '직접 남긴 기록' })
    await closeRound(auditor, 1)
    const rows = (await checksOf('ASSET_AUDIT')).filter((r) => r.period === year)
    expect(rows.map((r) => [r.result, r.memo, r.checkedBy, r.via])).toEqual([['ISSUE', '직접 남긴 기록', 'u-super', null]])
  })

  it('지난해 기록은 만들지 않는다 — 지난해 줄은 기한 지남 그대로', async () => {
    await pc('하나')
    await closeRound(auditor, 1)
    expect((await checksOf('ASSET_AUDIT')).map((r) => r.period)).toEqual([year])
    const row = (await listPeriodicChecks(su)).rows.find((x) => x.task === 'ASSET_AUDIT')!
    expect(row).toMatchObject({ period: lastYear, overdue: true, done: null })
  })

  it('`asset` 수정 권한 계정은 마감으로 기록을 남기지만, 직접 [완료 기록] 은 지금처럼 거부한다', async () => {
    await pc('하나')
    await expect(createPeriodicCheck(auditor, { task: 'ASSET_AUDIT', period: year, result: 'OK', memo: '' })).rejects.toThrow(NotFound)
    await closeRound(auditor, 1)
    expect((await checksOf('ASSET_AUDIT')).length).toBe(1)
  })

  it('자동 완료가 실패하면 회차 마감까지 되돌아간다(절대 규칙 6)', async () => {
    await pc('하나')
    await createAuditRound(auditor, { name: 'r' })
    const open = (await findOpenAuditRound(auditor))!
    await checkAuditItem(auditor, { itemId: open.items[0]!.id })
    const r = (await findOpenAuditRound(auditor))!
    fault.on = true
    await expect(closeAuditRound(auditor, { roundId: r.id, version: r.version })).rejects.toThrow(/자동 완료 실패/)
    expect((await findOpenAuditRound(auditor))!.status).toBe('OPEN')
    expect(await prisma.changeLog.count({ where: { type: 'AUDIT_ROUND_CLOSE' } })).toBe(0)
  })
})

describe('구성도 새 버전 저장 — 정기 점검 "구성도 현행화"', () => {
  it('저장하면 올해 기록을 남기고, 두 번째 저장은 덮지 않는다', async () => {
    await createNetworkMapVersion(su, { filename: '망.png', bytes: PNG, note: '처음 올림' })
    await createNetworkMapVersion(su, { filename: '망.png', bytes: PNG, note: 'DB 서버 추가' })
    const rows = await checksOf('NETWORK_MAP_REVIEW')
    expect(rows.map((r) => [r.period, r.result, r.checkedBy, r.via])).toEqual([[year, 'OK', 'u-super', 'NETWORK_MAP']])
    expect(await prisma.networkMapVersion.count()).toBe(2)
  })

  it('자동 완료가 실패하면 버전 저장까지 되돌아간다', async () => {
    fault.on = true
    await expect(createNetworkMapVersion(su, { filename: '망.png', bytes: PNG, note: '처음 올림' })).rejects.toThrow(/자동 완료 실패/)
    expect(await prisma.networkMapVersion.count()).toBe(0)
    expect(await prisma.storedFile.count({ where: { key: { startsWith: 'network-map/' } } })).toBe(0)
  })
})

describe('교육 이수 가져오기 — 정기 점검 "교육 이수 확인"', () => {
  it('적용하면 출처 TRAINING_IMPORT 로 남긴다', async () => {
    await createPerson(admin, { email: 'haneul.kim@example.com', name: '김하늘', orgId: null, jobRoleId: null })
    const bytes = new TextEncoder().encode(toCsv(['이메일', '이수일'], [['haneul.kim@example.com', kstToday()]]))
    const p = await getTrainingImportPreview(admin, bytes)
    expect((await applyTrainingImport(admin, { bytes, fingerprint: p.fingerprint })).applied).toBe(true)
    const rows = await checksOf('TRAINING_REVIEW')
    expect(rows.map((r) => [r.period, r.via])).toEqual([[year, 'TRAINING_IMPORT']])
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'PERIODIC_CHECK' } })
    expect((log.after as { via: string }).via).toBe('TRAINING_IMPORT')
  })
})

describe('직접 기록과 동시에 저장될 때', () => {
  it('유일 제약에 걸려도 트랜잭션이 깨지지 않고 원 작업이 이어진다(ON CONFLICT DO NOTHING)', async () => {
    await createPeriodicCheck(su, { task: 'NETWORK_MAP_REVIEW', period: lastYear, result: 'OK', memo: '' })
    await createPeriodicCheck(su, { task: 'NETWORK_MAP_REVIEW', period: year, result: 'OK', memo: '' })
    const after = await prisma.$transaction(async (tx) => {
      // 먼저 읽는 순간에는 아직 기록이 없었던 것처럼 — 그 사이 다른 요청이 저장한 경우
      const raced = new Proxy(tx, {
        get(t, k) {
          if (k === 'periodicCheck') return { ...t.periodicCheck, findUnique: async () => null, createMany: t.periodicCheck.createMany }
          return Reflect.get(t, k)
        },
      })
      const done = await completeCheckAutoIn(raced, su, 'NETWORK_MAP')
      // 같은 트랜잭션에서 다음 쿼리가 실패하지 않는다
      return { done, n: await tx.periodicCheck.count({ where: { task: 'NETWORK_MAP_REVIEW', period: year } }) }
    })
    expect(after).toEqual({ done: false, n: 1 })
    expect((await checksOf('NETWORK_MAP_REVIEW')).map((r) => r.via)).toEqual([null, null])
    expect(await prisma.changeLog.count({ where: { type: 'PERIODIC_CHECK', after: { path: ['via'], equals: 'NETWORK_MAP' } } })).toBe(0)
  })
})
