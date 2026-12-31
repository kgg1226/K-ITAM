import { describe, expect, it } from 'vitest'
import { csvCell, toCsv } from './write'
import { parseCsv } from './parse'

describe('CSV 쓰기 — rulebook 03-service "파일로 내보내는 CSV"', () => {
  it('엑셀이 수식으로 읽는 칸 앞에는 작은따옴표를 붙인다', () => {
    for (const s of ['=1+1', '+1', '-1', '@SUM(A1)', '\t=1', '\r=1', '=HYPERLINK("http://x","y")']) {
      expect(csvCell(s).startsWith(`"'`), s).toBe(true)
    }
  })

  it('보통 글자는 그대로 감싼다 — 가운데의 = 나 - 는 건드리지 않는다', () => {
    expect(csvCell('노트북 A-1')).toBe('"노트북 A-1"')
    expect(csvCell('a=b')).toBe('"a=b"')
  })

  it('숫자는 숫자로 둔다 — 음수 금액이 글자가 되지 않는다', () => {
    expect(csvCell(-1200)).toBe('-1200')
    expect(csvCell(0)).toBe('0')
    expect(csvCell(Number.NaN)).toBe('')
  })

  it('빈 값은 빈 칸', () => {
    expect(csvCell(null)).toBe('')
    expect(csvCell(undefined)).toBe('')
  })

  it('쉼표·줄바꿈·따옴표가 든 칸도 읽기로 되돌리면 같다', () => {
    const text = toCsv(['이름', '메모'], [['쉼표, 있음', '줄\n바꿈 "따옴표"'], ['=위험', -3]])
    expect(text.startsWith('﻿')).toBe(true)
    expect(text.endsWith('\r\n')).toBe(true)
    expect(text).toContain(`"'=위험"`)
    // 읽기는 내보내기가 붙인 수식 방지 `'` 를 뗀다 — 같은 값으로 돌아온다(03-decisions 13-402 ④ · 리뷰 R-355)
    expect(parseCsv(text)).toEqual([['이름', '메모'], ['쉼표, 있음', '줄\n바꿈 "따옴표"'], ['=위험', '-3']])
  })
})
