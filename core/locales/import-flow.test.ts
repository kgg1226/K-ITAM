// 모르는 열의 한 줄(screens/integrity "제외되는 열의 안내", 03-decisions 13-455 · 리뷰 R-415 · R-423)
import { describe, expect, it } from 'vitest'
import { importFlowText } from './ko'

describe('모르는 열의 한 줄(리뷰 R-423)', () => {
  it('이름이 없는 열은 엑셀의 열 문자로, 이어진 열은 한 괄호로 묶고 이름이 있는 열과 파일의 왼쪽부터', () => {
    expect(importFlowText.unknown(['시리얼번호', '구매처명'])).toBe('모르는 열 2개 · 시리얼번호 · 구매처명 — 가져오지 않습니다.')
    expect(importFlowText.unknown([{ letter: 'F' }])).toBe('모르는 열 1개 · F열(이름 없음) — 가져오지 않습니다.')
    expect(importFlowText.unknown(['비고', { letter: 'F' }, { letter: 'G' }])).toBe('모르는 열 3개 · 비고 · F열 · G열(이름 없음) — 가져오지 않습니다.')
    expect(importFlowText.unknown([{ letter: 'C' }, '비고', { letter: 'E' }])).toBe('모르는 열 3개 · C열(이름 없음) · 비고 · E열(이름 없음) — 가져오지 않습니다.')
  })
  it('셋을 넘으면 "외 n개" — 잘린 곳에서도 괄호를 닫는다', () => {
    expect(importFlowText.unknown(['a', 'b', { letter: 'F' }, { letter: 'G' }])).toBe('모르는 열 4개 · a · b · F열(이름 없음) 외 1개 — 가져오지 않습니다.')
  })
})
