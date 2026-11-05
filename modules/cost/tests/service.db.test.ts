// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 테스트는 층 검사의 예외라 다른 모듈의 service 를 직접 불러 밑자료를 만든다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { createSoftware } from '@/modules/account/service'
import { registerAsset } from '@/modules/lifecycle/service'
import {
  adjustAccrual, archiveContract, countRenewals, createContract, createPayment, deleteContract,
  deletePayment, getContract, getCostSummary, getTargetCosts, listAccruals, listContracts,
  listPayments, listRenewals, terminateContract, updateContract, updatePayment,
} from '../service'

const admin: Ctx = { userId: 'u-admin', role: 'ADMIN', personId: null }
const user: Ctx = { userId: 'u-user', role: 'USER', personId: null }

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

async function software(name = 'Figma') {
  return createSoftware(admin, { name, vendor: null, type: 'SAAS', note: null })
}

async function asset(name = '노트북 1') {
  return registerAsset(admin, {
    name, serial: null, classId: null, attrs: {},
    model: null, osProduct: null, osRelease: null, osEdition: null,
    warrantyUntil: null, eolUntil: null,
  })
}

/** 2026 한 해 396만원 연간 계약. 12 로 나누어 떨어지는 금액을 기본으로 쓴다. */
async function annual(over: Partial<Parameters<typeof createContract>[1]> = {}) {
  const sw = await software(`SW ${Math.random().toString(36).slice(2, 8)}`)
  return createContract(admin, {
    name: 'Figma 연간', vendor: 'Figma Inc.', cycle: 'ANNUAL',
    amount: '3960000', currency: 'KRW',
    startDate: '2026-01-01', endDate: '2026-12-31',
    renewDate: null, autoRenew: true,
    softwareIds: [sw.id],
    ...over,
  })
}

/** 고시 환율 한 줄. 수집기가 넣을 자리를 테스트에서 손으로 채운다. */
async function fxRow(date: string, currency: string, rate: string) {
  await prisma.fxRate.create({
    data: {
      date: new Date(`${date}T00:00:00.000Z`), currency,
      rate: rate as unknown as never, source: '한국수출입은행 매매기준율',
    },
  })
}

describe('계약과 월 환산', () => {
  it('저장하면 기간 전체의 월 환산이 생기고 합계가 계약 금액과 같다', async () => {
    const c = await annual()
    const rows = await listAccruals(admin, { contractId: c.id })
    expect(rows).toHaveLength(12)
    expect(rows[0]!.period).toBe('2026-01')
    expect(rows[11]!.period).toBe('2026-12')
    const sum = rows.reduce((a, r) => a + BigInt(r.amountKrw), 0n)
    expect(sum).toBe(3960000n)
    expect(rows[0]!.amountKrw).toBe('330000')
  })

  it('나누어 떨어지지 않으면 나머지가 마지막 달에 붙는다', async () => {
    const c = await annual({ amount: '1000000' })
    const rows = await listAccruals(admin, { contractId: c.id })
    expect(rows[0]!.amountKrw).toBe('83333')
    expect(rows[11]!.amountKrw).toBe('83337')
    expect(rows.reduce((a, r) => a + BigInt(r.amountKrw), 0n)).toBe(1000000n)
  })

  it('대상 이름이 자산과 소프트웨어 양쪽에서 나온다', async () => {
    const sw = await software('MS 365')
    const a = await asset('노트북 A')
    const c = await createContract(admin, {
      name: '혼합 계약', vendor: null, cycle: 'ANNUAL',
      amount: '1200000', currency: 'KRW',
      startDate: '2026-01-01', endDate: '2026-12-31',
      renewDate: null, autoRenew: false,
      assetIds: [a.id], softwareIds: [sw.id],
    })
    const got = await getContract(admin, c.id)
    const labels = got.targets.map((t) => t.name).sort()
    expect(labels).toHaveLength(2)
    expect(labels.some((l) => l.includes('MS 365'))).toBe(true)
    expect(labels.some((l) => l.includes('노트북 A'))).toBe(true)
  })

  it('금액을 고치면 월 환산을 다시 만든다', async () => {
    const c = await annual()
    await updateContract(admin, { id: c.id, version: 0, amount: '1200000' })
    const rows = await listAccruals(admin, { contractId: c.id })
    expect(rows).toHaveLength(12)
    expect(rows[0]!.amountKrw).toBe('100000')
  })

  it('결제가 붙은 달은 다시 만들 때 남는다', async () => {
    const c = await annual()
    await createPayment(admin, {
      contractId: c.id, paidAt: '2026-01-05',
      amountForeign: null, currency: null, fxRate: null, fxSource: null,
      amountKrw: '330000', note: '1월분', period: '2026-01',
    })
    await updateContract(admin, { id: c.id, version: 0, amount: '1200000' })

    const rows = await listAccruals(admin, { contractId: c.id })
    expect(rows).toHaveLength(12)
    // 1월은 결제가 매겨 있으므로 손대지 않는다. 나머지 달만 새 금액으로 쪼갠다.
    expect(rows[0]!.amountKrw).toBe('330000')
    expect(rows[0]!.paymentId).not.toBeNull()
    expect(rows[1]!.paymentId).toBeNull()
  })

  it('월납은 달마다 같은 금액이 들어간다', async () => {
    const c = await annual({ cycle: 'MONTHLY', amount: '100000' })
    const rows = await listAccruals(admin, { contractId: c.id })
    expect(rows).toHaveLength(12)
    expect(new Set(rows.map((r) => r.amountKrw))).toEqual(new Set(['100000']))
  })

  it('일회성도 기간으로 쪼개지고 요약에서 따로 세어진다', async () => {
    await annual({ cycle: 'ONETIME', amount: '1200000', name: '컨설팅 1회' })
    const s = await getCostSummary(admin, { from: '2026-01', to: '2026-12' })
    expect(s.totalAccruedKrw).toBe('1200000')
    expect(s.totalOnetimeKrw).toBe('1200000')
  })
})

describe('해지와 보관과 삭제', () => {
  it('해지하면 다음 달부터 0 이 되고 그 전은 그대로다', async () => {
    const c = await annual()
    const { zeroed } = await terminateContract(admin, { id: c.id, version: 0, on: '2026-06-20' })
    expect(zeroed).toBe(6)

    const rows = await listAccruals(admin, { contractId: c.id })
    expect(rows).toHaveLength(12)
    expect(rows[5]!.amountKrw).toBe('330000') // 6월 — 해지한 달은 받는다
    expect(rows[6]!.amountKrw).toBe('0') // 7월부터 0
    expect(rows.reduce((a, r) => a + BigInt(r.amountKrw), 0n)).toBe(1980000n)
  })

  it('두 번 해지하지 않는다', async () => {
    const c = await annual()
    await terminateContract(admin, { id: c.id, version: 0, on: '2026-06-20' })
    await expect(
      terminateContract(admin, { id: c.id, version: 1, on: '2026-07-01' }),
    ).rejects.toThrow(Conflict)
  })

  it('시작일보다 이른 해지일은 막는다', async () => {
    const c = await annual()
    await expect(
      terminateContract(admin, { id: c.id, version: 0, on: '2025-12-31' }),
    ).rejects.toThrow(Invalid)
  })

  it('보관은 목록에서 치우기만 하고 비용은 그대로다', async () => {
    const c = await annual()
    await archiveContract(admin, { id: c.id, version: 0, archived: true })

    expect(await listContracts(admin, {})).toHaveLength(0)
    expect(await listContracts(admin, { includeArchived: true })).toHaveLength(1)

    const s = await getCostSummary(admin, { from: '2026-01', to: '2026-12' })
    expect(s.totalAccruedKrw).toBe('3960000')
  })

  it('보관을 풀면 다시 보인다', async () => {
    const c = await annual()
    await archiveContract(admin, { id: c.id, version: 0, archived: true })
    await archiveContract(admin, { id: c.id, version: 1, archived: false })
    expect(await listContracts(admin, {})).toHaveLength(1)
  })

  it('결제가 있으면 지울 수 없고, 없으면 지워진다', async () => {
    const c = await annual()
    const p = await createPayment(admin, {
      contractId: c.id, paidAt: '2026-01-05',
      amountForeign: null, currency: null, fxRate: null, fxSource: null,
      amountKrw: '330000', note: null, period: null,
    })
    await expect(deleteContract(admin, c.id)).rejects.toThrow(Conflict)

    await deletePayment(admin, p.id)
    await deleteContract(admin, c.id)
    await expect(getContract(admin, c.id)).rejects.toThrow(NotFound)
    expect(await prisma.costAccrual.count({ where: { contractId: c.id } })).toBe(0)
  })
})

describe('결제', () => {
  it('환불은 음수로 적히고 그 달 실지출을 줄인다', async () => {
    const c = await annual()
    await createPayment(admin, {
      contractId: c.id, paidAt: '2026-03-02',
      amountForeign: null, currency: null, fxRate: null, fxSource: null,
      amountKrw: '3960000', note: '연납', period: null,
    })
    await createPayment(admin, {
      contractId: c.id, paidAt: '2026-03-20',
      amountForeign: null, currency: null, fxRate: null, fxSource: null,
      amountKrw: '-360000', note: '좌석 2석 환불', period: null,
    })

    const s = await getCostSummary(admin, { from: '2026-03', to: '2026-03' })
    expect(s.totalPaidKrw).toBe('3600000')
    // 월 환산은 결제와 따로 움직인다 — 3월분 33만원.
    expect(s.totalAccruedKrw).toBe('330000')
    expect(await listPayments(admin, c.id)).toHaveLength(2)
  })

  it('외화 결제는 통화와 환율을 함께 받는다', async () => {
    const c = await annual({ amount: '2700', currency: 'USD', fxRate: '1466.666667' })
    await expect(
      createPayment(admin, {
        contractId: c.id, paidAt: '2026-01-05',
        amountForeign: '2700', currency: null, fxRate: null, fxSource: null,
        amountKrw: '3960000', note: null, period: null,
      }),
    ).rejects.toThrow(Invalid)

    const p = await createPayment(admin, {
      contractId: c.id, paidAt: '2026-01-05',
      amountForeign: '2700', currency: 'USD', fxRate: '1466.666667',
      fxSource: '한국수출입은행 매매기준율 2026-01-05',
      amountKrw: '3960000', note: null, period: null,
    })
    const rows = await listPayments(admin, c.id)
    expect(rows[0]!.id).toBe(p.id)
    expect(rows[0]!.amountKrw).toBe('3960000')
    expect(rows[0]!.currency).toBe('USD')
  })

  it('월 환산이 물린 결제는 먼저 떼야 지워진다', async () => {
    const c = await annual()
    const p = await createPayment(admin, {
      contractId: c.id, paidAt: '2026-01-05',
      amountForeign: null, currency: null, fxRate: null, fxSource: null,
      amountKrw: '330000', note: null, period: '2026-01',
    })
    await expect(deletePayment(admin, p.id)).rejects.toThrow(Conflict)
  })

  it('금액을 고치면 그 달 실지출이 따라 바뀐다', async () => {
    const c = await annual()
    const p = await createPayment(admin, {
      contractId: c.id, paidAt: '2026-02-05',
      amountForeign: null, currency: null, fxRate: null, fxSource: null,
      amountKrw: '330000', note: null, period: null,
    })
    await updatePayment(admin, { id: p.id, amountKrw: '300000' })
    const s = await getCostSummary(admin, { from: '2026-02', to: '2026-02' })
    expect(s.totalPaidKrw).toBe('300000')
  })
})

describe('외화 계약과 고시 환율', () => {
  it('환율을 비우면 기준일 고시를 찾아 채운다', async () => {
    await fxRow('2026-01-02', 'USD', '1466.666667')
    const sw = await software('Notion')
    const c = await createContract(admin, {
      name: 'Notion 연간', vendor: null, cycle: 'ANNUAL',
      amount: '2700', currency: 'USD',
      startDate: '2026-01-05', endDate: '2026-12-31',
      renewDate: null, autoRenew: true,
      softwareIds: [sw.id],
    })
    const got = await getContract(admin, c.id)
    expect(got.fxRate).toBe('1466.666667')
    expect(got.fxSource).toContain('2026-01-02') // 직전 영업일 고시를 썼다
    // 2700 × 1466.666667 = 3,960,000 원
    const rows = await listAccruals(admin, { contractId: c.id })
    expect(rows.reduce((a, r) => a + BigInt(r.amountKrw), 0n)).toBe(3960000n)
  })

  it('고시도 없고 직접 적지도 않으면 저장을 막는다', async () => {
    const sw = await software('Linear')
    await expect(
      createContract(admin, {
        name: 'Linear', vendor: null, cycle: 'ANNUAL',
        amount: '1200', currency: 'USD',
        startDate: '2026-01-01', endDate: '2026-12-31',
        renewDate: null, autoRenew: false, softwareIds: [sw.id],
      }),
    ).rejects.toThrow(Invalid)
  })

  it('원화 계약에 환율을 적으면 막는다', async () => {
    const sw = await software('한글')
    await expect(
      createContract(admin, {
        name: '한글 라이선스', vendor: null, cycle: 'ONETIME',
        amount: '500000', currency: 'KRW', fxRate: '1400',
        startDate: '2026-01-01', endDate: '2026-12-31',
        renewDate: null, autoRenew: false, softwareIds: [sw.id],
      }),
    ).rejects.toThrow(Invalid)
  })
})

describe('보정과 갱신과 대상별 비용', () => {
  it('보정에는 이유가 필요하고, 적으면 그 달만 바뀐다', async () => {
    const c = await annual()
    const rows = await listAccruals(admin, { contractId: c.id })
    const march = rows.find((r) => r.period === '2026-03')!

    await expect(
      adjustAccrual(admin, { id: march.id, amountKrw: '200000', note: '  ' }),
    ).rejects.toThrow(Invalid)

    await adjustAccrual(admin, { id: march.id, amountKrw: '200000', note: '3월 할인 적용' })
    const after = await listAccruals(admin, { contractId: c.id })
    expect(after.find((r) => r.period === '2026-03')!.amountKrw).toBe('200000')
    expect(after.find((r) => r.period === '2026-04')!.amountKrw).toBe('330000')
  })

  it('갱신 목록에는 해지·보관된 계약이 들어가지 않는다', async () => {
    const soon = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10)
    const sw = await software('Slack')
    const live = await createContract(admin, {
      name: 'Slack', vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
      startDate: '2026-01-01', endDate: soon, renewDate: null, autoRenew: false,
      softwareIds: [sw.id],
    })
    const gone = await createContract(admin, {
      name: 'Zoom', vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
      startDate: '2026-01-01', endDate: soon, renewDate: null, autoRenew: false,
      softwareIds: [(await software('Zoom')).id],
    })
    await archiveContract(admin, { id: gone.id, version: 0, archived: true })

    const list = await listRenewals(admin, 30)
    expect(list.map((r) => r.contractId)).toEqual([live.id])
    expect(list[0]!.days).toBeGreaterThanOrEqual(0)
    expect(await countRenewals(admin, 30)).toBe(1)
  })

  it('대상별 비용은 되풀이와 일회성을 갈라 센다', async () => {
    const sw = await software('Adobe')
    await createContract(admin, {
      name: 'Adobe 연간', vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
      startDate: '2026-01-01', endDate: '2026-12-31', renewDate: null, autoRenew: true,
      softwareIds: [sw.id],
    })
    await createContract(admin, {
      name: 'Adobe 플러그인', vendor: null, cycle: 'ONETIME', amount: '120000', currency: 'KRW',
      startDate: '2026-01-01', endDate: '2026-12-31', renewDate: null, autoRenew: false,
      softwareIds: [sw.id],
    })

    const got = await getTargetCosts(admin, [sw.id], '2026-03')
    expect(got.get(sw.id)!.monthlyKrw).toBe('100000')
    expect(got.get(sw.id)!.onetimeKrw).toBe('10000')
    expect(got.get(sw.id)!.renewOn).toBe('2026-12-31')
  })
})

describe('인가', () => {
  it('USER 는 비용을 조회조차 못 하고, 있는지도 알 수 없다', async () => {
    const c = await annual()
    await expect(listContracts(user, {})).rejects.toThrow(NotFound)
    await expect(getContract(user, c.id)).rejects.toThrow(NotFound)
    await expect(getCostSummary(user, { from: '2026-01', to: '2026-12' })).rejects.toThrow(NotFound)
    await expect(listRenewals(user)).rejects.toThrow(NotFound)
  })

  it('USER 는 계약을 만들 수도 없다', async () => {
    const sw = await software('Jira')
    await expect(
      createContract(user, {
        name: 'Jira', vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
        startDate: '2026-01-01', endDate: '2026-12-31', renewDate: null, autoRenew: false,
        softwareIds: [sw.id],
      }),
    ).rejects.toThrow(NotFound)
  })
})
