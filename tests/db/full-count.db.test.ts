import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { kstToday } from '@/core/domain/day'
import { pageRange } from '@/core/domain/page-range'
import { getCostSummary, listAccruals, listContracts } from '@/modules/cost/service'
import { costParts } from '@/modules/cost/rules'
import { countAccountsByView, listAccounts } from '@/modules/account/service'
import { countDueSoon } from '@/modules/expiry/service'
import { asSuper } from '@/tests/ctx'

/**
 * **조회 건수 제한을 넘는 자료**(rulebook 03-service "조회 건수 제한", 03-decisions 13-401 · 리뷰 R-353).
 * 자료가 적으면 `take` 가 있어도 결과가 같아 테스트가 검출하지 못한다 — 예전 제한 값(월 환산 2,000행 · 계약 500건 · 계정 1,000건 ·
 * 무상 수리 500건)을 넘는 행을 준비해 화면이 쓰는 숫자와 DB 의 행 수를 대조한다. 행은 `createMany` 로 바로 넣는다(규칙을 보는 테스트가 아니다).
 */
const admin: Ctx = asSuper('u-r353')
const TODAY = kstToday()
const day = (s: string) => new Date(`${s}T00:00:00.000Z`)
const shift = (months: number) => {
  const d = day(`${TODAY.slice(0, 7)}-01`)
  d.setUTCMonth(d.getUTCMonth() + months)
  return d.toISOString().slice(0, 7)
}

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

/** 계약 `n` 건 — 주기를 돌려 가며. 종료일은 1년 뒤 근처, 갱신일은 일부만 90일 안 */
async function contracts(n: number) {
  const data = Array.from({ length: n }, (_, i) => {
    const cycle = (['ANNUAL', 'MONTHLY', 'ONETIME'] as const)[i % 3]!
    const end = new Date(day(TODAY))
    end.setUTCDate(end.getUTCDate() + 30 + (i % 400))
    return {
      name: `규모 계약 ${String(i).padStart(4, '0')}`, vendor: `업체 ${i % 17}`, cycle, amount: 1000 + i, currency: 'KRW',
      startDate: day(`${shift(-6)}-01`), endDate: end, months: 12,
    }
  })
  await prisma.contract.createMany({ data })
  return prisma.contract.findMany({ select: { id: true, cycle: true }, orderBy: { name: 'asc' } })
}

describe('월별 비용 — 월 환산 2,001행 이상(R-353)', () => {
  it('12개월 합이 각 달 합의 합계와 같고, 주기별 금액 + 플랜 단가 = 관리용 월간 비용', async () => {
    const cs = await contracts(180)
    const months = Array.from({ length: 12 }, (_, i) => shift(i - 5))
    const rows = cs.flatMap((c, ci) => months.map((period, mi) => ({ contractId: c.id, period, amountKrw: 1000 + ci * 7 + mi })))
    expect(rows.length).toBeGreaterThan(2000)
    await prisma.costAccrual.createMany({ data: rows })
    const from = months[0]!
    const to = months[11]!

    const accruals = await listAccruals(admin, { from, to })
    expect(accruals.filter((a) => !a.plan)).toHaveLength(rows.length)

    const summary = await getCostSummary(admin, { from, to })
    const byMonth = summary.months.reduce((t, m) => t + BigInt(m.accruedKrw), 0n)
    const expected = rows.reduce((t, r) => t + BigInt(r.amountKrw), 0n)
    expect(byMonth).toBe(expected)
    expect(BigInt(summary.totalAccruedKrw)).toBe(expected)

    // 카드의 막대 — 주기별 금액과 플랜 단가의 합이 관리용 월간 비용과 같다(나머지로 세지 않는다)
    const { byCycle, planKrw } = costParts(accruals, [])
    expect(planKrw).toBe(0n)
    expect(byCycle.reduce((t, c) => t + c.krw, 0n) + planKrw).toBe(BigInt(summary.totalAccruedKrw))
    expect(byCycle.reduce((t, c) => t + c.n, 0)).toBe(cs.length)

    // 주기를 고르면 그 주기만 — 고른 주기의 합도 관리용 월간 비용과 같다
    const annual = await getCostSummary(admin, { from, to, cycles: ['ANNUAL'] })
    const annualParts = costParts(accruals, ['ANNUAL'])
    expect(annualParts.byCycle.map((c) => c.cycle)).toEqual(['ANNUAL'])
    expect(annualParts.byCycle[0]!.krw + annualParts.planKrw).toBe(BigInt(annual.totalAccruedKrw))
  })
})

describe('계약 목록 — 501건(R-353)', () => {
  it('목록이 모두 오고, 페이지로 나누면 중복 · 누락 없이 같은 건수', async () => {
    await contracts(501)
    const all = await listContracts(admin, { includeArchived: true })
    expect(all).toHaveLength(501)
    expect(await prisma.contract.count()).toBe(501)
    const seen = new Set<string>()
    const size = 50
    const pages = pageRange(all.length, size, 1).pages
    expect(pages).toBe(11)
    for (let p = 1; p <= pages; p++) {
      const r = pageRange(all.length, size, p)
      for (const c of all.slice(r.skip, r.skip + size)) {
        expect(seen.has(c.id)).toBe(false)
        seen.add(c.id)
      }
    }
    expect(seen.size).toBe(501)
  })
})

describe('계정 관리 — 1,001건(R-353)', () => {
  it('결과 문장 · 버튼 · 페이지의 전체 건수가 같다', async () => {
    const sw = await prisma.software.create({ data: { name: '규모 소프트웨어', type: 'SAAS' } })
    const plan = await prisma.licensePlan.create({ data: { softwareId: sw.id, name: 'Basic', isDefault: true } })
    await prisma.person.createMany({ data: Array.from({ length: 1001 }, (_, i) => ({ name: `계정 사람 ${i}`, email: `acct-${i}@r353.example.com` })) })
    const people = await prisma.person.findMany({ select: { id: true } })
    await prisma.softwareAccount.createMany({ data: people.map((p) => ({ softwareId: sw.id, planId: plan.id, personId: p.id })) })

    const rows = await listAccounts(admin, { statuses: ['ACTIVE', 'SUSPENDED'] })
    const counts = await countAccountsByView(admin, { statuses: ['ACTIVE', 'SUSPENDED'] })
    expect(rows).toHaveLength(1001)
    expect(counts.all).toBe(1001)
    expect(pageRange(rows.length, 50, 99).page).toBe(21)
    expect(pageRange(rows.length, 50, 21).to).toBe(1001)
  })
})

describe('오늘 할 일 — 무상 수리 만료 501건(R-353)', () => {
  it('"30일 안에 만료" 의 무상 수리 건수가 501', async () => {
    const soon = new Date(day(TODAY))
    soon.setUTCDate(soon.getUTCDate() + 10)
    await prisma.asset.createMany({
      data: Array.from({ length: 501 }, (_, i) => ({ assetNo: `R353-${String(i).padStart(4, '0')}`, name: `무상 수리 자산 ${i}`, warrantyUntil: soon })),
    })
    expect((await countDueSoon(admin)).warranty).toBe(501)
  })
})
