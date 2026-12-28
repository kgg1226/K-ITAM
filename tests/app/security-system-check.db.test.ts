// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 보안시스템 정책 검토 줄(03-flows "보안시스템 정책 검토 줄", 03-decisions 13-314 · 리뷰 R-266)
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { createPeriodicCheck, listPeriodicChecks } from '@/core/app/record/periodic-check'
import { DEFAULT_ON, type FeatureId } from '@/core/domain/features'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import type { Ctx } from '@/core/domain/auth/ctx'
import { updateClass } from '@/modules/classification/service'
import { OLD_ADMIN, asCtx, asSuper } from '@/tests/ctx'
import { cleanDb } from '../db/clean'

const ON = new Set<FeatureId>([...DEFAULT_ON, 'security-systems'])
const OFF = new Set<FeatureId>(DEFAULT_ON)
const su: Ctx = { ...asSuper('u-super'), features: ON }
const admin: Ctx = { ...asCtx('u-admin', OLD_ADMIN), features: ON }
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

/** 보안 장비 대분류(표시 켬) 아래 방화벽 중분류 — 표시는 물려받는다 */
async function seed() {
  const top = await prisma.classification.create({ data: { level: 1, name: '보안 장비', code: 'SEC', securitySystem: true } })
  const fw = await prisma.classification.create({ data: { level: 2, name: '방화벽', code: 'FW', parentId: top.id } })
  const pc = await prisma.classification.create({ data: { level: 1, name: '노트북', code: 'NB' } })
  const a1 = await prisma.asset.create({ data: { assetNo: 'SEC-0002', name: '본사 방화벽', classId: fw.id } })
  const a2 = await prisma.asset.create({ data: { assetNo: 'SEC-0001', name: '웹 방화벽', classId: top.id } })
  await prisma.asset.create({ data: { assetNo: 'SEC-0003', name: '버린 장비', classId: fw.id, opStatus: 'DISPOSED' } })
  await prisma.asset.create({ data: { assetNo: 'NB-0001', name: '노트북', classId: pc.id } })
  return { top, fw, a1, a2 }
}

const rowOf = async (c: Ctx = su) => (await listPeriodicChecks(c, NOW)).rows.find((r) => r.task === 'SECURITY_SYSTEM_REVIEW')
// 한국 2026-12-24 — 업무마다 줄 하나. 3분기를 마치지 않았으면 3분기(기한 지남), 마치면 4분기

describe('보안시스템 정책 검토 줄', () => {
  it('대상 자산이 없으면 줄이 없고, 있으면 분기 줄에 자산 목록(물려받은 분류 포함 · 폐기 제외 · 자산번호 순)', async () => {
    expect(await rowOf()).toBeUndefined()
    const { a1, a2 } = await seed()
    const row = await rowOf()
    expect(row?.cycle).toBe('QUARTERLY')
    expect(row?.items).toEqual([
      { assetId: a2.id, assetNo: 'SEC-0001', name: '웹 방화벽' },
      { assetId: a1.id, assetNo: 'SEC-0002', name: '본사 방화벽' },
    ])
  })

  it('기능이 꺼지면 줄도 없고 기록도 받지 않는다', async () => {
    await seed()
    await featuresOn(DEFAULT_ON)
    const off: Ctx = { ...su, features: OFF }
    expect(await rowOf(off)).toBeUndefined()
    await expect(createPeriodicCheck(off, { task: 'SECURITY_SYSTEM_REVIEW', period: '2026-Q4', result: 'OK', memo: '' }, NOW)).rejects.toThrow(NotFound)
  })

  it('자산마다 결과를 남기고, 한 줄이라도 이상 있음이면 전체가 이상 있음 — 완료 줄에 자산 · 이상 건수', async () => {
    const { a1, a2 } = await seed()
    const row = (await rowOf())!
    expect(row.period).toBe('2026-Q3')
    await createPeriodicCheck(su, {
      task: 'SECURITY_SYSTEM_REVIEW', period: '2026-Q3', result: 'OK', memo: '',
      items: [{ assetId: a2.id, result: 'OK', memo: '' }, { assetId: a1.id, result: 'OK', memo: '' }],
    }, NOW)
    expect((await rowOf())!.period).toBe('2026-Q4')
    await createPeriodicCheck(su, {
      task: 'SECURITY_SYSTEM_REVIEW', period: '2026-Q4', result: 'OK', memo: '',
      items: [{ assetId: a2.id, result: 'OK', memo: '' }, { assetId: a1.id, result: 'ISSUE', memo: '  불필요한 허용 규칙 2건  ' }],
    }, NOW)
    const saved = await prisma.periodicCheck.findFirstOrThrow({ where: { task: 'SECURITY_SYSTEM_REVIEW', period: '2026-Q4' } })
    expect(saved.result).toBe('ISSUE')
    expect(saved.items).toEqual([
      { assetId: a2.id, assetNo: 'SEC-0001', name: '웹 방화벽', result: 'OK', memo: null },
      { assetId: a1.id, assetNo: 'SEC-0002', name: '본사 방화벽', result: 'ISSUE', memo: '불필요한 허용 규칙 2건' },
    ])
    const log = await prisma.changeLog.findFirstOrThrow({ where: { entity: 'periodic_check', entityId: saved.id } })
    expect(log.after).toMatchObject({ result: 'ISSUE', items: saved.items })
    const done = (await rowOf())!
    expect(done.done?.result).toBe('ISSUE')
    expect(done.itemCounts).toEqual({ assets: 2, issues: 1 })
  })

  it('이상 있음 줄에 메모가 없으면 거절 · 그 사이 대상이 바뀌면 거절 · 다른 업무에 items 를 보내면 거절', async () => {
    const { a1, a2, fw } = await seed()
    const period = (await rowOf())!.period
    const send = (items: { assetId: string; result: 'OK' | 'ISSUE'; memo: string }[]) =>
      createPeriodicCheck(su, { task: 'SECURITY_SYSTEM_REVIEW', period, result: 'OK', memo: '', items }, NOW)
    await expect(send([{ assetId: a2.id, result: 'OK', memo: '' }, { assetId: a1.id, result: 'ISSUE', memo: ' ' }])).rejects.toThrow(Invalid)
    // 한 대가 빠짐
    await expect(send([{ assetId: a2.id, result: 'OK', memo: '' }])).rejects.toThrow(Conflict)
    // 창을 연 뒤 새 장비가 들어옴
    const a3 = await prisma.asset.create({ data: { assetNo: 'SEC-0004', name: '새 방화벽', classId: fw.id } })
    await expect(send([{ assetId: a2.id, result: 'OK', memo: '' }, { assetId: a1.id, result: 'OK', memo: '' }])).rejects.toThrow(Conflict)
    await send([{ assetId: a2.id, result: 'OK', memo: '' }, { assetId: a1.id, result: 'OK', memo: '' }, { assetId: a3.id, result: 'OK', memo: '' }])
    expect((await prisma.periodicCheck.findFirstOrThrow({ where: { task: 'SECURITY_SYSTEM_REVIEW' } })).result).toBe('OK')
    await expect(createPeriodicCheck(su, {
      task: 'SECRET_ROTATION', period: '2026', result: 'OK', memo: '', items: [{ assetId: a1.id, result: 'OK', memo: '' }],
    }, NOW)).rejects.toThrow(Invalid)
  })

  it('분류 화면 — 기능이 켜져야 보안시스템 표시를 바꿀 수 있다', async () => {
    const { fw } = await seed()
    const pc = await prisma.classification.findFirstOrThrow({ where: { code: 'NB' } })
    await updateClass(admin, { id: pc.id, version: pc.version, securitySystem: true })
    expect((await prisma.classification.findUniqueOrThrow({ where: { id: pc.id } })).securitySystem).toBe(true)
    await expect(updateClass({ ...admin, features: OFF }, { id: fw.id, version: fw.version, securitySystem: true })).rejects.toThrow(NotFound)
    // 표시를 빼지 않은 다른 칸 수정은 꺼져 있어도 된다
    await updateClass({ ...admin, features: OFF }, { id: fw.id, version: fw.version, name: '방화벽 장비' })
  })
})
