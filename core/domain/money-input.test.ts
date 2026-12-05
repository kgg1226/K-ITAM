import { describe, expect, it } from 'vitest'
import { moneyProblem } from './money-input'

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
