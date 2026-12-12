import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { NotFound } from '@/core/domain/errors'
import { kstToday } from '@/core/domain/day'
import { assignAccount, createPlan, createSoftware, updatePlan } from '@/modules/account/service'
import { createContract, getSoftwareCard, getSoftwarePlanCosts, terminateContract } from '../service'
import { asCtx, asSuper, withVisibility } from '@/tests/ctx'

/**
 * 소프트웨어 상세 플랜 요약 표의 빈 좌석 줄(01-structure R-97 완료 조건 · 03-decisions 13-182 · 13-184 · 03-flows 13 "미사용 좌석").
 * 금액 = 1석 월 단가 × 빈 좌석(대시보드 미사용 좌석과 같은 `idleSeats`), 결제 주기는 그 플랜을 덮는 계약의 `cycle`.
 */
const admin: Ctx = asSuper('u-r97')
const TODAY = kstToday()
const THIS = TODAY.slice(0, 7)

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

function day(n: number): string {
  const d = new Date(`${TODAY}T00:00:00.000Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

let n = 0
/** 소프트웨어 하나 · 플랜 하나(상한 · 단가) · 좌석 `used` 개 */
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

async function setup(seatTotal: number | null, unitPrice: string | null, used: number) {
  n += 1
  const s = (await createSoftware(admin, { name: `빈 좌석 ${n}`, vendor: null, type: 'SAAS', note: null })).id
  const p = (await createPlan(admin, {
    softwareId: s, name: `플랜 ${n}`, seatTotal, unitPrice, unitPriceMonths: unitPrice ? 1 : null, currency: unitPrice ? 'KRW' : null,
  })).id
  await capLifted(p, async () => {
    for (let i = 0; i < used; i++) {
      const who = (await prisma.person.create({ data: { name: `좌석 사람 ${n}-${i}`, email: `seat-${n}-${i}@example.com` } })).id
      await assignAccount(admin, {
        softwareId: s, planId: p, personId: who, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: null,
      })
    }
  })
  return { s, p }
}

async function contract(s: string, p: string | null, cycle: 'MONTHLY' | 'ANNUAL' | 'ONETIME', renewDate: string | null = null) {
  return createContract(admin, {
    name: `계약 ${cycle} ${n}`, vendor: null, cycle, amount: '1200000', currency: 'KRW',
    startDate: `${THIS}-01`, endDate: '2099-12-31', months: cycle === 'MONTHLY' ? 1 : 12, renewDate, autoRenew: false,
    softwareIds: [s], ...(p ? { planBySoftware: { [s]: p } } : {}),
  } as Parameters<typeof createContract>[1])
}

const idleOf = async (ctx: Ctx, s: string, p: string) => (await getSoftwarePlanCosts(ctx, s, [{ id: p, name: null }], TODAY)).plans[p]?.idle

describe('빈 좌석 줄 — 결제 주기로 가른다(13-182 · 13-184)', () => {
  it('계약 없음 → 월 결제와 같다: 빈 좌석 3 · 매월 ₩30,000', async () => {
    const { s, p } = await setup(10, '10000', 7)
    expect(await idleOf(admin, s, p)).toEqual({ seats: 3, cycle: 'MONTHLY', renewOn: null, krw: '30000' })
  })

  it('월 결제 계약(그 플랜) → 한 달 몫', async () => {
    const { s, p } = await setup(5, '20000', 3)
    await contract(s, p, 'MONTHLY')
    expect(await idleOf(admin, s, p)).toEqual({ seats: 2, cycle: 'MONTHLY', renewOn: null, krw: '40000' })
  })

  it('연 결제 계약 → 1년 몫(월 단가 × 12 × 빈 좌석)과 그 계약의 갱신일', async () => {
    const { s, p } = await setup(5, '20000', 3)
    await contract(s, p, 'ANNUAL', day(60))
    expect(await idleOf(admin, s, p)).toEqual({ seats: 2, cycle: 'ANNUAL', renewOn: day(60), krw: '480000' })
  })

  it('소프트웨어 전체 연 결제 계약도 그 플랜을 덮는다 — 플랜 계약이 있으면 그것이 먼저', async () => {
    const { s, p } = await setup(4, '10000', 1)
    await contract(s, null, 'ANNUAL', day(30))
    expect(await idleOf(admin, s, p)).toEqual({ seats: 3, cycle: 'ANNUAL', renewOn: day(30), krw: '360000' })
    await contract(s, p, 'MONTHLY')
    expect(await idleOf(admin, s, p)).toEqual({ seats: 3, cycle: 'MONTHLY', renewOn: null, krw: '30000' })
  })

  it('해지한 연 결제 계약은 덮지 않는다 — 계약 없음과 같다', async () => {
    const { s, p } = await setup(4, '10000', 1)
    const c = await contract(s, p, 'ANNUAL', day(30))
    const v = await prisma.contract.findUniqueOrThrow({ where: { id: c.id }, select: { version: true } })
    await terminateContract(admin, { id: c.id, version: v.version, on: TODAY })
    expect(await idleOf(admin, s, p)).toEqual({ seats: 3, cycle: 'MONTHLY', renewOn: null, krw: '30000' })
  })

  it('일회성 · 단가 없음 · 상한 없음 · 빈 좌석 0 은 줄이 없다', async () => {
    const one = await setup(5, '10000', 2)
    await contract(one.s, one.p, 'ONETIME')
    expect(await idleOf(admin, one.s, one.p)).toBeUndefined()

    const unpriced = await setup(5, null, 2)
    expect((await getSoftwarePlanCosts(admin, unpriced.s, [{ id: unpriced.p, name: null }], TODAY)).plans[unpriced.p]).toBeUndefined()

    const unlimited = await setup(null, '10000', 2)
    expect(await idleOf(admin, unlimited.s, unlimited.p)).toBeUndefined()

    const full = await setup(3, '10000', 3)
    expect(await idleOf(admin, full.s, full.p)).toBeUndefined()
    const over = await setup(3, '10000', 4)
    expect(await idleOf(admin, over.s, over.p)).toBeUndefined()
  })

  it('빈 좌석 수 · 1석 금액은 대시보드 소프트웨어 카드의 미사용 좌석과 같다', async () => {
    const { s, p } = await setup(10, '10000', 7)
    const card = await getSoftwareCard(admin, TODAY)
    const idle = await idleOf(admin, s, p)
    expect(card.unusedSeats).toBe(idle!.seats)
    expect(card.unusedKrw).toBe(idle!.krw)
  })
})

describe('권한 — 금액 칸(07-permissions, 절대 규칙 2)', () => {
  it('`cost.amount` 가 없으면 이 읽기 자체를 할 수 없다(화면은 부르지 않는다)', async () => {
    const { s, p } = await setup(10, '10000', 7)
    const noAmount = withVisibility(asCtx('u-r97-cost', {}), {
      'cost.amount': { general: false, manager: false }, 'software.seats': { general: true, manager: true },
    })
    await expect(getSoftwarePlanCosts(noAmount, s, [{ id: p, name: null }], TODAY)).rejects.toBeInstanceOf(NotFound)
  })

  it('좌석이 숨김이면 금액이 보여도 빈 좌석 줄이 없다(좌석 칸 아래 줄이라)', async () => {
    const { s, p } = await setup(10, '10000', 7)
    const viewer = withVisibility(asCtx('u-r97-viewer', {}), {
      'cost.amount': { general: true, manager: true },
      'software.seats': { general: false, manager: false },
    })
    const got = (await getSoftwarePlanCosts(viewer, s, [{ id: p, name: null }], TODAY)).plans[p]
    expect(got).toEqual({ currency: 'KRW', krw: '100000' })
  })
})
