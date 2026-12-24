// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 무선 AP 약한 설정 · 비인가 무선 점검 줄(03-flows 26 "무선 AP · 비인가 무선 점검 줄", 03-decisions 13-320 · 리뷰 R-272)
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { createPeriodicCheck, listPeriodicChecks } from '@/core/app/record/periodic-check'
import { DEFAULT_ON, type FeatureId } from '@/core/domain/features'
import { NotFound } from '@/core/domain/errors'
import type { Ctx } from '@/core/domain/auth/ctx'
import { getAsset, listAssetPage, listAssetQueryChoices } from '@/modules/lifecycle/service'
import { asSuper } from '@/tests/ctx'
import { cleanDb } from '../db/clean'

const ON = new Set<FeatureId>([...DEFAULT_ON, 'wireless-check'])
const OFF = new Set<FeatureId>(DEFAULT_ON)
const su: Ctx = { ...asSuper('u-super'), features: ON }
// 한국 2026-12-24 — 하반기(끝 12/31). 상반기를 마치지 않았으면 상반기 줄(기한 지남)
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

/** 네트워크 대분류 아래 무선 AP 중분류(템플릿 "무선 AP" 의 칸 셋) — 속성은 물려받지 않고 중분류에 */
async function seed() {
  const net = await prisma.classification.create({ data: { level: 1, name: '네트워크', code: 'NW' } })
  const ap = await prisma.classification.create({ data: { level: 2, name: '무선 AP', code: 'AP', parentId: net.id } })
  await prisma.attrDef.createMany({
    data: [
      { classId: ap.id, key: 'ap_use', label: '용도', type: 'select', options: ['업무', '외부인'], required: true, order: 1 },
      { classId: ap.id, key: 'wifi_encryption', label: '암호화 방식', type: 'select', options: ['WPA3', 'WPA2-Enterprise', 'WPA2-Personal', 'WPA', 'WEP', '없음'], order: 2 },
      { classId: ap.id, key: 'admin_pw', label: '관리자 비밀번호', type: 'select', options: ['변경함', '기본값'], order: 3 },
    ],
  })
  const pc = await prisma.classification.create({ data: { level: 1, name: '노트북', code: 'NB' } })
  const ok = await prisma.asset.create({ data: { assetNo: 'AP-0001', name: '본관 2층 AP', classId: ap.id, attrs: { ap_use: '업무', wifi_encryption: 'WPA3', admin_pw: '변경함' } } })
  const wep = await prisma.asset.create({ data: { assetNo: 'AP-0002', name: '회의실 AP', classId: ap.id, attrs: { ap_use: '업무', wifi_encryption: 'WEP', admin_pw: '기본값' } } })
  const guest = await prisma.asset.create({ data: { assetNo: 'AP-0003', name: '로비 손님 AP', classId: ap.id, attrs: { ap_use: '외부인', wifi_encryption: 'WPA2-Personal', admin_pw: '기본값' } } })
  // 빈 값은 약한 설정이 아니다 · 용도 빈 AP 는 합계에만
  const blank = await prisma.asset.create({ data: { assetNo: 'AP-0004', name: '창고 AP', classId: ap.id, attrs: {} } })
  // 폐기 · 다른 분류 — 대상 아님
  await prisma.asset.create({ data: { assetNo: 'AP-0005', name: '버린 AP', classId: ap.id, opStatus: 'DISPOSED', attrs: { ap_use: '업무', wifi_encryption: '없음' } } })
  await prisma.asset.create({ data: { assetNo: 'NB-0001', name: '노트북', classId: pc.id, attrs: { wifi_encryption: 'WEP' } } })
  return { ap, ok, wep, guest, blank }
}

const rowOf = async (c: Ctx = su) => (await listPeriodicChecks(c, NOW)).rows.find((r) => r.task === 'WIRELESS_REVIEW')
const noTargetOf = async (c: Ctx = su) => (await listPeriodicChecks(c, NOW)).noTarget.find((n) => n.task === 'WIRELESS_REVIEW')

describe('비인가 무선 점검 줄', () => {
  it('무선 AP 분류가 없으면 "대상 없음", 있으면 반기 줄 · 완료 창 표(업무 · 외부인 · 합계 × 등록 AP · 약한 설정)', async () => {
    expect(await rowOf()).toBeUndefined()
    expect((await noTargetOf())?.reason).toBe('NONE')
    await seed()
    const row = (await rowOf())!
    expect(row.cycle).toBe('HALF')
    expect(row.period).toBe('2026-H1')
    expect(row.wirelessTable).toEqual({ aps: 4, weak: 2, workAps: 2, workWeak: 1, guestAps: 1, guestWeak: 1 })
  })

  it('AP 0대여도 분류가 있으면 줄 · 표는 그대로(0)', async () => {
    const { ap } = await seed()
    await prisma.asset.deleteMany({ where: { classId: ap.id } })
    expect((await rowOf())!.wirelessTable).toEqual({ aps: 0, weak: 0, workAps: 0, workWeak: 0, guestAps: 0, guestWeak: 0 })
  })

  it('완료하면 같은 트랜잭션에서 센 건수를 남기고 완료 줄은 "AP n · 약한 설정 n"', async () => {
    await seed()
    await createPeriodicCheck(su, { task: 'WIRELESS_REVIEW', period: '2026-H1', result: 'OK', memo: '' }, NOW)
    const saved = await prisma.periodicCheck.findFirstOrThrow({ where: { task: 'WIRELESS_REVIEW', period: '2026-H1' } })
    expect(saved.counts).toEqual({ aps: 4, weak: 2, workAps: 2, workWeak: 1, guestAps: 1, guestWeak: 1 })
    // 다음 줄은 하반기 — 그것도 마치면 완료 줄의 건수가 남은 값 그대로
    expect((await rowOf())!.period).toBe('2026-H2')
    await createPeriodicCheck(su, { task: 'WIRELESS_REVIEW', period: '2026-H2', result: 'OK', memo: '' }, NOW)
    const done = (await rowOf())!
    expect(done.done).not.toBeNull()
    expect(done.wirelessTable).toBeNull()
    expect(done.counts).toEqual({ aps: 4, weak: 2, workAps: 2, workWeak: 1, guestAps: 1, guestWeak: 1 })
  })

  it('기능이 꺼지면 줄 · 기록 · 태그 · 표시 값 모두 없다', async () => {
    const { wep } = await seed()
    await featuresOn(DEFAULT_ON)
    const off: Ctx = { ...su, features: OFF }
    expect(await rowOf(off)).toBeUndefined()
    await expect(createPeriodicCheck(off, { task: 'WIRELESS_REVIEW', period: '2026-H1', result: 'OK', memo: '' }, NOW)).rejects.toThrow(NotFound)
    expect((await listAssetQueryChoices(off)).weak).toBe(false)
    const page = await listAssetPage(off, {})
    expect(page.rows.every((r) => !r.weakTitle)).toBe(true)
    const d = await getAsset(off, wep.id)
    expect(d.weakTitle).toBeUndefined()
    expect(d.weakKeys).toBeUndefined()
  })
})

describe('약한 설정 태그 · 표시 칸', () => {
  it('목록 행 태그 title 은 약한 값, "표시: 약한 설정" 은 약한 AP 만', async () => {
    const { wep, guest } = await seed()
    expect((await listAssetQueryChoices(su)).weak).toBe(true)
    const page = await listAssetPage(su, { mark: 'weak' })
    const byNo = new Map(page.rows.map((x) => [x.assetNo, x]))
    expect([...byNo.keys()].sort()).toEqual(['AP-0002', 'AP-0003'])
    expect(byNo.get('AP-0002')!.weakTitle).toBe('암호화 WEP · 관리자 비밀번호 기본값')
    expect(byNo.get('AP-0003')!.weakTitle).toBe('관리자 비밀번호 기본값')
    const all = await listAssetPage(su, {})
    const tagged = all.rows.filter((r) => r.weakTitle).map((r) => r.assetNo).sort()
    // 노트북의 wifi_encryption · 폐기 AP 는 태그 없음
    expect(tagged).toEqual(['AP-0002', 'AP-0003'])
    const d = await getAsset(su, wep.id)
    expect(d.weakTitle).toBe('암호화 WEP · 관리자 비밀번호 기본값')
    expect(d.weakKeys).toEqual(['wifi_encryption', 'admin_pw'])
    expect((await getAsset(su, guest.id)).weakKeys).toEqual(['admin_pw'])
  })

  it('무선 AP 분류가 없으면 표시 칸에 "약한 설정" 값이 없다', async () => {
    expect((await listAssetQueryChoices(su)).weak).toBe(false)
  })
})

describe('숨긴 값을 필터로 알아내지 못한다', () => {
  it('기능이 꺼지면 mark=weak 를 받지 않는다(전체 목록 그대로)', async () => {
    await seed()
    const off: Ctx = { ...su, features: OFF }
    const page = await listAssetPage(off, { mark: 'weak' })
    expect(page.total).toBe((await listAssetPage(off, {})).total)
  })
})
