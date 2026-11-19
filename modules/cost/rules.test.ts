import { describe, expect, it } from 'vitest'
import {
  applyTermination, monthOf, monthsBetween, splitByMonth, splitRemaining, toKrw, pickPlanRenewals,
} from './rules'

describe('기간의 달 목록', () => {
  it('시작·종료 달을 모두 넣는다', () => {
    expect(monthsBetween('2026-01-01', '2026-12-31').length).toBe(12)
    expect(monthsBetween('2026-01-01', '2026-12-31')[0]).toBe('2026-01')
    expect(monthsBetween('2026-01-01', '2026-12-31')[11]).toBe('2026-12')
  })

  it('하루만 걸친 달도 한 달로 센다', () => {
    // 일할 계산은 하지 않는다 — 03-flows 12.
    expect(monthsBetween('2026-01-31', '2026-02-01')).toEqual(['2026-01', '2026-02'])
  })

  it('해를 넘긴다', () => {
    expect(monthsBetween('2026-11-01', '2027-02-28'))
      .toEqual(['2026-11', '2026-12', '2027-01', '2027-02'])
  })

  it('거꾸로이거나 양식이 아니면 빈 목록', () => {
    expect(monthsBetween('2026-12-01', '2026-01-01')).toEqual([])
    expect(monthsBetween('2026-12', '2026-01-01')).toEqual([])
  })

  it('달만 잘라낸다', () => {
    expect(monthOf('2026-06-30')).toBe('2026-06')
  })
})

describe('달별 금액', () => {
  const months = monthsBetween('2026-01-01', '2026-12-31')

  it('연간은 나누고 나머지는 마지막 달에 몰아준다', () => {
    const got = splitByMonth('ANNUAL', '3960000', months)
    expect(got.length).toBe(12)
    expect(got[0]).toBe(330000n)
    expect(got.reduce((a, b) => a + b, 0n)).toBe(3960000n)
  })

  it('나누어떨어지지 않아도 합계가 정확히 맞는다', () => {
    const got = splitByMonth('ANNUAL', '1000000', months)
    expect(got[0]).toBe(83333n)
    expect(got[11]).toBe(83337n)
    // 1원씩 어긋나면 회계와 맞출 수 없다.
    expect(got.reduce((a, b) => a + b, 0n)).toBe(1000000n)
  })

  it('월간은 그 금액을 달마다 넣는다', () => {
    const got = splitByMonth('MONTHLY', '330000', months)
    expect(got.every((v) => v === 330000n)).toBe(true)
    expect(got.reduce((a, b) => a + b, 0n)).toBe(3960000n)
  })

  it('일회성도 기간으로 나눈다 — 화면에서 갈라 본다', () => {
    const got = splitByMonth('ONETIME', '3000000', months)
    expect(got[0]).toBe(250000n)
    expect(got.reduce((a, b) => a + b, 0n)).toBe(3000000n)
  })

  it('달이 없으면 빈 목록', () => {
    expect(splitByMonth('ANNUAL', '1000', [])).toEqual([])
  })
})

describe('중도 해지', () => {
  const months = monthsBetween('2026-01-01', '2026-12-31')
  const amounts = splitByMonth('ANNUAL', '3960000', months)

  it('해지 달 다음 달부터 0 이 된다', () => {
    const got = applyTermination(months, amounts, '2026-06-30')
    expect(got.slice(0, 6).every((v) => v === 330000n)).toBe(true)
    expect(got.slice(6).every((v) => v === 0n)).toBe(true)
    // 실제 지출 396만과 달라지는 것이 정상이다 — 두 숫자는 다른 질문에 답한다.
    expect(got.reduce((a, b) => a + b, 0n)).toBe(1980000n)
  })

  it('해지 달 중간이어도 그 달까지는 그대로 둔다', () => {
    const got = applyTermination(months, amounts, '2026-06-15')
    expect(got[5]).toBe(330000n)
    expect(got[6]).toBe(0n)
  })

  it('해지일이 없으면 그대로', () => {
    expect(applyTermination(months, amounts, null)).toEqual(amounts)
  })
})

describe('원화 환산', () => {
  it('환율이 없으면 그대로 둔다', () => {
    expect(toKrw('3960000', null)).toBe('3960000')
  })

  it('외화는 환율을 곱해 원 단위로 반올림한다', () => {
    // USD 2,700 × 1,466.666667 = 3,960,000.0009 → 3,960,000
    expect(toKrw('2700', '1466.666667')).toBe('3960000')
  })

  it('반올림이 올라간다', () => {
    expect(toKrw('1', '1400.5')).toBe('1401')
    expect(toKrw('1', '1400.4')).toBe('1400')
  })

  it('소수점 금액도 센다', () => {
    expect(toKrw('100.50', '1400')).toBe('140700')
  })
})

describe('splitRemaining', () => {
  const months12 = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`)

  it('남긴 달의 금액을 총액에서 빼고 나머지에 쪼갠다', () => {
    // 396만원 계약의 1월에 33만원이 붙은 채 120만원으로 고친 경우.
    // 빼지 않으면 합계가 143만원이 됐다 (4-C 리뷰 치명 1).
    const out = splitRemaining('ANNUAL', '1200000', months12, new Set(['2026-01']), 330000n)
    expect(out[0]).toBeNull()
    const sum = out.reduce<bigint>((a, v) => a + (v ?? 0n), 0n)
    expect(sum).toBe(870000n)
    expect(sum + 330000n).toBe(1200000n)
  })

  it('나머지는 남은 달 중 마지막에 몰린다', () => {
    const out = splitRemaining('ANNUAL', '1200000', months12, new Set(['2026-01']), 330000n)
    expect(out[1]).toBe(79090n)
    expect(out[11]).toBe(79100n)
  })

  it('남긴 몫이 총액을 넘으면 남은 달은 0 이다', () => {
    const out = splitRemaining('ANNUAL', '300000', months12, new Set(['2026-01']), 500000n)
    expect(out.filter((v) => v !== null).every((v) => v === 0n)).toBe(true)
  })

  it('월납은 남긴 달이 있어도 나머지 달 금액이 그대로다', () => {
    const out = splitRemaining('MONTHLY', '100000', months12, new Set(['2026-03']), 100000n)
    expect(out[2]).toBeNull()
    expect(out[0]).toBe(100000n)
    expect(out[11]).toBe(100000n)
  })

  it('남긴 달이 없으면 splitByMonth 와 같다', () => {
    const a = splitRemaining('ANNUAL', '3960000', months12, new Set(), 0n)
    const b = splitByMonth('ANNUAL', '3960000', months12)
    expect(a).toEqual(b)
  })

  it('모든 달이 남으면 새로 만들 행이 없다', () => {
    const out = splitRemaining('ANNUAL', '1200000', months12, new Set(months12), 1200000n)
    expect(out.every((v) => v === null)).toBe(true)
  })
})

describe('roundToWon 부호', () => {
  it('-0.5 를 -1 로 내린다', () => {
    // BigInt('-0') 이 0n 이라 1 로 뒤집히던 자리 (4-C 리뷰 낮음 24)
    expect(toKrw('-0.5', null)).toBe('-1')
  })
  it('-100.5 는 -101', () => {
    expect(toKrw('-100.5', null)).toBe('-101')
  })
})

describe('플랜별 갱신일 — 플랜 계약, 없으면 소프트웨어 계약(03-flows 13)', () => {
  const plans = [{ id: 'p-full', name: '풀' }, { id: 'p-view', name: '뷰어' }, { id: 'p-dev', name: '데브' }]
  const days = (d: string) => (d === '2026-03-01' ? 10 : d === '2026-06-30' ? 130 : 999)

  it('플랜을 가리키는 계약이 있으면 그것, 없으면 소프트웨어 전체의 계약을 따른다', () => {
    const r = pickPlanRenewals(plans, [
      { planId: null, renewOn: '2026-06-30', live: true },
      { planId: 'p-full', renewOn: '2026-03-01', live: true },
    ], days)
    expect(r.map((x) => [x.planName, x.renewOn, x.from, x.renewDays])).toEqual([
      ['풀', '2026-03-01', 'PLAN', 10],
      ['뷰어', '2026-06-30', 'SOFTWARE', 130],
      ['데브', '2026-06-30', 'SOFTWARE', 130],
    ])
  })

  it('여럿이면 가장 이른 것 — 끝난 계약(해지·보관)은 보지 않는다', () => {
    const r = pickPlanRenewals(plans.slice(0, 1), [
      { planId: 'p-full', renewOn: '2026-01-01', live: false },
      { planId: 'p-full', renewOn: '2026-09-01', live: true },
      { planId: 'p-full', renewOn: '2026-06-30', live: true },
    ], days)
    expect(r[0]!.renewOn).toBe('2026-06-30')
  })

  it('플랜 계약이 끝났으면 소프트웨어 계약으로 돌아간다. 둘 다 없으면 없음', () => {
    expect(pickPlanRenewals(plans.slice(0, 1), [
      { planId: 'p-full', renewOn: '2026-03-01', live: false },
      { planId: null, renewOn: '2026-06-30', live: true },
    ], days)[0]!.from).toBe('SOFTWARE')
    expect(pickPlanRenewals(plans.slice(0, 1), [], days)[0]).toEqual({
      planId: 'p-full', planName: '풀', renewOn: null, renewDays: null, from: null,
    })
  })

  it('다른 플랜의 계약은 따르지 않는다', () => {
    const r = pickPlanRenewals(plans.slice(0, 2), [{ planId: 'p-full', renewOn: '2026-03-01', live: true }], days)
    expect(r[1]).toMatchObject({ planName: '뷰어', renewOn: null, from: null })
  })
})

