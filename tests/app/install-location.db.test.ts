// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 설치 위치 목록 · 설치 위치 현행화 줄(03-flows 26 "설치 위치 목록 · 설치 위치 현행화 줄", 03-decisions 13-316 · 리뷰 R-268)
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { createPeriodicCheck, listPeriodicChecks } from '@/core/app/record/periodic-check'
import { DEFAULT_ON, type FeatureId } from '@/core/domain/features'
import { Conflict, Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import type { Ctx } from '@/core/domain/auth/ctx'
import {
  createInstallLocation, deleteInstallLocation, getAsset, listAssetQueryChoices, listAssets, listInstallLocations, registerAsset,
  updateAsset, updateInstallLocation,
} from '@/modules/lifecycle/service'
import { assetFilterOf } from '@/modules/lifecycle/rules'
import { OLD_ADMIN, asCtx, asSuper, asUser } from '@/tests/ctx'
import { cleanDb } from '../db/clean'

const ON = new Set<FeatureId>([...DEFAULT_ON, 'location-review'])
const OFF = new Set<FeatureId>(DEFAULT_ON)
const su: Ctx = { ...asSuper('u-super'), features: ON }
const admin: Ctx = { ...asCtx('u-admin', OLD_ADMIN), features: ON }
const blank = { serial: null, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }
const NOW = new Date('2026-12-24T09:00:00+09:00')
const KEY = 'install_location'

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

/** 서버 대분류(설치 위치 속성) 아래 랙 서버 · 노트북(속성 없음) */
async function seed() {
  const srv = await prisma.classification.create({ data: { level: 1, name: '서버', code: 'SRV' } })
  const rack = await prisma.classification.create({ data: { level: 2, name: '랙 서버', code: 'RACK', parentId: srv.id } })
  const nb = await prisma.classification.create({ data: { level: 1, name: '노트북', code: 'NB' } })
  await prisma.attrDef.create({ data: { classId: srv.id, key: KEY, label: '설치 위치', type: 'text' } })
  const a = await prisma.installLocation.create({ data: { name: '본사 전산실', protectedZone: true } })
  const b = await prisma.installLocation.create({ data: { name: '물류센터 통신실', protectedZone: false } })
  const s1 = await prisma.asset.create({ data: { assetNo: 'RACK-0001', name: '웹 서버', classId: rack.id, attrs: { [KEY]: '본사 전산실' } } })
  const s2 = await prisma.asset.create({ data: { assetNo: 'RACK-0002', name: 'DB 서버', classId: rack.id, attrs: { [KEY]: '본사 전산실' } } })
  const s3 = await prisma.asset.create({ data: { assetNo: 'RACK-0003', name: '빈 서버', classId: rack.id, attrs: {} } })
  await prisma.asset.create({ data: { assetNo: 'RACK-0004', name: '버린 서버', classId: rack.id, attrs: { [KEY]: '물류센터 통신실' }, opStatus: 'DISPOSED' } })
  await prisma.asset.create({ data: { assetNo: 'NB-0001', name: '노트북', classId: nb.id } })
  return { srv, rack, nb, a, b, s1, s2, s3 }
}

const rowOf = async (c: Ctx = su) => (await listPeriodicChecks(c, NOW)).rows.find((r) => r.task === 'INSTALL_LOCATION_REVIEW')

describe('설치 위치 목록', () => {
  it('목록 — 이름 순, 자산 수는 폐기 제외, 위치 미지정은 속성이 있는 분류의 빈 값만(노트북 제외)', async () => {
    const { a, b } = await seed()
    const l = await listInstallLocations(admin)
    expect(l.rows.map((r) => [r.id, r.name, r.protectedZone, r.count])).toEqual([
      [a.id, '본사 전산실', true, 2],
      [b.id, '물류센터 통신실', false, 0],
    ].sort((x, y) => String(x[1]).localeCompare(String(y[1]))))
    expect(l.unassigned).toBe(1)
    expect(l.canManage).toBe(true)
  })

  it('추가 · 이름 검사 · 중복 거절, 변경 이력은 SETTING_UPDATE 한 줄', async () => {
    const { id } = await createInstallLocation(admin, { name: '  2층 통신실 ', protectedZone: false })
    expect((await prisma.installLocation.findUniqueOrThrow({ where: { id } })).name).toBe('2층 통신실')
    await expect(createInstallLocation(admin, { name: '   ', protectedZone: false })).rejects.toThrow(Invalid)
    await expect(createInstallLocation(admin, { name: 'x'.repeat(61), protectedZone: false })).rejects.toThrow(Invalid)
    await expect(createInstallLocation(admin, { name: '2층 통신실', protectedZone: true })).rejects.toThrow()
    const logs = await prisma.changeLog.findMany({ where: { entity: 'install_location', entityId: id } })
    expect(logs.map((x) => x.type)).toEqual(['SETTING_UPDATE'])
  })

  it('이름 변경은 그 위치의 자산 값을 같은 경계에서 바꾸고, 있는 이름으로 바꾸면 두 위치를 합친다', async () => {
    const { a, b, s1, s2 } = await seed()
    await updateInstallLocation(admin, { id: a.id, version: 1, name: '본사 서버실' })
    for (const s of [s1, s2]) {
      expect(((await prisma.asset.findUniqueOrThrow({ where: { id: s.id } })).attrs as Record<string, unknown>)[KEY]).toBe('본사 서버실')
    }
    // 낡은 판은 거절
    await expect(updateInstallLocation(admin, { id: a.id, version: 1, protectedZone: false })).rejects.toThrow(Conflict)
    // 물류센터 통신실 → 본사 서버실 로 바꾸면 합침(폐기 자산의 값도 바뀐다). 확인 표시는 13-353 ④(아래 테스트)
    await updateInstallLocation(admin, { id: b.id, version: 1, name: '본사 서버실', merge: true })
    expect(await prisma.installLocation.count()).toBe(1)
    expect((await listInstallLocations(admin)).rows.map((r) => [r.name, r.count])).toEqual([['본사 서버실', 2]])
    const disposed = await prisma.asset.findFirstOrThrow({ where: { assetNo: 'RACK-0004' } })
    expect((disposed.attrs as Record<string, unknown>)[KEY]).toBe('본사 서버실')
  })

  it('자산 5,000대인 위치의 이름 변경과 합치기가 성공하고 자산 값이 모두 바뀐다(리뷰 R-380)', async () => {
    const { a, b, rack } = await seed()
    const n = 5000
    await prisma.asset.createMany({ data: Array.from({ length: n }, (_, i) => ({ assetNo: `R380-${String(i + 1).padStart(4, '0')}`, name: `서버 ${i + 1}`, classId: rack.id, attrs: { [KEY]: '본사 전산실' } })) })
    await updateInstallLocation(admin, { id: a.id, version: 1, name: '본사 서버실' })
    expect(await prisma.asset.count({ where: { attrs: { path: [KEY], equals: '본사 서버실' } } })).toBe(n + 2)
    await updateInstallLocation(admin, { id: b.id, version: 1, name: '본사 서버실', merge: true })
    expect(await prisma.asset.count({ where: { attrs: { path: [KEY], equals: '본사 서버실' } } })).toBe(n + 3)
    expect(await prisma.changeLog.count({ where: { entity: 'install_location', action: 'UPDATE' } })).toBe(2)
  }, 120_000)

  it('추가의 같은 이름은 대소문자 · 앞뒤 공백을 무시해 거절하고, 문구에 기존 이름 그대로 · 목록 그대로 · 이력 없음(13-355 · 리뷰 R-299)', async () => {
    await createInstallLocation(admin, { name: 'IDC-A', protectedZone: true })
    const logs = await prisma.changeLog.count({ where: { entity: 'install_location' } })
    await expect(createInstallLocation(admin, { name: ' idc-a ', protectedZone: false })).rejects.toThrow(new Conflict("'IDC-A' 와 같은 이름입니다"))
    await expect(createInstallLocation(admin, { name: 'IDC-A', protectedZone: false })).rejects.toThrow(Conflict)
    expect((await listInstallLocations(admin)).rows.map((r) => r.name)).toEqual(['IDC-A'])
    expect(await prisma.changeLog.count({ where: { entity: 'install_location' } })).toBe(logs)
    // 가운데 글자가 다르면 다른 이름
    await createInstallLocation(admin, { name: 'IDC-B', protectedZone: false })
    expect(await prisma.installLocation.count()).toBe(2)
  })

  it('합침은 확인 표시가 없으면 거절하고 위치 · 자산 값은 그대로다(13-353 ④ · 리뷰 R-297)', async () => {
    const { a, b } = await seed()
    await expect(updateInstallLocation(admin, { id: b.id, version: 1, name: '본사 전산실' })).rejects.toThrow(Conflict)
    // 대소문자 · 앞뒤 공백만 달라도 같은 이름 — 역시 확인 표시가 있어야 한다(13-353 ①)
    await prisma.installLocation.update({ where: { id: a.id }, data: { name: 'Main DC' } })
    await expect(updateInstallLocation(admin, { id: b.id, version: 1, name: '  main dc ' })).rejects.toThrow(Conflict)
    expect(await prisma.installLocation.count()).toBe(2)
    const disposed = await prisma.asset.findFirstOrThrow({ where: { assetNo: 'RACK-0004' } })
    expect((disposed.attrs as Record<string, unknown>)[KEY]).toBe('물류센터 통신실')
    expect(await prisma.changeLog.count({ where: { entity: 'install_location' } })).toBe(0)
  })

  it('확인 표시가 있으면 합치고, 자산 값은 남는 위치의 이름 그대로 · 이력은 남는 위치 한 줄(13-353 ③)', async () => {
    const { a, b, s1 } = await seed()
    await prisma.installLocation.update({ where: { id: a.id }, data: { name: 'Main DC' } })
    await prisma.asset.updateMany({ where: { assetNo: { in: ['RACK-0001', 'RACK-0002'] } }, data: { attrs: { [KEY]: 'Main DC' } } })
    await updateInstallLocation(admin, { id: b.id, version: 1, name: 'main dc', merge: true })
    expect((await prisma.installLocation.findMany()).map((r) => [r.id, r.name, r.protectedZone])).toEqual([[a.id, 'Main DC', true]])
    const disposed = await prisma.asset.findFirstOrThrow({ where: { assetNo: 'RACK-0004' } })
    expect((disposed.attrs as Record<string, unknown>)[KEY]).toBe('Main DC')
    expect(((await prisma.asset.findUniqueOrThrow({ where: { id: s1.id } })).attrs as Record<string, unknown>)[KEY]).toBe('Main DC')
    const logs = await prisma.changeLog.findMany({ where: { entity: 'install_location' } })
    expect(logs.map((x) => [x.entityId, x.type, x.label, x.before, x.after])).toEqual([
      [a.id, 'SETTING_UPDATE', 'Main DC', { merged: '물류센터 통신실' }, { name: 'Main DC', assets: 1 }],
    ])
  })

  it('자기 이름의 대소문자만 바꾸는 것은 합침이 아니다 — 확인 표시 없이 변경', async () => {
    const { b } = await seed()
    await prisma.installLocation.update({ where: { id: b.id }, data: { name: 'Branch room' } })
    await updateInstallLocation(admin, { id: b.id, version: 1, name: 'Branch Room' })
    expect((await prisma.installLocation.findUniqueOrThrow({ where: { id: b.id } })).name).toBe('Branch Room')
    expect(await prisma.installLocation.count()).toBe(2)
  })

  it('자산이 남은 위치(폐기 포함)는 지우지 못하고, 빈 위치는 지운다', async () => {
    const { a, b } = await seed()
    await expect(deleteInstallLocation(admin, { id: a.id })).rejects.toThrow(Conflict)
    await expect(deleteInstallLocation(admin, { id: b.id })).rejects.toThrow(Conflict)
    await prisma.asset.deleteMany({ where: { assetNo: 'RACK-0004' } })
    await deleteInstallLocation(admin, { id: b.id })
    expect(await prisma.installLocation.count()).toBe(1)
  })

  it('분류처럼 누구나 보지만, `classification` 수정이 없으면 고치기 칸이 없고 쓰기는 거절', async () => {
    const { a } = await seed()
    const viewer = asUser('u-viewer')
    expect((await listInstallLocations(viewer)).canManage).toBe(false)
    await expect(createInstallLocation(viewer, { name: '창고', protectedZone: false })).rejects.toThrow(Forbidden)
    await expect(updateInstallLocation(viewer, { id: a.id, version: 1, name: '창고' })).rejects.toThrow(Forbidden)
    await expect(deleteInstallLocation(viewer, { id: a.id })).rejects.toThrow(Forbidden)
  })

  it('자산 값 — 목록이 있으면 목록 밖 이름은 거절, 빈 값은 받는다. 목록이 비면 자유 글', async () => {
    const { rack, s3 } = await seed()
    await expect(registerAsset(admin, { name: '새 서버', classId: rack.id, attrs: { [KEY]: '없는 방' }, ...blank })).rejects.toThrow(Invalid)
    await registerAsset(admin, { name: '새 서버', classId: rack.id, attrs: { [KEY]: '본사 전산실' }, ...blank })
    const before = await prisma.asset.findUniqueOrThrow({ where: { id: s3.id } })
    await updateAsset(admin, { id: s3.id, version: before.version, name: before.name, classId: rack.id, ...blank, attrs: { [KEY]: '' } })
    await prisma.asset.updateMany({ data: { attrs: {} } })
    await prisma.installLocation.deleteMany()
    await registerAsset(admin, { name: '또 서버', classId: rack.id, attrs: { [KEY]: '아무 방' }, ...blank })
  })

  it('옛 설치 위치 글은 값이 비어 위치 미지정일 때만 상세에 보이고, 위치를 고르면 사라진다(13-316 ③ 보완)', async () => {
    const { rack, s3 } = await seed()
    await prisma.asset.update({ where: { id: s3.id }, data: { installLocationLegacy: '본사 2층 서버실' } })
    expect((await getAsset(admin, s3.id)).installLocationLegacy).toBe('본사 2층 서버실')
    const before = await prisma.asset.findUniqueOrThrow({ where: { id: s3.id } })
    await updateAsset(admin, { id: s3.id, version: before.version, name: before.name, classId: rack.id, ...blank, attrs: { [KEY]: '본사 전산실' } })
    expect((await getAsset(admin, s3.id)).installLocationLegacy).toBeUndefined()
  })

  it('자산 목록 필터 — 위치 id 는 그 이름의 자산, none 은 위치 미지정, 목록이 비면 칸도 질의도 없다', async () => {
    const { a, s1, s2, s3 } = await seed()
    const choices = await listAssetQueryChoices(admin)
    expect(choices.locations?.map((l) => l.name)).toEqual(['물류센터 통신실', '본사 전산실'])
    const ids = async (location: string) => (await listAssets(admin, assetFilterOf({ location }, choices).filter)).map((r) => r.id).sort()
    expect(await ids(a.id)).toEqual([s1.id, s2.id].sort())
    expect(await ids('none')).toEqual([s3.id])
    // 목록에 없는 값은 버린다(전체)
    expect(assetFilterOf({ location: 'nope' }, choices).filter.location).toBeUndefined()
    await prisma.asset.updateMany({ data: { attrs: {} } })
    await prisma.installLocation.deleteMany()
    const empty = await listAssetQueryChoices(admin)
    expect(empty.locations).toEqual([])
    expect(assetFilterOf({ location: 'none' }, empty).filter.location).toBeUndefined()
  })
})

describe('설치 위치 현행화 줄', () => {
  it('목록이 비면 줄이 없고, 있으면 연 1회 줄에 위치별 대수 · 위치 미지정', async () => {
    expect(await rowOf()).toBeUndefined()
    await seed()
    const row = (await rowOf())!
    expect(row.cycle).toBe('YEARLY')
    expect(row.locationTable).toEqual({
      locations: [
        { name: '물류센터 통신실', protectedZone: false, count: 0 },
        { name: '본사 전산실', protectedZone: true, count: 2 },
      ],
      unassigned: 1,
    })
  })

  it('기능이 꺼지면 줄도 없고 기록도 받지 않는다', async () => {
    await seed()
    await featuresOn(DEFAULT_ON)
    const off: Ctx = { ...su, features: OFF }
    expect(await rowOf(off)).toBeUndefined()
    await expect(createPeriodicCheck(off, { task: 'INSTALL_LOCATION_REVIEW', period: '2025', result: 'OK', memo: '' }, NOW)).rejects.toThrow(NotFound)
  })

  it('완료하면 그때의 대수를 counts 에 남기고 완료 줄에 위치 · 위치 미지정 건수', async () => {
    await seed()
    const period = (await rowOf())!.period
    await createPeriodicCheck(su, { task: 'INSTALL_LOCATION_REVIEW', period, result: 'OK', memo: '' }, NOW)
    const saved = await prisma.periodicCheck.findFirstOrThrow({ where: { task: 'INSTALL_LOCATION_REVIEW', period } })
    expect(saved.counts).toEqual({
      locations: [
        { name: '물류센터 통신실', protectedZone: false, count: 0 },
        { name: '본사 전산실', protectedZone: true, count: 2 },
      ],
      unassigned: 1,
    })
  })
})
