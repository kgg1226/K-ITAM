// 하드웨어 감가액 · 잔존가 · 처분 손실 · 교체 예상가(01-structure R-99 완료 조건, 03-decisions 13-187 · 13-188, 03-flows 13 "하드웨어 감가상각").
// DB 를 쓰는 테스트다. 테스트는 층 검사의 예외라 밑자료를 prisma 와 다른 모듈의 service 로 직접 만든다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { panelsOf } from '@/core/slots'
import { createClass, updateClass } from '@/modules/classification/service'
import { getAsset, registerAsset, updateAssetNoReplace } from '@/modules/lifecycle/service'
import { createContract, getFinanceOverview, getHardwareCard, getHardwareFinance } from '../service'
import { OLD_ADMIN, asCtx, asUser, withVisibility } from '@/tests/ctx'

const admin: Ctx = asCtx('u-hw', OLD_ADMIN)
// 한국 날짜 2026/11/30 — 이번 달 2026/11, 올해 2026, 내년 2027
const DAY = '2026-11-30'

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

/** 자산 한 대 — 운영 상태는 사용 중이 기본이다(교체 예상가는 사용 중 · 수리 중만 센다, 13-210) */
async function asset(
  name: string, classId: string,
  o: { price?: bigint; on?: string; eolUntil?: string | null; status?: 'IN_USE' | 'WIPE_REQUIRED' | 'IN_STOCK' | 'REPAIR' } = {},
) {
  const { id } = await registerAsset(admin, {
    name, serial: null, classId, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null,
    warrantyUntil: null, eolUntil: o.eolUntil ?? null,
  })
  await prisma.asset.update({ where: { id }, data: { opStatus: o.status ?? 'IN_USE' } })
  if (o.price !== undefined || o.on !== undefined) {
    await prisma.asset.update({ where: { id }, data: { purchasePrice: o.price ?? null, purchasedAt: o.on ? new Date(`${o.on}T00:00:00.000Z`) : null } })
  }
  return id
}

/**
 * 대분류 둘(노트북 4년 · 모니터 — 연수는 말단 "사무용" 6년) · 자산:
 * - 노트북 › 개발용: 4,800,000(2025/12/10) · 1,000,001(2026/01/31) · 계약 연동 2,400,000(시작 2026/05/01, 대수 1) · 폐기(2026/08 손실)
 * - 노트북 › 개발용: 구매가 없음(계산 제외) · 내용연수 만료 2027/03/01 → 내년 교체(평균가)
 * - 모니터 › 사무용: 600,000(2024/11/15, 자산 eolUntil 2026/11/15 이 분류 6년을 이김 — 다 상각, 올해 교체) · 교체 안 함
 */
async function world() {
  const nb = await createClass(admin, { parentId: null, name: '노트북', code: 'NBK', usefulLifeYears: 4 })
  const dev = await createClass(admin, { parentId: nb.id, name: '개발용', code: 'NBD' })
  const mon = await createClass(admin, { parentId: null, name: '모니터', code: 'MON' })
  const office = await createClass(admin, { parentId: mon.id, name: '사무용', code: 'MOF', usefulLifeYears: 6 })
  const a = {
    n1: await asset('노트북 1', dev.id, { price: 4_800_000n, on: '2025-12-10' }),
    n2: await asset('노트북 2', dev.id, { price: 1_000_001n, on: '2026-01-31' }),
    n3: await asset('노트북 3(계약)', dev.id),
    gone: await asset('노트북 폐기', dev.id, { price: 1_200_000n, on: '2026-01-05' }),
    none: await asset('노트북 구매가 없음', dev.id, { eolUntil: '2027-03-01' }),
    m1: await asset('모니터 1', office.id, { price: 600_000n, on: '2024-11-15', eolUntil: '2026-11-15' }),
    keep: await asset('모니터 교체 안 함', office.id, { price: 300_000n, on: '2026-01-10', eolUntil: '2026-12-31' }),
  }
  await createContract(admin, {
    name: '노트북 구매', vendor: null, cycle: 'ONETIME', amount: '2400000', currency: 'KRW', autoRenew: false, renewDate: null,
    startDate: '2026-05-01', endDate: '2026-05-01', assetIds: [a.n3],
  })
  // 폐기(2026/08/20) — 이력 시각으로 처분 달을 정한다
  await prisma.asset.update({ where: { id: a.gone }, data: { opStatus: 'DISPOSED' } })
  await prisma.assetEvent.create({ data: { assetId: a.gone, type: 'DISPOSE', occurredAt: new Date('2026-08-20T01:00:00.000Z') } })
  const k = await getAsset(admin, a.keep)
  await updateAssetNoReplace(admin, { id: a.keep, version: k.version, noReplace: true })
  return { nb, dev, mon, office, a }
}

describe('상세 — 취득가 = 감가액 + 잔존가(분류마다), 개요 줄 = 상세 합계', () => {
  it('대분류마다 한 줄 · 분류 내용연수 · 계산 제외 · 처분 손실 · 교체 예상가', async () => {
    const { nb, mon } = await world()
    const d = await getHardwareFinance(admin, null, DAY, 1)
    expect(d.categories.map((c) => c.name)).toEqual(['노트북', '모니터'])
    const by = new Map(d.rows.map((r) => [r.label, r]))
    for (const r of d.rows) {
      expect(BigInt(r.costKrw!), r.label).toBe(BigInt(r.accumulatedKrw!) + BigInt(r.residualKrw!))
    }
    // 노트북: 4,800,000 은 12개월(2025/12 ~ 2026/11) × 100,000 · 1,000,001 은 11개월 × 20,833 · 2,400,000 은 7개월 × 50,000
    expect(by.get('노트북')).toMatchObject({
      years: '4', count: 3, costKrw: '8200001',
      accumulatedKrw: String(1_200_000 + 20_833 * 11 + 350_000),
    })
    // 모니터: 600,000 · 자산 eolUntil 24개월로 다 상각 + 300,000 · eolUntil 2026/12/31 이라 11개월(2026/01 ~ 2026/11)로 다 상각 — 잔존가 0
    expect(by.get('모니터')).toMatchObject({ years: '6', count: 2, costKrw: '900000', accumulatedKrw: '900000', residualKrw: '0' })
    expect(d.excluded).toBe(1)
    // 펼침 줄 — 숫자와 같은 함수가 만든다(13-199 ②)
    expect(d.excludedRows).toEqual([{ id: expect.any(String), name: '노트북 구매가 없음', missing: ['price', 'day'] }])
    // 폐기 자산 — 2026/01 ~ 2026/07 일곱 달 상각(달마다 25,000) 뒤 남은 1,025,000 이 2026/08 손실
    expect(d.loss).toEqual({ count: 1, krw: '1025000' })
    // 교체 예상가 — 올해: 모니터 1(지남 포함, 600,000) · 교체 안 함은 뺀다. 내년: 구매가 없는 노트북을 같은 분류 평균가로
    expect(by.get('모니터')!.thisYear).toEqual({ count: 1, averaged: 0, krw: '600000' })
    const avg = String((4_800_000 + 1_000_001 + 2_400_000) / 3 | 0)
    expect(by.get('노트북')!.nextYear).toEqual({ count: 1, averaged: 1, krw: avg })
    expect(d.replacement).toEqual({ thisYearCount: 1, nextYearCount: 1, thisYearKrw: '600000', nextYearKrw: avg })

    // 개요 줄 = 상세 합계
    const o = await getFinanceOverview(admin, DAY)
    expect(o.hardware).toMatchObject({
      count: d.totals.count, excluded: d.excluded,
      costKrw: d.totals.costKrw, accumulatedKrw: d.totals.accumulatedKrw, residualKrw: d.totals.residualKrw,
      replacement: { thisYearKrw: '600000', nextYearKrw: avg },
    })
    expect(o.hardware!.bars!.map((b) => b.label)).toEqual(['노트북', '모니터'])
    expect(o.hardware!.bars!.reduce((s, b) => s + BigInt(b.krw), 0n)).toBe(BigInt(d.totals.residualKrw!))

    // 대분류를 고르면 그 아래 말단 분류마다 — 이름은 대분류를 뺀 경로
    const one = await getHardwareFinance(admin, nb.id, DAY)
    expect(one.category).toBe(nb.id)
    expect(one.rows.map((r) => r.label)).toEqual(['개발용'])
    expect(one.loss.count).toBe(1)
    const other = await getHardwareFinance(admin, mon.id, DAY)
    expect(other.loss.count).toBe(0)
    // 모르는 값이면 전체
    expect((await getHardwareFinance(admin, '00000000-0000-0000-0000-000000000000', DAY)).category).toBeNull()
  })

  it('추이 = 소프트웨어 월 환산 + 하드웨어 월 감가상각, 이번 달 구성 막대의 두 몫', async () => {
    await world()
    const o = await getFinanceOverview(admin, DAY)
    const t = o.trend!
    // 2026/11 — 노트북 100,000 + 20,833 + 50,000, 모니터 1 은 2026/10 에 끝(24개월: 2024/11 ~ 2026/10), 교체 안 함은 11개월의 마지막 달
    // (300,000 − 27,272 × 10 = 27,280 — 나머지를 마지막 달에), 폐기는 0
    const last = 300_000 - 27_272 * 10
    expect(t.parts).toEqual({ software: '0', hardware: String(100_000 + 20_833 + 50_000 + last) })
    expect(t.points[11]!.krw).toBe(t.parts.hardware)
    // 2026/08 — 폐기한 달부터 빠진다
    expect(t.points[8]!.period).toBe('2026-08')
    expect(t.points[8]!.krw).toBe(String(100_000 + 20_833 + 50_000 + 25_000 + 27_272))
    expect(t.points[7]!.krw).toBe(String(100_000 + 20_833 + 50_000 + 25_000 + 25_000 + 27_272))
  })
})

describe('교체 예상가는 사용 중 · 수리 중 자산만(03-decisions 13-210, 리뷰 R-116)', () => {
  it('상태별 한 대씩 — 사용 중 · 수리 중만 교체 예상가에 들고, 감가상각 · 잔존가는 상태와 관계없다 · 같은 셈을 쓰는 화면의 합이 같다', async () => {
    const nb = await createClass(admin, { parentId: null, name: '노트북', code: 'NBS', usefulLifeYears: 4 })
    const on = '2022-01-10'
    const eol = '2026-06-30'
    const ids = {
      use: await asset('사용 중', nb.id, { price: 1_000_000n, on, eolUntil: eol, status: 'IN_USE' }),
      repair: await asset('수리 중', nb.id, { price: 2_000_000n, on, eolUntil: eol, status: 'REPAIR' }),
      stock: await asset('재고(여분)', nb.id, { price: 4_000_000n, on, eolUntil: eol, status: 'IN_STOCK' }),
      wipe: await asset('초기화 필요', nb.id, { price: 8_000_000n, on, eolUntil: eol, status: 'WIPE_REQUIRED' }),
      lost: await asset('분실', nb.id, { price: 16_000_000n, on, eolUntil: eol, status: 'IN_USE' }),
      next: await asset('재고 내년', nb.id, { price: 32_000_000n, on, eolUntil: '2027-02-28', status: 'IN_STOCK' }),
    }
    // 분실 확정(2026/09/01) — 지금 가진 자산에서 빠진다
    await prisma.asset.update({ where: { id: ids.lost }, data: { incidentStatus: 'LOST' } })
    await prisma.assetEvent.create({ data: { assetId: ids.lost, type: 'LOST_CONFIRM', occurredAt: new Date('2026-09-01T01:00:00.000Z') } })

    const d = await getHardwareFinance(admin, null, DAY)
    expect(d.replacement).toEqual({ thisYearCount: 2, nextYearCount: 0, thisYearKrw: '3000000', nextYearKrw: '0' })
    // 감가상각 · 잔존가는 지금 가진 다섯 대(분실 확정만 빠짐) 그대로 — 재고 · 초기화 필요도 센다
    expect(d.totals).toMatchObject({ count: 5, costKrw: String(1_000_000 + 2_000_000 + 4_000_000 + 8_000_000 + 32_000_000) })

    // 같은 셈을 쓰는 곳 — 재무 개요 하드웨어 줄 · 비교 탭 하드웨어 카드(2026/11 ~ 2027/10 — 내년 2월 재고도 기간 안이지만 빠진다)
    const o = await getFinanceOverview(admin, DAY)
    expect(o.hardware!.replacement).toEqual({ thisYearKrw: '3000000', nextYearKrw: '0' })
    const c = await getHardwareCard(admin, DAY)
    expect(c.replacement).toMatchObject({ count: 2, amountKrw: '3000000', overdue: 2 })
  })
})

describe('공개 설정 · 권한', () => {
  it('cost 조회가 없으면 상세는 404 · 하드웨어 공개만 열려 있으면 소프트웨어 줄 없이 하드웨어 줄', async () => {
    await world()
    await expect(getHardwareFinance(asUser('u-user'), null, DAY)).rejects.toBeInstanceOf(NotFound)
    const hwOnly = withVisibility(admin, {
      'cost.dashSoftware': { general: false, manager: false }, 'cost.dashHardware': { general: true, manager: false },
    })
    // OLD_ADMIN 은 cost 조회 권한이 있어 공개 설정이 꺼질 수 없다(R-98 리뷰 권한 줄) — 판정은 조회 권한이 있으면 늘 참
    expect(panelsOf(hwOnly, 'dashboard.main').map((p) => p.order)).toEqual([10, 20])
    const opened = withVisibility(asUser('u-user'), { 'cost.dashHardware': { general: true, manager: false } })
    await expect(getHardwareFinance(opened, null, DAY)).rejects.toBeInstanceOf(NotFound)
    expect(panelsOf(opened, 'dashboard.main')).toHaveLength(0)
  })
})

describe('교체 안 함 · 분류 내용연수 — 바꾸면 이력', () => {
  it('교체 안 함은 수정 이력 한 건 · 같은 값은 변경하지 않음 · 버전이 어긋나면 막는다 · 비교 탭 카드의 교체 예상가에서도 빠진다', async () => {
    const { a } = await world()
    const ev = await prisma.assetEvent.findMany({ where: { assetId: a.keep, type: 'FIELD_CHANGE' } })
    expect(ev).toHaveLength(1)
    expect((ev[0]!.before as { noReplace: boolean }).noReplace).toBe(false)
    expect((ev[0]!.after as { noReplace: boolean }).noReplace).toBe(true)
    const k = await getAsset(admin, a.keep)
    expect(k.noReplace).toBe(true)
    await updateAssetNoReplace(admin, { id: a.keep, version: k.version, noReplace: true })
    expect(await prisma.assetEvent.count({ where: { assetId: a.keep, type: 'FIELD_CHANGE' } })).toBe(1)
    await expect(updateAssetNoReplace(admin, { id: a.keep, version: k.version - 1, noReplace: false })).rejects.toBeInstanceOf(Conflict)
    // 비교 탭 카드 — 2026/11 ~ 2027/10 안의 교체: 모니터 1(지남) · 구매가 없는 노트북(0) — 교체 안 함(2026/12/31)은 빠진다
    const c = await getHardwareCard(admin, DAY)
    expect(c.replacement).toMatchObject({ count: 2, amountKrw: '600000' })
  })

  it('분류 내용연수는 1 ~ 20 · 비우면 null · 바꾸면 변경 이력', async () => {
    const { office } = await world()
    await expect(updateClass(admin, { id: office.id, version: office.version, usefulLifeYears: 21 })).rejects.toBeInstanceOf(Invalid)
    await expect(updateClass(admin, { id: office.id, version: office.version, usefulLifeYears: 0 })).rejects.toBeInstanceOf(Invalid)
    const changed = await updateClass(admin, { id: office.id, version: office.version, usefulLifeYears: 5 })
    expect(changed.usefulLifeYears).toBe(5)
    const cleared = await updateClass(admin, { id: office.id, version: changed.version, usefulLifeYears: null })
    expect(cleared.usefulLifeYears).toBeNull()
    const logs = await prisma.changeLog.findMany({ where: { entity: 'classification', entityId: office.id, type: 'CLASS_UPDATE' }, orderBy: { at: 'asc' } })
    expect(logs.map((l) => (l.after as { usefulLifeYears: number | null }).usefulLifeYears)).toEqual([5, null])
    // 비우면 상위(모니터 — 없음)를 따라 모니터는 셈에서 빠진다 — 자산 eolUntil 이 있는 둘은 그대로
    const d = await getHardwareFinance(admin, null, DAY)
    expect(d.rows.find((r) => r.label === '모니터')!.years).toBeNull()
    expect(d.rows.find((r) => r.label === '모니터')!.count).toBe(2)
  })
})
