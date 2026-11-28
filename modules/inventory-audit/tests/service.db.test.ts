// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, NotFound } from '@/core/domain/errors'
import { registerAsset, runAction } from '@/modules/lifecycle/service'
import { confirmLoss, listIncidents, reportLoss } from '@/modules/loss/service'
import {
  checkAuditItem, closeAuditRound, createAuditRound, findOpenAuditRound, listAuditRounds, runAuditEscalation,
} from '../service'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'

/** 폐기 확인(R-35) — 자산번호 · 시리얼을 다시 적고 사유를 붙여 폐기한다 */
async function disposeAsset(ctx: Parameters<typeof runAction>[0], id: string, reason = '시험 폐기') {
  const a = await prisma.asset.findUniqueOrThrow({ where: { id }, select: { assetNo: true, serial: true } })
  return runAction(ctx, { id, action: 'DISPOSE', confirmAssetNo: a.assetNo, confirmSerial: a.serial, reason })
}


/** 마감 중 자산 기록을 일부러 실패시키는 스위치 — 회차·항목도 함께 되돌아가는지 본다(절대 규칙 6). */
const missFault = vi.hoisted(() => ({ after: -1, calls: 0 }))
vi.mock('@/core/app/asset/audit', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/core/app/asset/audit')>()
  return {
    ...real,
    recordAuditMiss: async (...args: Parameters<typeof real.recordAuditMiss>) => {
      missFault.calls += 1
      if (missFault.after >= 0 && missFault.calls > missFault.after) throw new Error('자산 기록 실패 (테스트가 일부러 냄)')
      return real.recordAuditMiss(...args)
    },
  }
})

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const user: Ctx = asUser('u-user')

beforeEach(cleanDb)
afterEach(() => { missFault.after = -1; missFault.calls = 0 })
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
    missFault.after = 1 // 두 번째 자산에서 실패
    await expect(closeAuditRound(admin, { roundId: r.id, version: r.version })).rejects.toThrow(/자산 기록 실패/)
    expect((await findOpenAuditRound(admin))!.status).toBe('OPEN')
    expect((await prisma.auditItem.findMany()).every((i) => i.status === 'PENDING')).toBe(true)
    expect((await assetOf(a.id)).auditUnchecked || (await assetOf(b.id)).auditUnchecked).toBe(false)
  })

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
