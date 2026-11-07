import { describe, expect, it } from 'vitest'
import { CsvError, parseCsv } from './parse'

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
