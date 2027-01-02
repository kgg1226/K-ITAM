import { describe, expect, it } from 'vitest'
import { CSV_UNREADABLE, decodeCsv, decodeCsvBytes } from './decode'
import { CsvError } from './parse'

// CSV 파일의 해석 — UTF-8(BOM 있음 · 없음) · CP949 · 손상된 파일(03-decisions 13-445 · 리뷰 R-415)

const utf8 = (s: string) => new TextEncoder().encode(s)
const withBom = (b: Uint8Array) => Uint8Array.from([0xef, 0xbb, 0xbf, ...b])
/** "이름,이메일\n이서윤,seoyun.lee@example.com\n" 을 CP949 로 저장한 바이트(한국어 Windows 엑셀의 "CSV(쉼표로 분리)") */
const CP949 = Uint8Array.from([192, 204, 184, 167, 44, 192, 204, 184, 222, 192, 207, 10, 192, 204, 188, 173, 192, 177, 44,
  ...utf8('seoyun.lee@example.com\n')])
const TEXT = '이름,이메일\n이서윤,seoyun.lee@example.com\n'

const unreadable = (b: Uint8Array) => {
  try {
    decodeCsv(b)
  } catch (e) {
    return e instanceof CsvError && e.message === CSV_UNREADABLE
  }
  return false
}

describe('decodeCsv', () => {
  it('UTF-8 — BOM 이 없어도 있어도 같은 글이다(BOM 은 제거)', () => {
    expect(decodeCsvBytes(utf8(TEXT))).toEqual({ text: TEXT, encoding: 'utf-8' })
    expect(decodeCsvBytes(withBom(utf8(TEXT)))).toEqual({ text: TEXT, encoding: 'utf-8' })
  })

  it('CP949 — UTF-8 로 해석하지 못하고 BOM 이 없으면 CP949 로 해석한다', () => {
    expect(decodeCsvBytes(CP949)).toEqual({ text: TEXT, encoding: 'cp949' })
  })

  it('손상된 파일 — 두 형식 모두 해석하지 못하면 거절한다', () => {
    expect(unreadable(Uint8Array.from([0xff, 0xfe, 0x41, 0xff]))).toBe(true)
    expect(unreadable(Uint8Array.from([...utf8('이름,'), 0xc0]))).toBe(true)
  })

  it('BOM 이 있는 손상된 파일은 CP949 로 다시 해석하지 않는다', () => {
    // BOM 뒤의 바이트는 CP949 로는 해석된다 — BOM 이 있으면 UTF-8 파일이므로 거절해야 한다
    expect(unreadable(withBom(CP949))).toBe(true)
  })

  it('CP949 확장 한글(Node 의 euc-kr 해석기가 해석하지 못하는 글자)도 해석한다', () => {
    // "이서윤,똠" — "똠"(0x8C 0x63) 은 euc-kr 해석기로는 C1 제어 문자 U+008C 와 "c" 가 된다
    expect(decodeCsv(Uint8Array.from([...CP949.slice(12, 19), 0x8c, 0x63, 0x0a]))).toBe('이서윤,똠\n')
    // 끝에 한 바이트만 남은 파일
    expect(unreadable(Uint8Array.from([...CP949.slice(0, 12), 0xc0]))).toBe(true)
  })
})
