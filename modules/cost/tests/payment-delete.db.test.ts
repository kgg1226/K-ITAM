// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 리뷰 R-387 · 03-decisions 13-429 — 대상 월을 입력한 결제의 삭제(docs/flows/cost.md "결제 삭제").
// 연결을 해제한 달이 계약 기간 안 · 기간 밖 · 해지한 뒤인 세 경우를 각각 확인하고, 다른 달의 보정 금액과 자동 수집 금액이
// 변경되지 않는지, 변경 이력에 해제한 달이 남는지 본다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { createSoftware } from '@/modules/account/service'
import {
  adjustAccrual, createContract, createPayment, deletePayment, getContract, listAccruals, listPayments,
  terminateContract, updateContract,
} from '../service'
import { OLD_ADMIN, asCtx } from '@/tests/ctx'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

/** 2026 한 해 396만원 연간 계약 — 한 달 33만원 */
async function annual() {
  const sw = await createSoftware(admin, { name: `SW ${Math.random().toString(36).slice(2, 8)}`, vendor: null, type: 'SAAS', note: null })
  return createContract(admin, {
    name: '예시 연간', vendor: '예시 공급사', cycle: 'ANNUAL', amount: '3960000', currency: 'KRW',
    startDate: '2026-01-01', endDate: '2026-12-31', renewDate: null, autoRenew: true, softwareIds: [sw.id],
  })
}
const pay = (contractId: string, period: string | null, amountKrw = '500000') => createPayment(admin, {
  contractId, paidAt: '2026-01-05', amountForeign: null, currency: null, fxRate: null, fxSource: null,
  amountKrw, note: null, period,
})
const rowsOf = async (contractId: string) => {
  const rows = await prisma.costAccrual.findMany({ where: { contractId }, orderBy: { period: 'asc' } })
  return new Map(rows.map((r) => [r.period, { amount: r.amountKrw.toString(), paymentId: r.paymentId, note: r.note, autoAt: r.autoAt }]))
}

describe('결제 삭제 — 대상 월이 있는 결제', () => {
  it('계약 기간 안의 달: 금액을 유지하고 연결만 해제, 다른 달의 보정 · 자동 금액은 그대로, 이력에 달이 남는다', async () => {
    const c = await annual()
    const p = await pay(c.id, '2026-01')
    const may = (await listAccruals(admin, { contractId: c.id })).find((r) => r.period === '2026-05')!
    await adjustAccrual(admin, { id: may.id, amountKrw: '120000', note: '예시 할인' })
    const auto = new Date('2026-07-31T00:00:00.000Z')
    await prisma.costAccrual.updateMany({ where: { contractId: c.id, period: '2026-07' }, data: { amountKrw: 412345, autoAt: auto } })
    const before = await rowsOf(c.id)
    expect(before.get('2026-01')!.paymentId).toBe(p.id)

    await deletePayment(admin, p.id)

    const after = await rowsOf(c.id)
    expect(after.size).toBe(12)
    expect(after.get('2026-01')).toEqual({ ...before.get('2026-01')!, paymentId: null })
    for (const m of ['2026-02', '2026-05', '2026-07', '2026-12']) expect(after.get(m)).toEqual(before.get(m))
    expect(after.get('2026-05')!.amount).toBe('120000')
    expect(after.get('2026-07')).toMatchObject({ amount: '412345', autoAt: auto })
    expect(await listPayments(admin, c.id)).toHaveLength(0)

    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'PAYMENT_DELETE', entityId: p.id } })
    expect(log.before).toMatchObject({ period: '2026-01', amountKrw: '500000' })

    // 같은 달에 다시 입력할 수 있다
    const again = await pay(c.id, '2026-01', '330000')
    expect((await rowsOf(c.id)).get('2026-01')!.paymentId).toBe(again.id)
  })

  it('계약 기간 밖의 달: 결제가 있어 남겨 두던 행을 삭제한다', async () => {
    const c = await annual()
    const p = await pay(c.id, '2026-03')
    await updateContract(admin, { id: c.id, version: 0, startDate: '2026-06-01' })
    const before = await rowsOf(c.id)
    expect(before.has('2026-03')).toBe(true)

    await deletePayment(admin, p.id)

    const after = await rowsOf(c.id)
    expect(after.has('2026-03')).toBe(false)
    expect(after.size).toBe(before.size - 1)
    for (const [m, v] of after) expect(v).toEqual(before.get(m))
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'PAYMENT_DELETE', entityId: p.id } })
    expect(log.before).toMatchObject({ period: '2026-03' })
  })

  it('해지한 뒤의 달: 0 으로 하고 note 에 중도 해지와 해지일을 기재한다', async () => {
    const c = await annual()
    const p = await pay(c.id, '2026-10')
    await terminateContract(admin, { id: c.id, version: (await getContract(admin, c.id)).version, on: '2026-06-30' })
    const before = await rowsOf(c.id)
    expect(before.get('2026-10')).toMatchObject({ paymentId: p.id })
    expect(before.get('2026-10')!.amount).not.toBe('0')

    await deletePayment(admin, p.id)

    const after = await rowsOf(c.id)
    expect(after.get('2026-10')).toMatchObject({ amount: '0', paymentId: null, note: '중도 해지 (2026-06-30)' })
    for (const [m, v] of after) if (m !== '2026-10') expect(v).toEqual(before.get(m))
    const off = (await listAccruals(admin, { contractId: c.id })).find((r) => r.period === '2026-10')!
    expect(off.offRule).toBe('NONE')
  })

  it('대상 월이 없는 결제는 월간 비용을 건드리지 않고 삭제되고, 목록의 대상 월은 null 이다', async () => {
    const c = await annual()
    const p = await pay(c.id, null)
    const linked = await pay(c.id, '2026-02')
    const list = await listPayments(admin, c.id)
    expect(list.find((x) => x.id === p.id)!.period).toBeNull()
    expect(list.find((x) => x.id === linked.id)!.period).toBe('2026-02')
    const before = await rowsOf(c.id)
    await deletePayment(admin, p.id)
    expect(await rowsOf(c.id)).toEqual(before)
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'PAYMENT_DELETE', entityId: p.id } })
    expect(log.before).toMatchObject({ period: null })
  })
})
