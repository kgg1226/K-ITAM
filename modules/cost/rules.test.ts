import { describe, expect, it } from 'vitest'
import { applyTermination, monthsBetween, monthOf, splitByMonth, toKrw } from './rules'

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
