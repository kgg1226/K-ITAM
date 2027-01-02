// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 자동 갱신 계약의 연장(03-decisions 13-433, docs/flows/cost.md "자동 갱신 계약의 연장", 리뷰 R-392).
// 같은 달의 금액을 대시보드(월간 비용 카드) · 월별 비용 합계 · 월별 비용 표 · 소프트웨어 목록(월간 비용) · 비용 파일 다섯 곳에서 읽어 모두 같은지 본다.
// 테스트는 층 검사의 예외라 다른 모듈의 service 를 직접 불러 밑자료를 만든다. 이름은 지어낸 것이다(03-decisions 13-150).
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { createSoftware } from '@/modules/account/service'
import {
  archiveContract, createContract, getContract, getCostSummary, getSoftwareFigures, getTargetCosts, listCostsForExport,
  listMonthlyCosts, terminateContract, type ContractInput,
} from '../service'
import { lastDayOf } from '../rules'
import { OLD_ADMIN, asCtx } from '@/tests/ctx'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const TODAY = '2027-01-15'

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

async function software(name = '예시 협업 도구') {
  return createSoftware(admin, { name, vendor: null, type: 'SAAS', note: null })
}

function contract(softwareId: string, over: Partial<ContractInput> = {}) {
  return createContract(admin, {
    name: '예시 협업 도구 연간', vendor: '예시 공급사', cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
    startDate: '2026-01-01', endDate: '2026-12-31', renewDate: null, autoRenew: true, softwareIds: [softwareId],
    ...over,
  })
}

/** 그 달의 금액을 다섯 곳에서 읽는다. 대시보드는 그 달에 속한 날을 오늘로 본다. */
async function figures(softwareId: string, period: string) {
  const today = period === '2027-01' ? TODAY : `${period}-15`
  const [card, summary, table, sw, file] = await Promise.all([
    getSoftwareFigures(admin, today),
    getCostSummary(admin, { from: period, to: period }),
    listMonthlyCosts(admin, period),
    getTargetCosts(admin, [softwareId], period, today),
    listCostsForExport(admin, { from: `${period}-01`, to: lastDayOf(period), limit: 1000 }),
  ])
  return {
    dashboard: Number(card.monthKrw),
    summary: Number(summary.totalAccruedKrw),
    table: table.reduce((a, r) => a + Number(r.accrualKrw ?? 0), 0),
    software: Number(sw.get(softwareId)?.monthlyKrw ?? 0),
    file: file.rows.reduce((a, r) => a + Number(r.periodKrw ?? 0), 0),
  }
}

const same = (n: number) => ({ dashboard: n, summary: n, table: n, software: n, file: n })

describe('자동 갱신 계약의 연장 — 다섯 곳이 같은 금액', () => {
  it('갱신 계약 없음 — 끝난 뒤의 달에 기본 월액을 연장한다', async () => {
    const sw = await software()
    await contract(sw.id)
    expect(await figures(sw.id, '2027-01')).toEqual(same(100_000))
    expect(await figures(sw.id, '2027-06')).toEqual(same(100_000))
  })

  it('자동 갱신이 아니면 끝난 뒤는 0', async () => {
    const sw = await software()
    await contract(sw.id, { autoRenew: false })
    expect(await figures(sw.id, '2027-01')).toEqual(same(0))
  })

  it('바로 이어지는 갱신 계약 — 이전 계약은 연장하지 않고 갱신 계약 금액만', async () => {
    const sw = await software()
    const a = await contract(sw.id)
    await contract(sw.id, { amount: '1320000', startDate: '2027-01-01', endDate: '2027-12-31', previousId: a.id })
    expect(await figures(sw.id, '2027-01')).toEqual(same(110_000))
  })

  it('갱신 계약 시작 월 전에 공백이 있으면 그 전달까지만 연장한다', async () => {
    const sw = await software()
    const a = await contract(sw.id)
    await contract(sw.id, { amount: '1320000', startDate: '2027-03-01', endDate: '2028-02-29', previousId: a.id })
    expect(await figures(sw.id, '2027-02')).toEqual(same(100_000))
    expect(await figures(sw.id, '2027-03')).toEqual(same(110_000))
  })

  it('갱신 계약이 둘 이상이면 가장 이른 시작 월 기준 — 갱신 계약을 해지해도 이전 계약을 다시 연장하지 않는다', async () => {
    const sw = await software()
    const a = await contract(sw.id)
    const b = await contract(sw.id, { name: '예시 협업 도구 2027', amount: '1320000', startDate: '2027-02-01', endDate: '2028-01-31', previousId: a.id })
    await contract(sw.id, { name: '예시 협업 도구 추가', amount: '2400000', startDate: '2027-04-01', endDate: '2028-03-31', previousId: a.id })
    expect(await figures(sw.id, '2027-01')).toEqual(same(100_000))
    expect(await figures(sw.id, '2027-03')).toEqual(same(110_000))
    const got = await getContract(admin, b.id)
    await terminateContract(admin, { id: b.id, version: got.version, on: '2027-02-28' })
    // b 는 2027/02 까지, a 는 2027/01 까지 — 2027/03 은 0
    expect(await figures(sw.id, '2027-03')).toEqual(same(0))
  })

  it('만료 전에 미리 갱신 — 갱신 계약 시작 월 전달까지만 이전 계약을 센다', async () => {
    const sw = await software()
    const a = await contract(sw.id, { startDate: '2026-07-01', endDate: '2027-06-30' })
    await contract(sw.id, { amount: '1320000', startDate: '2027-07-01', endDate: '2028-06-30', previousId: a.id })
    expect(await figures(sw.id, '2027-06')).toEqual(same(100_000))
    expect(await figures(sw.id, '2027-07')).toEqual(same(110_000))
    // 연 비용(2027/01 ~ 2027/12) = 100,000 × 6 + 110,000 × 6 — 이전 계약을 7월 뒤로 연장하지 않는다
    expect((await getSoftwareFigures(admin, TODAY)).yearKrw).toBe('1260000')
  })

  it('월 결제 · 외화 계약도 같다', async () => {
    const sw = await software()
    // 월 결제의 금액은 한 달 금액이다
    await contract(sw.id, { cycle: 'MONTHLY', amount: '30000', startDate: '2026-10-01', endDate: '2026-12-31' })
    expect(await figures(sw.id, '2027-01')).toEqual(same(30_000))
    const usd = await software('예시 문서 도구')
    await contract(usd.id, { name: '예시 문서 도구', currency: 'USD', amount: '1200', fxAuto: false, fxRate: '1400', fxSource: '예시 고시' })
    const f = await figures(usd.id, '2027-01')
    expect(f.software).toBe(140_000)
    expect(f).toEqual({ ...same(170_000), software: 140_000 })
  })

  it('일회성은 자동 갱신을 선택해도 연장하지 않는다', async () => {
    const sw = await software()
    await contract(sw.id, { cycle: 'ONETIME', startDate: '2026-11-01', endDate: '2026-12-31' })
    expect(await figures(sw.id, '2027-01')).toEqual(same(0))
    const card = await getSoftwareFigures(admin, TODAY)
    expect(JSON.stringify(card)).not.toContain('600000')
  })

  it('연장 중에 해지하면 해지 월까지 연장하고 다음 달부터 0', async () => {
    const sw = await software()
    const a = await contract(sw.id)
    await terminateContract(admin, { id: a.id, version: (await getContract(admin, a.id)).version, on: '2027-03-15' })
    expect(await figures(sw.id, '2027-01')).toEqual(same(100_000))
    expect(await figures(sw.id, '2027-03')).toEqual(same(100_000))
    expect(await figures(sw.id, '2027-04')).toEqual(same(0))
  })

  it('보관해도 연장한다 — 보관은 비용을 변경하지 않는다', async () => {
    const sw = await software()
    const a = await contract(sw.id)
    await archiveContract(admin, { id: a.id, version: (await getContract(admin, a.id)).version, archived: true })
    expect(await figures(sw.id, '2027-01')).toEqual(same(100_000))
  })

  it('연장분은 읽을 때 계산한다 — 월 환산 행으로 저장하지 않는다(13-433 ⑤)', async () => {
    const sw = await software()
    const a = await contract(sw.id)
    await figures(sw.id, '2027-01')
    expect(await prisma.costAccrual.count({ where: { contractId: a.id, period: { gte: '2027-01' } } })).toBe(0)
  })
})
