import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict } from '@/core/domain/errors'
import { kstToday } from '@/core/domain/day'
import {
  assignAccount, createPlan, createSoftware, deletePlan, releaseAccount, runPlanSeatMonth, updateAccount, updatePlan,
} from '@/modules/account/service'
import {
  createContract, getCostSummary, getHardwareCard, getSoftwareCard, getSoftwarePlanCosts, getTargetCosts, listCostsForExport, listMonthlyCosts,
} from '../service'
import { registerAsset } from '@/modules/lifecycle/service'
import { asCtx, asSuper, withVisibility } from '@/tests/ctx'

/**
 * 플랜 단가로 세는 비용(01-structure R-38 완료 조건 · 03-flows 13 "플랜 단가로 세는 비용", 03-decisions 13-74 · 13-121 ~ 13-126).
 * 이번 달은 지금 좌석 · 단가, 지난 달은 그 달에 남긴 `plan_seat_month` 줄로 센다. 날짜는 실제 오늘(한국)에 맞춘다 — 줄을 쓰는 트랜잭션이
 * 오늘의 달을 쓰기 때문이다. 지난 달은 이번 달 앞의 고정된 달(2026-10)을 쓴다.
 */
const admin: Ctx = asSuper('u-r38')
const TODAY = kstToday()
const THIS = TODAY.slice(0, 7)
const PAST = '2026-10'

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

let n = 0
async function people(count: number) {
  const out: string[] = []
  for (let i = 0; i < count; i++) {
    n += 1
    out.push((await prisma.person.create({ data: { name: `시트 사람 ${n}`, email: `seat-${n}@r38.test` } })).id)
  }
  return out
}

async function sw(name: string) {
  return (await createSoftware(admin, { name, vendor: null, type: 'SAAS', note: null })).id
}

async function plan(softwareId: string, name: string, seatTotal: number | null, unitPrice: string | null, unitPriceMonths: number | null = 1, currency: string | null = 'KRW') {
  return (await createPlan(admin, { softwareId, name, seatTotal, unitPrice, unitPriceMonths: unitPrice ? unitPriceMonths : null, currency: unitPrice ? currency : null })).id
}

async function seat(softwareId: string, planId: string, personId: string) {
  return (await assignAccount(admin, {
    softwareId, planId, personId, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: null,
  })).id
}

/**
 * 상한을 넘겨 쓰는 기존 데이터(가져오기 · 상한을 줄인 경우, 03-flows 10)를 만든다 — 넘는 할당은 막히므로(13-223) 상한을 잠시 풀고
 * `fn` 으로 할당한 뒤 상한을 되돌린다. 되돌리는 것은 플랜 수정이라 이 달 줄(`plan_seat_month`)도 지금 값으로 남는다.
 */
async function capLifted(planId: string, fn: () => Promise<unknown>) {
  const before = await prisma.licensePlan.findUniqueOrThrow({ where: { id: planId } })
  if (before.seatTotal !== null) await updatePlan(admin, { id: planId, version: before.version, seatTotal: null })
  await fn()
  const mid = await prisma.licensePlan.findUniqueOrThrow({ where: { id: planId } })
  if (before.seatTotal !== null) await updatePlan(admin, { id: planId, version: mid.version, seatTotal: before.seatTotal })
}

const monthly = async (softwareId: string, period = THIS) => (await getTargetCosts(admin, [softwareId], period, TODAY)).get(softwareId)?.monthlyKrw ?? '0'
const row = (planId: string, period = THIS) => prisma.planSeatMonth.findUnique({ where: { planId_period: { planId, period } } })

describe('셈 — 월 단가 × 셀 시트(완료 조건 DB 테스트 ① ~ ⑥)', () => {
  it('① 상한 10 · 8명이면 10시트, 11명(초과)이면 11시트', async () => {
    const s = await sw('상한 열')
    const p = await plan(s, 'Pro', 10, '30000')
    for (const who of await people(8)) await seat(s, p, who)
    expect(await monthly(s)).toBe('300000')
    await capLifted(p, async () => { for (const who of await people(3)) await seat(s, p, who) })
    expect(await monthly(s)).toBe('330000')
  })

  it('② 상한 없는 단가 플랜은 8명 → 9명이면 바로 오른다', async () => {
    const s = await sw('무제한')
    const p = await plan(s, '사용량', null, '10000')
    for (const who of await people(8)) await seat(s, p, who)
    expect(await monthly(s)).toBe('80000')
    await seat(s, p, (await people(1))[0]!)
    expect(await monthly(s)).toBe('90000')
  })

  it('③ 단가 없는 플랜 + 계약 — 계약 금액 ÷ 계약 개월 수(지금 셈 그대로)', async () => {
    const s = await sw('계약만')
    const p = await plan(s, '기본', 5, null)
    await seat(s, p, (await people(1))[0]!)
    await createContract(admin, { name: '계약만 연간', vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW', startDate: `${THIS}-01`, endDate: '2099-12-31', months: 12, renewDate: null, autoRenew: false, softwareIds: [s] } as Parameters<typeof createContract>[1])
    expect(await monthly(s)).toBe('100000')
  })

  it('④ 단가 플랜을 덮는 계약은 비용에 들지 않는다 — 겹쳐 세지 않음. 소프트웨어 전체 계약은 플랜 하나라도 단가가 있으면 통째로 비교로(13-122)', async () => {
    const s = await sw('겹침')
    const priced = await plan(s, '단가', 2, '50000')
    await plan(s, '단가 없음', 3, null)
    await seat(s, priced, (await people(1))[0]!)
    await createContract(admin, { name: '겹침 전체', vendor: null, cycle: 'ANNUAL', amount: '2400000', currency: 'KRW', startDate: `${THIS}-01`, endDate: '2099-12-31', months: 12, renewDate: null, autoRenew: false, softwareIds: [s] } as Parameters<typeof createContract>[1])
    // 2석 × 50,000 만 — 계약의 200,000 은 비교에만
    expect(await monthly(s)).toBe('100000')
    const card = await getSoftwareCard(admin, TODAY)
    expect(card.totalKrw).toBe('100000')
    const t = card.thisMonth!.rows
    expect(t.find((r) => r.kind === 'PLAN')).toMatchObject({ label: '겹침 · 단가', shareKrw: '100000', note: '2시트 × ₩50,000' })
    expect(t.find((r) => r.kind === 'CONTRACT')).toMatchObject({ shareKrw: null, note: '단가 기준' })
  })

  it('⑤ 플랜 없는 소프트웨어 — 기본 플랜의 상한 · 단가로 센다(13-123)', async () => {
    const { id: s } = await createSoftware(admin, {
      name: '기본만', vendor: null, type: 'SAAS', note: null, defaultPlan: { seatTotal: 4, unitPrice: '25000', unitPriceMonths: 1, currency: 'KRW' },
    })
    const def = await prisma.licensePlan.findFirstOrThrow({ where: { softwareId: s, isDefault: true } })
    expect(def.name).toBe('기본 플랜')
    await seat(s, def.id, (await people(1))[0]!)
    expect(await monthly(s)).toBe('100000')
  })

  it('⑥ 분기 · 2년 단가 기준 — 월 단가 = 단가 ÷ 3 · ÷ 24', async () => {
    const q = await sw('분기')
    const qp = await plan(q, '분기', null, '270000', 3)
    await seat(q, qp, (await people(1))[0]!)
    expect(await monthly(q)).toBe('90000')
    const y = await sw('2년')
    const yp = await plan(y, '2년', null, '2400000', 24)
    for (const who of await people(2)) await seat(y, yp, who)
    expect(await monthly(y)).toBe('200000')
  })
})

describe('plan_seat_month — 바꾸는 함수가 같은 트랜잭션에서 이 달 줄을 고쳐 쓴다(13-121 ①)', () => {
  it('플랜 추가 · 수정, 계정 할당 · 수정 · 해제, 소프트웨어 등록(기본 플랜) — 함수마다 이 달 줄이 지금 값', async () => {
    const s = await sw('줄 쓰기')
    const p = await plan(s, 'Pro', 3, '10000')
    expect(await row(p)).toMatchObject({ seatCap: 3, seatsUsed: 0, unitPriceMonths: 1, currency: 'KRW' })
    const [a, b] = await people(2)
    const acc = await seat(s, p, a!)
    expect((await row(p))!.seatsUsed).toBe(1)
    await seat(s, p, b!)
    expect((await row(p))!.seatsUsed).toBe(2)
    const v = (await prisma.softwareAccount.findUniqueOrThrow({ where: { id: acc } })).version
    await updateAccount(admin, { id: acc, version: v, consumesSeat: false })
    expect((await row(p))!.seatsUsed).toBe(1)
    const pv = (await prisma.licensePlan.findUniqueOrThrow({ where: { id: p } })).version
    await updatePlan(admin, { id: p, version: pv, seatTotal: 5, unitPrice: '12000' })
    expect(await row(p)).toMatchObject({ seatCap: 5 })
    expect((await row(p))!.unitPrice!.toString()).toBe('12000')
    const other = (await prisma.softwareAccount.findFirstOrThrow({ where: { planId: p, consumesSeat: true } }))
    await releaseAccount(admin, { id: other.id, version: other.version })
    expect((await row(p))!.seatsUsed).toBe(0)
    // 단가 없는 플랜은 줄이 없다 — 비용은 계약으로
    const free = await plan(s, '무료', null, null)
    expect(await row(free)).toBeNull()
    // 기본 플랜 — 소프트웨어를 만들 때 단가가 있으면 줄
    const { id: s2 } = await createSoftware(admin, { name: '기본 줄', vendor: null, type: 'SAAS', note: null, defaultPlan: { seatTotal: 2, unitPrice: '1000', currency: 'KRW' } })
    const def = await prisma.licensePlan.findFirstOrThrow({ where: { softwareId: s2, isDefault: true } })
    expect(await row(def.id)).toMatchObject({ seatCap: 2, seatsUsed: 0 })
  })

  it('지난 달 줄이 있는 플랜은 지울 수 없고(13-121 ③), 이 달 줄만 있으면 함께 지운다', async () => {
    const s = await sw('지우기')
    const now = await plan(s, '이번 달만', 1, '1000')
    await deletePlan(admin, now)
    expect(await prisma.planSeatMonth.count({ where: { planId: now } })).toBe(0)
    const old = await plan(s, '지난 달 있음', 1, '1000')
    await prisma.planSeatMonth.create({ data: { planId: old, softwareId: s, period: PAST, seatCap: 1, seatsUsed: 0, unitPrice: '1000', unitPriceMonths: 1, currency: 'KRW' } })
    await expect(deletePlan(admin, old)).rejects.toBeInstanceOf(Conflict)
  })
})

describe('지난 달은 그 달에 남긴 줄로 센다(13-121) · 작업 plan-seat-month(13-126)', () => {
  it('오늘 시트를 늘려도 지난 달 비용은 그 달 줄 그대로 — 줄이 없는 지난 달은 계약으로', async () => {
    const s = await sw('지난 달')
    const p = await plan(s, 'Pro', 2, '10000')
    await prisma.planSeatMonth.create({ data: { planId: p, softwareId: s, period: PAST, seatCap: 2, seatsUsed: 1, unitPrice: '10000', unitPriceMonths: 1, currency: 'KRW' } })
    await capLifted(p, async () => { for (const who of await people(5)) await seat(s, p, who) })
    expect(await monthly(s, PAST)).toBe('20000')
    expect(await monthly(s)).toBe('50000')
    expect(await monthly(s, '2026-09')).toBe('0')
  })

  it('변화 없는 달도 줄이 생긴다 — 지난 달 줄을 옮김 · 같은 날 두 번 돌아도 한 줄 · 그 달 트랜잭션이 먼저 만든 줄을 덮지 않는다', async () => {
    const s = await sw('작업')
    const p = await plan(s, 'Pro', 4, '10000')
    await prisma.planSeatMonth.deleteMany({ where: { planId: p } })
    await prisma.planSeatMonth.create({ data: { planId: p, softwareId: s, period: PAST, seatCap: 9, seatsUsed: 7, unitPrice: '9000', unitPriceMonths: 1, currency: 'KRW' } })
    const first = await runPlanSeatMonth()
    expect(first.period).toBe(THIS)
    expect(await row(p)).toMatchObject({ seatCap: 9, seatsUsed: 7 })
    expect((await runPlanSeatMonth()).created).toBe(0)
    expect(await prisma.planSeatMonth.count({ where: { planId: p, period: THIS } })).toBe(1)
    // 트랜잭션이 먼저 쓴 줄 — 작업이 덮지 않는다
    const q = await plan(s, '먼저', 1, '5000')
    await seat(s, q, (await people(1))[0]!)
    await runPlanSeatMonth()
    expect(await row(q)).toMatchObject({ seatsUsed: 1 })
  })
})

describe('외화 단가 — 그 달 1일 기준 환율, 같은 달은 늘 같은 원화(13-125)', () => {
  it('같은 달을 두 번 읽어도 같은 원화, 다른 날의 환율 줄을 더해도 지난 달 원화가 바뀌지 않는다', async () => {
    const s = await sw('달러')
    const p = await plan(s, 'Team', null, '10', 1, 'USD')
    await prisma.planSeatMonth.create({ data: { planId: p, softwareId: s, period: PAST, seatCap: null, seatsUsed: 2, unitPrice: '10', unitPriceMonths: 1, currency: 'USD' } })
    await prisma.fxRate.create({ data: { date: new Date(`${PAST}-01T00:00:00.000Z`), currency: 'USD', rate: '1300' as never, source: '테스트' } })
    expect(await monthly(s, PAST)).toBe('26000')
    expect(await monthly(s, PAST)).toBe('26000')
    await prisma.fxRate.create({ data: { date: new Date(`${PAST}-15T00:00:00.000Z`), currency: 'USD', rate: '1500' as never, source: '테스트' } })
    expect(await monthly(s, PAST)).toBe('26000')
  })

  it('7일 안 고시가 없으면 환율 없음 — 그 달 비용은 세지 않는다(계약과 같은 규칙)', async () => {
    const s = await sw('유로')
    const p = await plan(s, 'Team', null, '10', 1, 'EUR')
    await prisma.planSeatMonth.create({ data: { planId: p, softwareId: s, period: PAST, seatCap: null, seatsUsed: 1, unitPrice: '10', unitPriceMonths: 1, currency: 'EUR' } })
    await prisma.fxRate.create({ data: { date: new Date('2026-09-01T00:00:00.000Z'), currency: 'EUR', rate: '1500' as never, source: '테스트' } })
    expect(await monthly(s, PAST)).toBe('0')
  })
})

describe('세 곳의 합이 같다 — 대시보드 월 환산 = 이번 달에 셀 비용 표 = 비용 파일 이번 달 기간 합(13-124)', () => {
  it('단가 플랜 · 덮인 계약 · 단가 없는 계약이 섞여도', async () => {
    const a = await sw('단가 쪽')
    const pa = await plan(a, 'Pro', 3, '20000')
    await seat(a, pa, (await people(1))[0]!)
    await createContract(admin, { name: '단가 쪽 연간', vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW', startDate: `${THIS}-01`, endDate: '2099-12-31', months: 12, renewDate: null, autoRenew: false, softwareIds: [a] } as Parameters<typeof createContract>[1])
    const b = await sw('계약 쪽')
    await createContract(admin, { name: '계약 쪽 연간', vendor: null, cycle: 'ANNUAL', amount: '600000', currency: 'KRW', startDate: `${THIS}-01`, endDate: '2099-12-31', months: 12, renewDate: null, autoRenew: false, softwareIds: [b] } as Parameters<typeof createContract>[1])

    const card = await getSoftwareCard(admin, TODAY)
    expect(card.totalKrw).toBe((60000 + 50000).toString())
    expect(card.thisMonth!.sumKrw).toBe(card.totalKrw)
    const rows = (await listCostsForExport(admin, { from: `${THIS}-01`, to: TODAY, limit: 100 })).rows
    const sum = rows.reduce((s, r) => s + BigInt(r.periodKrw ?? 0), 0n)
    expect(sum.toString()).toBe(card.totalKrw)
    expect(rows.find((r) => r.kind === 'PLAN')).toMatchObject({ name: '단가 기준', targets: '단가 쪽 · Pro', periodKrw: '60000' })
    expect(rows.find((r) => r.name === '단가 쪽 연간')).toMatchObject({ monthlyKrw: null, periodKrw: null, note: '단가 기준' })
  })
})

describe('마이그레이션 전후 대시보드 월 환산이 같다(13-123)', () => {
  it('플랜 없는 소프트웨어의 플랜 없는 계정이 기본 플랜으로 이어지고 시트가 켜져도 월 환산은 그대로 · 플랜이 있는 소프트웨어의 관리 전용 계정은 그대로', async () => {
    const [p1, p2] = await people(2)
    // 마이그레이션 전의 모습 — 서비스(기본 플랜을 만드는)를 거치지 않고 만든다
    const bare = await prisma.software.create({ data: { name: '플랜 없음', type: 'SAAS' } })
    const acc = await prisma.softwareAccount.create({ data: { softwareId: bare.id, personId: p1!, consumesSeat: false } })
    await createContract(admin, { name: '플랜 없음 연간', vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW', startDate: `${THIS}-01`, endDate: '2099-12-31', months: 12, renewDate: null, autoRenew: false, softwareIds: [bare.id] } as Parameters<typeof createContract>[1])
    const named = await prisma.software.create({ data: { name: '플랜 있음', type: 'SAAS' } })
    await prisma.licensePlan.create({ data: { softwareId: named.id, name: 'Pro', seatTotal: 5 } })
    const adminOnly = await prisma.softwareAccount.create({ data: { softwareId: named.id, personId: p2!, consumesSeat: false } })
    const before = (await getSoftwareCard(admin, TODAY)).totalKrw

    const sql = readFileSync(join(process.cwd(), 'prisma/migrations/20261201120000_plan_seat_month/migration.sql'), 'utf8')
    const data = sql.slice(sql.indexOf('-- R38-DATA-START'), sql.indexOf('-- R38-DATA-END'))
    for (const stmt of data.split(';').map((x) => x.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean)) await prisma.$executeRawUnsafe(stmt)

    expect((await getSoftwareCard(admin, TODAY)).totalKrw).toBe(before)
    const def = await prisma.licensePlan.findFirstOrThrow({ where: { softwareId: bare.id, isDefault: true } })
    expect(await prisma.softwareAccount.findUniqueOrThrow({ where: { id: acc.id } })).toMatchObject({ planId: def.id, consumesSeat: true })
    expect(await prisma.licensePlan.count({ where: { softwareId: named.id, isDefault: true } })).toBe(0)
    expect(await prisma.softwareAccount.findUniqueOrThrow({ where: { id: adminOnly.id } })).toMatchObject({ planId: null, consumesSeat: false })
  })
})

describe('공개 범위 — 플랜 단가 줄도 플랜 이름 · 셀 시트 · 단가의 공개 범위를 따른다(07-permissions, 리뷰 R-38 security-audit)', () => {
  // `cost` · `software` 조회 권한은 없고, 최고 관리자가 비용(곱 — `cost.amount`)과 좌석만 공개하고 플랜 이름 · 단가는 숨긴 사람.
  // 영역 조회 권한이 있으면 그 영역 칸은 늘 보이므로(`canSeeField`) 새는 길은 이 경우다
  const viewer = withVisibility(asCtx('u-r38-viewer', {}), {
    'cost.amount': { general: true, manager: true },
    'cost.dashSoftware': { general: true, manager: true },
    'software.plan': { general: false, manager: false },
    'software.planPrice': { general: false, manager: false },
    'software.seats': { general: true, manager: true },
  })

  it('화면 — 이름은 소프트웨어만, "n시트 × 월 x" 는 빠지고 금액(곱)만. 내보내기는 공개 범위 밖이라 그대로', async () => {
    const s = await sw('숨김')
    const p = await plan(s, 'Pro', 2, '10000')
    for (const who of await people(1)) await seat(s, p, who)

    const mine = await getSoftwarePlanCosts(viewer, s, [{ id: p, name: null }], TODAY)
    // 상한 2 · 1명 — 빈 좌석 1석 줄(리뷰 R-97)은 좌석이 보이면 함께 온다
    const idle = { seats: 1, cycle: 'MONTHLY', renewOn: null, krw: '10000' }
    expect(mine.plans[p]).toEqual({ currency: 'KRW', krw: '20000', idle })
    const full = await getSoftwarePlanCosts(admin, s, [{ id: p, name: 'Pro' }], TODAY)
    expect(full.plans[p]).toEqual({ seats: 2, unitMonthly: '10000', currency: 'KRW', krw: '20000', idle })

    const row = (await getSoftwareCard(viewer, TODAY)).thisMonth!.rows.find((r) => r.kind === 'PLAN')!
    expect(row).toMatchObject({ label: '숨김', shareKrw: '20000', note: null })
    expect((await getSoftwareCard(admin, TODAY)).thisMonth!.rows.find((r) => r.kind === 'PLAN'))
      .toMatchObject({ label: '숨김 · Pro', note: '2시트 × ₩10,000' })

    // 내보내기는 `cost` 조회가 있어야 하고 공개 범위 밖이다 — 플랜 이름을 숨긴 비용 담당도 파일에는 이름 · 비고가 그대로
    const exporter = withVisibility(asCtx('u-r38-export', { cost: 1 }), { 'software.plan': { general: false, manager: false } })
    const file = (await listCostsForExport(exporter, { from: `${THIS}-01`, to: TODAY, limit: 100 })).rows
    expect(file.find((r) => r.kind === 'PLAN')).toMatchObject({ targets: '숨김 · Pro', note: '2시트 × ₩10,000' })
  })
})

describe('자산이나 다른 소프트웨어를 함께 덮는 계약 — 대상마다 나눈다(03-decisions 13-128)', () => {
  /** 자산 하나 + 단가 플랜 소프트웨어 하나를 덮는 연 ₩2,400,000 계약 — 이달 ₩200,000 을 대상 둘이 ₩100,000 씩 */
  async function mixed() {
    const s = await sw('혼합 단가')
    const p = await plan(s, 'Pro', 2, '10000')
    await seat(s, p, (await people(1))[0]!)
    const a = await registerAsset(admin, {
      name: '혼합 노트북', serial: null, classId: null, attrs: {},
      model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    })
    const c = await createContract(admin, {
      name: '혼합 연간', vendor: null, cycle: 'ANNUAL', amount: '2400000', currency: 'KRW', startDate: `${THIS}-01`, endDate: '2099-12-31', months: 12,
      renewDate: null, autoRenew: false, softwareIds: [s], assetIds: [a.id],
    } as Parameters<typeof createContract>[1])
    return { s, p, c }
  }

  it('① 자산 몫은 대시보드 · 이달 분 표 · 비용 파일에 남고, 소프트웨어 몫만 단가로 — 세 곳의 합이 같다', async () => {
    await mixed()
    // 대시보드 — 소프트웨어 월 환산은 단가(2석 × ₩10,000)만, 자산 몫 ₩100,000 은 "월 임대 · 유지보수" 에 남는다
    const swCard = await getSoftwareCard(admin, TODAY)
    expect(swCard.totalKrw).toBe('20000')
    const hwCard = await getHardwareCard(admin, TODAY)
    expect(hwCard.leaseKrw).toBe('100000')
    const dashboard = BigInt(swCard.totalKrw) + BigInt(hwCard.leaseKrw)

    // 이달 분 표 — 계약 줄은 남은 몫 ₩100,000 · 비고 "일부 단가로 셈", 플랜 단가 줄 ₩20,000
    const table = await listMonthlyCosts(admin, THIS)
    const row = table.find((r) => r.kind === 'CONTRACT')!
    expect(row).toMatchObject({ accrualKrw: '100000', accrualNote: '일부 단가 기준' })
    expect(table.find((r) => r.kind === 'PLAN')).toMatchObject({ accrualKrw: '20000' })
    const tableSum = table.reduce((t, r) => t + BigInt(r.accrualKrw ?? 0), 0n)

    // 비용 파일 — 계약 줄의 월 환산 · 기간 합이 남은 몫, 비고 "일부 단가로 셈"
    const file = (await listCostsForExport(admin, { from: `${THIS}-01`, to: TODAY, limit: 100 })).rows
    expect(file.find((r) => r.name === '혼합 연간')).toMatchObject({ monthlyKrw: '100000', periodKrw: '100000', note: '일부 단가 기준' })
    const fileSum = file.reduce((t, r) => t + BigInt(r.periodKrw ?? 0), 0n)

    expect(dashboard).toBe(120000n)
    expect(tableSum).toBe(dashboard)
    expect(fileSum).toBe(dashboard)
    // 비용 화면의 합계도 같은 읽기 — 계약 행에서 덮인 몫만 뺀다
    expect((await getCostSummary(admin, { from: THIS, to: THIS })).totalAccruedKrw).toBe('120000')
  })

  it('② 계약 탭 비교 줄의 "계약 ₩a" 는 그 소프트웨어의 몫 — 계약 이달 ₩200,000 가운데 ₩100,000', async () => {
    const { s, p, c } = await mixed()
    const got = await getSoftwarePlanCosts(admin, s, [{ id: p, name: 'Pro' }], TODAY)
    expect(got.contracts).toEqual([{ contractIds: [c.id], names: ['혼합 연간'], contractKrw: '100000', planKrw: '20000', diffKrw: '80000' }])
  })
})
