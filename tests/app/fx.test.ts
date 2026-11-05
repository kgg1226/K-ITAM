// 환율 수집의 순수 부분. 네트워크는 타지 않는다.
import { describe, expect, it } from 'vitest'
import { parseRate, parseUnit } from '@/core/app/fx/parse'

describe('고시 통화 단위', () => {
  it('JPY(100) 은 100 단위로 고시된다', () => {
    expect(parseUnit('JPY(100)')).toEqual({ currency: 'JPY', per: 100 })
  })
  it('USD 는 1 단위다', () => {
    expect(parseUnit('USD')).toEqual({ currency: 'USD', per: 1 })
  })
  it('공백과 소문자를 다듬는다', () => {
    expect(parseUnit(' usd ')).toEqual({ currency: 'USD', per: 1 })
  })
})

describe('고시 환율 값', () => {
  it('쉼표를 뗀다 — 남으면 Decimal 이 거부한다', () => {
    expect(parseRate('1,466.67')).toBe('1466.67')
  })
  it('숫자가 아니면 null', () => {
    expect(parseRate('-')).toBeNull()
    expect(parseRate('')).toBeNull()
  })
  it('0 이하는 받지 않는다', () => {
    expect(parseRate('0')).toBeNull()
  })
})
