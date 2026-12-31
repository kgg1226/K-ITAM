import { describe, expect, it } from 'vitest'
import { CsvError, parseCsv, unguardCell } from './parse'

describe('CSV 읽기 — RFC 4180', () => {
  it('머리글과 행', () => {
    expect(parseCsv('자산번호,이름\nNB-1,노트북\n')).toEqual([['자산번호', '이름'], ['NB-1', '노트북']])
  })

  it('UTF-8 BOM 을 뗀다 — 엑셀이 붙인다', () => {
    expect(parseCsv('﻿자산번호\nNB-1')[0]).toEqual(['자산번호'])
  })

  it('CRLF 와 LF 를 모두 받고 빈 줄은 버린다', () => {
    expect(parseCsv('a,b\r\n1,2\r\n\r\n3,4')).toEqual([['a', 'b'], ['1', '2'], ['3', '4']])
  })

  it('따옴표 안의 쉼표·줄바꿈·겹따옴표', () => {
    expect(parseCsv('a,b\n"서울, 본사","둘째 줄\n이어짐"\n"그는 ""좋다"" 했다",x')).toEqual([
      ['a', 'b'], ['서울, 본사', '둘째 줄\n이어짐'], ['그는 "좋다" 했다', 'x'],
    ])
  })

  it('빈 칸을 지키다', () => {
    expect(parseCsv('a,b,c\n1,,3\n,,')).toEqual([['a', 'b', 'c'], ['1', '', '3'], ['', '', '']])
  })

  it('닫히지 않은 따옴표와 칸 중간의 따옴표는 오류다 — 조용히 줄을 합치지 않는다', () => {
    expect(() => parseCsv('a\n"열림')).toThrow(CsvError)
    expect(() => parseCsv('a\nab"c')).toThrow(/2번째 줄/)
  })
})

describe('수식 방지 기호 떼기 — 03-decisions 13-402 ④ · 리뷰 R-355', () => {
  it("'= · '- · '+ · '@ · 탭 · CR 은 떼고, 그 밖의 ' 는 둔다", () => {
    expect(unguardCell("'=SUM(A1)")).toBe('=SUM(A1)')
    expect(unguardCell("'-20 예시 모델")).toBe('-20 예시 모델')
    expect(unguardCell("'+82")).toBe('+82')
    expect(unguardCell("'@user")).toBe('@user')
    expect(unguardCell("'\tx")).toBe('\tx')
    expect(unguardCell("'abc")).toBe("'abc")
    expect(unguardCell("'")).toBe("'")
    expect(unguardCell('-3')).toBe('-3')
  })
  it('읽기의 모든 칸에 적용한다 — 따옴표로 감싼 칸도', () => {
    expect(parseCsv('"이름","모델"\r\n"\'=위험","\'-20 예시"\r\n')).toEqual([['이름', '모델'], ['=위험', '-20 예시']])
  })
})
