import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { kstToday } from '@/core/domain/day'
import { assignAccount, createPlan, createSoftware, updatePlan } from '@/modules/account/service'
import { getLeaveAccountCosts } from '../service'
import { asCtx, asSuper, withVisibility } from '@/tests/ctx'

/** 무작위 UUID(id · softwareId)가 "30000" 같은 숫자를 품을 수 있어, 금액 검사는 식별자를 뺀 값만 본다 */
const noIds = (k: string, v: unknown) => (k === 'id' || k === 'softwareId' ? undefined : v)

/**
 * 퇴사 정리 상자의 해제할 계정 월 비용(01-structure R-94 완료 조건 · 03-decisions 13-179 · screens "임직원 상세").
 * 줄마다 그 계정 플랜의 이번 달 1석 월 단가(03-flows 13 "플랜 단가로 세는 비용" 의 셈 그대로), 합계는 금액이 붙은 줄의 합.
 * 무료 · 단가 없음 · 환율 없음 · 플랜 없음은 금액 없이 줄만. **`cost.amount` 를 볼 수 없는 사람의 응답에는 금액 칸 자체가 없다**(절대 규칙 2).
 * 실제 개인정보를 쓰지 않는다(example.com · 지어낸 이름).
 */

const admin: Ctx = asSuper('u-r94')
const TODAY = kstToday()

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

async function sw(name: string) {
  return (await createSoftware(admin, { name, vendor: null, type: 'SAAS', note: null })).id
}

async function plan(softwareId: string, name: string, unitPrice: string | null, unitPriceMonths: number | null = 1, currency: string | null = 'KRW') {
  return (await createPlan(admin, {
    softwareId, name, seatTotal: null, unitPrice, unitPriceMonths: unitPrice ? unitPriceMonths : null, currency: unitPrice ? currency : null,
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

async function account(softwareId: string, planId: string | null, personId: string, consumesSeat = planId !== null) {
  return (await assignAccount(admin, {
    softwareId, planId, personId, isAdmin: false, consumesSeat, isShared: false, sharedAccountResponsibleId: null, loginId: null,
  })).id
}

/**
 * 떠나는 사람 하나와 계정 일곱 — 월 ₩12,000 · 연 ₩360,000(월 ₩30,000) · 무료(0) · 단가 없음 · 환율 없는 외화 · 비활성 유료 · 좌석을 쓰지 않는 유료,
 * 그리고 다른 사람의 같은 플랜 계정
 */
async function world() {
  const leaver = await prisma.person.create({ data: { name: '정리 대상', email: 'r94-leaver@example.com' } })
  const other = await prisma.person.create({ data: { name: '남는 사람', email: 'r94-other@example.com' } })
  const design = await sw('디자인도구')
  const docs = await sw('문서도구')
  const chat = await sw('메신저')
  const board = await sw('보드도구')
  const foreign = await sw('외화도구')
  const pro = await plan(design, 'Pro', '12000')
  const yearly = await plan(docs, '연간', '360000', 12)
  const free = await plan(chat, '무료', '0')
  const unpriced = await plan(board, '기본형', null)
  // 환율 고시가 하나도 없는 통화 — "환율 없음" 이라 금액을 셀 수 없다(13-125)
  const usd = await plan(foreign, 'Team', '10', 1, 'USD')
  for (const [s, p] of [[design, pro], [docs, yearly], [chat, free], [board, unpriced], [foreign, usd]] as const) await account(s, p, leaver.id)
  // 셈에 들지 않는 유료 계정 둘(03-decisions 13-196) — 비활성(SUSPENDED) · 좌석을 쓰지 않음(consumesSeat 꺼짐). 둘 다 줄 금액이 없고 합계에서 빠진다
  const paused = await sw('정지도구')
  const viewer = await sw('뷰어도구')
  const pausedId = await account(paused, await plan(paused, '월간', '20000'), leaver.id)
  await prisma.softwareAccount.update({ where: { id: pausedId }, data: { status: 'SUSPENDED' } })
  await account(viewer, await plan(viewer, '뷰어', '15000'), leaver.id, false)
  await account(design, pro, other.id)
  return { leaver }
}

const amountViewer = withVisibility(asCtx('u-r94-amount', { software: 3, directory: 3 }), { 'cost.amount': { general: true, manager: true } })
const noAmount = asCtx('u-r94-plain', { software: 3, directory: 3 })

describe('퇴사 정리 상자 — 해제할 계정의 월 비용(리뷰 R-94)', () => {
  it('줄마다 그 플랜의 1석 월 단가, 무료 · 단가 없음 · 환율 없음 · 비활성 · 좌석 안 씀은 금액 없이 줄만, 합계는 금액이 붙은 줄의 합', async () => {
    const { leaver } = await world()
    for (const who of [admin, amountViewer]) {
      const d = (await getLeaveAccountCosts(who, leaver.id, TODAY))!
      const by = Object.fromEntries(d.accounts.map((a) => [a.softwareName, a.monthlyKrw]))
      // 다른 사람이 같은 플랜을 써도 1석 값이다(셀 좌석을 곱하지 않는다)
      expect(by).toEqual({
        디자인도구: '12000', 문서도구: '30000', 메신저: undefined, 보드도구: undefined, 외화도구: undefined, 정지도구: undefined, 뷰어도구: undefined,
      })
      for (const a of d.accounts.filter((x) => x.monthlyKrw === undefined)) expect(a).not.toHaveProperty('monthlyKrw')
      // 두 플랜 모두 상한이 없다 — 합계는 모두 "해제하면 줄어드는 비용"(13-216, 리뷰 R-118)
      expect(d.reduceKrw).toBe('42000')
      expect(d).not.toHaveProperty('keepKrw')
      // 플랜 열쇠는 화면으로 나가지 않는다
      for (const a of d.accounts) {
        expect(a).not.toHaveProperty('planId')
        expect(a).not.toHaveProperty('seatCounted')
      }
      // 셈에 들지 않는 두 계정의 1석 값(20000 · 15000)은 어디에도 실리지 않는다
      expect(JSON.stringify(d, noIds)).not.toMatch(/20000|15000/)
    }
  })

  it('`cost.amount` 를 볼 수 없는 사람 — 줄은 같고, 응답에 금액 칸(`monthlyKrw` · `reduceKrw` · `keepKrw`) 자체가 없다', async () => {
    const { leaver } = await world()
    const d = (await getLeaveAccountCosts(noAmount, leaver.id, TODAY))!
    expect(d.accounts.map((a) => a.softwareName).sort()).toEqual(['디자인도구', '메신저', '문서도구', '뷰어도구', '보드도구', '외화도구', '정지도구'].sort())
    for (const a of d.accounts) {
      expect(Object.keys(a).sort()).toEqual(['canRelease', 'id', 'planName', 'softwareId', 'softwareName', 'suspended', 'version'])
    }
    for (const k of ['totalKrw', 'reduceKrw', 'keepKrw']) expect(d).not.toHaveProperty(k)
    expect(JSON.stringify(d, noIds)).not.toMatch(/12000|30000|42000/)
  })

  it('금액이 붙은 줄이 없으면 합계도 없고, 해제할 계정이 없으면 묶음째 없다', async () => {
    const leaver = await prisma.person.create({ data: { name: '무료만', email: 'r94-free@example.com' } })
    const chat = await sw('메신저')
    await account(chat, await plan(chat, '무료', '0'), leaver.id)
    const d = (await getLeaveAccountCosts(admin, leaver.id, TODAY))!
    expect(d.accounts).toHaveLength(1)
    for (const k of ['totalKrw', 'reduceKrw', 'keepKrw']) expect(d).not.toHaveProperty(k)

    const none = await prisma.person.create({ data: { name: '계정 없음', email: 'r94-none@example.com' } })
    expect(await getLeaveAccountCosts(admin, none.id, TODAY)).toBeNull()
  })
})

describe('퇴사 정리 상자 — 합계 두 줄(03-flows 3 "퇴사 정리 합계 나누기", 03-decisions 13-216, 리뷰 R-118)', () => {
  /** 상한 있는 플랜 — 남는 사람 `others` 명과 떠나는 사람들(`leavers`)의 계정 */
  async function capped(name: string, cap: number, unitPrice: string, others: number, leavers: readonly string[]) {
    const s = await sw(name)
    const p = (await createPlan(admin, { softwareId: s, name: `${name} 플랜`, seatTotal: cap, unitPrice, unitPriceMonths: 1, currency: 'KRW' })).id
    await capLifted(p, async () => {
      for (let i = 0; i < others; i++) {
        const o = await prisma.person.create({ data: { name: `${name} 사용자 ${i}`, email: `r118-${name}-${i}@example.com` } })
        await account(s, p, o.id)
      }
      for (const l of leavers) await account(s, p, l)
    })
  }

  it('상한 없음 → 줄어드는 비용 / 상한 안 → 나가는 비용 / 상한 1석 넘김 + 퇴사자 계정 둘 → 하나씩 / 두 줄의 합 = 줄 금액의 합', async () => {
    const leaver = await prisma.person.create({ data: { name: '정리 대상', email: 'r118-leaver@example.com' } })
    const leaver2 = await prisma.person.create({ data: { name: '정리 대상 둘', email: 'r118-leaver2@example.com' } })
    const open = await sw('무제한도구')
    await account(open, await plan(open, '무제한', '12000'), leaver.id)
    // 상한 10 에 4명 + 떠나는 사람 1 — 상한 안
    await capped('상한안도구', 10, '30000', 4, [leaver.id])
    // 상한 3 에 남는 사람 2 + 퇴사자 계정 2(한 사람에게 같은 소프트웨어 계정 둘은 막히므로 둘째 퇴사자) → 4 사용, 1석 넘침
    await capped('넘침도구', 3, '9000', 2, [leaver.id, leaver2.id])

    const d = (await getLeaveAccountCosts(admin, leaver.id, TODAY))!
    expect(Object.fromEntries(d.accounts.map((a) => [a.softwareName, a.monthlyKrw]))).toEqual({ 무제한도구: '12000', 상한안도구: '30000', 넘침도구: '9000' })
    // 넘침도구의 넘친 1석은 이 사람 계정이 채운다(줄어드는 비용) — 12,000 + 9,000 · 상한 안 30,000 은 나가는 비용
    expect(d.reduceKrw).toBe('21000')
    expect(d.keepKrw).toBe('30000')
    const sum = d.accounts.reduce((t, a) => t + BigInt(a.monthlyKrw ?? '0'), 0n)
    expect(BigInt(d.reduceKrw!) + BigInt(d.keepKrw!)).toBe(sum)
  })

  it('나가는 비용만 있으면 줄어드는 비용 칸이 없다(0 인 줄은 그리지 않는다)', async () => {
    const leaver = await prisma.person.create({ data: { name: '상한 안만', email: 'r118-only@example.com' } })
    await capped('상한안만', 5, '20000', 1, [leaver.id])
    const d = (await getLeaveAccountCosts(admin, leaver.id, TODAY))!
    expect(d.keepKrw).toBe('20000')
    expect(d).not.toHaveProperty('reduceKrw')
  })
})
