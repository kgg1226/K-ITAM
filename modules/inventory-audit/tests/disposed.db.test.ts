// 회차를 시작한 뒤 폐기한 자산과 판정이 끝난 조사 대상(docs/flows/inventory-audit · docs/screens/inventory-audit, 03-decisions 13-428 · 리뷰 R-385).
// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict } from '@/core/domain/errors'
import { registerAsset, runAction } from '@/modules/lifecycle/service'
import { confirmLoss, dismissLoss, listIncidents, reportLoss } from '@/modules/loss/service'
import {
  checkAuditByAssetNo, checkAuditItem, closeAuditRound, countUnconfirmed, createAuditRound, findOpenAuditRound, listAuditRounds, runAuditEscalation,
} from '../service'
import { ASSET_MANAGER, OLD_ADMIN, asCtx, asSuper } from '@/tests/ctx'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const auditor: Ctx = asCtx('u-auditor', ASSET_MANAGER)
const su: Ctx = asSuper('u-super')
const later = () => new Date(Date.now() + 40 * 86_400_000)

beforeEach(cleanDb)
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

async function pc(name: string) {
  return registerAsset(admin, {
    name, serial: null, classId: null, attrs: {}, model: null,
    osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })
}
async function dispose(id: string) {
  const a = await prisma.asset.findUniqueOrThrow({ where: { id }, select: { assetNo: true, serial: true } })
  await runAction(su, { id, action: 'DISPOSE', confirmAssetNo: a.assetNo, confirmSerial: a.serial, reason: '테스트 폐기' })
}
const open = async () => (await findOpenAuditRound(admin))!
const close = async () => { const r = await open(); return closeAuditRound(auditor, { roundId: r.id, version: r.version }) }

describe('열린 회차에서 폐기한 자산', () => {
  it('확인 전 자산을 폐기하면 대상 수에서 빠지고 title 용 제외 수가 붙는다 — 표 · 자산번호 칸 · 줄 확인도 대상 아님', async () => {
    const keep = await pc('남은 노트북')
    const gone = await pc('폐기 노트북')
    await createAuditRound(admin, { name: '연간 실사' })
    await dispose(gone.id)

    const r = await open()
    expect([r.total, r.checked, r.pending, r.excluded]).toEqual([1, 0, 1, 1])
    expect(r.items.map((i) => i.assetId)).toEqual([keep.id])
    expect(r.shown).toBe(1)
    const goneNo = (await prisma.asset.findUniqueOrThrow({ where: { id: gone.id } })).assetNo
    expect(await checkAuditByAssetNo(admin, { assetNo: goneNo })).toEqual({ result: 'NOT_TARGET' })
    const item = await prisma.auditItem.findFirstOrThrow({ where: { assetId: gone.id } })
    await expect(checkAuditItem(admin, { itemId: item.id })).rejects.toBeInstanceOf(Conflict)
  })

  it('남은 자산을 모두 확인하고 마감하면 미확인 0대로 닫히고 정기 점검 "자산 실사" 가 자동 완료된다', async () => {
    const keep = await pc('남은 노트북')
    const gone = await pc('폐기 노트북')
    await createAuditRound(admin, { name: '연간 실사' })
    await dispose(gone.id)
    await checkAuditItem(admin, { itemId: (await open()).items[0]!.id })

    expect(await close()).toEqual({ missing: 0 })
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: gone.id } })).auditUnchecked).toBe(false)
    expect(await prisma.assetEvent.count({ where: { assetId: gone.id, type: 'AUDIT_MISS' } })).toBe(0)
    expect((await prisma.periodicCheck.findMany({ where: { task: 'ASSET_AUDIT' } })).map((c) => c.via)).toEqual(['AUDIT'])
    const [past] = await listAuditRounds(admin)
    expect([past!.total, past!.missing, past!.excluded]).toEqual([1, 0, 1])
    expect((await prisma.auditItem.findFirstOrThrow({ where: { assetId: keep.id } })).status).toBe('CHECKED')
  })
})

describe('유예 중에 폐기한 자산', () => {
  it('미확인 수에서 빠지고, 유예가 만료되어도 사고 상태와 알림이 변경되지 않는다', async () => {
    const stay = await pc('남은 미확인')
    const gone = await pc('폐기 미확인')
    await createAuditRound(admin, { name: '연간 실사' })
    await close()
    expect((await countUnconfirmed(admin)).missing).toBe(2)
    await dispose(gone.id)

    expect((await countUnconfirmed(admin)).missing).toBe(1)
    const [past] = await listAuditRounds(admin)
    expect([past!.missing, past!.excluded]).toEqual([1, 1])
    expect(past!.items.map((i) => i.assetId)).toEqual([stay.id])

    expect(await runAuditEscalation(later())).toEqual({ escalated: 1 })
    const a = await prisma.asset.findUniqueOrThrow({ where: { id: gone.id } })
    expect([a.incidentStatus, a.auditUnchecked]).toEqual(['NONE', false])
    expect((await prisma.auditItem.findFirstOrThrow({ where: { assetId: gone.id } })).status).toBe('MISSING')
    const notices = await prisma.notificationLog.findMany({ where: { kind: 'AUDIT_ESCALATED' }, select: { title: true } })
    expect(notices.map((n) => n.title)).toEqual(['실사 미확인 자산 1대가 조사 대상이 되었습니다'])
    expect((await listIncidents(admin)).awaiting.map((r) => r.assetId)).toEqual([stay.id])
  })
})

describe('지난 회차의 조사 대상 — 판정 결과', () => {
  it('판정 전에는 결과가 없고, 분실 확정 · 종결 뒤에는 첫 판정이 남는다 — 이후 다른 사고가 판정되어도 변경되지 않는다', async () => {
    const lost = await pc('분실 확정')
    const found = await pc('종결')
    await createAuditRound(admin, { name: '연간 실사' })
    await close()
    await runAuditEscalation(later())
    // 유예 만료를 40일 뒤 시각으로 돌렸으므로 승격 시각이 미래다 — 판정이 승격 뒤에 온 실제 순서로 되돌린다
    await prisma.auditItem.updateMany({ where: { status: 'ESCALATED' }, data: { escalatedAt: new Date(Date.now() - 1000) } })
    const verdictOf = async (id: string) => (await listAuditRounds(admin))[0]!.items.find((i) => i.assetId === id)!.verdict

    expect(await verdictOf(lost.id)).toBeUndefined()
    const version = async (id: string) => (await prisma.asset.findUniqueOrThrow({ where: { id } })).version
    await confirmLoss(admin, { assetId: lost.id, reason: '찾지 못함', version: await version(lost.id) })
    await dismissLoss(admin, { assetId: found.id, reason: '창고에서 찾음', version: await version(found.id) })
    expect(await verdictOf(lost.id)).toBe('LOST')
    expect(await verdictOf(found.id)).toBe('CLOSED')

    // 종결한 자산에 새 사고를 신고하고 분실 확정해도 이 회차의 결과는 "종결" 그대로
    await reportLoss(admin, { assetId: found.id, reason: '다시 분실' })
    await confirmLoss(admin, { assetId: found.id, reason: '찾지 못함', version: await version(found.id) })
    expect(await verdictOf(found.id)).toBe('CLOSED')
  })
})
