// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 소프트웨어 상세 계약 탭의 비교 줄(03-decisions 13-122 · 13-432, screens/cost-software "계약 탭", 리뷰 R-391).
// 이번 달에 유효한 계약만, 금액은 월간 비용과 같은 함수(자동 갱신 연장 포함), 같은 플랜을 덮는 계약은 한 줄로 합한다.
// 테스트는 층 검사의 예외라 다른 모듈의 service 를 직접 불러 밑자료를 만든다. 이름은 지어낸 것이다(03-decisions 13-150).
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { assignAccount, createPlan, createSoftware } from '@/modules/account/service'
import { createContract, getContract, getSoftwarePlanCosts, terminateContract, type ContractInput } from '../service'
import { OLD_ADMIN, asCtx } from '@/tests/ctx'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const TODAY = '2027-01-15'

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

let n = 0
/** 단가 플랜 하나(1석 · 월 단가) 와 그 1석을 쓰는 사람 하나 */
async function pricedPlan(softwareId: string, name: string, unit: string) {
  const planId = (await createPlan(admin, { softwareId, name, seatTotal: 1, unitPrice: unit, unitPriceMonths: 1, currency: 'KRW' })).id
  n += 1
  const personId = (await prisma.person.create({ data: { name: `비교 사람 ${n}`, email: `compare-${n}@example.com` } })).id
  await assignAccount(admin, { softwareId, planId, personId, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: null })
  return planId
}

async function world() {
  const s = (await createSoftware(admin, { name: '예시 설계 도구', vendor: null, type: 'SAAS', note: null })).id
  const pro = await pricedPlan(s, 'Pro', '250000')
  return { s, pro }
}

function contract(s: string, planId: string | null, over: Partial<ContractInput> = {}) {
  return createContract(admin, {
    name: '예시 설계 도구 월간', vendor: null, cycle: 'MONTHLY', amount: '200000', currency: 'KRW',
    startDate: '2026-07-01', endDate: '2027-06-30', renewDate: null, autoRenew: false, softwareIds: [s],
    ...(planId ? { planBySoftware: { [s]: planId } } : {}),
    ...over,
  })
}

const compare = async (s: string, plans: { id: string; name: string }[]) => (await getSoftwarePlanCosts(admin, s, plans, TODAY)).contracts

describe('비교 줄 — 이번 달에 유효한 계약만(13-432 ①)', () => {
  it('끝난 계약 · 시작하지 않은 계약 · 해지한 계약 · 일회성 계약에는 줄이 없다', async () => {
    const { s, pro } = await world()
    await contract(s, pro, { name: '끝난 계약', startDate: '2025-01-01', endDate: '2025-12-31' })
    await contract(s, pro, { name: '시작 전 계약', startDate: '2027-03-01', endDate: '2027-12-31' })
    await contract(s, pro, { name: '일회성 계약', cycle: 'ONETIME', amount: '900000', startDate: '2027-01-01', endDate: '2027-01-31' })
    const t = await contract(s, pro, { name: '해지한 계약' })
    await terminateContract(admin, { id: t.id, version: (await getContract(admin, t.id)).version, on: '2027-01-10' })
    expect(await compare(s, [{ id: pro, name: 'Pro' }])).toEqual([])
  })

  it('자동 갱신으로 이어지는 다음 기간 — 월간 비용과 같은 연장 금액으로 비교한다(13-432 ②)', async () => {
    const { s, pro } = await world()
    const c = await contract(s, pro, { name: '연간 자동 갱신', cycle: 'ANNUAL', amount: '3000000', startDate: '2026-01-01', endDate: '2026-12-31', autoRenew: true })
    expect(await compare(s, [{ id: pro, name: 'Pro' }])).toEqual([
      { contractIds: [c.id], names: ['연간 자동 갱신'], contractKrw: '250000', planKrw: '250000', diffKrw: '0' },
    ])
  })
})

describe('비교 줄 — 같은 플랜의 계약은 합해 한 줄(13-432 ③)', () => {
  it('같은 플랜 계약 2건(200,000 + 50,000) — 단가 250,000 과 차이 0', async () => {
    const { s, pro } = await world()
    const a = await contract(s, pro, { name: '본 계약' })
    const b = await contract(s, pro, { name: '추가 계약', amount: '50000' })
    const got = await compare(s, [{ id: pro, name: 'Pro' }])
    expect(got).toHaveLength(1)
    expect(got[0]).toMatchObject({ contractKrw: '250000', planKrw: '250000', diffKrw: '0' })
    expect(new Set(got[0]!.contractIds)).toEqual(new Set([a.id, b.id]))
  })

  it('서로 다른 플랜의 계약 2건 — 각각 한 줄', async () => {
    const { s, pro } = await world()
    const team = await pricedPlan(s, 'Team', '40000')
    await contract(s, pro, { name: 'Pro 계약' })
    await contract(s, team, { name: 'Team 계약', amount: '40000' })
    const got = await compare(s, [{ id: pro, name: 'Pro' }, { id: team, name: 'Team' }])
    expect(got.map((g) => [g.names, g.contractKrw, g.planKrw, g.diffKrw]).sort()).toEqual([
      [['Pro 계약'], '200000', '250000', '-50000'],
      [['Team 계약'], '40000', '40000', '0'],
    ].sort())
  })

  it('소프트웨어 전체 계약과 플랜 계약이 함께 있으면 한 줄 — 단가는 전체 계약이 덮는 플랜의 합', async () => {
    const { s, pro } = await world()
    const team = await pricedPlan(s, 'Team', '40000')
    await contract(s, null, { name: '전체 계약', amount: '90000' })
    await contract(s, pro, { name: 'Pro 계약' })
    const got = await compare(s, [{ id: pro, name: 'Pro' }, { id: team, name: 'Team' }])
    expect(got).toHaveLength(1)
    expect(got[0]).toMatchObject({ contractKrw: '290000', planKrw: '290000', diffKrw: '0' })
    expect(new Set(got[0]!.names)).toEqual(new Set(['전체 계약', 'Pro 계약']))
  })
})
