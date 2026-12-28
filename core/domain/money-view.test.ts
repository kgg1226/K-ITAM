import { describe, expect, it } from 'vitest'
import { amount, changeText, manWon, rate, won } from './money-view'

describe('won — 원화 정수, 기호를 앞에(rulebook 04-ui "숫자")', () => {
  it('₩ 를 앞에 붙이고 천 단위 구분기호를 넣는다 — 숫자 뒤에 "원" 이 없다', () => {
    expect(won('4812000')).toBe('₩4,812,000')
    expect(won(330000n)).toBe('₩330,000')
    expect(won('1200000')).not.toMatch(/원$/)
  })

  it('14자리에서도 1원이 어긋나지 않는다 — 숫자로 셌으면 끝자리가 흔들린다', () => {
    expect(won('99999999999999')).toBe('₩99,999,999,999,999')
    expect(won(99999999999999n * 10n + 7n)).toBe('₩999,999,999,999,997')
  })

  it('음수(환불)는 부호를 기호 앞에, 빈 값은 0', () => {
    expect(won('-50000')).toBe('-₩50,000')
    expect(won('')).toBe('₩0')
  })
})

describe('amount — 자기 통화 금액, 기호를 앞에', () => {
  it('외화는 소수 둘째 자리까지 늘 적는다 (R-6 가: 상세에서 1,234 로 잘리던 것)', () => {
    expect(amount('693', 'USD')).toBe('$693.00')
    expect(amount('1234.56', 'USD')).toBe('$1,234.56')
    expect(amount('1234.50', 'EUR')).toBe('€1,234.50')
    expect(amount('1200', 'GBP')).toBe('£1,200.00')
    expect(amount('88.5', 'CNY')).toBe('CN¥88.50')
  })

  it('원화 · 엔화는 정수다', () => {
    expect(amount('3960000.00', 'KRW')).toBe('₩3,960,000')
    expect(amount('12000', 'JPY')).toBe('¥12,000')
  })

  it('표에 없는 통화는 ISO 코드를 앞에 띄어 쓴다', () => {
    expect(amount('1200', 'SGD')).toBe('SGD 1,200.00')
  })

  it('음수는 부호를 기호 앞에', () => {
    expect(amount('-12.5', 'USD')).toBe('-$12.50')
  })

  it('Decimal(14,2) 의 끝자리까지 담는다', () => {
    expect(amount('999999999999.99', 'USD')).toBe('$999,999,999,999.99')
  })

  it('통화를 모르면 기호 없이 숫자만 — 짐작하지 않는다', () => {
    expect(amount('1234.5', null)).toBe('1,234.5')
  })
})

describe('rate — 환율', () => {
  it('소수 여섯 자리까지 그대로 보여준다 — 기본 세 자리로 깎지 않는다', () => {
    expect(rate('1466.666667')).toBe('1,466.666667')
    expect(rate('1380.500000')).toBe('1,380.5')
  })
})

describe('changeText — 증감률(리뷰 143)', () => {
  it('소수 첫째 자리 · 천 단위 쉼표 · 늘어난 값에 + 를 붙인다', () => {
    expect(changeText(12737.7)).toBe('+12,737.7%')
    expect(changeText(-0.1)).toBe('-0.1%')
    expect(changeText(0)).toBe('0.0%')
    expect(changeText(2)).toBe('+2.0%')
  })
})

describe('manWon — 막대 위 합계, 만 원 단위 소수 첫째 자리(03-decisions 13-380, 리뷰 R-312)', () => {
  it('결정 줄의 예 셋 · ₩0', () => {
    expect(manWon('68130000')).toBe('₩6,813.0만')
    expect(manWon('1955000')).toBe('₩195.5만')
    expect(manWon('5000')).toBe('₩0.5만')
    expect(manWon('0')).toBe('₩0')
    expect(manWon(0n)).toBe('₩0')
  })
  it('소수 첫째 자리에서 반올림 — 5 는 올림', () => {
    expect(manWon('68479815')).toBe('₩6,848.0만')
    expect(manWon('1234549')).toBe('₩123.5만')
    expect(manWon('1234449')).toBe('₩123.4만')
    expect(manWon('499')).toBe('₩0.0만')
    expect(manWon('99950000')).toBe('₩9,995.0만')
    expect(manWon('99999999')).toBe('₩10,000.0만')
  })
  it('쉼표는 정수 부분에만 · 아홉 자리 이상 · 14자리', () => {
    expect(manWon('123456789')).toBe('₩12,345.7만')
    expect(manWon(99999999999999n)).toBe('₩10,000,000,000.0만')
  })
  it('음수는 부호를 기호 앞에, 소수가 붙어 오면 정수부만', () => {
    expect(manWon('-1955000')).toBe('-₩195.5만')
    expect(manWon('1955000.7')).toBe('₩195.5만')
  })
})
