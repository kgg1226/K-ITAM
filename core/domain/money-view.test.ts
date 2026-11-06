import { describe, expect, it } from 'vitest'
import { amount, rate, won } from './money-view'

describe('won — 원화 정수', () => {
  it('천 단위 구분기호를 넣는다', () => {
    expect(won('1200000')).toBe('1,200,000')
    expect(won(330000n)).toBe('330,000')
  })

  it('14자리에서도 1원이 어긋나지 않는다 — 숫자로 셌으면 끝자리가 흔들린다', () => {
    expect(won('99999999999999')).toBe('99,999,999,999,999')
    expect(won(99999999999999n * 10n + 7n)).toBe('999,999,999,999,997')
  })

  it('음수(환불)와 빈 값', () => {
    expect(won('-50000')).toBe('-50,000')
    expect(won('')).toBe('0')
  })
})

describe('amount — 자기 통화 금액', () => {
  it('외화 센트를 자르지 않는다 (R-6 가: 상세에서 1,234 로 잘리던 것)', () => {
    expect(amount('1234.56')).toBe('1,234.56')
    expect(amount('1234.50')).toBe('1,234.5')
    expect(amount('3960000.00')).toBe('3,960,000')
  })

  it('Decimal(14,2) 의 끝자리까지 담는다', () => {
    expect(amount('999999999999.99')).toBe('999,999,999,999.99')
  })
})

describe('rate — 환율', () => {
  it('소수 여섯 자리까지 그대로 보여준다 — 기본 세 자리로 깎지 않는다', () => {
    expect(rate('1466.666667')).toBe('1,466.666667')
    expect(rate('1380.500000')).toBe('1,380.5')
  })
})
