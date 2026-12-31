import { describe, expect, it } from 'vitest'
import { hasBadText, isBadText } from './bad-text'

describe('저장할 수 없는 글자(13-427 · R-384)', () => {
  it('널 문자 · 짝이 없는 서로게이트는 거절', () => {
    expect(isBadText('노트북\u0000')).toBe(true)
    expect(isBadText('a\uD800b')).toBe(true)
    expect(isBadText('a\uDC00')).toBe(true)
  })
  it('보통 글자 · 짝이 맞는 이모지 · 제어 문자 줄 바꿈은 허용', () => {
    expect(isBadText('노트북 1호 😀')).toBe(false)
    expect(isBadText('줄\n바꿈\t탭')).toBe(false)
    expect(isBadText('\\u0000')).toBe(false)
  })
  it('객체 · 배열 · 키까지 본다', () => {
    expect(hasBadText({ name: 'a', extra: { cost: ['x', 'y\u0000'] } })).toBe(true)
    expect(hasBadText({ ['k\u0000']: 1 })).toBe(true)
    expect(hasBadText({ name: '자산', n: 3, ok: true, none: null })).toBe(false)
  })
})
