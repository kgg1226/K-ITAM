// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 공용 배정 · 업무환경 보안 점검 줄(03-flows 6 "공용 배정" · 13 비용 · 26 "업무환경 보안 점검 줄", 03-decisions 13-321 · 리뷰 R-273)
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { createPeriodicCheck, listPeriodicChecks } from '@/core/app/record/periodic-check'
import { DEFAULT_ON, type FeatureId } from '@/core/domain/features'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import type { Ctx } from '@/core/domain/auth/ctx'
import { getAsset, listAssetPage, listAssetQueryChoices, runAction } from '@/modules/lifecycle/service'
import { getHardwareCard } from '@/modules/cost/service'
import { deleteOrg } from '@/modules/directory/service'
import { asSuper, asUser } from '@/tests/ctx'
import { cleanDb } from '../db/clean'

const ON = new Set<FeatureId>([...DEFAULT_ON, 'workplace-check'])
const OFF = new Set<FeatureId>(DEFAULT_ON)
const su: Ctx = { ...asSuper('u-super'), features: ON }
// 한국 2026-12-24 — 4분기
const NOW = new Date('2026-12-24T09:00:00+09:00')

const featuresOn = (ids: readonly string[]) =>
  prisma.appSetting.upsert({ where: { id: 1 }, create: { id: 1, featuresOn: [...ids] }, update: { featuresOn: [...ids] } })

beforeEach(async () => {
  await cleanDb()
  await featuresOn([...ON])
})
afterEach(() => { delete process.env.ENDPOINT_PROVIDER })
afterAll(async () => {
  await cleanDb()
  await prisma.$disconnect()
})

/** 노트북(mdm 속성) · 사무기기 > 복합기 · 회의실 TV 와 공용 기기 넷(PC 둘 · 복합기 · TV), 사람 자산 하나 · 폐기 공용 하나 */
async function seed() {
  const finance = await prisma.org.create({ data: { name: '재무팀' } })
  const design = await prisma.org.create({ data: { name: '디자인팀' } })
  const person = await prisma.person.create({ data: { email: 'holder@example.com', name: '한가람', orgId: design.id } })
  const nb = await prisma.classification.create({ data: { level: 1, name: '노트북', code: 'NB' } })
  await prisma.attrDef.create({ data: { classId: nb.id, key: 'mdm', label: 'MDM 등록', type: 'boolean', order: 1 } })
  const office = await prisma.classification.create({ data: { level: 1, name: '사무기기', code: 'OF' } })
  const mfp = await prisma.classification.create({ data: { level: 2, name: '복합기', code: 'MF', parentId: office.id } })
  const tv = await prisma.classification.create({ data: { level: 2, name: '회의실 TV', code: 'TV', parentId: office.id } })
  const usb = await prisma.classification.create({ data: { level: 1, name: 'USB', code: 'US', removableMedia: true } })
  const pc1 = await prisma.asset.create({ data: { assetNo: 'NB-0001', name: '회의실 노트북', classId: nb.id, opStatus: 'IN_USE', sharedOrgId: finance.id, purchasePrice: 1_000_000n } })
  const pc2 = await prisma.asset.create({ data: { assetNo: 'NB-0002', name: '교육장 노트북', classId: nb.id, opStatus: 'IN_USE', sharedOrgId: finance.id, purchasePrice: 1_000_000n } })
  const printer = await prisma.asset.create({ data: { assetNo: 'MF-0001', name: '3층 복합기', classId: mfp.id, opStatus: 'IN_USE', sharedOrgId: finance.id, purchasePrice: 500_000n } })
  await prisma.asset.create({ data: { assetNo: 'TV-0001', name: '대회의실 TV', classId: tv.id, opStatus: 'IN_USE', sharedOrgId: design.id, purchasePrice: 300_000n } })
  await prisma.asset.create({ data: { assetNo: 'NB-0003', name: '개인 노트북', classId: nb.id, opStatus: 'IN_USE', holderId: person.id, purchasePrice: 2_000_000n } })
  // 폐기는 사용 조직을 비운다(도메인 규칙) — 폐기한 기기는 공용으로 세지 않는다
  await prisma.asset.create({ data: { assetNo: 'NB-0004', name: '버린 노트북', classId: nb.id, opStatus: 'DISPOSED' } })
  const stock = await prisma.asset.create({ data: { assetNo: 'NB-0005', name: '재고 노트북', classId: nb.id } })
  const stick = await prisma.asset.create({ data: { assetNo: 'US-0001', name: 'USB', classId: usb.id } })
  return { finance, design, person, pc1, pc2, printer, stock, stick }
}

const rowOf = async (c: Ctx = su) => (await listPeriodicChecks(c, NOW)).rows.find((r) => r.task === 'WORKPLACE_REVIEW')

describe('업무환경 보안 점검 줄', () => {
  it('공용 기기가 없어도 분기 줄 · 표는 0(대상 없음이 없다)', async () => {
    const row = (await rowOf())!
    expect(row.cycle).toBe('QUARTERLY')
    expect(row.workplaceTable).toEqual({ devices: 0, pcs: 0, printers: 0, others: 0, uncollected: null, noncompliant: null })
  })

  it('공용 PC · 복합기 · 그 밖을 나누고, 연동이 없으면 미수집 · 미준수는 null', async () => {
    await seed()
    expect((await rowOf())!.workplaceTable).toEqual({ devices: 4, pcs: 2, printers: 1, others: 1, uncollected: null, noncompliant: null })
  })

  it('PC 관리 프로그램을 연동하면 미수집(값 없음) · 미준수(암호화 꺼짐 · 준수 아님)를 센다', async () => {
    const { pc1, printer } = await seed()
    process.env.ENDPOINT_PROVIDER = 'intune'
    await prisma.endpointStatus.create({ data: { assetId: pc1.id, provider: 'INTUNE', encrypted: false, compliant: true, collectedAt: NOW } })
    // 보안 상태 값이 있으면 PC 로 센다 — 복합기 분류여도
    await prisma.endpointStatus.create({ data: { assetId: printer.id, provider: 'INTUNE', encrypted: true, compliant: true, collectedAt: NOW } })
    expect((await rowOf())!.workplaceTable).toEqual({ devices: 4, pcs: 3, printers: 0, others: 1, uncollected: 1, noncompliant: 1 })
  })

  it('완료하면 같은 트랜잭션에서 센 건수를 남긴다', async () => {
    await seed()
    const period = (await rowOf())!.period
    await createPeriodicCheck(su, { task: 'WORKPLACE_REVIEW', period, result: 'OK', memo: '' }, NOW)
    const saved = await prisma.periodicCheck.findFirstOrThrow({ where: { task: 'WORKPLACE_REVIEW', period } })
    expect(saved.counts).toEqual({ devices: 4, pcs: 2, printers: 1, others: 1, uncollected: null, noncompliant: null })
  })

  it('기능이 꺼지면 줄 · 기록이 없다(공용 배정 · 목록은 그대로)', async () => {
    await seed()
    await featuresOn(DEFAULT_ON)
    const off: Ctx = { ...su, features: OFF }
    expect(await rowOf(off)).toBeUndefined()
    await expect(createPeriodicCheck(off, { task: 'WORKPLACE_REVIEW', period: '2026-Q4', result: 'OK', memo: '' }, NOW)).rejects.toThrow(NotFound)
    expect((await listAssetPage(off, { holderIds: ['shared'] })).total).toBe(4)
  })
})

describe('공용 배정', () => {
  it('재고를 공용으로 배정하면 사용 조직만 남고 이력이 남는다 — 목록 "공용 · 조직", 상세 사용 조직', async () => {
    const { finance, stock } = await seed()
    await runAction(su, { id: stock.id, action: 'ASSIGN', sharedOrgId: finance.id }, NOW)
    const a = await prisma.asset.findUniqueOrThrow({ where: { id: stock.id } })
    expect(a).toMatchObject({ opStatus: 'IN_USE', holderId: null, sharedOrgId: finance.id })
    const ev = await prisma.assetEvent.findFirstOrThrow({ where: { assetId: stock.id, type: 'ASSIGN' } })
    expect((ev.after as { sharedOrgId: string }).sharedOrgId).toBe(finance.id)
    expect((await getAsset(su, stock.id)).sharedOrgName).toBe('재무팀')
    const row = (await listAssetPage(su, {})).rows.find((r) => r.id === stock.id)!
    expect(row.sharedOrgName).toBe('재무팀')
  })

  it('사람과 조직을 함께 · 없는 조직 · 보조저장매체는 거절한다', async () => {
    const { finance, person, stock, stick } = await seed()
    await expect(runAction(su, { id: stock.id, action: 'ASSIGN', sharedOrgId: finance.id, holderId: person.id }, NOW)).rejects.toThrow(Invalid)
    await expect(runAction(su, { id: stock.id, action: 'ASSIGN', sharedOrgId: '00000000-0000-4000-8000-000000000000' }, NOW)).rejects.toThrow(Invalid)
    await expect(runAction(su, { id: stick.id, action: 'ASSIGN', sharedOrgId: finance.id }, NOW)).rejects.toThrow(Invalid)
  })

  it('DB 도 사람과 사용 조직을 함께 두지 않는다', async () => {
    const { finance, person } = await seed()
    await expect(prisma.asset.create({ data: { assetNo: 'NB-0099', name: '둘 다', holderId: person.id, sharedOrgId: finance.id } })).rejects.toThrow()
  })

  it('공용 자산이 있는 조직은 지우지 못하고 자산은 그대로다(리뷰 385)', async () => {
    const { design, finance } = await seed()
    await expect(deleteOrg(su, finance.id)).rejects.toThrow(Conflict)
    await expect(deleteOrg(su, finance.id)).rejects.toThrow('공용 자산이 3대 있어 삭제할 수 없습니다.')
    expect(await prisma.asset.count({ where: { sharedOrgId: finance.id, opStatus: 'IN_USE' } })).toBe(3)
    expect(await prisma.org.count({ where: { id: { in: [design.id, finance.id] } } })).toBe(2)
    // DB 도 막는다(외래 키 RESTRICT) — 서비스를 거치지 않아도 사용 조직이 이력 없이 비지 않는다
    await expect(prisma.org.delete({ where: { id: finance.id } })).rejects.toThrow()
  })

  it('사용자 필터 "공용" — 공용 자산만, 사람과 함께 고르면 둘 중 하나', async () => {
    const { person } = await seed()
    expect((await listAssetQueryChoices(su)).shared).toBe(true)
    const shared = await listAssetPage(su, { holderIds: ['shared'] })
    expect(shared.rows.map((r) => r.assetNo).sort()).toEqual(['MF-0001', 'NB-0001', 'NB-0002', 'TV-0001'])
    expect((await listAssetPage(su, { holderIds: ['shared', person.id] })).total).toBe(5)
  })

  it('사용자가 숨김이면 "공용 · 조직" 도, 필터 값 "공용" 도 없다', async () => {
    await seed()
    const general = { ...asUser('u-gen'), features: ON }
    expect((await listAssetQueryChoices(general)).shared).toBe(false)
    const page = await listAssetPage(general, { holderIds: ['shared'] })
    expect(page.rows.every((r) => !('sharedOrgName' in r))).toBe(true)
    expect(page.total).toBe((await listAssetPage(general, {})).total)
  })
})

describe('하드웨어 비용 — 공용', () => {
  it('공용은 재고가 아니다 — 팀별은 사용 조직 아래 들여 쓴 "공용", 직무별은 끝의 "공용", 사용자별은 "공용 · 조직"', async () => {
    await seed()
    const card = await getHardwareCard(su, '2026-12-24')
    const team = card.tabs.find((t) => t.key === 'team')!.lines
    const at = team.findIndex((l) => l.label === '재무팀')
    expect(team[at]!.amountKrw).toBe('2500000')
    expect(team[at + 1]).toMatchObject({ label: '공용', amountKrw: '2500000', sub: true })
    expect(team.some((l) => l.label === '재고' && l.note === '2대')).toBe(true)
    const job = card.tabs.find((t) => t.key === 'job')
    if (job) expect(job.lines.find((l) => l.label === '공용')).toMatchObject({ amountKrw: '2800000', tone: null })
    const user = card.tabs.find((t) => t.key === 'user')!.lines
    expect(user.map((l) => l.label)).toEqual(expect.arrayContaining(['공용 · 재무팀', '공용 · 디자인팀', '한가람']))
  })
})
