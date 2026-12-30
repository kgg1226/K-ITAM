// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 외부 계약 보안 조항 기록 · 이어받기 · 협약서 다운로드 · 연 1회 외부자 보안 이행 점검(03-flows 44 · 26, 03-decisions 13-323 · 리뷰 R-275)
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { createPeriodicCheck, listPeriodicChecks } from '@/core/app/record/periodic-check'
import { DEFAULT_ON, type FeatureId } from '@/core/domain/features'
import { Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import type { Ctx } from '@/core/domain/auth/ctx'
import { deleteContract, getContract, getContractSecurityFile, listContracts, recordContractSecurity } from '@/modules/cost/service'
import { asCtx, asSuper } from '@/tests/ctx'
import { cleanDb } from '../db/clean'
import { kstToday, shiftDays } from '@/core/domain/day'

const ON = new Set<FeatureId>([...DEFAULT_ON, 'vendor-security'])
const su: Ctx = { ...asSuper('u-super'), features: ON }
const editor: Ctx = { ...asCtx('u-cost', { cost: 2 }), features: ON }
const viewer: Ctx = { ...asCtx('u-view', { cost: 1 }), features: ON }
const off: Ctx = { ...asSuper('u-super'), features: new Set<FeatureId>(DEFAULT_ON) }
// 한국 2026-12-24
const NOW = new Date('2026-12-24T09:00:00+09:00')
const PDF = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n')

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

const contract = (name: string, o: { cycle?: 'ANNUAL' | 'MONTHLY' | 'ONETIME'; previousId?: string; terminatedAt?: Date; archivedAt?: Date } = {}) =>
  prisma.contract.create({
    data: {
      name, vendor: '예시 공급사', cycle: o.cycle ?? 'ANNUAL', amount: 1200000, currency: 'KRW',
      startDate: new Date('2026-01-01'), endDate: new Date('2026-12-31'), months: 12,
      previousId: o.previousId ?? null, terminatedAt: o.terminatedAt ?? null, archivedAt: o.archivedAt ?? null,
    },
  })

const rowOf = async (c: Ctx = su, at: Date = NOW) => (await listPeriodicChecks(c, at)).rows.find((r) => r.task === 'VENDOR_SECURITY_REVIEW')
const noTargetOf = async (c: Ctx = su) => (await listPeriodicChecks(c, NOW)).noTarget.find((r) => r.task === 'VENDOR_SECURITY_REVIEW')

describe('보안 조항 기록(03-flows 44)', () => {
  it('cost 수정만 기록한다 — 조회는 403, 기능이 꺼지면 404. 새 줄 · 이력 한 줄', async () => {
    const c = await contract('메신저 구독')
    await expect(recordContractSecurity(viewer, { contractId: c.id, checkedOn: '2026-12-01', result: 'INCLUDED' }, NOW)).rejects.toBeInstanceOf(Forbidden)
    await expect(recordContractSecurity({ ...editor, features: off.features }, { contractId: c.id, checkedOn: '2026-12-01', result: 'INCLUDED' }, NOW)).rejects.toBeInstanceOf(NotFound)
    await recordContractSecurity(editor, { contractId: c.id, checkedOn: '2026-03-02', result: 'GENERAL' }, NOW)
    await recordContractSecurity(editor, { contractId: c.id, checkedOn: '2026-12-01', result: 'INCLUDED', file: { name: 'agreement.pdf', bytes: PDF } }, NOW)
    expect(await prisma.contractSecurity.count({ where: { contractId: c.id } })).toBe(2)
    const logs = await prisma.changeLog.findMany({ where: { entityId: c.id, type: 'CONTRACT_SECURITY' } })
    expect(logs).toHaveLength(2)
    const dto = await getContract(viewer, c.id)
    expect(dto.security?.record).toMatchObject({ checkedOn: '2026-12-01', result: 'INCLUDED', filename: 'agreement.pdf', inherited: false })
  })

  it('미래 · 해당 없음 사유 없음 · 일회 구매 · 받지 않는 형식은 400', async () => {
    const c = await contract('복합기 유지보수')
    const one = await contract('노트북 구매', { cycle: 'ONETIME' })
    await expect(recordContractSecurity(editor, { contractId: c.id, checkedOn: '2026-12-25', result: 'INCLUDED' }, NOW)).rejects.toBeInstanceOf(Invalid)
    await expect(recordContractSecurity(editor, { contractId: c.id, checkedOn: '2026-12-01', result: 'NOT_NEEDED', memo: ' ' }, NOW)).rejects.toBeInstanceOf(Invalid)
    await expect(recordContractSecurity(editor, { contractId: one.id, checkedOn: '2026-12-01', result: 'INCLUDED' }, NOW)).rejects.toBeInstanceOf(Invalid)
    await expect(recordContractSecurity(editor, {
      contractId: c.id, checkedOn: '2026-12-01', result: 'INCLUDED', file: { name: 'run.exe', bytes: new Uint8Array([0x4d, 0x5a, 0x90, 0]) },
    }, NOW)).rejects.toBeInstanceOf(Invalid)
    await recordContractSecurity(editor, { contractId: c.id, checkedOn: '2026-12-01', result: 'NOT_NEEDED', memo: '정보에 접근하지 않음' }, NOW)
    expect((await getContract(viewer, one.id)).security).toBeNull()
    expect((await getContract({ ...viewer, features: off.features }, c.id)).security).toBeNull()
  })

  it('갱신 계약은 앞 계약 기록을 이어받고, 협약서는 그 사슬에서만 내려받는다', async () => {
    const first = await contract('메신저 2025')
    const next = await contract('메신저 2026', { previousId: first.id })
    const other = await contract('다른 계약')
    const { id } = await recordContractSecurity(editor, { contractId: first.id, checkedOn: '2025-03-02', result: 'INCLUDED', file: { name: '협약서.pdf', bytes: PDF } }, NOW)
    const dto = await getContract(viewer, next.id)
    expect(dto.security?.record).toMatchObject({ id, contractId: first.id, checkedOn: '2025-03-02', inherited: true })
    expect((await getContractSecurityFile(viewer, next.id, id)).filename).toBe('협약서.pdf')
    expect((await getContractSecurityFile(viewer, first.id, id)).bytes.byteLength).toBe(PDF.byteLength)
    await expect(getContractSecurityFile(viewer, other.id, id)).rejects.toBeInstanceOf(NotFound)
    await expect(getContractSecurityFile({ ...asCtx('u-none', {}), features: ON }, first.id, id)).rejects.toBeInstanceOf(NotFound)
    await expect(getContractSecurityFile({ ...viewer, features: off.features }, first.id, id)).rejects.toBeInstanceOf(NotFound)
    // 목록도 같은 값
    const listed = await listContracts(viewer, { includeArchived: true })
    expect(listed.find((c) => c.id === next.id)?.security?.record?.inherited).toBe(true)
    expect(listed.find((c) => c.id === other.id)?.security).toEqual({ record: null })
  })

  it('계약을 지우면 기록 줄도 함께 지운다', async () => {
    const c = await contract('지울 계약')
    await recordContractSecurity(editor, { contractId: c.id, checkedOn: '2026-12-01', result: 'NONE', file: { name: 'a.pdf', bytes: PDF } }, NOW)
    await deleteContract(su, c.id)
    expect(await prisma.contractSecurity.count()).toBe(0)
  })
})

describe('외부자 보안 이행 점검 줄(03-flows 26)', () => {
  it('유효 계약이 없으면 대상 없음, 기능이 꺼지면 줄이 없다', async () => {
    await contract('노트북 구매', { cycle: 'ONETIME' })
    expect(await noTargetOf()).toMatchObject({ reason: 'NONE' })
    expect(await rowOf()).toBeUndefined()
    await contract('메신저 구독')
    expect(await rowOf(off)).toBeUndefined()
    expect(await noTargetOf(off)).toBeUndefined()
  })

  it('완료 창 표는 유효 계약을 결과별로 세고, 완료하면 같은 수를 남긴다', async () => {
    // 건수 계산(`countVendorSecurityTx`)은 실제 날짜로 1년 경과를 판정한다 — 고정한 NOW 와 섞이지 않게 이 테스트는 실행하는 날을 쓴다(05-test "날짜", 리뷰 R-350)
    const now = new Date()
    const checked = shiftDays(kstToday(now), -30)
    const a = await contract('포함 계약')
    const b = await contract('없음 계약', { cycle: 'MONTHLY' })
    await contract('기록 없는 계약')
    const old = await contract('갱신 앞 계약')
    const renewed = await contract('갱신 뒤 계약', { previousId: old.id })
    await contract('해지 계약', { terminatedAt: new Date('2026-06-30') })
    await contract('보관 계약', { archivedAt: new Date('2026-06-30') })
    await contract('일회 구매', { cycle: 'ONETIME' })
    await recordContractSecurity(editor, { contractId: a.id, checkedOn: checked, result: 'INCLUDED' }, now)
    await recordContractSecurity(editor, { contractId: b.id, checkedOn: checked, result: 'NONE' }, now)
    // 앞 계약의 2024년 확인을 이어받는다 — 1년 지남
    await recordContractSecurity(editor, { contractId: old.id, checkedOn: '2024-11-01', result: 'GENERAL' }, now)
    void renewed
    const row = (await rowOf(su, now))!
    const want = { contracts: 4, onetime: 1, included: 1, general: 1, notNeeded: 0, none: 1, unrecorded: 1, stale: 1 }
    expect(row.vendorTable).toEqual(want)
    await createPeriodicCheck(su, { task: 'VENDOR_SECURITY_REVIEW', period: row.period, result: 'ISSUE', memo: '보안 협약서 체결 요청' }, now)
    const saved = await prisma.periodicCheck.findFirstOrThrow({ where: { task: 'VENDOR_SECURITY_REVIEW', period: row.period } })
    expect(saved.counts).toEqual(want)
    // 지난해(기한 지남) 줄을 마치면 올해 줄이 미완료로 남는다 — 같은 표를 다시 미리 그린다
    const next = (await rowOf(su, now))!
    expect(next).toMatchObject({ period: String(Number(row.period) + 1), done: null })
    expect(next.vendorTable).toEqual(want)
  })
})
