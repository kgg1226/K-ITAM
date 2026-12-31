// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 테스트는 층 검사의 예외라 다른 모듈의 service 를 직접 불러 밑자료를 만든다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { kstToday } from '@/core/domain/day'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { createPlan, createSoftware, deletePlan } from '@/modules/account/service'
import { registerAsset } from '@/modules/lifecycle/service'
import {
  adjustAccrual, archiveContract, countRenewals, createContract, createPayment, deleteContract,
  deletePayment, getContract, getCostSummary, getTargetCosts, listAccruals, listContracts,
  listPayments, listPlanRenewals, listRenewals, terminateContract, updateContract, updatePayment,
  listStaleMonthContracts, rebuildStaleMonths, getFxPreview,
} from '../service'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)

/** 'YYYY-MM-DD' 에 n 일을 더한다. 실행한 날에 따라 깨지지 않게 오늘에서 센다. */
function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00.000Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const user: Ctx = asUser('u-user')

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

async function software(name = 'Sketchline') {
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
    name: 'Sketchline 연간', vendor: 'Sketchline Inc.', cycle: 'ANNUAL',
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
    const sw = await software('Docuplex')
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
    expect(labels.some((l) => l.includes('Docuplex'))).toBe(true)
    expect(labels.some((l) => l.includes('노트북 A'))).toBe(true)
  })

  it('금액을 고치면 월 환산을 다시 만든다', async () => {
    const c = await annual()
    await updateContract(admin, { id: c.id, version: 0, amount: '1200000' })
    const rows = await listAccruals(admin, { contractId: c.id })
    expect(rows).toHaveLength(12)
    expect(rows[0]!.amountKrw).toBe('100000')
  })

  it('계약 기간 밖의 달 · 이미 결제가 매인 달에 묶으면 막고, 문구의 달은 화면 꼴이다(13-48)', async () => {
    const c = await annual()
    const pay = (period: string) => createPayment(admin, {
      contractId: c.id, paidAt: '2026-01-05',
      amountForeign: null, currency: null, fxRate: null, fxSource: null,
      amountKrw: '330000', note: null, period,
    })
    await expect(pay('2027-02')).rejects.toThrow('대상 월(2027/02)은 이 계약의 기간이 아닙니다.')
    await pay('2026-01')
    await expect(pay('2026-01')).rejects.toThrow('2026/01 에는 이미 결제가 매여 있습니다.')
    await expect(pay('2026-1')).rejects.toThrow("월은 '2026/03' 처럼 입력하십시오.")
  })

  it('결제가 붙은 달은 남고, 그 금액은 잔액에서 빠진다', async () => {
    const c = await annual()
    await createPayment(admin, {
      contractId: c.id, paidAt: '2026-01-05',
      amountForeign: null, currency: null, fxRate: null, fxSource: null,
      amountKrw: '330000', note: '1월분', period: '2026-01',
    })
    await updateContract(admin, { id: c.id, version: 0, amount: '1200000' })

    const rows = await listAccruals(admin, { contractId: c.id })
    expect(rows).toHaveLength(12)
    // 1월은 결제가 매겨 있으므로 손대지 않는다.
    expect(rows[0]!.amountKrw).toBe('330000')
    expect(rows[0]!.paymentId).not.toBeNull()
    expect(rows[1]!.paymentId).toBeNull()
    // **합계가 계약 금액과 같아야 한다.** 남긴 33만원을 빼지 않으면 143만원이 됐다.
    expect(rows.reduce((a, r) => a + BigInt(r.amountKrw), 0n)).toBe(1200000n)
    expect(rows[1]!.amountKrw).toBe('79090')
    expect(rows[11]!.amountKrw).toBe('79100')
  })

  it('기간을 당겨 기간 밖으로 나간 결제 붙은 달은 남고 이유가 적힌다', async () => {
    const c = await annual()
    await createPayment(admin, {
      contractId: c.id, paidAt: '2026-03-05',
      amountForeign: null, currency: null, fxRate: null, fxSource: null,
      amountKrw: '330000', note: null, period: '2026-03',
    })
    await updateContract(admin, { id: c.id, version: 0, startDate: '2026-06-01' })

    const rows = await listAccruals(admin, { contractId: c.id })
    const ghost = rows.find((r) => r.period === '2026-03')!
    expect(ghost.amountKrw).toBe('330000')
    expect(ghost.offRule).toBe('OUTSIDE_PERIOD')
    expect(ghost.note).toContain('계약 기간 밖')
    // 새 기간(6~12월) 일곱 달은 계약 금액 전액을 나눠 갖는다.
    const inside = rows.filter((r) => r.period >= '2026-06')
    expect(inside).toHaveLength(7)
    expect(inside.reduce((a, r) => a + BigInt(r.amountKrw), 0n)).toBe(3960000n)
  })

  it('이름만 고치면 손으로 보정한 달이 그대로 남는다', async () => {
    const c = await annual()
    const rows = await listAccruals(admin, { contractId: c.id })
    const march = rows.find((r) => r.period === '2026-03')!
    await adjustAccrual(admin, { id: march.id, amountKrw: '200000', note: '3월 할인' })

    await updateContract(admin, { id: c.id, version: 0, name: '이름만 바꿈' })

    const after = await listAccruals(admin, { contractId: c.id })
    const m = after.find((r) => r.period === '2026-03')!
    expect(m.amountKrw).toBe('200000')
    expect(m.note).toBe('3월 할인')
  })

  it('금액을 고치면 보정한 달은 규칙값으로 돌아간다', async () => {
    const c = await annual()
    const rows = await listAccruals(admin, { contractId: c.id })
    const march = rows.find((r) => r.period === '2026-03')!
    await adjustAccrual(admin, { id: march.id, amountKrw: '200000', note: '3월 할인' })

    await updateContract(admin, { id: c.id, version: 0, amount: '1200000' })

    const after = await listAccruals(admin, { contractId: c.id })
    expect(after.find((r) => r.period === '2026-03')!.amountKrw).toBe('100000')
    expect(after.reduce((a, r) => a + BigInt(r.amountKrw), 0n)).toBe(1200000n)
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

describe('변경 이력의 대상 글 — 금액은 04-ui 금액 표기(03-decisions 13-159 ④)', () => {
  const label = async (type: string, entityId: string) =>
    (await prisma.changeLog.findFirstOrThrow({ where: { type, entityId }, orderBy: { at: 'desc' } })).label

  it('계약을 만들고 고친 기록은 ₩ 와 천 단위 쉼표 — 외화는 그 통화 기호', async () => {
    const c = await annual({ name: '예시 연간 계약', vendor: '예시 공급사', amount: '2400000' })
    expect(await label('CONTRACT_CREATE', c.id)).toBe('예시 연간 계약 (₩2,400,000)')
    await updateContract(admin, { id: c.id, version: 0, amount: '1200000' })
    expect(await label('CONTRACT_UPDATE', c.id)).toBe('예시 연간 계약 (₩1,200,000)')
    const f = await annual({ name: '예시 외화 계약', vendor: '예시 공급사', amount: '2700', currency: 'USD', fxRate: '1466.666667' })
    expect(await label('CONTRACT_CREATE', f.id)).toBe('예시 외화 계약 ($2,700.00)')
  })

  it('결제 기록은 원화 금액 표기 — 환불은 부호를 기호 앞에', async () => {
    const c = await annual({ name: '예시 연간 계약', vendor: '예시 공급사' })
    const p = await createPayment(admin, {
      contractId: c.id, paidAt: '2026-03-20',
      amountForeign: null, currency: null, fxRate: null, fxSource: null,
      amountKrw: '-360000', note: null, period: null,
    })
    expect(await label('PAYMENT_CREATE', p.id)).toBe('예시 연간 계약 2026-03-20 -₩360,000')
  })
})

describe('해지와 보관과 삭제', () => {
  it('해지하면 다음 달부터 0 이 되고 그 전은 그대로다', async () => {
    const c = await annual()
    const { zeroed, keptPaid } = await terminateContract(admin, {
      id: c.id, version: 0, on: '2026-06-20',
    })
    expect(zeroed).toBe(6)
    expect(keptPaid).toBe(0)

    const rows = await listAccruals(admin, { contractId: c.id })
    expect(rows).toHaveLength(12)
    expect(rows[5]!.amountKrw).toBe('330000') // 6월 — 해지한 달은 받는다
    expect(rows[6]!.amountKrw).toBe('0') // 7월부터 0
    expect(rows.reduce((a, r) => a + BigInt(r.amountKrw), 0n)).toBe(1980000n)
  })

  it('해지 뒤에도 결제가 붙은 달은 남고, 건수를 정확히 돌려준다', async () => {
    const c = await annual()
    await createPayment(admin, {
      contractId: c.id, paidAt: '2026-09-03',
      amountForeign: null, currency: null, fxRate: null, fxSource: null,
      amountKrw: '330000', note: '9월분', period: '2026-09',
    })
    const { zeroed, keptPaid } = await terminateContract(admin, {
      id: c.id, version: 0, on: '2026-06-20',
    })
    // 7·8·10·11·12월 다섯 달만 0 이 된다. 전부 세면 6 을 돌려주던 자리.
    expect(zeroed).toBe(5)
    expect(keptPaid).toBe(1)

    const rows = await listAccruals(admin, { contractId: c.id })
    const sep = rows.find((r) => r.period === '2026-09')!
    expect(sep.amountKrw).toBe('330000')
    expect(sep.offRule).toBe('AFTER_TERMINATION')
    expect(rows.find((r) => r.period === '2026-07')!.offRule).toBe('NONE')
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
    const sw = await software('Notewell')
    const c = await createContract(admin, {
      name: 'Notewell 연간', vendor: null, cycle: 'ANNUAL',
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

describe('환율 자동 적용과 유효기간', () => {
  it('7일 지난 고시는 자동 적용하지 않고 막는다', async () => {
    // 수집이 끊기면 아주 오래된 고시를 조용히 쓰던 길 (4-C 리뷰 높음 6)
    await fxRow(addDays(kstToday(), -30), 'USD', '1400')
    const sw = await software('오래된고시SW')
    await expect(
      createContract(admin, {
        name: '오래된 고시', vendor: null, cycle: 'ANNUAL',
        amount: '1000', currency: 'USD',
        startDate: kstToday(), endDate: addDays(kstToday(), 364),
        renewDate: null, autoRenew: false, softwareIds: [sw.id],
      }),
    ).rejects.toThrow(/30일 지났습니다/)
    // 고시일은 화면 꼴(03-decisions 13-48) — `2026/10/30 자로`
    await expect(
      createContract(admin, {
        name: '오래된 고시', vendor: null, cycle: 'ANNUAL',
        amount: '1000', currency: 'USD',
        startDate: kstToday(), endDate: addDays(kstToday(), 364),
        renewDate: null, autoRenew: false, softwareIds: [sw.id],
      }),
    ).rejects.toThrow(`고시가 ${addDays(kstToday(), -30).replaceAll('-', '/')} 자로`)
  })

  it('기준일 이전 고시가 아예 없으면 막고, 문구의 기준일은 화면 꼴이다(13-48)', async () => {
    const sw = await software('고시없음SW')
    await expect(
      createContract(admin, {
        name: '고시 없음', vendor: null, cycle: 'ANNUAL',
        amount: '1000', currency: 'USD',
        startDate: '2020-03-02', endDate: '2020-12-31',
        renewDate: null, autoRenew: false, softwareIds: [sw.id],
      }),
    ).rejects.toThrow('2020/03/02 이전의 USD 고시 환율이 없습니다.')
  })

  it('7일 안의 고시는 자동 적용한다', async () => {
    await fxRow(addDays(kstToday(), -5), 'USD', '1400')
    const sw = await software('최근고시SW')
    const c = await createContract(admin, {
      name: '최근 고시', vendor: null, cycle: 'ANNUAL',
      amount: '1000', currency: 'USD',
      startDate: kstToday(), endDate: addDays(kstToday(), 300),
      renewDate: null, autoRenew: false, softwareIds: [sw.id],
    })
    const got = await getContract(admin, c.id)
    expect(got.fxRate).toBe('1400')
    expect(got.fxAuto).toBe(true)
  })

  it('자동 적용을 끄면 사람이 적은 환율을 쓰고, 비우면 막는다', async () => {
    const sw = await software('수기환율SW')
    await expect(
      createContract(admin, {
        name: '수기 환율 없음', vendor: null, cycle: 'ANNUAL',
        amount: '1000', currency: 'USD',
        startDate: '2026-01-01', endDate: '2026-12-31',
        renewDate: null, autoRenew: false, fxAuto: false, softwareIds: [sw.id],
      }),
    ).rejects.toThrow(Invalid)

    const c = await createContract(admin, {
      name: '수기 환율', vendor: null, cycle: 'ANNUAL',
      amount: '1000', currency: 'USD',
      startDate: '2026-01-01', endDate: '2026-12-31',
      renewDate: null, autoRenew: false,
      fxAuto: false, fxRate: '1500', fxSource: '거래 은행 고시',
      softwareIds: [sw.id],
    })
    const got = await getContract(admin, c.id)
    expect(got.fxRate).toBe('1500')
    expect(got.fxAuto).toBe(false)
  })

  it('자동 적용을 켠 채 환율을 적으면 막는다', async () => {
    const sw = await software('둘다SW')
    await expect(
      createContract(admin, {
        name: '둘 다', vendor: null, cycle: 'ANNUAL',
        amount: '1000', currency: 'USD',
        startDate: '2026-01-01', endDate: '2026-12-31',
        renewDate: null, autoRenew: false,
        fxAuto: true, fxRate: '1500', softwareIds: [sw.id],
      }),
    ).rejects.toThrow(Invalid)
  })

  it('수기 환율은 이름을 고쳐도 덮이지 않는다', async () => {
    await fxRow(kstToday(), 'USD', '1400')
    const sw = await software('수기유지SW')
    const c = await createContract(admin, {
      name: '수기 유지', vendor: null, cycle: 'ANNUAL',
      amount: '1000', currency: 'USD',
      startDate: '2026-01-01', endDate: '2026-12-31',
      renewDate: null, autoRenew: false,
      fxAuto: false, fxRate: '1500', fxSource: '거래 은행 고시',
      softwareIds: [sw.id],
    })
    await updateContract(admin, { id: c.id, version: 0, name: '이름만' })
    const got = await getContract(admin, c.id)
    expect(got.fxRate).toBe('1500')
  })

  it('통화만 외화로 바꾸면 환율 없이 저장되지 않는다', async () => {
    // 월 환산이 외화 숫자를 그대로 원화로 적던 길 (4-C 리뷰 치명 1)
    const c = await annual({ amount: '2700' })
    await expect(
      updateContract(admin, { id: c.id, version: 0, currency: 'USD' }),
    ).rejects.toThrow(Invalid)

    const rows = await listAccruals(admin, { contractId: c.id })
    expect(rows.reduce((a, r) => a + BigInt(r.amountKrw), 0n)).toBe(2700n)
  })

  it('기준일이 앞날이면 오늘까지의 최근 고시를 쓰고, 7일 상한은 오늘부터 잰다(13-174 ①)', async () => {
    // 갱신일이 8일 넘게 앞인 새 외화 계약 — 전에는 오늘 고시도 "26일 지났습니다" 로 막혔다
    await fxRow(kstToday(), 'USD', '1400')
    const sw = await software('앞날기준SW')
    const c = await createContract(admin, {
      name: '앞날 기준', vendor: null, cycle: 'ANNUAL', amount: '1000', currency: 'USD',
      startDate: addDays(kstToday(), 26), endDate: addDays(kstToday(), 390),
      renewDate: addDays(kstToday(), 375), autoRenew: false, softwareIds: [sw.id],
    })
    const got = await getContract(admin, c.id)
    expect(got.fxRate).toBe('1400')
    expect(got.fxAuto).toBe(true)
    expect(got.fxSource).toBe(`한국수출입은행 매매기준율 ${kstToday()}`) // 실제로 쓴 고시일

    // 오늘부터 8일 지난 고시만 있으면 막고, 문구의 날 수는 오늘부터다
    await fxRow(addDays(kstToday(), -8), 'EUR', '1500')
    await expect(createContract(admin, {
      name: '앞날 기준 오래된 고시', vendor: null, cycle: 'ANNUAL', amount: '1000', currency: 'EUR',
      startDate: addDays(kstToday(), 26), endDate: addDays(kstToday(), 390),
      renewDate: null, autoRenew: false, softwareIds: [sw.id],
    })).rejects.toThrow(`고시가 ${addDays(kstToday(), -8).replaceAll('-', '/')} 자로 8일 지났습니다.`)
  })

  it('자동 적용 외화 계약은 이름만 고쳐도 저장되고 환율은 그대로다', async () => {
    // 화면은 자동 적용이면 환율 칸을 보내지 않는다 — 저장된 고시 환율을 "직접 적은 값" 으로 읽어 막던 길
    await fxRow(addDays(kstToday(), -2), 'USD', '1395')
    const sw = await software('자동이름SW')
    const c = await createContract(admin, {
      name: '자동 이름', vendor: null, cycle: 'ANNUAL', amount: '1000', currency: 'USD',
      startDate: kstToday(), endDate: addDays(kstToday(), 364),
      renewDate: null, autoRenew: false, softwareIds: [sw.id],
    })
    await updateContract(admin, { id: c.id, version: 0, name: '자동 이름 고침', fxAuto: true })
    const got = await getContract(admin, c.id)
    expect([got.name, got.fxAuto, got.fxRate]).toEqual(['자동 이름 고침', true, '1395'])
  })

  it('고칠 때 기준일을 앞날로 옮겨도 같은 규칙 — 오늘 고시를 다시 가져온다', async () => {
    await fxRow(addDays(kstToday(), -3), 'USD', '1390')
    const sw = await software('앞날고침SW')
    const c = await createContract(admin, {
      name: '앞날 고침', vendor: null, cycle: 'ANNUAL', amount: '1000', currency: 'USD',
      startDate: kstToday(), endDate: addDays(kstToday(), 364),
      renewDate: null, autoRenew: false, softwareIds: [sw.id],
    })
    expect((await getContract(admin, c.id)).fxRate).toBe('1390')
    await fxRow(kstToday(), 'USD', '1410')
    await updateContract(admin, { id: c.id, version: 0, renewDate: addDays(kstToday(), 350) })
    const got = await getContract(admin, c.id)
    expect(got.fxRate).toBe('1410')
    expect(got.fxSource).toBe(`한국수출입은행 매매기준율 ${kstToday()}`)
  })

  it('통화를 바꾸면서 고시가 있으면 환율이 따라 들어온다', async () => {
    await fxRow(kstToday(), 'USD', '1400')
    const c = await annual({ amount: '1000', startDate: kstToday(), endDate: addDays(kstToday(), 300) })
    await updateContract(admin, { id: c.id, version: 0, currency: 'USD' })
    const got = await getContract(admin, c.id)
    expect(got.currency).toBe('USD')
    expect(got.fxRate).toBe('1400')
    const rows = await listAccruals(admin, { contractId: c.id })
    expect(rows.reduce((a, r) => a + BigInt(r.amountKrw), 0n)).toBe(1400000n)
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

  it('갱신 목록에서 해지·보관된 계약은 빠지고 살아 있는 것만 남는다', async () => {
    const soon = addDays(kstToday(), 10)
    const live = await createContract(admin, {
      name: 'Talkbase', vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
      startDate: '2026-01-01', endDate: soon, renewDate: null, autoRenew: false,
      softwareIds: [(await software('Talkbase')).id],
    })
    const archived = await createContract(admin, {
      name: 'Meetly', vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
      startDate: '2026-01-01', endDate: soon, renewDate: null, autoRenew: false,
      softwareIds: [(await software('Meetly')).id],
    })
    await archiveContract(admin, { id: archived.id, version: 0, archived: true })

    const terminated = await createContract(admin, {
      name: 'Notewell', vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
      startDate: '2026-01-01', endDate: soon, renewDate: null, autoRenew: false,
      softwareIds: [(await software('Notewell')).id],
    })
    await terminateContract(admin, { id: terminated.id, version: 0, on: kstToday() })

    const list = await listRenewals(admin, 30)
    expect(list.map((r) => r.contractId)).toEqual([live.id])
    expect(list[0]!.days).toBe(10)
    expect(list[0]!.overdue).toBe(false)
    expect(await countRenewals(admin, 30)).toBe(1)
  })

  it('이미 지난 갱신일은 목록 맨 위에 "지남" 으로 올라온다', async () => {
    const past = addDays(kstToday(), -40)
    const soon = addDays(kstToday(), 10)
    const missed = await createContract(admin, {
      name: '놓친 계약', vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
      startDate: '2025-06-01', endDate: past, renewDate: null, autoRenew: false,
      softwareIds: [(await software('놓친SW')).id],
    })
    await createContract(admin, {
      name: '다가오는 계약', vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
      startDate: '2026-01-01', endDate: soon, renewDate: null, autoRenew: false,
      softwareIds: [(await software('다가오는SW')).id],
    })

    const list = await listRenewals(admin, 30)
    expect(list).toHaveLength(2)
    // 놓친 것이 맨 위다 — 알림에서 조용히 사라지면 만료 관리 증적이 빈다.
    expect(list[0]!.contractId).toBe(missed.id)
    expect(list[0]!.days).toBe(-40)
    expect(list[0]!.overdue).toBe(true)
    expect(list[1]!.overdue).toBe(false)
    expect(await countRenewals(admin, 30)).toBe(2)
  })

  it('대상별 비용은 되풀이와 일회성을 갈라 세고 가장 이른 갱신일을 고른다 — 일회성의 갱신일은 세지 않는다(13-151)', async () => {
    const sw = await software('Pixelwave')
    await createContract(admin, {
      name: 'Pixelwave 연간', vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
      startDate: '2026-01-01', endDate: '2026-12-31', renewDate: null, autoRenew: true,
      softwareIds: [sw.id],
    })
    // 되풀이 계약 둘 — 갱신일이 더 이른 쪽(09-01)을 고르는지 본다
    await createContract(admin, {
      name: 'Pixelwave 추가 연간', vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
      startDate: '2026-01-01', endDate: '2026-12-31', renewDate: '2026-09-01', autoRenew: false,
      softwareIds: [sw.id],
    })
    await createContract(admin, {
      name: 'Pixelwave 플러그인', vendor: null, cycle: 'ONETIME', amount: '120000', currency: 'KRW',
      // 일회성의 갱신일을 일부러 가장 이르게 둔다 — 일회성은 갱신이 없으니(03-decisions 13-151) 고르지 않는다.
      // 13-151 전에는 이 07-01 을 골랐다(리뷰 R-63 나)
      startDate: '2026-01-01', endDate: '2026-12-31', renewDate: '2026-07-01', autoRenew: false,
      softwareIds: [sw.id],
    })

    const got = await getTargetCosts(admin, [sw.id], '2026-03')
    expect(got.get(sw.id)!.monthlyKrw).toBe('200000')
    expect(got.get(sw.id)!.onetimeKrw).toBe('10000')
    expect(got.get(sw.id)!.renewOn).toBe('2026-09-01')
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
    const sw = await software('Tasklane')
    await expect(
      createContract(user, {
        name: 'Tasklane', vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
        startDate: '2026-01-01', endDate: '2026-12-31', renewDate: null, autoRenew: false,
        softwareIds: [sw.id],
      }),
    ).rejects.toThrow(NotFound)
  })
})

describe('플랜만 덮는 계약 — contract_target.planId (03-flows 13 "플랜별 갱신일")', () => {
  async function swWithPlans() {
    const swName = `SW ${Math.random().toString(36).slice(2, 8)}`
    const sw = { ...(await software(swName)), name: swName }
    const full = await createPlan(admin, { softwareId: sw.id, name: '풀', seatTotal: 10, unitPrice: null, currency: null })
    const view = await createPlan(admin, { softwareId: sw.id, name: '뷰어', seatTotal: null, unitPrice: null, currency: null })
    return { sw, full, view }
  }
  const base = {
    vendor: null, cycle: 'ANNUAL' as const, amount: '1200000', currency: 'KRW',
    startDate: '2026-01-01', endDate: '2026-12-31', autoRenew: false,
  }

  it('한 플랜만 덮는 계약을 만들고, 대상은 "소프트웨어 · 플랜" 으로 적는다', async () => {
    const { sw, full } = await swWithPlans()
    const { id } = await createContract(admin, {
      ...base, name: '풀 플랜 계약', renewDate: '2026-03-01', softwareIds: [sw.id], planBySoftware: { [sw.id]: full.id },
    })
    const c = await getContract(admin, id)
    expect(c.targets.map((t) => [t.planId, t.planName, t.label])).toEqual([[full.id, '풀', `${sw.name} · 풀`]])
  })

  it('다른 소프트웨어의 플랜, 대상으로 고르지 않은 소프트웨어의 플랜은 막는다', async () => {
    const a = await swWithPlans()
    const b = await swWithPlans()
    await expect(createContract(admin, {
      ...base, name: '엇갈림', renewDate: null, softwareIds: [a.sw.id], planBySoftware: { [a.sw.id]: b.full.id },
    })).rejects.toThrow(Invalid)
    await expect(createContract(admin, {
      ...base, name: '고르지 않음', renewDate: null, softwareIds: [a.sw.id], planBySoftware: { [b.sw.id]: b.full.id },
    })).rejects.toThrow(Invalid)
    expect(await prisma.contract.count()).toBe(0)
  })

  it('대상을 고치면 플랜도 바뀐다 — 플랜을 비우면 소프트웨어 전체', async () => {
    const { sw, full } = await swWithPlans()
    const { id } = await createContract(admin, {
      ...base, name: '변경되는 계약', renewDate: null, softwareIds: [sw.id], planBySoftware: { [sw.id]: full.id },
    })
    const c = await getContract(admin, id)
    await updateContract(admin, { id, version: c.version, softwareIds: [sw.id], planBySoftware: {} })
    expect((await getContract(admin, id)).targets[0]!.planId).toBeNull()
  })

  it('플랜별 갱신일 — 플랜 계약, 없으면 소프트웨어 계약. 해지하면 소프트웨어 계약으로 돌아간다', async () => {
    const { sw, full } = await swWithPlans()
    await createContract(admin, { ...base, name: '전체', renewDate: '2026-06-30', softwareIds: [sw.id] })
    const planContract = await createContract(admin, {
      ...base, name: '풀만', renewDate: '2026-03-01', softwareIds: [sw.id], planBySoftware: { [sw.id]: full.id },
    })
    // 순서는 플랜 블록과 같은 소프트웨어의 플랜 순서다 — 이름으로 짚는다
    const r = await listPlanRenewals(admin, sw.id)
    const by = (name: string) => r.find((x) => x.planName === name)!
    expect([by('풀').renewOn, by('풀').from]).toEqual(['2026-03-01', 'PLAN'])
    expect([by('뷰어').renewOn, by('뷰어').from]).toEqual(['2026-06-30', 'SOFTWARE'])
    // 목록의 만료일 열은 플랜 계약까지 넣어 가장 이른 것이다 — 지금 계산 그대로
    expect((await getTargetCosts(admin, [sw.id], '2026-01')).get(sw.id)!.renewOn).toBe('2026-03-01')

    const pc = await getContract(admin, planContract.id)
    await terminateContract(admin, { id: pc.id, version: pc.version, on: '2026-02-15' })
    expect((await listPlanRenewals(admin, sw.id)).find((x) => x.planName === '풀')).toMatchObject({ renewOn: '2026-06-30', from: 'SOFTWARE' })
  })

  it('일반 임직원은 플랜별 갱신일을 볼 수 없다 — 비용 권한', async () => {
    const { sw } = await swWithPlans()
    await expect(listPlanRenewals(user, sw.id)).rejects.toThrow()
  })

  it('그 플랜만 덮는 계약이 있으면 플랜을 지울 수 없다 — 외래키가 막고 account 가 문구로 바꾼다', async () => {
    const { sw, full } = await swWithPlans()
    await createContract(admin, {
      ...base, name: '풀만', renewDate: null, softwareIds: [sw.id], planBySoftware: { [sw.id]: full.id },
    })
    await expect(deletePlan(admin, full.id)).rejects.toThrow(Conflict)
    expect(await prisma.licensePlan.count({ where: { id: full.id } })).toBe(1)
    // 그 플랜의 삭제 기록만 센다 — 첫 플랜을 더할 때 빈 기본 플랜을 걷은 기록(리뷰 R-38, 13-123)은 다른 줄이다
    expect(await prisma.changeLog.count({ where: { type: 'PLAN_DELETE', entityId: full.id } })).toBe(0)
  })
})


describe('계약 개월 수 (03-decisions 13-1, 리뷰 R-34)', () => {
  /** Pixelwave 2026/12/01 ~ 2027/12/01 · ₩10,868,000 — 날짜로만 세면 13개월이 되던 계약 */
  async function pixelwave(over: Partial<Parameters<typeof createContract>[1]> = {}) {
    return annual({ name: 'Pixelwave', amount: '10868000', startDate: '2026-12-01', endDate: '2027-12-01', autoRenew: false, ...over })
  }

  it('비우고 저장하면 날짜로 센 자동값 12 — 월 환산은 12행 · ₩905,666 · 합계는 계약 금액', async () => {
    const c = await pixelwave()
    expect((await getContract(admin, c.id)).months).toBe(12)
    const rows = await listAccruals(admin, { contractId: c.id })
    expect(rows.map((r) => r.period)).toEqual([
      '2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05',
      '2027-06', '2027-07', '2027-08', '2027-09', '2027-10', '2027-11',
    ])
    expect(rows[0]!.amountKrw).toBe('905666')
    expect(rows[11]!.amountKrw).toBe('905674')
    expect(rows.reduce((a, r) => a + BigInt(r.amountKrw), 0n)).toBe(10868000n)
  })

  it('적은 값을 쓰고, 날짜가 걸친 달 수를 넘거나 1 보다 작으면 막는다', async () => {
    const c = await pixelwave({ months: 13 })
    expect((await listAccruals(admin, { contractId: c.id }))).toHaveLength(13)
    await expect(pixelwave({ months: 14 })).rejects.toThrow('계약 개월 수는 1 ~ 13 사이여야 합니다.')
    await expect(pixelwave({ months: 0 })).rejects.toBeInstanceOf(Invalid)
    // DB 도 1 보다 작은 값을 막는다(CHECK contract_months_positive)
    await expect(prisma.contract.update({ where: { id: c.id }, data: { months: 0 } })).rejects.toThrow()
  })

  it('계약 개월 수를 고치면 월 환산을 다시 만든다 — 결제가 붙은 달은 남고 잔액에서 빠진다', async () => {
    const c = await pixelwave({ months: 13 })
    await createPayment(admin, {
      contractId: c.id, paidAt: '2026-12-05',
      amountForeign: null, currency: null, fxRate: null, fxSource: null,
      amountKrw: '836000', note: '첫 달', period: '2026-12',
    })
    await updateContract(admin, { id: c.id, version: 0, months: 12 })
    const rows = await listAccruals(admin, { contractId: c.id })
    expect(rows).toHaveLength(12)
    // 결제가 붙은 달은 금액을 건드리지 않는다(13 으로 나눴던 ₩836,000 그대로)
    expect(rows[0]!.amountKrw).toBe('836000')
    expect(rows[0]!.paymentId).not.toBeNull()
    expect(rows.reduce((a, r) => a + BigInt(r.amountKrw), 0n)).toBe(10868000n)
  })

  it('날짜만 고치면 자동값으로 다시 채우고, 이름만 고치면 그대로 둔다', async () => {
    const c = await pixelwave({ months: 13 })
    await updateContract(admin, { id: c.id, version: 0, name: 'Pixelwave Studio' })
    expect((await getContract(admin, c.id)).months).toBe(13)
    await updateContract(admin, { id: c.id, version: 1, endDate: '2027-12-15' })
    expect((await getContract(admin, c.id)).months).toBe(12)
    expect(await listAccruals(admin, { contractId: c.id })).toHaveLength(12)
  })

  it('예전 규칙으로 남은 월 환산을 다시 만든다 — 결제 붙은 달은 남고, 두 번 돌려도 다시 걸리지 않는다', async () => {
    const c = await pixelwave()
    // 마이그레이션 전처럼 13행(÷ 13)으로 되돌려 놓는다 — 예전 규칙이 만들던 그대로
    const old = ['2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06',
      '2027-07', '2027-08', '2027-09', '2027-10', '2027-11', '2027-12']
    await prisma.costAccrual.deleteMany({ where: { contractId: c.id } })
    await prisma.costAccrual.createMany({
      data: old.map((period) => ({ contractId: c.id, period, amountKrw: '836000' as unknown as never })),
    })
    // 2027-01 · 2027-12 에 결제를 붙인다 — 2027-12 는 새 기간 밖으로 나간다
    for (const period of ['2027-01', '2027-12']) {
      await createPayment(admin, {
        contractId: c.id, paidAt: `${period}-05`,
        amountForeign: null, currency: null, fxRate: null, fxSource: null,
        amountKrw: '836000', note: null, period,
      })
    }

    expect(await listStaleMonthContracts(admin)).toEqual([{ id: c.id, name: 'Pixelwave', from: 13, to: 12 }])
    expect(await rebuildStaleMonths(admin, c.id)).toBe(true)

    const rows = await listAccruals(admin, { contractId: c.id })
    const inside = rows.filter((r) => r.period <= '2027-11')
    expect(inside).toHaveLength(12)
    // 결제 붙은 1월은 그대로, 나머지 열한 달이 계약 금액에서 1월을 뺀 만큼을 나눠 갖는다
    expect(inside.find((r) => r.period === '2027-01')!.amountKrw).toBe('836000')
    expect(inside.reduce((a, r) => a + BigInt(r.amountKrw), 0n)).toBe(10868000n)
    // 기간 밖으로 나간 12월은 지우지 않고 "계약 기간 밖" 으로 남는다
    const ghost = rows.find((r) => r.period === '2027-12')!
    expect(ghost.amountKrw).toBe('836000')
    expect(ghost.offRule).toBe('OUTSIDE_PERIOD')

    // 두 번째는 할 일이 없다
    expect(await listStaleMonthContracts(admin)).toEqual([])
    expect(await rebuildStaleMonths(admin, c.id)).toBe(false)

    // 이력은 사람이 누른 것이 아니라 시스템으로 남는다
    const log = await prisma.changeLog.findMany({ where: { entityId: c.id, source: 'system' } })
    expect(log).toHaveLength(1)
    expect(log[0]!.after).toMatchObject({ accrualMonths: 12 })
  })

  it('일반 임직원은 다시 만들기를 부를 수 없다', async () => {
    await expect(listStaleMonthContracts(user)).rejects.toThrow()
  })
})

describe('주기 여러 개 고르기 (03-decisions 13-9, R-36)', () => {
  it('비용 요약은 고른 주기의 계약만 센다 — 월 환산 · 실제 지출 · 일회성 모두, 고르지 않으면 모두', async () => {
    const a = await annual({ name: '연간' })
    const m = await annual({ name: '월간', cycle: 'MONTHLY', amount: '120000' })
    await annual({ name: '일회성', cycle: 'ONETIME', amount: '1200000' })
    await createPayment(admin, {
      contractId: a.id, paidAt: '2026-01-05',
      amountForeign: null, currency: null, fxRate: null, fxSource: null,
      amountKrw: '330000', note: null, period: '2026-01',
    })
    await createPayment(admin, {
      contractId: m.id, paidAt: '2026-02-05',
      amountForeign: null, currency: null, fxRate: null, fxSource: null,
      amountKrw: '10000', note: null, period: '2026-02',
    })
    const range = { from: '2026-01', to: '2026-12' }
    const all = await getCostSummary(admin, range)
    const one = async (cycles: ('ANNUAL' | 'MONTHLY' | 'ONETIME')[]) => getCostSummary(admin, { ...range, cycles })
    const [an, mo, ot, anMo] = await Promise.all([one(['ANNUAL']), one(['MONTHLY']), one(['ONETIME']), one(['ANNUAL', 'MONTHLY'])])

    // 세 주기를 따로 센 합 = 고르지 않은 것(전체)
    expect(BigInt(an.totalAccruedKrw) + BigInt(mo.totalAccruedKrw) + BigInt(ot.totalAccruedKrw)).toBe(BigInt(all.totalAccruedKrw))
    expect(an.totalAccruedKrw).toBe('3960000')
    expect(ot.totalOnetimeKrw).toBe('1200000')
    // 연간 OR 월간 = 예전 "일회성 제외" — 일회성 몫이 0
    expect(anMo.totalOnetimeKrw).toBe('0')
    expect(BigInt(anMo.totalAccruedKrw)).toBe(BigInt(all.totalAccruedKrw) - BigInt(all.totalOnetimeKrw))
    // 실제 지출도 결제가 묶인 계약의 주기로 가른다
    expect(all.totalPaidKrw).toBe('340000')
    expect(an.totalPaidKrw).toBe('330000')
    expect(mo.totalPaidKrw).toBe('10000')
    expect(ot.totalPaidKrw).toBe('0')
  })

  it('계약 목록은 주기를 여럿 받는다 — 한 계약은 주기가 하나라 OR', async () => {
    await annual({ name: '연간' })
    await annual({ name: '월간', cycle: 'MONTHLY', amount: '120000' })
    await annual({ name: '일회성', cycle: 'ONETIME', amount: '1200000' })
    const names = async (cycles: ('ANNUAL' | 'MONTHLY' | 'ONETIME')[]) =>
      (await listContracts(admin, { cycles })).map((c) => c.name).sort()
    expect(await names(['ANNUAL', 'ONETIME'])).toEqual(['연간', '일회성'])
    expect(await names([])).toHaveLength(3)
  })
})

describe('환율 태그 미리 보기(리뷰 R-305)', () => {
  it('저장 때와 같은 고시를 찾는다 — 기준일 · 고시일 · 값, 7일 넘으면 막힘 문장, 쓰기 권한 없으면 막힘', async () => {
    const today = kstToday()
    await fxRow(addDays(today, -2), 'USD', '1392.40')
    const fresh = await getFxPreview(admin, 'USD', today)
    expect(fresh).toEqual({ baseDay: today, on: addDays(today, -2), rate: '1392.4', blocked: null })
    // 기준일이 고시보다 10일 뒤 — 같은 고시가 찾히지만 7일을 넘어 막힘 문장
    await fxRow(addDays(today, -40), 'EUR', '1500')
    const old = await getFxPreview(admin, 'EUR', addDays(today, -30))
    expect(old.rate).toBe('1500')
    expect(old.blocked).toMatch(/10일 지났습니다/)
    // 고시가 없는 통화
    expect((await getFxPreview(admin, 'JPY', today)).blocked).toMatch(/고시 환율이 없습니다/)
    await expect(getFxPreview(admin, 'KRW', today)).rejects.toBeInstanceOf(Invalid)
    await expect(getFxPreview(user, 'USD', today)).rejects.toThrow()
  })
})
