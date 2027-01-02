import { describe, expect, it } from 'vitest'
import { SEARCH_MAX, normalizeSearch } from './search'

describe('전체 검색어 다듬기 (step-U U-10)', () => {
  it('앞뒤 공백을 무시하고 공백을 하나로 — · 는 변환하지 않는다(13-441 · 리뷰 R-403)', () => {
    expect(normalizeSearch('  NB-2026  ')).toBe('NB-2026')
    expect(normalizeSearch('노트북·개발')).toBe('노트북·개발')
    expect(normalizeSearch('대기실 · 안내판')).toBe('대기실 · 안내판')
    expect(normalizeSearch('대기실  ·  안내판')).toBe('대기실 · 안내판')
    expect(normalizeSearch('노바북   프로')).toBe('노바북 프로')
  })

  it('두 글자부터 — 한 글자 · 빈 값 · · 만 있는 값은 찾지 않는다', () => {
    expect(normalizeSearch('7')).toBeNull()
    expect(normalizeSearch(' 7 ')).toBeNull()
    expect(normalizeSearch('')).toBeNull()
    expect(normalizeSearch(null)).toBeNull()
    expect(normalizeSearch('·')).toBeNull()
    expect(normalizeSearch('12')).toBe('12')
  })

  it('길이 상한을 넘는 부분은 버린다', () => {
    expect(normalizeSearch('가'.repeat(80))).toHaveLength(SEARCH_MAX)
  })
})
