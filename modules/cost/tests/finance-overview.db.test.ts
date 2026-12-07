// 대시보드 재무 개요(01-structure R-98 완료 조건 · 03-decisions 13-185 · 13-182 · 03-flows 13 "재무 개요와 상세"). DB 를 쓰는 테스트다.
// 테스트는 층 검사의 예외라 밑자료를 prisma 와 다른 모듈의 service 로 직접 만든다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { NotFound } from '@/core/domain/errors'
import { kstToday } from '@/core/domain/day'
import { panelsOf } from '@/core/slots'
import { assignAccount, createPlan, createSoftware } from '@/modules/account/service'
import { createContract, getFinanceOverview, getSoftwareFigures } from '../service'
import { addMonths } from '../rules'
import { OLD_ADMIN, asCtx, asUser, withVisibility } from '@/tests/ctx'

const admin: Ctx = asCtx('u-fin', OLD_ADMIN)
const DAY = '2026-11-30'
const base = { vendor: null, renewDate: null, currency: 'KRW', autoRenew: false }

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

async function software(name: string) {
  return prisma.software.create({ data: { name, type: 'SAAS' } })
}

describe('전체 월 비용 추이 — 달마다 합 = 그달 카드 줄 "소프트웨어 월 환산"', () => {
  it('지난 12개월(이번 달 포함) · 달마다 getSoftwareFigures 와 같은 수 · 첫 달 "기준" · 전월 대비(첫 달 대비 없음, 13-200)', async () => {
    const a = await software('협업 메신저')
    const b = await software('디자인 툴')
    // 2026/01 부터 연간 1,200,000(월 100,000), 2026/06 부터 월간 50,000, 2025/10 에 끝난 계약(추이 밖), 일회성(월 환산에 들지 않음)
    await createContract(admin, { ...base, cycle: 'ANNUAL', name: '메신저 연간', amount: '1200000', startDate: '2026-01-01', endDate: '2026-12-31', softwareIds: [a.id] })
    await createContract(admin, { ...base, cycle: 'MONTHLY', name: '디자인 월간', amount: '50000', startDate: '2026-06-01', endDate: '2027-05-31', softwareIds: [b.id] })
    await createContract(admin, { ...base, cycle: 'ANNUAL', name: '지난 계약', amount: '240000', startDate: '2024-11-01', endDate: '2025-10-31', softwareIds: [b.id] })
    await createContract(admin, { ...base, cycle: 'ONETIME', name: '설치비', amount: '900000', startDate: '2026-11-01', endDate: '2026-11-30', softwareIds: [a.id] })

    const o = await getFinanceOverview(admin, DAY)
    const t = o.trend!
    expect(t.points.map((p) => p.period)).toEqual(Array.from({ length: 12 }, (_, i) => addMonths('2026-11', i - 11)))
    for (const p of t.points) {
      expect(p.krw, p.period).toBe((await getSoftwareFigures(admin, `${p.period}-15`)).monthKrw)
    }
    expect(t.points.map((p) => p.krw)).toEqual(['0', '100000', '100000', '100000', '100000', '100000', '150000', '150000', '150000', '150000', '150000', '150000'])
    // 첫 달은 기준(null), 앞 달이 0 이면 견줄 수 없음(null), 6월 +50.0%
    expect(t.points.map((p) => p.pct)).toEqual([null, null, 0, 0, 0, 0, 50, 0, 0, 0, 0, 0])
    expect(t.monthPct).toBe(0)
    expect(t).not.toHaveProperty('firstPct')
    expect(t.points[11]!.krw).toBe((await getSoftwareFigures(admin, DAY)).monthKrw)
  })
})

describe('월간 비용 나눠 보기 — 달마다 월 결제 + 연 결제 월분 + 하드웨어 감가상각 = 전체 월간 비용(13-211, 리뷰 R-117)', () => {
  it('월간 계약 · 덮는 계약 없는 단가 플랜은 월 결제, 연간 계약 · 연간 계약이 덮는 단가 플랜은 연 결제 월분, 일회성은 지금처럼 빠짐', async () => {
    const a = await software('협업 메신저')
    const b = await software('디자인 툴')
    await createContract(admin, { ...base, cycle: 'ANNUAL', name: '메신저 연간', amount: '1200000', startDate: '2026-01-01', endDate: '2026-12-31', softwareIds: [a.id] })
    await createContract(admin, { ...base, cycle: 'MONTHLY', name: '디자인 월간', amount: '50000', startDate: '2026-06-01', endDate: '2027-05-31', softwareIds: [b.id] })
    await createContract(admin, { ...base, cycle: 'ONETIME', name: '설치비', amount: '900000', startDate: '2026-11-01', endDate: '2026-11-30', softwareIds: [a.id] })
    // 단가 플랜 둘 — 연간 계약이 덮는 플랜(2석 × 10,000)과 덮는 계약이 없는 플랜(1석 × 5,000)
    const seat = async (softwareId: string, planId: string, i: number) => {
      const who = await prisma.person.create({ data: { name: `나눔 사람 ${i}`, email: `split-${i}@example.com` } })
      await assignAccount(admin, {
        softwareId, planId, personId: who.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: null,
      })
    }
    const c = (await createSoftware(admin, { name: '문서 도구', vendor: null, type: 'SAAS', note: null })).id
    const cp = (await createPlan(admin, { softwareId: c, name: '팀', seatTotal: 2, unitPrice: '10000', unitPriceMonths: 1, currency: 'KRW' })).id
    for (const i of [1, 2]) await seat(c, cp, i)
    await createContract(admin, { ...base, cycle: 'ANNUAL', name: '문서 연간', amount: '240000', startDate: '2026-01-01', endDate: '2026-12-31', softwareIds: [c] })
    const d = (await createSoftware(admin, { name: '회의 도구', vendor: null, type: 'SAAS', note: null })).id
    const dp = (await createPlan(admin, { softwareId: d, name: '기본', seatTotal: null, unitPrice: '5000', unitPriceMonths: 1, currency: 'KRW' })).id
    await seat(d, dp, 3)

    const t = (await getFinanceOverview(admin, DAY)).trend!
    for (const p of t.points) {
      expect(BigInt(p.monthly!) + BigInt(p.annual!) + BigInt(p.hardware!), p.period).toBe(BigInt(p.krw))
    }
    const now = t.points.at(-1)!
    expect([now.monthly, now.annual, now.hardware]).toEqual([String(50_000 + 5_000), String(100_000 + 20_000), '0'])
    expect(now.krw).toBe((await getSoftwareFigures(admin, DAY)).monthKrw)
  })
})

describe('공개 설정 · 권한(03-flows 13 "재무 개요와 상세" 권한)', () => {
  it('cost 조회 권한이 없으면 공개 설정을 열어도 404 이고 조각을 부르지 않는다 — 이번 달에 셀 비용 조각만 남는다', async () => {
    const opened = withVisibility(asUser('u-user'), {
      'cost.dashSoftware': { general: true, manager: false }, 'cost.amount': { general: true, manager: false },
    })
    await expect(getFinanceOverview(opened, DAY)).rejects.toBeInstanceOf(NotFound)
    await expect(getFinanceOverview(asUser('u-user'), DAY)).rejects.toBeInstanceOf(NotFound)
    expect(panelsOf(opened, 'dashboard.main').map((p) => p.order)).toEqual([20])
    expect(panelsOf(asUser('u-user'), 'dashboard.main')).toHaveLength(0)
    expect(panelsOf(admin, 'dashboard.main').map((p) => p.order)).toEqual([10, 20])
  })

  it('cost 조회 권한이 있으면 줄 넷(갱신 예정 · 미사용 좌석 · 하드웨어 — R-99 · 내년 예상 — R-101)과 추이', async () => {
    const o = await getFinanceOverview(admin, DAY)
    expect(Object.keys(o).sort()).toEqual(['forecast', 'hardware', 'idle', 'period', 'renewals', 'trend'])
    expect(o.forecast).not.toBeNull()
    expect(o.renewals).not.toBeNull()
    expect(o.idle).not.toBeNull()
    expect(o.trend).not.toBeNull()
  })
})

describe('갱신 예정 금액 — 앞으로 12개월, 소프트웨어 계약의 한 주기 금액', () => {
  function day(n: number): string {
    const d = new Date(`${kstToday()}T00:00:00.000Z`)
    d.setUTCDate(d.getUTCDate() + n)
    return d.toISOString().slice(0, 10)
  }

  it('12개월 안만 · 지난 것 · 일회성 · 자산 계약은 빠진다 — 외화는 가장 최근 고시, 막대는 앞 넷 + 그 외', async () => {
    const names = ['가 메신저', '나 디자인', '다 클라우드', '라 백신', '마 회의', '바 문서']
    const amounts = ['3600000', '2400000', '2400000', '2400000', '1200000', '600000']
    for (let i = 0; i < names.length; i++) {
      const sw = await software(names[i]!)
      await createContract(admin, { ...base, cycle: 'ANNUAL', name: `${names[i]} 연간`, amount: amounts[i]!, startDate: day(-300), endDate: day(30 + i * 40), softwareIds: [sw.id] })
    }
    const late = await software('먼 갱신')
    await createContract(admin, { ...base, cycle: 'ANNUAL', name: '13개월 뒤', amount: '9900000', startDate: day(-10), endDate: day(400), softwareIds: [late.id] })
    const gone = await software('지난 갱신')
    await createContract(admin, { ...base, cycle: 'ANNUAL', name: '지남', amount: '9900000', startDate: day(-400), endDate: day(-3), softwareIds: [gone.id] })
    const once = await software('한 번 산 것')
    await createContract(admin, { ...base, cycle: 'ONETIME', name: '구매', amount: '9900000', startDate: day(-10), endDate: day(20), softwareIds: [once.id] })
    // 외화 — 계약 환율 1,300 이 아니라 가장 최근 고시 1,400 으로
    const usd = await software('외화 도구')
    await prisma.fxRate.create({ data: { date: new Date(`${day(-40)}T00:00:00.000Z`), currency: 'USD', rate: '1300' as never, source: '한국수출입은행 매매기준율' } })
    await createContract(admin, {
      ...base, cycle: 'ANNUAL', name: '외화 연간', amount: '1000', currency: 'USD', fxRate: '1300', startDate: day(-40), endDate: day(300), softwareIds: [usd.id],
    } as Parameters<typeof createContract>[1])
    await prisma.fxRate.create({ data: { date: new Date(`${day(-1)}T00:00:00.000Z`), currency: 'USD', rate: '1400' as never, source: '한국수출입은행 매매기준율' } })

    const r = (await getFinanceOverview(admin))!.renewals!
    expect(r.count).toBe(7)
    expect(r.totalKrw).toBe(String(3_600_000 + 2_400_000 * 3 + 1_200_000 + 600_000 + 1_400_000))
    expect(r.bars!.map((b) => [b.label, b.krw, b.rest])).toEqual([
      ['가 메신저', '3600000', false], ['나 디자인', '2400000', false], ['다 클라우드', '2400000', false], ['라 백신', '2400000', false],
      ['그 외 3건', '3200000', true],
    ])
    expect(r.next).toEqual({ on: day(30), name: '가 메신저', krw: '3600000' })
  })

  it('갱신할 계약이 없으면 0건 · 다음 갱신 없음', async () => {
    const r = (await getFinanceOverview(admin))!.renewals!
    expect(r).toEqual({ count: 0, next: null, totalKrw: '0', bars: [] })
  })
})

describe('미사용 좌석 비용(누계) — 단가 플랜, 결제 주기로 나눔(13-182)', () => {
  const TODAY = kstToday()
  const THIS = TODAY.slice(0, 7)

  async function plan(name: string, seatTotal: number, unitPrice: string, used: number) {
    const s = (await createSoftware(admin, { name, vendor: null, type: 'SAAS', note: null })).id
    const p = (await createPlan(admin, { softwareId: s, name: '기본', seatTotal, unitPrice, unitPriceMonths: 1, currency: 'KRW' })).id
    for (let i = 0; i < used; i++) {
      const who = (await prisma.person.create({ data: { name: `${name} 사람 ${i}`, email: `${encodeURIComponent(name)}-${i}@example.com` } })).id
      await assignAccount(admin, {
        softwareId: s, planId: p, personId: who, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: null,
      })
    }
    return { s, p }
  }

  it('지난 달 기록 + 이번 달 — 빈 좌석 × 그달 1석 단가의 합, 이번 달 사용 · 미사용 석, 월 결제 · 연 결제 줄', async () => {
    const m = await plan('문서 협업', 10, '10000', 5) // 빈 5석, 계약 없음 → 월 결제
    const y = await plan('디자인', 6, '20000', 3) // 빈 3석, 연 결제
    await createContract(admin, {
      ...base, cycle: 'ANNUAL', name: '디자인 연간', amount: '1440000', startDate: `${THIS}-01`, endDate: '2099-12-31', months: 12,
      renewDate: '2027-03-20', softwareIds: [y.s], planBySoftware: { [y.s]: y.p },
    } as Parameters<typeof createContract>[1])
    // 지난달 기록 — 문서 협업이 그때는 10석 중 8석(빈 2석)
    const last = addMonths(THIS, -1)
    await prisma.planSeatMonth.upsert({
      where: { planId_period: { planId: m.p, period: last } },
      create: { planId: m.p, softwareId: m.s, period: last, seatCap: 10, seatsUsed: 8, unitPrice: '10000' as never, unitPriceMonths: 1, currency: 'KRW' },
      update: { seatCap: 10, seatsUsed: 8, unitPrice: '10000' as never, unitPriceMonths: 1, currency: 'KRW' },
    })

    const x = (await getFinanceOverview(admin))!.idle!
    // 이번 달 5 × 10,000 + 3 × 20,000, 지난달 2 × 10,000
    expect(x.totalKrw).toBe(String(50_000 + 60_000 + 20_000))
    expect(x.plans).toBe(2)
    expect([x.usedSeats, x.idleSeats]).toEqual([8, 8])
    expect(x.rows).toEqual([
      { label: '문서 협업 · 기본', seats: 5, cycle: 'MONTHLY', renewOn: null, krw: '50000' },
      { label: '디자인 · 기본', seats: 3, cycle: 'ANNUAL', renewOn: '2027-03-20', krw: '720000' },
    ])
  })
})
