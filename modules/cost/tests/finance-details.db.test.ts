// 재무 상세 — 갱신 예정 · 미사용 좌석 · 팀별 1인당(01-structure R-100 완료 조건 · 03-decisions 13-185 · 13-182 · 03-flows 13 "재무 개요와 상세").
// DB 를 쓰는 테스트다. 테스트는 층 검사의 예외라 밑자료를 prisma 와 다른 모듈의 service 로 직접 만든다. 이름 · 주소는 지어낸 것이다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { NotFound } from '@/core/domain/errors'
import { kstToday } from '@/core/domain/day'
import { assignAccount, createPlan, createSoftware } from '@/modules/account/service'
import {
  createContract, getFinanceOverview, getIdleSeatsFinance, getRenewalsFinance, getSoftwareCard, getTeamCostFinance, terminateContract,
} from '../service'
import { addMonths } from '../rules'
import { OLD_ADMIN, asCtx, asUser, withVisibility } from '@/tests/ctx'

const admin: Ctx = asCtx('u-finx', OLD_ADMIN)
const base = { vendor: null, renewDate: null, currency: 'KRW', autoRenew: false }
const TODAY = kstToday()
const THIS = TODAY.slice(0, 7)

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

function day(n: number): string {
  const d = new Date(`${TODAY}T00:00:00.000Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

async function software(name: string) {
  return prisma.software.create({ data: { name, type: 'SAAS' } })
}

describe('권한 — cost 조회와 cost.dashSoftware 가 없으면 세 화면 모두 404', () => {
  it('공개 설정만 연 일반 사용자 · 아무것도 없는 사용자는 404', async () => {
    const opened = withVisibility(asUser('u-user'), {
      'cost.dashSoftware': { general: true, manager: false }, 'cost.amount': { general: true, manager: false },
    })
    for (const ctx of [opened, asUser('u-user')]) {
      await expect(getRenewalsFinance(ctx, { range: 12, currency: 'all' })).rejects.toBeInstanceOf(NotFound)
      await expect(getIdleSeatsFinance(ctx, { months: 12 })).rejects.toBeInstanceOf(NotFound)
      await expect(getTeamCostFinance(ctx, { team: null, months: 3 })).rejects.toBeInstanceOf(NotFound)
    }
  })
})

describe('갱신 예정 상세 — 개요 줄과 같은 읽기', () => {
  it('12개월 합계 = 개요 줄 금액 · 누계 끝 = 합계 · 외화는 가장 최근 고시와 통화 꼬리표 · 일회성 · 해지 · 갱신한 계약은 빠짐', async () => {
    const a = await software('가 메신저')
    const b = await software('나 디자인')
    const usd = await software('다 외화 도구')
    const once = await software('라 한 번 산 것')
    const cut = await software('마 해지한 것')
    await createContract(admin, { ...base, cycle: 'ANNUAL', name: '메신저 연간', amount: '3600000', startDate: day(-300), endDate: day(30), softwareIds: [a.id] })
    await createContract(admin, { ...base, cycle: 'ANNUAL', name: '디자인 연간', amount: '2400000', startDate: day(-200), endDate: day(220), softwareIds: [b.id] })
    await prisma.fxRate.create({ data: { date: new Date(`${day(-40)}T00:00:00.000Z`), currency: 'USD', rate: '1300' as never, source: '한국수출입은행 매매기준율' } })
    await createContract(admin, {
      ...base, cycle: 'ANNUAL', name: '외화 연간', amount: '1000', currency: 'USD', fxRate: '1300', startDate: day(-40), endDate: day(100), softwareIds: [usd.id],
    } as Parameters<typeof createContract>[1])
    await prisma.fxRate.create({ data: { date: new Date(`${day(-1)}T00:00:00.000Z`), currency: 'USD', rate: '1400' as never, source: '한국수출입은행 매매기준율' } })
    await createContract(admin, { ...base, cycle: 'ONETIME', name: '구매', amount: '9900000', startDate: day(-10), endDate: day(20), softwareIds: [once.id] })
    const gone = await createContract(admin, { ...base, cycle: 'ANNUAL', name: '해지 연간', amount: '9900000', startDate: day(-100), endDate: day(60), softwareIds: [cut.id] })
    await terminateContract(admin, { id: gone.id, version: 0, on: TODAY })
    // 갱신한 계약 — 뒤 계약이 있으면 앞 계약은 빠지고 뒤 계약만 든다
    const old = await createContract(admin, { ...base, cycle: 'ANNUAL', name: '메신저 앞 계약', amount: '1000000', startDate: day(-500), endDate: day(10), softwareIds: [a.id] })
    await createContract(admin, {
      ...base, cycle: 'ANNUAL', name: '메신저 뒤 계약', amount: '1100000', startDate: day(11), endDate: day(375), softwareIds: [a.id], previousId: old.id,
    } as Parameters<typeof createContract>[1])

    const d = await getRenewalsFinance(admin, { range: 12, currency: 'all' })
    const o = (await getFinanceOverview(admin)).renewals!
    expect(d.totalKrw).toBe(o.totalKrw)
    expect(d.totalKrw).toBe(String(3_600_000 + 2_400_000 + 1_400_000))
    expect(d.rows.map((r) => [r.on, r.name, r.krw, r.currency])).toEqual([
      [day(30), '가 메신저', '3600000', null],
      [day(100), '다 외화 도구', '1400000', 'USD'],
      [day(220), '나 디자인', '2400000', null],
    ])
    expect(d.months[0]!.period).toBe(THIS)
    expect(d.months.at(-1)!.cumulative).toBe(d.totalKrw)
    expect(d.peak).toEqual({ period: day(30).slice(0, 7), name: '가 메신저', krw: d.months.find((m) => m.period === day(30).slice(0, 7))!.krw })

    // 구분 — 원화 · 외화
    expect((await getRenewalsFinance(admin, { range: 12, currency: 'fx' })).rows.map((r) => r.name)).toEqual(['다 외화 도구'])
    expect((await getRenewalsFinance(admin, { range: 12, currency: 'krw' })).rows.map((r) => r.name)).toEqual(['가 메신저', '나 디자인'])
    // 6개월 — 220일 뒤 갱신은 빠진다
    const six = await getRenewalsFinance(admin, { range: 6, currency: 'all' })
    expect(six.rows.map((r) => r.name)).toEqual(['가 메신저', '다 외화 도구'])
    // 이번 달부터 6개월 뒤 전날이 든 달까지 — 6 또는 7 달
    expect([6, 7]).toContain(six.months.length)
  })
})

describe('미사용 좌석 상세 — 누계 = 달별 (셀 − 사용) × 월 단가 합', () => {
  async function plan(name: string, seatTotal: number, unitPrice: string, used: number, orgId: string | null = null) {
    const s = (await createSoftware(admin, { name, vendor: null, type: 'SAAS', note: null })).id
    const p = (await createPlan(admin, { softwareId: s, name: '기본', seatTotal, unitPrice, unitPriceMonths: 1, currency: 'KRW' })).id
    for (let i = 0; i < used; i++) {
      const who = (await prisma.person.create({ data: { name: `${name} 사람 ${i}`, email: `idle-${encodeURIComponent(name)}-${i}@example.com`, orgId } })).id
      await assignAccount(admin, {
        softwareId: s, planId: p, personId: who, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: null,
      })
    }
    return { s, p }
  }
  async function month(x: { s: string; p: string }, period: string, cap: number, used: number, price: string) {
    await prisma.planSeatMonth.upsert({
      where: { planId_period: { planId: x.p, period } },
      create: { planId: x.p, softwareId: x.s, period, seatCap: cap, seatsUsed: used, unitPrice: price as never, unitPriceMonths: 1, currency: 'KRW' },
      update: { seatCap: cap, seatsUsed: used, unitPrice: price as never, unitPriceMonths: 1, currency: 'KRW' },
    })
  }

  it('12개월 합계 = 개요 줄 누계 · 줄 누계의 합 = 합계 · 이어진 달은 끊긴 달에서 다시 1 · 기록 시작 후 n개월분', async () => {
    const org = await prisma.org.create({ data: { name: '디자인팀' } })
    const m = await plan('문서 협업', 10, '10000', 5, org.id) // 이번 달 빈 5석
    const y = await plan('디자인', 6, '20000', 3) // 이번 달 빈 3석
    // 문서 협업 — 2달 전 빈 2석, 지난달 빈 0석(끊김) → 이어진 달 1
    await month(m, addMonths(THIS, -2), 10, 8, '10000')
    await month(m, addMonths(THIS, -1), 10, 10, '10000')
    // 디자인 — 3달 전부터 지난달까지 빈 1석 → 이번 달까지 4달 이어짐
    for (const k of [-3, -2, -1]) await month(y, addMonths(THIS, k), 6, 5, '20000')

    const d = await getIdleSeatsFinance(admin, { months: 12 })
    const o = (await getFinanceOverview(admin)).idle!
    expect(d.totalKrw).toBe(o.totalKrw)
    // 문서 협업 5 × 10,000 + 2 × 10,000, 디자인 3 × 20,000 + 3 × 1 × 20,000
    expect(d.totalKrw).toBe(String(50_000 + 20_000 + 60_000 + 60_000))
    expect(d.plans.reduce((s, p) => s + BigInt(p.krw!), 0n).toString()).toBe(d.totalKrw)
    expect(d.trend!.reduce((s, p) => s + BigInt(p.krw), 0n).toString()).toBe(d.totalKrw)
    expect(d.plans.map((p) => [p.label, p.idle, p.used, p.streak, p.seatKrw, p.krw, p.teams])).toEqual([
      ['디자인 · 기본', 3, 3, 4, '20000', '120000', null],
      ['문서 협업 · 기본', 5, 5, 1, '10000', '70000', '디자인팀'],
    ])
    expect(d.idleSeats).toBe(8)
    // 그래프 아래 목록(13-207) — 이번 달 미사용 비용 = 그래프 이번 달 값 = 줄 금액의 합, 금액 큰 순, 이어진 달 3개월 이상만 정리 권고
    expect(d.now!.krw).toBe(d.trend![d.trend!.length - 1]!.krw)
    expect(d.now!.krw).toBe(String(3 * 20_000 + 5 * 10_000))
    expect(d.now!.rows.reduce((s, r) => s + BigInt(r.krw!), 0n).toString()).toBe(d.now!.krw)
    expect(d.now!.rows.map((r) => [r.label, r.idle, r.krw, r.cleanup])).toEqual([
      ['디자인 · 기본', 3, '60000', true],
      ['문서 협업 · 기본', 5, '50000', false],
    ])
    // 상단 누계(13-208) = 표 합계 줄 누계 — 둘 다 같은 totalKrw 이고, 표 줄 누계의 합과 같다(위)
    // 기록은 3달 전부터 — 12개월 가운데 4개월분
    expect(d.recorded).toBe(4)
    // 막대의 기록 전 달(13-233 ①, 리뷰 R-147) — 머리 "4개월분" 과 같은 기준: 앞 8달은 기록 없음, 기록 달부터는 금액이 0 이어도 기록 있음
    expect(d.trend!.map((p) => p.recorded)).toEqual([...Array(8).fill(false), true, true, true, true])
    expect(d.trend!.filter((p) => !p.recorded).every((p) => p.krw === '0')).toBe(true)
    // 3개월 — 기간이 기록 안이라 표시 없음, 그 기간 누계만
    const three = await getIdleSeatsFinance(admin, { months: 3 })
    expect(three.recorded).toBeNull()
    expect(three.trend!.every((p) => p.recorded)).toBe(true)
    expect(three.totalKrw).toBe(String(50_000 + 20_000 + 60_000 + 2 * 20_000))
  })
})

describe('미사용 좌석 월간 비용 — 쌓인 막대의 두 칸(13-211, 리뷰 R-117)', () => {
  it('플랜을 덮는 계약의 주기로 가른다 — 연간은 연 결제 월분, 계약 없음은 월 결제, 일회성뿐이면 연 결제 월분 · 달마다 두 칸 합 = 그달 금액', async () => {
    const make = async (name: string, cap: number, price: string, used: number) => {
      const s = (await createSoftware(admin, { name, vendor: null, type: 'SAAS', note: null })).id
      const p = (await createPlan(admin, { softwareId: s, name: '기본', seatTotal: cap, unitPrice: price, unitPriceMonths: 1, currency: 'KRW' })).id
      for (let i = 0; i < used; i++) {
        const who = (await prisma.person.create({ data: { name: `${name} ${i}`, email: `pay-${encodeURIComponent(name)}-${i}@example.com` } })).id
        await assignAccount(admin, {
          softwareId: s, planId: p, personId: who, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: null,
        })
      }
      return s
    }
    const yearly = await make('연 결제 도구', 4, '10000', 1) // 빈 3석 × 10,000
    await make('월 결제 도구', 2, '20000', 1) // 빈 1석 × 20,000, 덮는 계약 없음
    const once = await make('한 번 산 도구', 3, '5000', 1) // 빈 2석 × 5,000, 일회성뿐
    await createContract(admin, { ...base, cycle: 'ANNUAL', name: '연 결제 계약', amount: '480000', startDate: day(-30), endDate: day(300), softwareIds: [yearly] })
    await createContract(admin, { ...base, cycle: 'ONETIME', name: '한 번 산 계약', amount: '90000', startDate: day(-30), endDate: day(300), softwareIds: [once] })

    const d = await getIdleSeatsFinance(admin, { months: 3 })
    for (const p of d.trend!) expect(BigInt(p.monthly) + BigInt(p.annual), p.period).toBe(BigInt(p.krw))
    const now = d.trend!.at(-1)!
    expect([now.monthly, now.annual, now.krw]).toEqual(['20000', String(30_000 + 10_000), '60000'])
  })
})

describe('팀별 1인당 상세 — 사람 몫 합 ÷ 지금 재직 인원', () => {
  it('팀 몫 합 = 비교 탭 팀별 줄 · 1인당 × 인원 ≤ 합 · 지난달도 지금 소속 · 팀 거르기', async () => {
    const dev = await prisma.org.create({ data: { name: '개발팀' } })
    const ops = await prisma.org.create({ data: { name: '운영팀' } })
    const sw = (await createSoftware(admin, { name: '코드 저장소', vendor: null, type: 'SAAS', note: null })).id
    const p = (await createPlan(admin, { softwareId: sw, name: '기본', seatTotal: 3, unitPrice: null, currency: null })).id
    const people = [
      await prisma.person.create({ data: { name: '가', email: 'team-a@example.com', orgId: dev.id } }),
      await prisma.person.create({ data: { name: '나', email: 'team-b@example.com', orgId: dev.id } }),
      await prisma.person.create({ data: { name: '다', email: 'team-c@example.com', orgId: ops.id } }),
    ]
    // 운영팀에 좌석 없는 사람 하나 더 — 인원(분모)에만 든다
    await prisma.person.create({ data: { name: '라', email: 'team-d@example.com', orgId: ops.id } })
    for (const who of people) {
      await assignAccount(admin, {
        softwareId: sw, planId: p, personId: who.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: null,
      })
    }
    // 월 300,001 — 좌석 셋이 나눈다(나머지는 공통)
    await createContract(admin, {
      ...base, cycle: 'MONTHLY', name: '저장소 월간', amount: '300001', startDate: `${addMonths(THIS, -1)}-01`, endDate: '2099-12-31', softwareIds: [sw],
    })

    const d = await getTeamCostFinance(admin, { team: null, months: 3 })
    expect(d.periods).toEqual([addMonths(THIS, -2), addMonths(THIS, -1), THIS])
    const card = await getSoftwareCard(admin)
    const teamTab = card.tabs.find((t) => t.key === 'team')!
    for (const r of d.rows) {
      // 비교 탭 팀별 표(13-204)의 인원 · 1인당 · 금액이 이 화면의 이번 달 줄과 같다 — 같은 셈
      const line = teamTab.teams!.find((l) => l.orgId === r.orgId)
      expect(r.totalKrw, r.name).toBe(line?.amountKrw ?? '0')
      if (line) expect([line.people, line.perHeadKrw], r.name).toEqual([r.people, r.perHead!.at(-1)])
      const per = BigInt(r.perHead!.at(-1)!)
      expect(per * BigInt(r.people) <= BigInt(r.totalKrw!)).toBe(true)
      expect((per + 1n) * BigInt(r.people) > BigInt(r.totalKrw!)).toBe(true)
    }
    const devRow = d.rows.find((r) => r.orgId === dev.id)!
    const opsRow = d.rows.find((r) => r.orgId === ops.id)!
    expect([devRow.people, opsRow.people]).toEqual([2, 2])
    // 계약 시작 전 달은 0, 시작한 달부터 같은 몫(지금 좌석으로 센다) → 전월 대비 0%
    expect(devRow.perHead![0]).toBe('0')
    expect(devRow.perHead![1]).toBe(devRow.perHead![2])
    expect(devRow.pct).toBe(0)
    // 이번 달 팀 막대의 두 칸(13-211) — 월간 계약뿐이라 모두 월 결제, 두 칸 합 = 팀 몫
    for (const r of d.rows) expect([r.monthlyKrw, r.annualKrw], r.name).toEqual([r.totalKrw, '0'])

    const one = await getTeamCostFinance(admin, { team: ops.id, months: 6 })
    expect(one.team).toBe(ops.id)
    expect(one.rows.map((r) => r.orgId)).toEqual([ops.id])
    expect(one.periods).toHaveLength(6)
    // 모르는 팀이면 전체
    expect((await getTeamCostFinance(admin, { team: 'nope', months: 3 })).team).toBeNull()
  })
})

describe('팀별 1인당 — 이번 달 팀 막대의 두 칸(13-211, 리뷰 R-117)', () => {
  it('월간 계약 몫은 월 결제, 연간 계약 몫은 연 결제 월분 — 팀마다 두 칸 합 = 팀 몫', async () => {
    const dev = await prisma.org.create({ data: { name: '개발팀' } })
    const ops = await prisma.org.create({ data: { name: '운영팀' } })
    const sw = (await createSoftware(admin, { name: '코드 저장소', vendor: null, type: 'SAAS', note: null })).id
    const p = (await createPlan(admin, { softwareId: sw, name: '기본', seatTotal: 3, unitPrice: null, currency: null })).id
    const orgs = [dev.id, dev.id, ops.id]
    for (const [i, orgId] of orgs.entries()) {
      const who = await prisma.person.create({ data: { name: `두 칸 ${i}`, email: `pay-team-${i}@example.com`, orgId } })
      await assignAccount(admin, {
        softwareId: sw, planId: p, personId: who.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: null,
      })
    }
    await createContract(admin, { ...base, cycle: 'MONTHLY', name: '저장소 월간', amount: '30000', startDate: `${addMonths(THIS, -1)}-01`, endDate: '2099-12-31', softwareIds: [sw] })
    await createContract(admin, { ...base, cycle: 'ANNUAL', name: '저장소 연간', amount: '1200000', startDate: `${addMonths(THIS, -1)}-01`, endDate: `${addMonths(THIS, 10)}-28`, softwareIds: [sw] })

    const d = await getTeamCostFinance(admin, { team: null, months: 3 })
    for (const r of d.rows) expect(BigInt(r.monthlyKrw!) + BigInt(r.annualKrw!), r.name).toBe(BigInt(r.totalKrw!))
    const devRow = d.rows.find((r) => r.orgId === dev.id)!
    const opsRow = d.rows.find((r) => r.orgId === ops.id)!
    expect([devRow.monthlyKrw, opsRow.monthlyKrw]).toEqual(['20000', '10000'])
    expect(BigInt(devRow.annualKrw!) > 0n && BigInt(opsRow.annualKrw!) > 0n).toBe(true)
  })
})
