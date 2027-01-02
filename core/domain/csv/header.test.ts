import { describe, expect, it } from 'vitest'
import { columnLetter, headerIndex, headerKey, unknownColumns } from './header'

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

describe('unknownColumns(리뷰 R-415)', () => {
  it('읽은 위치 · 빈 칸 · 확인용 열을 빼고 이름 그대로', () => {
    expect(unknownColumns(['자산번호', ' 시리얼번호 ', '', '이 름', '구매처명'], [0], ['이름'])).toEqual(['시리얼번호', '구매처명'])
  })
})

// 이름이 없는 열(flows/integrity 14 "열 이름이 비어 있는 열은 제외한다", 03-decisions 13-455 · 리뷰 R-423)
describe('이름이 없는 열(리뷰 R-423)', () => {
  it('엑셀의 열 문자 — 27번째 열은 AA', () => {
    expect(columnLetter(0)).toBe('A')
    expect(columnLetter(5)).toBe('F')
    expect(columnLetter(25)).toBe('Z')
    expect(columnLetter(26)).toBe('AA')
    expect(columnLetter(27)).toBe('AB')
    expect(columnLetter(701)).toBe('ZZ')
    expect(columnLetter(702)).toBe('AAA')
  })
  it('이름이 없는 열은 값이 있을 때만 열 문자로 — 0 · 1 · 3개', () => {
    const head = ['자산번호', '이름']
    expect(unknownColumns(head, [0, 1], [], [['A-1', '노트북']])).toEqual([])
    expect(unknownColumns([...head, '', ''], [0, 1], [], [['A-1', '노트북', '', ''], ['A-2', '모니터']])).toEqual([])
    expect(unknownColumns([...head, ''], [0, 1], [], [['A-1', '노트북', '메모']])).toEqual([{ letter: 'C' }])
    expect(unknownColumns([...head, '', '비고', '', ''], [0, 1], [], [['A-1', '노트북', 'x', '', 'y', ''], ['A-2', '', '', '', '', ' z ']]))
      .toEqual([{ letter: 'C' }, '비고', { letter: 'E' }, { letter: 'F' }])
  })
  it('27번째 열에 값이 있으면 AA', () => {
    const head = ['자산번호', ...Array<string>(26).fill('')]
    const row = ['A-1', ...Array<string>(25).fill(''), '값']
    expect(unknownColumns(head, [0], [], [row])).toEqual([{ letter: 'AA' }])
  })
})
