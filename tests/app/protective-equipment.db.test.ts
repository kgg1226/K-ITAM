// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 보호설비 분류 · 보호설비 점검 줄(03-flows 26 "보호설비 점검 줄", 03-decisions 13-317 · 리뷰 R-269)
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { countOpenPeriodicChecks, createPeriodicCheck, listPeriodicChecks } from '@/core/app/record/periodic-check'
import { DEFAULT_ON, type FeatureId } from '@/core/domain/features'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import type { Ctx } from '@/core/domain/auth/ctx'
import { getAsset, updateAsset } from '@/modules/lifecycle/service'
import { asSuper } from '@/tests/ctx'
import { cleanDb } from '../db/clean'

const ON = new Set<FeatureId>([...DEFAULT_ON, 'protective-equipment'])
const OFF = new Set<FeatureId>(DEFAULT_ON)
const su: Ctx = { ...asSuper('u-super'), features: ON }
// 한국 2026-12-24 — 4분기(끝 12/31). 3분기를 마치지 않았으면 3분기 줄(기한 지남)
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

/** 보호설비 대분류(점검 주기 속성) 아래 UPS 중분류 — 속성은 물려받는다 */
async function seed() {
  const top = await prisma.classification.create({ data: { level: 1, name: '보호설비', code: 'FC' } })
  await prisma.attrDef.createMany({
    data: [
      { classId: top.id, key: 'equip_kind', label: '종류', type: 'select', options: ['UPS', '항온항습', '소화', '기타'], order: 1 },
      { classId: top.id, key: 'inspect_cycle', label: '점검 주기', type: 'select', options: ['분기', '반기', '연 1회'], order: 2 },
      { classId: top.id, key: 'last_inspected', label: '마지막 점검일', type: 'date', order: 3 },
    ],
  })
  const ups = await prisma.classification.create({ data: { level: 2, name: 'UPS', code: 'UP', parentId: top.id } })
  const pc = await prisma.classification.create({ data: { level: 1, name: '노트북', code: 'NB' } })
  // 반기 · 6/12 점검 → 다음 12/12(돌아옴, 12일 지남)
  const a1 = await prisma.asset.create({ data: { assetNo: 'FC-2024-0001', name: '전산실 UPS-1', classId: ups.id, attrs: { equip_kind: 'UPS', inspect_cycle: '반기', last_inspected: '2026-06-12' } } })
  // 분기 · 점검 기록 없음 → 돌아옴
  const a2 = await prisma.asset.create({ data: { assetNo: 'FC-2024-0002', name: '항온항습기 A', classId: top.id, attrs: { equip_kind: '항온항습', inspect_cycle: '분기' } } })
  // 연 1회 · 3/2 점검 → 다음 2027/03/02(돌아오지 않음)
  const a3 = await prisma.asset.create({ data: { assetNo: 'FC-2025-0003', name: '전산실 소화설비', classId: top.id, attrs: { equip_kind: '소화', inspect_cycle: '연 1회', last_inspected: '2026-03-02' } } })
  // 점검 주기 없음 · 폐기 · 다른 분류 — 대상 아님
  await prisma.asset.create({ data: { assetNo: 'FC-2025-0004', name: '주기 없는 설비', classId: top.id, attrs: { equip_kind: '기타' } } })
  await prisma.asset.create({ data: { assetNo: 'FC-2020-0005', name: '버린 UPS', classId: ups.id, opStatus: 'DISPOSED', attrs: { inspect_cycle: '분기' } } })
  await prisma.asset.create({ data: { assetNo: 'NB-0001', name: '노트북', classId: pc.id, attrs: { inspect_cycle: '분기' } } })
  return { top, ups, a1, a2, a3 }
}

const rowOf = async (c: Ctx = su) => (await listPeriodicChecks(c, NOW)).rows.find((r) => r.task === 'PROTECTIVE_EQUIPMENT_REVIEW')
const noTargetOf = async (c: Ctx = su) => (await listPeriodicChecks(c, NOW)).noTarget.find((n) => n.task === 'PROTECTIVE_EQUIPMENT_REVIEW')

describe('보호설비 점검 줄', () => {
  it('점검 주기를 적은 설비가 없으면 줄 대신 "대상 없음"(보호설비 없음), 있으면 주기가 돌아온 설비만 분기 줄 완료 창에', async () => {
    expect(await rowOf()).toBeUndefined()
    expect((await noTargetOf())?.reason).toBe('NONE')
    const { a1, a2 } = await seed()
    const row = await rowOf()
    expect(row?.cycle).toBe('QUARTERLY')
    expect(row?.items).toEqual([
      { assetId: a1.id, assetNo: 'FC-2024-0001', name: '전산실 UPS-1', kind: 'UPS', kindTitle: '점검 주기 반기' },
      { assetId: a2.id, assetNo: 'FC-2024-0002', name: '항온항습기 A', kind: '항온항습', kindTitle: '점검 주기 분기' },
    ])
  })

  it('기능이 꺼지면 줄도 없고 기록도 받지 않는다', async () => {
    await seed()
    await featuresOn(DEFAULT_ON)
    const off: Ctx = { ...su, features: OFF }
    expect(await rowOf(off)).toBeUndefined()
    await expect(createPeriodicCheck(off, { task: 'PROTECTIVE_EQUIPMENT_REVIEW', period: '2026-Q3', result: 'OK', memo: '' }, NOW)).rejects.toThrow(NotFound)
  })

  it('완료하면 줄마다 결과를 남기고 같은 트랜잭션에서 그 설비의 마지막 점검일을 완료일로 — 이상 있음 줄도 같다', async () => {
    const { a1, a2, a3 } = await seed()
    const period = (await rowOf())!.period
    await createPeriodicCheck(su, {
      task: 'PROTECTIVE_EQUIPMENT_REVIEW', period, result: 'OK', memo: '',
      items: [{ assetId: a1.id, result: 'OK', memo: '' }, { assetId: a2.id, result: 'ISSUE', memo: ' 필터 교체 필요 ' }],
    }, NOW)
    const saved = await prisma.periodicCheck.findFirstOrThrow({ where: { task: 'PROTECTIVE_EQUIPMENT_REVIEW', period } })
    expect(saved.result).toBe('ISSUE')
    expect(saved.items).toEqual([
      { assetId: a1.id, assetNo: 'FC-2024-0001', name: '전산실 UPS-1', kind: 'UPS', result: 'OK', memo: null },
      { assetId: a2.id, assetNo: 'FC-2024-0002', name: '항온항습기 A', kind: '항온항습', result: 'ISSUE', memo: '필터 교체 필요' },
    ])
    const attrsOf = async (id: string) => (await prisma.asset.findUniqueOrThrow({ where: { id } })).attrs as Record<string, unknown>
    expect(await attrsOf(a1.id)).toMatchObject({ last_inspected: '2026-12-24', equip_kind: 'UPS', inspect_cycle: '반기' })
    expect((await attrsOf(a2.id)).last_inspected).toBe('2026-12-24')
    // 돌아오지 않은 설비는 그대로
    expect((await attrsOf(a3.id)).last_inspected).toBe('2026-03-02')
    // 변경 이력은 정기 점검 한 줄 — 자산마다 줄을 더하지 않는다
    expect(await prisma.changeLog.count({ where: { entity: 'periodic_check', entityId: saved.id } })).toBe(1)
    expect(await prisma.changeLog.count({ where: { entity: 'asset' } })).toBe(0)
  })

  it('이번 분기에 주기가 돌아온 설비가 0대면 줄은 "대상 없음"(빈 표) — 기한 지남 · 대시보드 원에 세지 않고 기록을 받지 않는다', async () => {
    const { a1, a2 } = await seed()
    // 3분기를 마쳐 4분기 줄이 되게 하고, 돌아온 두 대를 이번 분기에 점검한 것으로
    await prisma.periodicCheck.create({ data: { task: 'PROTECTIVE_EQUIPMENT_REVIEW', period: '2026-Q3', result: 'OK', checkedBy: 'u-super', checkedAt: new Date('2026-09-30T09:00:00+09:00') } })
    for (const a of [a1, a2]) {
      const cur = (await prisma.asset.findUniqueOrThrow({ where: { id: a.id } })).attrs as Record<string, unknown>
      await prisma.asset.update({ where: { id: a.id }, data: { attrs: { ...cur, last_inspected: '2026-12-01' } } })
    }
    const row = (await rowOf())!
    expect(row.period).toBe('2026-Q4')
    expect(row.items).toEqual([])
    expect(row.overdue).toBe(false)
    const open = await countOpenPeriodicChecks(su, NOW)
    const without = await countOpenPeriodicChecks({ ...su, features: OFF }, NOW)
    expect(open).toEqual(without)
    await expect(createPeriodicCheck(su, { task: 'PROTECTIVE_EQUIPMENT_REVIEW', period: '2026-Q4', result: 'OK', memo: '', items: [] }, NOW)).rejects.toThrow(Conflict)
  })

  it('그 사이 돌아온 설비가 바뀌면 거절', async () => {
    const { a1, a2, top } = await seed()
    const period = (await rowOf())!.period
    await prisma.asset.create({ data: { assetNo: 'FC-2026-0006', name: '누수감지기', classId: top.id, attrs: { inspect_cycle: '분기' } } })
    await expect(createPeriodicCheck(su, {
      task: 'PROTECTIVE_EQUIPMENT_REVIEW', period, result: 'OK', memo: '',
      items: [{ assetId: a1.id, result: 'OK', memo: '' }, { assetId: a2.id, result: 'OK', memo: '' }],
    }, NOW)).rejects.toThrow(Conflict)
    expect(await prisma.periodicCheck.count({ where: { task: 'PROTECTIVE_EQUIPMENT_REVIEW' } })).toBe(0)
  })
})

describe('마지막 점검일 — 자동값 · n일 지남', () => {
  it('자산 수정은 마지막 점검일을 받지 않는다(원장 값 그대로)', async () => {
    const { a1 } = await seed()
    const d = await getAsset(su, a1.id)
    await updateAsset(su, {
      id: a1.id, version: d.version, name: d.name, serial: null, classId: d.classId,
      attrs: { ...d.attrs, last_inspected: '2030-01-01', equip_kind: '기타' },
      model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    } as Parameters<typeof updateAsset>[1])
    const after = (await prisma.asset.findUniqueOrThrow({ where: { id: a1.id } })).attrs as Record<string, unknown>
    expect(after).toMatchObject({ last_inspected: '2026-06-12', equip_kind: '기타' })
  })

  it('상세 — 기능이 켜졌고 다음 점검일을 넘으면 넘은 날수, 꺼지면 없음', async () => {
    const { a1, a2, a3 } = await seed()
    const today = new Date().toISOString().slice(0, 10)
    const detail = await getAsset(su, a1.id)
    // 다음 점검일 2026-12-12 — 오늘이 그 뒤이면 날수
    if (today > '2026-12-12') expect(detail.inspectOverdueDays).toBeGreaterThan(0)
    expect((await getAsset(su, a2.id)).inspectOverdueDays).toBeUndefined()
    if (today <= '2027-03-02') expect((await getAsset(su, a3.id)).inspectOverdueDays).toBeUndefined()
    expect((await getAsset({ ...su, features: OFF }, a1.id)).inspectOverdueDays).toBeUndefined()
  })
})

/** 마이그레이션 20261224121500 의 데이터 문장(R298-DATA-START ~ END)을 그대로 돌린다 */
async function runR298() {
  const sql = readFileSync(join(process.cwd(), 'prisma/migrations/20261224121500_inspect_cycle_required/migration.sql'), 'utf8')
  const data = sql.slice(sql.indexOf('-- R298-DATA-START'), sql.indexOf('-- R298-DATA-END'))
  for (const stmt of data.split(';').map((x) => x.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean)) await prisma.$executeRawUnsafe(stmt)
}

describe('점검 주기 필수 · 빈 값 채우기(03-decisions 13-354 · 리뷰 R-298)', () => {
  it('폐기 아닌 빈 값(물려받은 분류 · 빈 글 포함)은 "분기" 로 채우고 자산마다 이력 한 줄(시스템), 폐기 · 값 있는 자산 · 다른 분류는 그대로', async () => {
    const { top, ups, a1 } = await seed()
    const blankChild = await prisma.asset.create({ data: { assetNo: 'FC-2025-0006', name: '빈 글 UPS', classId: ups.id, attrs: { inspect_cycle: '  ' } } })
    const deadBlank = await prisma.asset.create({ data: { assetNo: 'FC-2019-0007', name: '버린 빈 설비', classId: top.id, opStatus: 'DISPOSED', attrs: {} } })
    const noCycle = await prisma.asset.findFirstOrThrow({ where: { assetNo: 'FC-2025-0004' } })
    await runR298()
    const cycleOf = async (id: string) => ((await prisma.asset.findUniqueOrThrow({ where: { id } })).attrs as Record<string, unknown>).inspect_cycle
    expect(await cycleOf(noCycle.id)).toBe('분기')
    expect(await cycleOf(blankChild.id)).toBe('분기')
    expect(await cycleOf(a1.id)).toBe('반기')
    expect(await cycleOf(deadBlank.id)).toBeUndefined()
    const events = await prisma.assetEvent.findMany({ where: { type: 'INSPECT_CYCLE_DEFAULT' }, orderBy: { assetId: 'asc' } })
    expect(events.map((e) => [e.assetId, e.before, e.after, e.actorId, e.source]).sort()).toEqual([
      [noCycle.id, { inspect_cycle: null }, { inspect_cycle: '분기' }, null, 'system'],
      [blankChild.id, { inspect_cycle: '  ' }, { inspect_cycle: '분기' }, null, 'system'],
    ].sort())
    // 빈 값 0 — 점검 주기를 가진 분류의 폐기 아닌 자산
    const left = await prisma.asset.findMany({ where: { classId: { in: [top.id, ups.id] }, opStatus: { not: 'DISPOSED' } } })
    expect(left.filter((a) => !String((a.attrs as Record<string, unknown>).inspect_cycle ?? '').trim())).toEqual([])
    expect((await prisma.attrDef.findFirstOrThrow({ where: { classId: top.id, key: 'inspect_cycle' } })).required).toBe(true)
    // 두 번 돌려도 줄이 늘지 않는다
    await runR298()
    expect(await prisma.assetEvent.count({ where: { type: 'INSPECT_CYCLE_DEFAULT' } })).toBe(2)
  })

  it('필수가 켜진 뒤 점검 주기를 비우면 저장을 거절한다', async () => {
    const { a1 } = await seed()
    await runR298()
    const d = await getAsset(su, a1.id)
    await expect(updateAsset(su, {
      id: a1.id, version: d.version, name: d.name, serial: null, classId: d.classId,
      attrs: { ...d.attrs, inspect_cycle: '' },
      model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    } as Parameters<typeof updateAsset>[1])).rejects.toThrow(Invalid)
  })
})
