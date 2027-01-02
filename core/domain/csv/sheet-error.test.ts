// 스프레드시트의 수식 오류 값(flows/integrity 14 "수식 오류 값", 03-decisions 13-455 · 리뷰 R-423)
import { describe, expect, it } from 'vitest'
import { isSheetError, sheetErrorText, sheetErrorsOf } from './sheet-error'

describe('수식 오류 값(리뷰 R-423)', () => {
  it('값 전체가 오류 값이면 참', () => {
    for (const v of ['#N/A', '#REF!', '#NAME?', '#DIV/0!', '#VALUE!', '#NUM!', '#NULL!', '#SPILL!', '#CALC!', '#ERROR!', ' #N/A ']) expect(isSheetError(v)).toBe(true)
  })
  it('일부만 비슷한 값은 아니다', () => {
    for (const v of ['#3 회의실 모니터', '#1', 'C#', '#A', '#NOTE', 'N/A', '#N/A 예비', '#n/a', '#REF', 'REF!', '']) expect(isSheetError(v)).toBe(false)
  })
  it('문구와 행의 판정 — 가져오는 열만, 파일의 왼쪽부터', () => {
    expect(sheetErrorText('이름', '#N/A')).toBe('이름: 수식 오류 값입니다(받은 값: #N/A). 엑셀 원본에서 수식을 확인하십시오.')
    const cells = ['#REF!', 'dohyun@example.com', '#N/A', '#VALUE!']
    // 3번째 열(#VALUE!)은 가져오지 않는 열이라 판정하지 않는다
    expect(sheetErrorsOf(cells, { 이메일: 1, 직책: 2, 이름: 0 })).toEqual([sheetErrorText('이름', '#REF!'), sheetErrorText('직책', '#N/A')])
    expect(sheetErrorsOf(cells, { 이메일: 1, 선택: undefined })).toEqual([])
  })
})
