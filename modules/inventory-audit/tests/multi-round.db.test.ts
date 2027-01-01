// 여러 회차에 걸친 실사 미확인(docs/flows/inventory-audit "여러 회차에 걸친 미확인", 03-decisions 13-434 · 리뷰 R-393).
// 경우마다 대시보드 "실사 미확인" 수와 자산 목록 "실사 미확인" 필터 결과를 대조하고, 조사 대상 전환과 알림이 자산당 한 번인지 확인한다.
// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { listAssets, registerAsset } from '@/modules/lifecycle/service'
import { confirmLoss, dismissLoss, reportLoss } from '@/modules/loss/service'
import {
  checkAuditByAssetNo, checkAuditItem, closeAuditRound, countUnconfirmed, createAuditRound, findOpenAuditRound, findPastAuditRound,
  listAuditRounds, runAuditEscalation,
} from '../service'
import { OLD_ADMIN, asCtx } from '@/tests/ctx'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const later = () => new Date(Date.now() + 40 * 86_400_000)

beforeEach(cleanDb)
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

async function pcs(n: number): Promise<string[]> {
  const out: string[] = []
  for (let i = 0; i < n; i += 1) {
    out.push((await registerAsset(admin, {
      name: `노트북 ${i + 1}`, serial: null, classId: null, attrs: {}, model: null,
      osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    })).id)
  }
  return out
}
const open = async () => (await findOpenAuditRound(admin, { size: 100 }))!
async function round(name: string, check: readonly string[] = []) {
  await createAuditRound(admin, { name })
  const r = await open()
  for (const item of r.items.filter((i) => check.includes(i.assetId))) await checkAuditItem(admin, { itemId: item.id })
  const now = await open()
  await closeAuditRound(admin, { roundId: now.id, version: now.version })
}
/** 대시보드 수 · 자산 목록 필터 수 */
async function counts(): Promise<[number, number]> {
  return [(await countUnconfirmed(admin)).missing, (await listAssets(admin, { auditUnchecked: true })).length]
}
const escalations = (id: string) => prisma.assetEvent.count({ where: { assetId: id, type: 'AUDIT_ESCALATE' } })
const notices = () => prisma.notificationLog.count({ where: { kind: 'AUDIT_ESCALATED' } })
const version = async (id: string) => (await prisma.asset.findUniqueOrThrow({ where: { id } })).version

describe('경우 표(리뷰 R-393 "무엇")', () => {
  it('확인하지 않고 마감 → 25 · 25', async () => {
    await pcs(25)
    await round('첫째')
    expect(await counts()).toEqual([25, 25])
  })

  it('새 회차에서 25대를 모두 확인하고 마감하면 0 · 0, 첫 회차의 유예가 만료되어도 조사 대상이 되지 않는다', async () => {
    const ids = await pcs(25)
    await round('첫째')
    await round('둘째', ids)
    expect(await counts()).toEqual([0, 0])
    // 첫 회차의 유예 중 항목도 같은 시각 · 같은 확인자의 확인함이다 — 이력은 자산마다 한 줄
    const first = await prisma.auditItem.findMany({ where: { round: { name: '첫째' } } })
    expect(first.every((i) => i.status === 'CHECKED' && i.checkedBy === 'u-admin')).toBe(true)
    expect(await prisma.assetEvent.count({ where: { assetId: ids[0], type: 'AUDIT_CHECK' } })).toBe(1)
    expect(await runAuditEscalation(later())).toEqual({ escalated: 0 })
    expect(await notices()).toBe(0)
    const [past] = await listAuditRounds(admin)
    expect(past!.items).toEqual([])
  })

  it('두 회차에서 같은 5대가 미확인이면 5 · 5 — 둘째 회차 항목은 첫 회차의 유예 마감을 쓴다', async () => {
    const ids = await pcs(8)
    const missed = ids.slice(0, 5)
    await round('첫째', ids.slice(5))
    await round('둘째', ids.slice(5))
    expect(await counts()).toEqual([5, 5])
    const items = await prisma.auditItem.findMany({ where: { assetId: missed[0], status: 'MISSING' } })
    expect(items).toHaveLength(2)
    expect(items[0]!.graceUntil!.getTime()).toBe(items[1]!.graceUntil!.getTime())
    // 유예 만료 — 자산당 한 번, 두 회차의 항목이 함께 조사 대상이 된다
    expect(await runAuditEscalation(later())).toEqual({ escalated: 5 })
    expect(await prisma.auditItem.count({ where: { assetId: { in: missed }, status: 'ESCALATED' } })).toBe(10)
    expect(await escalations(missed[0]!)).toBe(1)
    expect(await notices()).toBe(1)
  })

  it('첫 회차의 조사 대상 5대를 종결하면 둘째 회차의 유예가 만료되어도 다시 전환하지 않는다', async () => {
    const ids = await pcs(8)
    const missed = ids.slice(0, 5)
    await round('첫째', ids.slice(5))
    // 고치기 전 자료 — 둘째 회차 항목의 유예 마감이 첫 회차보다 늦다
    await round('둘째', ids.slice(5))
    const second = await prisma.auditRound.findFirstOrThrow({ where: { name: '둘째' } })
    await prisma.auditItem.updateMany({ where: { roundId: second.id }, data: { graceUntil: new Date(Date.now() + 80 * 86_400_000) } })

    expect(await runAuditEscalation(later())).toEqual({ escalated: 5 })
    for (const id of missed) await dismissLoss(admin, { assetId: id, reason: '창고에서 찾음', version: await version(id) })
    expect(await counts()).toEqual([0, 0])
    expect(await runAuditEscalation(new Date(Date.now() + 90 * 86_400_000))).toEqual({ escalated: 0 })
    expect(await escalations(missed[0]!)).toBe(1)
    expect(await notices()).toBe(1)
  })
})

describe('확인은 자산에 적용한다(13-434 ①)', () => {
  it('지난 회차의 표에서 확인하면 열린 회차의 항목도 확인된다', async () => {
    const [a, b] = await pcs(2)
    await round('첫째')
    await createAuditRound(admin, { name: '둘째' })
    const [past] = await listAuditRounds(admin)
    await checkAuditItem(admin, { itemId: past!.items.find((i) => i.assetId === a)!.id })

    const now = await open()
    expect(now.items.find((i) => i.assetId === a)!.status).toBe('CHECKED')
    expect([now.checked, now.pending]).toEqual([1, 1])
    expect(await counts()).toEqual([1, 1])
    expect(await prisma.assetEvent.count({ where: { assetId: a, type: 'AUDIT_CHECK' } })).toBe(1)
    // 자산번호로 다시 치면 "이미 확인함"
    const no = (await prisma.asset.findUniqueOrThrow({ where: { id: a } })).assetNo
    expect((await checkAuditByAssetNo(admin, { assetNo: no })).result).toBe('ALREADY')
    expect(b).toBeDefined()
  })
})

describe('보안 사고의 판정(13-434 ②)', () => {
  it('유예 중에 분실 신고 → 종결하면 미확인에서 빠지고 유예가 만료되어도 조사 대상이 되지 않는다', async () => {
    const [a, b] = await pcs(2)
    await round('첫째')
    await reportLoss(admin, { assetId: a!, reason: '신고' })
    await dismissLoss(admin, { assetId: a!, reason: '찾음', version: await version(a!) })
    expect(await counts()).toEqual([1, 1])
    const [past] = await listAuditRounds(admin)
    expect(past!.items.map((i) => i.assetId)).toEqual([b])
    expect([past!.missing, past!.total]).toEqual([1, 2])
    expect((await findPastAuditRound(admin, past!.id))!.items.map((i) => i.assetId)).toEqual([b])
    const stale = await prisma.auditItem.findFirstOrThrow({ where: { assetId: a } })
    await expect(checkAuditItem(admin, { itemId: stale.id })).rejects.toThrow('이 회차의 대상이 아닙니다.')

    expect(await runAuditEscalation(later())).toEqual({ escalated: 1 })
    expect(await escalations(a!)).toBe(0)
  })

  it('유예 중에 분실 신고 → 분실 확정해도 같다', async () => {
    const [a] = await pcs(1)
    await round('첫째')
    await reportLoss(admin, { assetId: a!, reason: '신고' })
    await confirmLoss(admin, { assetId: a!, reason: '찾지 못함', version: await version(a!) })
    expect(await counts()).toEqual([0, 0])
    expect(await runAuditEscalation(later())).toEqual({ escalated: 0 })
    expect((await prisma.auditItem.findFirstOrThrow({ where: { assetId: a } })).status).toBe('MISSING')
  })

  it('종결한 뒤 새 회차에서 다시 미확인이 되면 새 유예를 시작한다 — 지난 항목은 되살아나지 않는다', async () => {
    const [a] = await pcs(1)
    await round('첫째')
    await reportLoss(admin, { assetId: a!, reason: '신고' })
    await dismissLoss(admin, { assetId: a!, reason: '찾음', version: await version(a!) })
    // 첫 회차 항목의 유예를 이미 지난 것으로 둔다 — 되살아나면 바로 조사 대상이 된다
    await prisma.auditItem.updateMany({ where: { assetId: a }, data: { graceUntil: new Date(Date.now() - 86_400_000) } })
    await round('둘째')

    expect(await counts()).toEqual([1, 1])
    const second = await prisma.auditItem.findFirstOrThrow({ where: { assetId: a, round: { name: '둘째' } } })
    expect(second.graceUntil!.getTime()).toBeGreaterThan(Date.now() + 25 * 86_400_000)
    expect((await countUnconfirmed(admin)).nearestGraceDays).toBeGreaterThan(25)
    expect(await runAuditEscalation(new Date())).toEqual({ escalated: 0 })
    const rounds = await listAuditRounds(admin)
    expect(rounds.find((r) => r.name === '첫째')!.items).toEqual([])

    expect(await runAuditEscalation(later())).toEqual({ escalated: 1 })
    expect((await prisma.auditItem.findFirstOrThrow({ where: { assetId: a, round: { name: '첫째' } } })).status).toBe('MISSING')
    expect(await escalations(a!)).toBe(1)
  })

  it('조사 대상을 판정하지 않은 채 다음 회차에서도 미확인이면 유예 만료 때 항목만 넘기고 다시 알리지 않는다', async () => {
    const [a] = await pcs(1)
    await round('첫째')
    expect(await runAuditEscalation(later())).toEqual({ escalated: 1 })
    await round('둘째')
    expect(await runAuditEscalation(new Date(Date.now() + 80 * 86_400_000))).toEqual({ escalated: 0 })
    expect(await prisma.auditItem.count({ where: { assetId: a, status: 'ESCALATED' } })).toBe(2)
    expect(await escalations(a!)).toBe(1)
    expect(await notices()).toBe(1)
  })
})
