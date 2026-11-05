import { describe, expect, it } from 'vitest'
import { render } from './asset-no'

describe('자산번호 양식', () => {
  it('분류 코드와 연도와 일련번호를 채운다', () => {
    const y = new Date().getUTCFullYear()
    expect(render('{분류}-{YYYY}-{seq:4}', 'NB', 7)).toBe(`NB-${y}-0007`)
  })

  it('분류가 없으면 GEN 을 쓴다', () => {
    expect(render('{분류}-{seq:3}', null, 1)).toBe('GEN-001')
  })

  it('자리수를 양식에서 읽는다', () => {
    expect(render('{seq:6}', null, 42)).toBe('000042')
  })

  it('모르는 자리가 남으면 거부한다', () => {
    expect(() => render('{분류}-{월}-{seq:4}', 'NB', 1)).toThrow()
  })
})
