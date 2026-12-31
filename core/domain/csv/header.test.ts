import { describe, expect, it } from 'vitest'
import { headerIndex, headerKey } from './header'

describe('CSV 머리글의 비교 값(flows/integrity 14, 리뷰 R-374)', () => {
  it('띄어쓰기 · 탭 · 전각 공백을 모두 지운다', () => {
    expect(headerKey(' 고용 형태 ')).toBe('고용형태')
    expect(headerKey('종료\t예정\u3000일')).toBe('종료예정일')
    expect(headerKey('운영상태')).toBe('운영상태')
  })

  it('열 위치 — 공백만 다르면 같은 열, 없으면 -1', () => {
    const keys = ['이름', '고용 형태', '소속업체'].map(headerKey)
    expect(headerIndex(keys, '고용형태')).toBe(1)
    expect(headerIndex(keys, '소속 업체')).toBe(2)
    expect(headerIndex(keys, '종료예정일')).toBe(-1)
  })
})
