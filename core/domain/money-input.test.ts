import { describe, expect, it } from 'vitest'
import { moneyProblem, readMoneyInput, readSeatInput } from './money-input'
import { amount, rate, won } from './money-view'

/** 금액 칸이 틀린 까닭 네 가지(03-decisions 13-176 ④, 리뷰 R-90 마) — 받는 값은 예전과 같다. 문장은 core/http/zod.test 가 본다 */
describe('moneyProblem', () => {
  it('맞는 금액은 null — 0, 정수부 12자리, 소수 둘째 자리까지', () => {
    for (const ok of ['0', '12', '12.5', '12.50', '999999999999', '999999999999.99']) expect(moneyProblem(ok)).toBeNull()
  })

  it('음수는 negative — 숫자 꼴이어도', () => {
    expect(moneyProblem('-5')).toBe('negative')
    expect(moneyProblem('-0.5')).toBe('negative')
  })

  it('정수부 13자리는 tooBig', () => {
    expect(moneyProblem('1234567890123')).toBe('tooBig')
    expect(moneyProblem('1234567890123.5')).toBe('tooBig')
  })

  it('소수 셋째 자리는 fraction', () => {
    expect(moneyProblem('1.005')).toBe('fraction')
  })

  it('그 밖(쉼표 · 글자 · 빈 값 · 점으로 끝남 · 앞뒤 빈칸)은 notNumber', () => {
    for (const bad of ['1,000', 'abc', '', '1.', '.5', ' 12', '1e3']) expect(moneyProblem(bad)).toBe('notNumber')
  })
})

/** 입력한 글자의 해석 — rulebook/03-service "숫자 입력의 해석" 표의 행마다(03-decisions 13-440 · 리뷰 R-401) */
describe('readMoneyInput', () => {
  it('앞뒤 공백과 세 자리마다 있는 쉼표를 제외한다', () => {
    expect(readMoneyInput('  1,200,000 ', { currency: 'KRW', whole: true })).toBe('1200000')
    expect(readMoneyInput('3,960,000', { currency: 'KRW' })).toBe('3960000')
    expect(readMoneyInput('1,466.666667')).toBe('1466.666667')
    expect(readMoneyInput('')).toBe('')
    expect(readMoneyInput('   ')).toBe('')
  })

  it('그 칸에서 선택한 통화의 기호 · 코드와 원화의 "원" 을 제외한다. 부호는 기호 앞이나 뒤에 둘 수 있다', () => {
    expect(readMoneyInput('₩3,960,000', { currency: 'KRW' })).toBe('3960000')
    expect(readMoneyInput('1,200,000원', { currency: 'KRW', whole: true })).toBe('1200000')
    expect(readMoneyInput('1,200,000 원', { currency: 'KRW', whole: true })).toBe('1200000')
    expect(readMoneyInput('KRW 12,000', { currency: 'KRW', whole: true })).toBe('12000')
    expect(readMoneyInput('$1,234.56', { currency: 'USD' })).toBe('1234.56')
    expect(readMoneyInput('USD 1,234.56', { currency: 'USD' })).toBe('1234.56')
    expect(readMoneyInput('1,234.56 USD', { currency: 'USD' })).toBe('1234.56')
    expect(readMoneyInput('CN¥1,200.00', { currency: 'CNY' })).toBe('1200.00')
    expect(readMoneyInput('SGD 1,200.00', { currency: 'SGD' })).toBe('1200.00')
    expect(readMoneyInput('-₩12,000', { currency: 'KRW', whole: true })).toBe('-12000')
    expect(readMoneyInput('₩-12,000', { currency: 'KRW', whole: true })).toBe('-12000')
    expect(readMoneyInput('-5000', { currency: 'KRW', whole: true })).toBe('-5000')
  })

  it('원 단위 칸의 .00 은 제외하고, 0이 아닌 소수는 반올림하지 않고 그대로 돌려준다', () => {
    expect(readMoneyInput('1,200,000.00', { currency: 'KRW', whole: true })).toBe('1200000')
    expect(readMoneyInput('₩1,200,000.0', { currency: 'KRW', whole: true })).toBe('1200000')
    expect(readMoneyInput('1200000.50', { currency: 'KRW', whole: true })).toBe('1200000.50')
    // 소수를 받는 칸은 소수를 남긴다 — 자리 수 판정은 api(zMoney)
    expect(readMoneyInput('1,200,000.00', { currency: 'KRW' })).toBe('1200000.00')
  })

  it('다른 통화의 기호, 세 자리가 아닌 쉼표, 그 밖의 글자는 변환하지 않는다', () => {
    expect(readMoneyInput('$1,200', { currency: 'KRW', whole: true })).toBe('$1,200')
    expect(readMoneyInput('₩1,200', { currency: 'USD' })).toBe('₩1,200')
    expect(readMoneyInput('₩1,200')).toBe('₩1,200')
    expect(readMoneyInput('12,00', { currency: 'KRW' })).toBe('12,00')
    expect(readMoneyInput('1,2,3', { currency: 'KRW', whole: true })).toBe('1,2,3')
    expect(readMoneyInput('1,0000')).toBe('1,0000')
    expect(readMoneyInput('12만', { currency: 'KRW' })).toBe('12만')
    expect(readMoneyInput('1.2.3')).toBe('1.2.3')
    expect(readMoneyInput('--5')).toBe('--5')
    expect(readMoneyInput('+5')).toBe('+5')
    expect(readMoneyInput(' abc ')).toBe('abc')
  })

  // 화면이 표시한 값을 복사해 붙여 넣으면 같은 값으로 저장된다 — 표시 함수의 출력이 해석의 입력이 된다
  it('won · amount · rate 의 출력을 다시 읽으면 같은 값이다', () => {
    for (const v of ['0', '12000', '1200000', '-12000', '99999999999999']) {
      expect(readMoneyInput(won(v), { currency: 'KRW', whole: true })).toBe(v)
    }
    for (const [v, cur, back] of [
      ['1234.56', 'USD', '1234.56'], ['693', 'USD', '693.00'], ['1200', 'EUR', '1200.00'], ['1200', 'GBP', '1200.00'],
      ['1200', 'CNY', '1200.00'], ['1200', 'JPY', '1200'], ['1200', 'SGD', '1200.00'], ['3960000', 'KRW', '3960000'],
    ] as const) {
      expect(readMoneyInput(amount(v, cur), { currency: cur })).toBe(back)
    }
    expect(readMoneyInput(amount('1234.5', null))).toBe('1234.5')
    for (const v of ['1466.666667', '1385', '0.0091']) expect(readMoneyInput(rate(v))).toBe(v)
  })
})

describe('readSeatInput', () => {
  it('비우면 상한 없음(null), 쉼표 · .00 은 제외한 숫자', () => {
    expect(readSeatInput('')).toBeNull()
    expect(readSeatInput('  ')).toBeNull()
    expect(readSeatInput('1,000')).toBe(1000)
    expect(readSeatInput('25.00')).toBe(25)
    expect(readSeatInput('0')).toBe(0)
  })

  it('해석할 수 없으면 글자 그대로 — 상한 없음으로 바꾸지 않는다', () => {
    expect(readSeatInput('abc')).toBe('abc')
    expect(readSeatInput('2.5')).toBe('2.5')
    expect(readSeatInput('-1')).toBe('-1')
    expect(readSeatInput('1,00')).toBe('1,00')
  })
})
