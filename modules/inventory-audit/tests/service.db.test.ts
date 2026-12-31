// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Forbidden, NotFound } from '@/core/domain/errors'
import { registerAsset, runAction } from '@/modules/lifecycle/service'
import { confirmLoss, listIncidents, reportLoss } from '@/modules/loss/service'
import {
  checkAuditByAssetNo, checkAuditItem, closeAuditRound, createAuditRound, findOpenAuditRound, findPastAuditRound, listAuditRounds, runAuditEscalation,
} from '../service'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'

/** 폐기 확인(R-35) — 자산번호 · 시리얼을 다시 적고 사유를 붙여 폐기한다 */
async function disposeAsset(ctx: Parameters<typeof runAction>[0], id: string, reason = '테스트 폐기') {
  const a = await prisma.asset.findUniqueOrThrow({ where: { id }, select: { assetNo: true, serial: true } })
  return runAction(ctx, { id, action: 'DISPOSE', confirmAssetNo: a.assetNo, confirmSerial: a.serial, reason })
}


/**
 * 마감 중 자산 기록을 일부러 실패시키는 스위치 — 자산 표시 · 이력을 **쓴 뒤에** 실패해, 회차 · 항목 · 자산 · 이력이 모두
 * 함께 되돌아가는지 본다(절대 규칙 6).
 */
const missFault = vi.hoisted(() => ({ on: false }))
vi.mock('@/core/app/asset/audit', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/core/app/asset/audit')>()
  return {
    ...real,
    recordAuditMissMany: async (...args: Parameters<typeof real.recordAuditMissMany>) => {
      await real.recordAuditMissMany(...args)
      if (missFault.on) throw new Error('자산 기록 실패 (테스트가 일부러 냄)')
    },
  }
})

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const user: Ctx = asUser('u-user')

beforeEach(cleanDb)
afterEach(() => { missFault.on = false })
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

async function pc(name = '노트북') {
  return registerAsset(admin, {
    name, serial: null, classId: null, attrs: {}, model: null,
    osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })
}
const assetOf = (id: string) => prisma.asset.findUniqueOrThrow({ where: { id } })
const lastEvent = async (id: string) => (await prisma.assetEvent.findMany({ where: { assetId: id }, orderBy: { occurredAt: 'asc' } })).at(-1)!
const itemOf = async (assetId: string) => {
  const r = await findOpenAuditRound(admin)
  return r!.items.find((i) => i.assetId === assetId)!
}

describe('회차 열기 (03-flows 9)', () => {
  it('폐기되지 않은 모든 자산이 대상이 되고, 연 일이 이력에 남는다', async () => {
    const a = await pc('하나')
    const b = await pc('둘')
    const gone = await pc('폐기')
    await disposeAsset({ ...admin, role: 'SUPERADMIN' }, gone.id)

    await createAuditRound(admin, { name: '2026 연간 실사' })
    const r = (await findOpenAuditRound(admin))!
    expect(r.items.map((i) => i.assetId).sort()).toEqual([a.id, b.id].sort())
    expect(r.items.every((i) => i.status === 'PENDING')).toBe(true)
    expect(await prisma.changeLog.count({ where: { type: 'AUDIT_ROUND_OPEN' } })).toBe(1)
  })

  it('열린 회차는 하나뿐이다', async () => {
    await pc()
    await createAuditRound(admin, { name: '첫째' })
    await expect(createAuditRound(admin, { name: '둘째' })).rejects.toThrow(Conflict)
  })

  it('일반 사용자에게는 실사가 없는 것과 같다 — 404', async () => {
    await expect(findOpenAuditRound(user)).rejects.toThrow(NotFound)
    await expect(createAuditRound(user, { name: 'x' })).rejects.toThrow(NotFound)
  })
})

describe('확인과 마감', () => {
  it('확인하면 항목이 확인함이 되고 자산에 AUDIT_CHECK 가 남는다. 두 번 확인하지 않는다', async () => {
    const a = await pc()
    await createAuditRound(admin, { name: 'r' })
    const item = await itemOf(a.id)
    await checkAuditItem(admin, { itemId: item.id })
    expect((await itemOf(a.id)).status).toBe('CHECKED')
    expect((await lastEvent(a.id)).type).toBe('AUDIT_CHECK')
    await expect(checkAuditItem(admin, { itemId: item.id })).rejects.toThrow(Conflict)
  })

  it('마감하면 확인하지 못한 자산이 미확인이 되고 1개월 유예가 시작된다', async () => {
    const seen = await pc('본 것')
    const lost = await pc('못 본 것')
    await createAuditRound(admin, { name: 'r' })
    await checkAuditItem(admin, { itemId: (await itemOf(seen.id)).id })
    const r = (await findOpenAuditRound(admin))!
    const t0 = Date.now()
    expect(await closeAuditRound(admin, { roundId: r.id, version: r.version })).toEqual({ missing: 1 })

    expect((await assetOf(lost.id)).auditUnchecked).toBe(true)
    expect((await assetOf(seen.id)).auditUnchecked).toBe(false)
    expect((await lastEvent(lost.id)).type).toBe('AUDIT_MISS')
    const row = await prisma.auditItem.findFirstOrThrow({ where: { assetId: lost.id } })
    expect(row.status).toBe('MISSING')
    const days = (row.graceUntil!.getTime() - t0) / 86_400_000
    expect(days).toBeGreaterThanOrEqual(27)
    expect(days).toBeLessThanOrEqual(32)
    expect(await prisma.changeLog.count({ where: { type: 'AUDIT_ROUND_CLOSE' } })).toBe(1)
    expect(await findOpenAuditRound(admin)).toBeNull()
  })

  it('오래된 화면의 version 으로는 마감하지 않는다', async () => {
    await pc()
    await createAuditRound(admin, { name: 'r' })
    const r = (await findOpenAuditRound(admin))!
    await expect(closeAuditRound(admin, { roundId: r.id, version: r.version + 1 })).rejects.toThrow(Conflict)
    expect(await findOpenAuditRound(admin)).not.toBeNull()
  })

  it('마감 중 자산 기록이 실패하면 회차와 항목도 모두 되돌아간다 (절대 규칙 6)', async () => {
    const a = await pc('하나')
    const b = await pc('둘')
    await createAuditRound(admin, { name: 'r' })
    const r = (await findOpenAuditRound(admin))!
    const versions = [(await assetOf(a.id)).version, (await assetOf(b.id)).version]
    missFault.on = true // 자산 두 대의 표시 · 이력을 쓴 뒤 실패
    await expect(closeAuditRound(admin, { roundId: r.id, version: r.version })).rejects.toThrow(/자산 기록 실패/)
    expect((await findOpenAuditRound(admin))!.status).toBe('OPEN')
    expect((await prisma.auditItem.findMany()).every((i) => i.status === 'PENDING')).toBe(true)
    expect((await assetOf(a.id)).auditUnchecked || (await assetOf(b.id)).auditUnchecked).toBe(false)
    expect([(await assetOf(a.id)).version, (await assetOf(b.id)).version]).toEqual(versions)
    expect(await prisma.assetEvent.count({ where: { type: 'AUDIT_MISS' } })).toBe(0)
    expect(await prisma.changeLog.count({ where: { type: 'AUDIT_ROUND_CLOSE' } })).toBe(0)
  })

  it('미확인 2,000대인 회차도 마감된다 — 자산마다 표시 · 이력(이전 · 이후 값) · version 증가 (리뷰 R-380)', async () => {
    const n = 2000
    await prisma.asset.createMany({ data: Array.from({ length: n }, (_, i) => ({ assetNo: `R380-${String(i + 1).padStart(4, '0')}`, name: `노트북 ${i + 1}` })) })
    await createAuditRound(admin, { name: '대량' })
    const r = (await findOpenAuditRound(admin))!
    expect(r.total).toBe(n)
    const t = Date.now()
    await expect(closeAuditRound(admin, { roundId: r.id, version: r.version })).resolves.toEqual({ missing: n })
    // 수정 전(자산마다 저장 · 이력)에는 Prisma 기본 제한 5초를 넘겨 전체가 취소되었다
    expect(Date.now() - t).toBeLessThan(60_000)
    expect(await prisma.asset.count({ where: { auditUnchecked: true, version: 1 } })).toBe(n) // 처음 0 에서 한 번 올라감
    const events = await prisma.assetEvent.findMany({ where: { type: 'AUDIT_MISS' }, select: { assetId: true, before: true, after: true } })
    expect(events).toHaveLength(n)
    expect(new Set(events.map((e) => e.assetId)).size).toBe(n)
    const e = events[0]!
    expect((e.before as { auditUnchecked: boolean }).auditUnchecked).toBe(false)
    expect((e.after as { auditUnchecked: boolean }).auditUnchecked).toBe(true)
    expect(await prisma.auditItem.count({ where: { status: 'MISSING' } })).toBe(n)
  }, 120_000)

  it('유예 중에도 확인할 수 있고, 확인하면 표시가 내려간다', async () => {
    const a = await pc()
    await createAuditRound(admin, { name: 'r' })
    const r = (await findOpenAuditRound(admin))!
    await closeAuditRound(admin, { roundId: r.id, version: r.version })
    const [past] = await listAuditRounds(admin)
    const missing = past!.items.find((i) => i.assetId === a.id)!
    expect(missing.status).toBe('MISSING')
    expect(missing.graceDaysLeft).toBeGreaterThan(25)
    await checkAuditItem(admin, { itemId: missing.id })
    expect((await assetOf(a.id)).auditUnchecked).toBe(false)
  })
})

describe('유예 만료 → 조사 대상 (매일 03:00)', () => {
  async function closedWithMissing() {
    const a = await pc()
    await createAuditRound(admin, { name: 'r' })
    const r = (await findOpenAuditRound(admin))!
    await closeAuditRound(admin, { roundId: r.id, version: r.version })
    return a
  }
  const later = () => new Date(Date.now() + 40 * 86_400_000)

  it('유예가 지나면 조사 대상이 되고 사고 상태가 조사 중이 된다. 자동으로 분실 확정하지 않는다', async () => {
    const a = await closedWithMissing()
    expect(await runAuditEscalation(later())).toEqual({ escalated: 1 })
    const asset = await assetOf(a.id)
    expect([asset.incidentStatus, asset.auditUnchecked]).toEqual(['INVESTIGATING', true])
    const e = await lastEvent(a.id)
    expect([e.type, e.source, e.actorId]).toEqual(['AUDIT_ESCALATE', 'system', null])
    expect((await prisma.auditItem.findFirstOrThrow()).status).toBe('ESCALATED')
    expect(await prisma.notificationLog.count({ where: { kind: 'AUDIT_ESCALATED' } })).toBe(1)
  })

  it('유예가 남아 있으면 올리지 않고, 두 번 돌려도 한 번만 올린다', async () => {
    await closedWithMissing()
    expect(await runAuditEscalation(new Date())).toEqual({ escalated: 0 })
    expect(await runAuditEscalation(later())).toEqual({ escalated: 1 })
    expect(await runAuditEscalation(later())).toEqual({ escalated: 0 })
  })

  it('이미 분실 의심인 자산은 사고 상태를 그대로 두고 항목만 넘긴다', async () => {
    const a = await closedWithMissing()
    await reportLoss(admin, { assetId: a.id, reason: '신고' })
    await runAuditEscalation(later())
    expect((await assetOf(a.id)).incidentStatus).toBe('SUSPECT_LOST')
    expect((await prisma.auditItem.findFirstOrThrow()).status).toBe('ESCALATED')
  })

  it('조사 대상은 분실 처리 화면에 올라가고, 판정하면 실사 표시가 내려간다 (완료 조건 — 한 회차)', async () => {
    const a = await closedWithMissing()
    await runAuditEscalation(later())
    const { awaiting } = await listIncidents(admin)
    expect(awaiting.map((r) => [r.assetId, r.incidentStatus])).toEqual([[a.id, 'INVESTIGATING']])
    await confirmLoss(admin, { assetId: a.id, reason: '찾지 못함', version: awaiting[0]!.version })
    const asset = await assetOf(a.id)
    expect([asset.incidentStatus, asset.auditUnchecked]).toEqual(['LOST', false])
  })
})

describe('자산번호로 확인 (03-flows 9, 13-180)', () => {
  const byNo = (assetNo: string, ctx: Ctx = admin) => checkAuditByAssetNo(ctx, { assetNo })
  const pcn = async (name?: string) => assetOf((await pc(name)).id)
  const checks = (id: string) => prisma.assetEvent.count({ where: { assetId: id, type: 'AUDIT_CHECK' } })

  it('번호를 치면 줄 끝 "확인" 과 같이 확인된다 — 항목 확인함 · AUDIT_CHECK 하나', async () => {
    const a = await pcn('노트북 하나')
    await createAuditRound(admin, { name: 'r' })
    const r = await byNo(a.assetNo)
    expect(r).toMatchObject({ result: 'CHECKED', assetNo: a.assetNo, name: '노트북 하나' })
    expect(r.result === 'CHECKED' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(r.checkedAt)).toBe(true)
    expect((await itemOf(a.id)).status).toBe('CHECKED')
    expect(await checks(a.id)).toBe(1)
  })

  it('대소문자를 가리지 않고 앞뒤 공백을 뗀다', async () => {
    const a = await pcn()
    const b = await pcn()
    await createAuditRound(admin, { name: 'r' })
    expect((await byNo(a.assetNo.toLowerCase())).result).toBe('CHECKED')
    expect((await byNo(`  ${b.assetNo}\t `)).result).toBe('CHECKED')
    expect((await itemOf(b.id)).status).toBe('CHECKED')
  })

  it('이미 확인했으면 "이미 확인함" — 이력을 다시 남기지 않는다', async () => {
    const a = await pcn('둘째')
    await createAuditRound(admin, { name: 'r' })
    await checkAuditItem(admin, { itemId: (await itemOf(a.id)).id })
    expect(await byNo(a.assetNo)).toEqual({ result: 'ALREADY', assetNo: a.assetNo, name: '둘째' })
    expect(await checks(a.id)).toBe(1)
  })

  it('없는 번호 · 폐기 · 회차 뒤 등록은 한 가지 답 — 자산번호 · 이름을 싣지 않는다', async () => {
    await pcn()
    const gone = await pcn('폐기')
    await disposeAsset({ ...admin, role: 'SUPERADMIN' }, gone.id) // 폐기된 자산은 회차를 열 때 대상에 들지 않는다
    await createAuditRound(admin, { name: 'r' })
    const late = await pcn('회차 뒤')
    expect(await byNo('NOPE-0000')).toEqual({ result: 'NOT_TARGET' })
    expect(await byNo(gone.assetNo)).toEqual({ result: 'NOT_TARGET' })
    expect(await byNo(late.assetNo)).toEqual({ result: 'NOT_TARGET' })
    expect(await checks(late.id)).toBe(0)
  })

  it('지난 회차의 유예 중(MISSING) 항목도 확인된다 — 새 회차의 항목과 함께', async () => {
    const a = await pcn()
    await createAuditRound(admin, { name: '첫째' })
    const first = (await findOpenAuditRound(admin))!
    await closeAuditRound(admin, { roundId: first.id, version: first.version })
    expect((await assetOf(a.id)).auditUnchecked).toBe(true)
    await createAuditRound(admin, { name: '둘째' })

    expect((await byNo(a.assetNo)).result).toBe('CHECKED')
    const rows = await prisma.auditItem.findMany({ where: { assetId: a.id } })
    expect(rows.map((r) => r.status)).toEqual(['CHECKED', 'CHECKED'])
    expect((await assetOf(a.id)).auditUnchecked).toBe(false)
    expect((await byNo(a.assetNo)).result).toBe('ALREADY')
  })

  it('조사 대상 항목은 그대로 두고 새 회차의 아직 항목만 확인한다', async () => {
    const a = await pcn()
    await createAuditRound(admin, { name: '첫째' })
    const first = (await findOpenAuditRound(admin))!
    await closeAuditRound(admin, { roundId: first.id, version: first.version })
    await runAuditEscalation(new Date(Date.now() + 40 * 86_400_000))
    await createAuditRound(admin, { name: '둘째' })
    // 둘째 회차에는 a 가 아직(PENDING)으로 들어 있다 — 그것이 확인되고 조사 대상 항목은 그대로다
    expect((await byNo(a.assetNo)).result).toBe('CHECKED')
    expect((await prisma.auditItem.findMany({ where: { assetId: a.id } })).map((r) => r.status).sort()).toEqual(['CHECKED', 'ESCALATED'])
    expect(await checks(a.id)).toBe(1)
  })

  it('조사 대상 항목 하나뿐이고 열린 회차에 없으면 대상 아님 — 이력을 남기지 않는다', async () => {
    const a = await pcn()
    await pc('둘째 회차 대상')
    await createAuditRound(admin, { name: '첫째' })
    const first = (await findOpenAuditRound(admin))!
    await closeAuditRound(admin, { roundId: first.id, version: first.version })
    await runAuditEscalation(new Date(Date.now() + 40 * 86_400_000))
    // 회차 대상은 폐기되지 않은 자산이다(listAuditTargetIds) — 조사 대상으로 넘어간 자산도 대상에 드므로, 폐기해 둘째 회차 밖에 둔다
    await disposeAsset({ ...admin, role: 'SUPERADMIN' }, a.id)
    await createAuditRound(admin, { name: '둘째' })
    expect((await prisma.auditItem.findMany({ where: { assetId: a.id } })).map((r) => r.status)).toEqual(['ESCALATED'])

    expect(await byNo(a.assetNo)).toEqual({ result: 'NOT_TARGET' })
    expect(await checks(a.id)).toBe(0)
    expect((await prisma.auditItem.findMany({ where: { assetId: a.id } })).map((r) => r.status)).toEqual(['ESCALATED'])
  })

  it('열린 회차가 없으면 받지 않는다(화면도 칸을 그리지 않는다)', async () => {
    const a = await pcn()
    await expect(byNo(a.assetNo)).rejects.toThrow(Conflict)
  })

  it('일반 사용자에게는 404, 조회만 가진 사람에게는 403 — 번호를 떠볼 수 없다', async () => {
    const a = await pcn()
    await createAuditRound(admin, { name: 'r' })
    await expect(byNo(a.assetNo, user)).rejects.toThrow(NotFound)
    await expect(byNo(a.assetNo, asCtx('u-viewer', { asset: 1 }))).rejects.toThrow(Forbidden)
    await expect(byNo('NOPE-0000', asCtx('u-viewer', { asset: 1 }))).rejects.toThrow(Forbidden)
    expect(await checks(a.id)).toBe(0)
  })
})

describe('페이지 나눔 · 집계 조회(screens/inventory-audit "페이지 나눔", 리뷰 R-380)', () => {
  const many = (n: number) => prisma.asset.createMany({ data: Array.from({ length: n }, (_, i) => ({ assetNo: `PG-${String(i + 1).padStart(3, '0')}`, name: `노트북 ${i + 1}` })) })

  it('열린 회차는 자산번호 순으로 50건씩, 건수는 쪽 · 필터와 관계없이 회차 전체', async () => {
    await many(60)
    await createAuditRound(admin, { name: 'r' })
    const p1 = (await findOpenAuditRound(admin))!
    expect(p1.items).toHaveLength(50)
    expect(p1.items[0]!.assetNo).toBe('PG-001')
    expect([p1.total, p1.shown, p1.range.pages]).toEqual([60, 60, 2])
    const p2 = (await findOpenAuditRound(admin, { page: 2 }))!
    expect(p2.items.map((i) => i.assetNo)).toEqual(Array.from({ length: 10 }, (_, i) => `PG-0${51 + i}`))
    await checkAuditItem(admin, { itemId: p2.items[0]!.id })
    const pend = (await findOpenAuditRound(admin, { page: 2, onlyPending: true }))!
    expect([pend.checked, pend.total, pend.shown, pend.items.length]).toEqual([1, 60, 59, 9])
    // 허용하지 않은 쪽 크기는 기본 50
    expect((await findOpenAuditRound(admin, { size: 100000 }))!.items).toHaveLength(50)
  })

  it('확인은 확인 시각을 돌려준다 — 화면이 그 줄만 바꾼다', async () => {
    await pc()
    await createAuditRound(admin, { name: 'r' })
    const [item] = (await findOpenAuditRound(admin))!.items
    expect((await checkAuditItem(admin, { itemId: item!.id })).checkedAt).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
  })

  it('지난 회차는 미확인 · 조사 대상 처음 50줄과 more, 전체 보기는 같은 쪽 이동', async () => {
    await many(60)
    await createAuditRound(admin, { name: '지난' })
    const r = (await findOpenAuditRound(admin))!
    await closeAuditRound(admin, { roundId: r.id, version: r.version })
    const [past] = await listAuditRounds(admin)
    expect([past!.items.length, past!.more, past!.missing]).toEqual([50, true, 60])
    const full = (await findPastAuditRound(admin, past!.id, { page: 2 }))!
    expect([full.items.length, full.shown, full.range.page]).toEqual([10, 60, 2])
    expect(await findPastAuditRound(admin, 'not-a-uuid')).toBeNull()
    await expect(findPastAuditRound(user, past!.id)).rejects.toThrow(NotFound)
  })
})
