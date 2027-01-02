// 실사 자동 확인(docs/flows/inventory-audit "자동 확인", 03-decisions 13-469 · 리뷰 R-435) — 테스트 항목은
// docs/design/mockup/audit-auto-0102/README.md "테스트 항목". DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict } from '@/core/domain/errors'
import { registerAsset, runAction } from '@/modules/lifecycle/service'
import { confirmLoss, reportLoss } from '@/modules/loss/service'
import {
  checkAuditItem, closeAuditRound, countUnconfirmed, createAuditRound, findOpenAuditRound, runAuditAutoCheck,
} from '../service'
import { OLD_ADMIN, asCtx, asSuper } from '@/tests/ctx'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const su: Ctx = asSuper('u-super')
const DAY = 86_400_000

beforeEach(async () => {
  await cleanDb()
  process.env.ENDPOINT_PROVIDER = 'intune'
})
afterEach(() => { delete process.env.ENDPOINT_PROVIDER })
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

async function pc(name: string): Promise<string> {
  return (await registerAsset(admin, {
    name, serial: null, classId: null, attrs: {}, model: null,
    osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })).id
}
/** PC 관리 프로그램의 상태 행 — `seen` 은 마지막 접속 */
async function seen(assetId: string, at: Date | null, provider = 'INTUNE') {
  await prisma.endpointStatus.upsert({
    where: { assetId },
    create: { assetId, provider, lastSeenAt: at, collectedAt: new Date() },
    update: { provider, lastSeenAt: at },
  })
}
const open = async () => (await findOpenAuditRound(admin, { size: 100 }))!
const itemOf = (assetId: string) => prisma.auditItem.findFirstOrThrow({ where: { assetId, round: { status: 'OPEN' } } })
const checks = (assetId: string) => prisma.assetEvent.findMany({ where: { assetId, type: 'AUDIT_CHECK' } })
async function close() {
  const r = await open()
  return closeAuditRound(admin, { roundId: r.id, version: r.version })
}

describe('대상 — 회차를 시작한 시각의 7일 전 이후에 접속한 기기', () => {
  it('7일 전은 확인하고 그 직전 · 접속 기록 없음 · 상태 행 없음은 확인하지 않는다', async () => {
    const [edge, before, none, noRow] = [await pc('경계'), await pc('직전'), await pc('기록 없음'), await pc('행 없음')]
    const start = Date.now()
    await seen(edge, new Date(start - 7 * DAY + 60_000))
    await seen(before, new Date(start - 7 * DAY - 60_000))
    await seen(none, null)
    void noRow
    await createAuditRound(admin, { name: '연간 실사' })
    const r = await open()
    expect([r.total, r.checked, r.auto]).toEqual([4, 1, 1])
    const e = await itemOf(edge)
    expect([e.status, e.checkedBy, e.autoProvider]).toEqual(['CHECKED', null, 'INTUNE'])
    expect(e.autoSeenAt!.getTime()).toBe(start - 7 * DAY + 60_000)
    expect(r.items.find((i) => i.assetId === edge)!.auto).toEqual({ provider: 'INTUNE', seenOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })
    for (const id of [before, none, noRow]) expect((await itemOf(id)).status).toBe('PENDING')
    // 이력은 수행자 없는 시스템 한 줄
    const [ev] = await checks(edge)
    expect([ev!.actorId, ev!.source]).toEqual([null, 'system'])
  })

  it('공급자를 설정하지 않았거나 다른 공급자의 기록이면 확인하지 않는다 — 화면 값도 이전과 같다', async () => {
    const a = await pc('노트북')
    await seen(a, new Date())
    delete process.env.ENDPOINT_PROVIDER
    await createAuditRound(admin, { name: '연간 실사' })
    expect((await itemOf(a)).status).toBe('PENDING')
    expect((await open()).auto).toBe(0)
    process.env.ENDPOINT_PROVIDER = 'jamf'
    expect(await runAuditAutoCheck()).toEqual({ checked: 0 })
    process.env.ENDPOINT_PROVIDER = 'intune'
    expect(await runAuditAutoCheck()).toEqual({ checked: 1 })
  })
})

describe('제외', () => {
  it('사고 상태가 NONE 이 아닌 자산 · 분실 확정 · 폐기한 자산 · 마감한 회차', async () => {
    const [sus, lost, gone, late] = [await pc('분실 의심'), await pc('분실 확정'), await pc('폐기'), await pc('마감 뒤')]
    await createAuditRound(admin, { name: '연간 실사' })
    await reportLoss(admin, { assetId: sus, reason: '신고' })
    await reportLoss(admin, { assetId: lost, reason: '신고' })
    await confirmLoss(su, { assetId: lost, reason: '확정', version: (await prisma.asset.findUniqueOrThrow({ where: { id: lost } })).version })
    const g = await prisma.asset.findUniqueOrThrow({ where: { id: gone } })
    await runAction(su, { id: gone, action: 'DISPOSE', confirmAssetNo: g.assetNo, confirmSerial: g.serial, reason: '테스트 폐기' })
    for (const id of [sus, lost, gone]) await seen(id, new Date())
    expect(await runAuditAutoCheck()).toEqual({ checked: 0 })
    for (const id of [sus, lost, gone]) expect((await itemOf(id)).status).toBe('PENDING')

    await close()
    await seen(late, new Date())
    expect(await runAuditAutoCheck()).toEqual({ checked: 0 })
    expect((await prisma.auditItem.findFirstOrThrow({ where: { assetId: late } })).status).toBe('MISSING')
  })
})

describe('회차 시작과 매일 작업', () => {
  it('회차 시작 때와 매일 작업의 결과가 같고, 작업을 두 번 실행해도 이력이 중복되지 않는다', async () => {
    const [x, y] = [await pc('노트북 1'), await pc('노트북 2')]
    const t = new Date(Date.now() - DAY)
    await seen(x, t)
    await createAuditRound(admin, { name: '연간 실사' })
    await seen(y, t)
    expect(await runAuditAutoCheck()).toEqual({ checked: 1 })
    expect(await runAuditAutoCheck()).toEqual({ checked: 0 })
    const [ix, iy] = [await itemOf(x), await itemOf(y)]
    const shape = (i: typeof ix) => [i.status, i.checkedBy, i.autoProvider, i.autoSeenAt?.getTime(), i.graceUntil]
    expect(shape(ix)).toEqual(shape(iy))
    expect((await checks(x)).length).toBe(1)
    expect((await checks(y)).length).toBe(1)
    expect((await open()).auto).toBe(2)
  })

  it('사람이 먼저 확인한 항목의 확인자와 시각을 덮어쓰지 않는다', async () => {
    const a = await pc('노트북')
    await createAuditRound(admin, { name: '연간 실사' })
    const item = await itemOf(a)
    await checkAuditItem(admin, { itemId: item.id })
    const before = await itemOf(a)
    await seen(a, new Date())
    expect(await runAuditAutoCheck()).toEqual({ checked: 0 })
    const after = await itemOf(a)
    expect([after.checkedBy, after.checkedAt!.getTime(), after.autoProvider]).toEqual(['u-admin', before.checkedAt!.getTime(), null])
    expect((await checks(a)).length).toBe(1)
    expect((await open()).auto).toBe(0)
  })

  it('작업과 사람의 확인이 동시에 일어나도 이력은 한 줄이다', async () => {
    const ids = await Promise.all(Array.from({ length: 20 }, (_, i) => pc(`노트북 ${i + 1}`)))
    await createAuditRound(admin, { name: '연간 실사' })
    for (const id of ids) await seen(id, new Date())
    const items = await Promise.all(ids.map(itemOf))
    const human = Promise.allSettled(items.map((i) => checkAuditItem(admin, { itemId: i.id })))
    const job = runAuditAutoCheck()
    const [res] = await Promise.all([human, job])
    for (const r of res) if (r.status === 'rejected') expect(r.reason).toBeInstanceOf(Conflict)
    for (const id of ids) {
      expect((await checks(id)).length).toBe(1)
      const it = await itemOf(id)
      expect(it.status).toBe('CHECKED')
      // 확인자가 있으면 사람, 없으면 자동 — 둘이 섞이지 않는다
      expect(it.checkedBy === null).toBe(it.autoProvider !== null)
    }
  })
})

describe('지난 회차 · 마감 · 정기 점검', () => {
  it('지난 회차의 MISSING 항목이 함께 확인되고 실사 미확인 표시가 해제된다(13-434)', async () => {
    const a = await pc('노트북')
    await createAuditRound(admin, { name: '첫째' })
    await close()
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: a } })).auditUnchecked).toBe(true)
    expect((await countUnconfirmed(admin)).missing).toBe(1)
    await seen(a, new Date())
    await createAuditRound(admin, { name: '둘째' })
    const items = await prisma.auditItem.findMany({ where: { assetId: a } })
    expect(items.map((i) => [i.status, i.autoProvider, i.graceUntil])).toEqual([['CHECKED', 'INTUNE', null], ['CHECKED', 'INTUNE', null]])
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: a } })).auditUnchecked).toBe(false)
    expect((await countUnconfirmed(admin)).missing).toBe(0)
    expect((await checks(a)).length).toBe(1)
  })

  it('전체가 자동으로 확인된 회차는 마감할 수 있고 정기 점검 "자산 실사" 가 자동 완료된다(13-385)', async () => {
    const ids = [await pc('노트북 1'), await pc('노트북 2')]
    for (const id of ids) await seen(id, new Date())
    await createAuditRound(admin, { name: '연간 실사' })
    const r = await open()
    expect([r.total, r.checked, r.pending, r.auto]).toEqual([2, 2, 0, 2])
    expect(await close()).toEqual({ missing: 0 })
    expect((await prisma.periodicCheck.findMany({ where: { task: 'ASSET_AUDIT' } })).map((c) => c.via)).toEqual(['AUDIT'])
  })
})

describe('정렬 — 확인하지 않은 자산 먼저, 화면을 연 시각 이전에 확인한 자산은 뒤', () => {
  it('연 시각 뒤에 확인한 줄은 자리가 그대로다', async () => {
    const ids = [await pc('노트북 1'), await pc('노트북 2'), await pc('노트북 3')]
    await seen(ids[0]!, new Date())
    await createAuditRound(admin, { name: '연간 실사' })
    const at = new Date()
    const first = (await findOpenAuditRound(admin, { size: 100, at }))!
    const nos = first.items.map((i) => i.assetId)
    expect(nos).toEqual([ids[1], ids[2], ids[0]])
    await checkAuditItem(admin, { itemId: first.items[0]!.id })
    expect((await findOpenAuditRound(admin, { size: 100, at }))!.items.map((i) => i.assetId)).toEqual(nos)
    // 새 시각으로 열면 확인한 줄이 뒤로 간다
    expect((await findOpenAuditRound(admin, { size: 100, at: new Date() }))!.items.map((i) => i.assetId)).toEqual([ids[2], ids[0], ids[1]])
  })
})

describe('규모', () => {
  it('자산 5,000대 — 회차 시작(자동 확인 포함)의 소요 시간', async () => {
    const now = new Date()
    const rows = Array.from({ length: 5000 }, (_, i) => ({
      assetNo: `AUTO-${String(i).padStart(5, '0')}`, name: `노트북 ${i}`, opStatus: 'IN_USE' as const,
    }))
    await prisma.asset.createMany({ data: rows })
    const assets = await prisma.asset.findMany({ where: { assetNo: { startsWith: 'AUTO-' } }, select: { id: true } })
    // 대부분의 기기가 서로 다른 시각에 보고한다
    await prisma.endpointStatus.createMany({
      data: assets.slice(0, 4000).map((a, i) => ({ assetId: a.id, provider: 'INTUNE', lastSeenAt: new Date(now.getTime() - i * 1000), collectedAt: now })),
    })
    const t0 = performance.now()
    await createAuditRound(admin, { name: '연간 실사' })
    const ms = performance.now() - t0
    console.info(`회차 시작 5,000대 · 자동 확인 4,000대: ${Math.round(ms)}ms`)
    const r = (await findOpenAuditRound(admin, { size: 50 }))!
    expect([r.total, r.checked, r.auto]).toEqual([5000, 4000, 4000])
    expect(ms).toBeLessThan(60_000)
  }, 120_000)
})
