// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 보안 위반 조치 · 반기 보안 위반 조치 검토(03-flows 46 · 26, 03-decisions 13-325 · 리뷰 R-277)
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { createPeriodicCheck, listPeriodicChecks } from '@/core/app/record/periodic-check'
import { DEFAULT_ON, type FeatureId } from '@/core/domain/features'
import { Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import type { Ctx } from '@/core/domain/auth/ctx'
import { countViolations, listViolations, recordViolationAction, runViolationSync } from '@/modules/loss/service'
import { asCtx, asSuper } from '@/tests/ctx'
import { cleanDb } from '../db/clean'

const ON = new Set<FeatureId>([...DEFAULT_ON, 'violation-action'])
const OFF = new Set<FeatureId>(DEFAULT_ON)
const NOW = new Date('2026-12-24T09:00:00+09:00')
const day = (d: string) => new Date(`${d}T00:00:00.000Z`)
const featuresOn = (ids: readonly string[]) =>
  prisma.appSetting.upsert({ where: { id: 1 }, create: { id: 1, featuresOn: [...ids] }, update: { featuresOn: [...ids] } })

const judge: Ctx = { ...asCtx('u-judge', { asset: 1, loss: 2, directory: 1 }), features: ON }
const reader: Ctx = { ...asCtx('u-reader', { asset: 1, loss: 1, directory: 1 }), features: ON }
const nobody: Ctx = { ...asCtx('u-nobody', { asset: 1 }), features: ON }

beforeEach(async () => {
  await cleanDb()
  await featuresOn([...ON])
})
afterEach(() => {
  delete process.env.ENDPOINT_PROVIDER
  delete process.env.VIOLATION_ACTION_DAYS
})
afterAll(async () => {
  await cleanDb()
  await prisma.$disconnect()
})

/** 반입 지연 · 반납 지연 · 미준수 PC · 서약 없는 신입 · 교육 1년 지난 오래된 사람 · 문제없는 사람 */
async function seed() {
  const old = new Date('2025-01-02T00:00:00Z')
  const holder = await prisma.person.create({ data: { email: 'va-holder@example.com', name: '한서윤', status: 'ACTIVE' } })
  await prisma.securityPledge.create({ data: { personId: holder.id, signedOn: day('2026-01-05'), createdBy: 'seed' } })
  await prisma.trainingCompletion.create({ data: { personId: holder.id, completedOn: day('2026-11-01'), createdBy: 'seed' } })
  const fresh = await prisma.person.create({ data: { email: 'va-fresh@example.com', name: '오지후', status: 'ACTIVE' } })
  const lapsed = await prisma.person.create({ data: { email: 'va-lapsed@example.com', name: '배하린', status: 'ACTIVE', createdAt: old } })
  await prisma.securityPledge.create({ data: { personId: lapsed.id, signedOn: day('2025-01-05'), createdBy: 'seed' } })
  await prisma.trainingCompletion.create({ data: { personId: lapsed.id, completedOn: day('2025-03-01'), createdBy: 'seed' } })
  const left = await prisma.person.create({ data: { email: 'va-left@example.com', name: '퇴사자', status: 'LEFT' } })
  const carry = await prisma.asset.create({ data: { assetNo: 'VA-0001', name: '수리 맡긴 서버', carryInDueAt: day('2026-12-10') } })
  const loan = await prisma.asset.create({ data: { assetNo: 'VA-0002', name: 'USB 메모리', opStatus: 'IN_USE', holderId: holder.id, loanDueAt: day('2026-12-01') } })
  const soon = await prisma.asset.create({ data: { assetNo: 'VA-0003', name: '아직 기한 전', carryInDueAt: day('2026-12-24') } })
  const pc = await prisma.asset.create({ data: { assetNo: 'VA-0004', name: '노트북', opStatus: 'IN_USE', holderId: holder.id } })
  await prisma.endpointStatus.create({ data: { assetId: pc.id, provider: 'INTUNE', encrypted: false, compliant: true, collectedAt: NOW } })
  return { holder, fresh, lapsed, left, carry, loan, soon, pc }
}

describe('수집 작업', () => {
  it('지금 위반인 대상마다 열린 줄 하나 — 반입 · 반납은 예정일 다음 날, 사람은 수집한 날. 연동이 없으면 PC 보안은 보지 않는다', async () => {
    const s = await seed()
    expect(await runViolationSync(NOW)).toEqual({ opened: 4, closed: 0 })
    const rows = await prisma.violationCase.findMany({ orderBy: { kind: 'asc' } })
    const got = rows.map((r) => [r.kind, r.assetId ?? r.personId, r.detectedOn.toISOString().slice(0, 10)]).sort()
    expect(got).toEqual([
      ['CARRY_OVERDUE', s.carry.id, '2026-12-11'],
      ['LOAN_OVERDUE', s.loan.id, '2026-12-02'],
      ['PLEDGE_TRAINING', s.fresh.id, '2026-12-24'],
      ['PLEDGE_TRAINING', s.lapsed.id, '2026-12-24'],
    ].sort())
    // 두 번 돌려도 줄이 늘지 않는다
    expect(await runViolationSync(NOW)).toEqual({ opened: 0, closed: 0 })
    // 연동하면 PC 보안 미준수가 열린다
    process.env.ENDPOINT_PROVIDER = 'intune'
    expect(await runViolationSync(NOW)).toEqual({ opened: 1, closed: 0 })
    expect(await prisma.violationCase.count({ where: { kind: 'ENDPOINT', assetId: s.pc.id, resolvedAt: null } })).toBe(1)
  })

  it('풀리면 닫고, 다시 위반이 되면 새 줄 — 연동을 끄면 PC 보안 줄은 닫지 않는다', async () => {
    const s = await seed()
    process.env.ENDPOINT_PROVIDER = 'intune'
    await runViolationSync(NOW)
    await prisma.asset.update({ where: { id: s.carry.id }, data: { carryInDueAt: null } })
    delete process.env.ENDPOINT_PROVIDER
    const later = new Date('2026-12-24T10:00:00+09:00')
    expect(await runViolationSync(later)).toEqual({ opened: 0, closed: 1 })
    const closed = await prisma.violationCase.findFirstOrThrow({ where: { kind: 'CARRY_OVERDUE' } })
    expect([closed.resolvedAt?.toISOString(), closed.openKey]).toEqual([later.toISOString(), null])
    expect(await prisma.violationCase.count({ where: { kind: 'ENDPOINT', resolvedAt: null } })).toBe(1)
    await prisma.asset.update({ where: { id: s.carry.id }, data: { carryInDueAt: day('2026-12-20') } })
    expect(await runViolationSync(later)).toEqual({ opened: 1, closed: 0 })
    expect(await prisma.violationCase.count({ where: { kind: 'CARRY_OVERDUE' } })).toBe(2)
  })
})

describe('조치 필요 탭 · 조치 기록', () => {
  async function ready() {
    const s = await seed()
    await runViolationSync(NOW)
    return s
  }

  it('기준 일수(기본 7)를 채운 열린 줄만, 오래된 순 — 사람 줄은 지금 사유', async () => {
    const s = await ready()
    const v = await listViolations(reader, {}, NOW)
    expect(v.days).toBe(7)
    expect(v.open.map((r) => [r.kind, r.days])).toEqual([['LOAN_OVERDUE', 22], ['CARRY_OVERDUE', 13]])
    expect(v.canAct).toBe(false)
    // 30일 뒤면 사람 줄도 올라온다
    const later = await listViolations(reader, {}, new Date('2027-01-05T09:00:00+09:00'))
    const people = later.open.filter((r) => r.target.type === 'person').map((r) => r.target)
    expect(people).toEqual(expect.arrayContaining([
      expect.objectContaining({ personId: s.fresh.id, reasons: ['pledge'] }),
      expect.objectContaining({ personId: s.lapsed.id, reasons: ['training'] }),
    ]))
    // 주소 조건(13-360 ④) — 종류 · 탐지일 범위
    expect((await listViolations(reader, { kind: 'CARRY_OVERDUE' }, NOW)).open.map((r) => r.kind)).toEqual(['CARRY_OVERDUE'])
    expect((await listViolations(reader, { kind: 'LOAN_OVERDUE', from: '2026-12-01', to: '2026-12-01' }, NOW)).open).toEqual([])
    expect((await listViolations(reader, { kind: 'LOAN_OVERDUE', from: '2026-07-01', to: '2026-12-31' }, NOW)).open.map((r) => r.days)).toEqual([22])
    // 설치처 설정값
    process.env.VIOLATION_ACTION_DAYS = '20'
    expect((await listViolations(reader, {}, NOW)).open.map((r) => r.kind)).toEqual(['LOAN_OVERDUE'])
    expect(await countViolations(reader, NOW)).toBe(1)
  })

  it('조치 기록 — 줄은 남고 조치 칸이 바뀌며 변경 이력에 한 줄. 해당 없음은 사유 필수 · 최근 처리로', async () => {
    const s = await ready()
    const loan = await prisma.violationCase.findFirstOrThrow({ where: { assetId: s.loan.id } })
    await recordViolationAction(judge, loan.id, { action: 'NOTICE', actionOn: '2026-12-18', memo: '메일 안내' }, NOW)
    let v = await listViolations(judge, {}, NOW)
    expect(v.open.find((r) => r.id === loan.id)).toMatchObject({ action: 'NOTICE', actionOn: '2026-12-18', memo: '메일 안내' })
    const log = await prisma.changeLog.findFirstOrThrow({ where: { entity: 'violation_case', entityId: loan.id } })
    expect([log.type, log.label, log.before]).toEqual(['VIOLATION_ACTION', '매체 반납 지남 · VA-0002', null])
    expect(log.after).toEqual({ action: 'NOTICE', actionOn: '2026-12-18', memo: '메일 안내' })

    const carry = await prisma.violationCase.findFirstOrThrow({ where: { assetId: s.carry.id } })
    await expect(recordViolationAction(judge, carry.id, { action: 'NOT_APPLICABLE', actionOn: '2026-12-20', memo: ' ' }, NOW)).rejects.toThrow(Invalid)
    await expect(recordViolationAction(judge, carry.id, { action: 'NOTICE', actionOn: '2026-12-25' }, NOW)).rejects.toThrow(Invalid)
    await recordViolationAction(judge, carry.id, { action: 'NOT_APPLICABLE', actionOn: '2026-12-20', memo: '반입 연장 승인 확인' }, NOW)
    v = await listViolations(judge, {}, NOW)
    expect(v.open.map((r) => r.id)).toEqual([loan.id])
    expect(v.recent.map((r) => [r.id, r.closed])).toEqual([[carry.id, { how: 'NOT_APPLICABLE', on: '2026-12-20' }]])
    expect(await countViolations(judge, NOW)).toBe(1)
    // 해당 없음 줄은 위반이 풀리기 전까지 새 줄을 만들지 않는다
    expect(await runViolationSync(NOW)).toEqual({ opened: 0, closed: 0 })
    // 13-360 ② — 최근 처리의 해당 없음 줄을 다른 조치로 다시 기록하면 탭으로 돌아오고, 이전 기록은 변경 이력 before 로 남는다
    await recordViolationAction(judge, carry.id, { action: 'HR_NOTIFIED', actionOn: '2026-12-22', memo: '' }, NOW)
    v = await listViolations(judge, {}, NOW)
    expect(v.open.map((r) => r.id).sort()).toEqual([loan.id, carry.id].sort())
    expect(v.recent).toEqual([])
    const again = await prisma.changeLog.findMany({ where: { entity: 'violation_case', entityId: carry.id }, orderBy: { at: 'asc' } })
    expect(again.map((l) => l.before)).toEqual([null, { action: 'NOT_APPLICABLE', actionOn: '2026-12-20', memo: '반입 연장 승인 확인' }])
  })

  it('권한 · 기능 — 보기는 loss 조회, 기록은 loss 수정, 기능이 꺼지면 없다. 닫힌 줄은 받지 않는다', async () => {
    const s = await ready()
    const loan = await prisma.violationCase.findFirstOrThrow({ where: { assetId: s.loan.id } })
    await expect(listViolations(nobody, {}, NOW)).rejects.toThrow(NotFound)
    expect(await countViolations(nobody, NOW)).toBe(0)
    await expect(recordViolationAction(reader, loan.id, { action: 'NOTICE', actionOn: '2026-12-20' }, NOW)).rejects.toThrow(Forbidden)
    const off: Ctx = { ...judge, features: OFF }
    await expect(listViolations(off, {}, NOW)).rejects.toThrow(NotFound)
    await expect(recordViolationAction(off, loan.id, { action: 'NOTICE', actionOn: '2026-12-20' }, NOW)).rejects.toThrow(NotFound)
    expect(await countViolations(off, NOW)).toBe(0)
    await prisma.asset.update({ where: { id: s.loan.id }, data: { loanDueAt: null } })
    await runViolationSync(NOW)
    await expect(recordViolationAction(judge, loan.id, { action: 'NOTICE', actionOn: '2026-12-20' }, NOW)).rejects.toThrow(Invalid)
    expect((await listViolations(judge, {}, NOW)).recent.find((r) => r.id === loan.id)?.closed).toEqual({ how: 'RESOLVED', on: '2026-12-24' })
  })
})

describe('반기 보안 위반 조치 검토', () => {
  // 대상 반기는 끝난 반기 — 2026/12/24 이면 2026 상반기
  const rowOf = async (c: Ctx) => (await listPeriodicChecks(c, NOW)).rows.find((r) => r.task === 'VIOLATION_REVIEW')

  it('완료 창 표 — 그 반기에 탐지되어 기준을 채운 줄의 종류별 탐지 · 조치, 완료 기록에 같은 건수. 기능이 꺼지면 줄이 없다', async () => {
    const s = await seed()
    const at = (d: string) => new Date(`${d}T09:00:00+09:00`)
    await prisma.violationCase.createMany({
      data: [
        { kind: 'LOAN_OVERDUE', assetId: s.loan.id, detectedOn: day('2026-02-01'), resolvedAt: at('2026-03-01'), action: 'EXPLAINED', actionOn: day('2026-02-10') },
        { kind: 'CARRY_OVERDUE', assetId: s.carry.id, detectedOn: day('2026-05-01'), resolvedAt: at('2026-06-01') },
        // 기준(7일) 전에 풀림 — 세지 않는다
        { kind: 'CARRY_OVERDUE', assetId: s.soon.id, detectedOn: day('2026-06-01'), resolvedAt: at('2026-06-03') },
        { kind: 'PLEDGE_TRAINING', personId: s.fresh.id, openKey: `PLEDGE_TRAINING:${s.fresh.id}`, detectedOn: day('2026-06-20'), action: 'NOT_APPLICABLE', actionOn: day('2026-06-25'), memo: '휴직' },
        // 다음 반기 — 세지 않는다
        { kind: 'ENDPOINT', assetId: s.pc.id, openKey: `ENDPOINT:${s.pc.id}`, detectedOn: day('2026-07-01') },
      ],
    })
    const su: Ctx = { ...asSuper('u-super'), features: ON }
    const row = await rowOf(su)
    expect(row?.period).toBe('2026-H1')
    const want = {
      ENDPOINT: { detected: 0, acted: 0 },
      CARRY_OVERDUE: { detected: 1, acted: 0 },
      LOAN_OVERDUE: { detected: 1, acted: 1 },
      PLEDGE_TRAINING: { detected: 1, acted: 1 },
    }
    expect(row?.violationTable?.violations).toEqual(want)
    await createPeriodicCheck(su, { task: 'VIOLATION_REVIEW', period: '2026-H1', result: 'ISSUE', memo: '반입 지연 1건 미조치' }, NOW)
    const saved = await prisma.periodicCheck.findFirstOrThrow({ where: { task: 'VIOLATION_REVIEW' } })
    expect(saved.counts).toEqual({ violations: want })

    await featuresOn([...OFF])
    expect(await rowOf({ ...su, features: OFF })).toBeUndefined()
  })
})
