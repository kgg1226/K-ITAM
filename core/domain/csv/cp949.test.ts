import { describe, expect, it } from 'vitest'
import { decodeCp949 } from './cp949'

// CP949 해석(03-decisions 13-445 · 리뷰 R-415). Python `cp949` 의 두 바이트 코드 17,048개와의 전수 대조는 2027-01-02 `node:26-alpine` 에서
// 실행했다(PR 본문 "검증"). 여기서는 확장 한글의 배치 규칙과 대표 글자를 확인한다.

const code = (hex: string) => Uint8Array.of(parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2), 16))
const ext: number[][] = []
for (let l = 0x81; l <= 0xc6; l++) {
  for (let r = 0x41; r <= 0xfe; r++) {
    const trail = (r >= 0x41 && r <= 0x5a) || (r >= 0x61 && r <= 0x7a) || (r >= 0x81 && r <= (l < 0xa1 ? 0xfe : 0xa0))
    if (trail) ext.push([l, r])
  }
}

describe('decodeCp949', () => {
  it('확장 한글 · €가 있는 파일을 정확히 해석한다', () => {
    // "이름,메모\n박똠방,펲 햏 €\n" 를 Python cp949 로 저장한 바이트
    const bytes = Uint8Array.from([192, 204, 184, 167, 44, 184, 222, 184, 240, 10, 185, 218, 140, 99, 185, 230, 44, 188, 132, 32, 193, 100, 32, 162, 230, 10])
    expect(decodeCp949(bytes)).toBe('이름,메모\n박똠방,펲 햏 €\n')
  })

  it('대표 코드 — Python cp949 와 같다', () => {
    const want: Record<string, string> = { '8c63': '똠', bc84: '펲', c164: '햏', '8141': '갂', c652: '힣', b0a1: '가', a2e6: '€', a2e7: '®' }
    for (const [hex, ch] of Object.entries(want)) expect(decodeCp949(code(hex)), hex).toBe(ch)
  })

  it('확장 한글 8,822자는 모두 다른 글자이고 KS X 1001 의 한글과 겹치지 않으며, 둘을 합치면 현대 한글 11,172자다', () => {
    const extChars = ext.map(([l, r]) => decodeCp949(Uint8Array.of(l!, r!))).filter((c): c is string => c !== null)
    expect(extChars).toHaveLength(8822)
    expect(new Set(extChars).size).toBe(8822)
    const ks: string[] = []
    for (let l = 0xb0; l <= 0xc8; l++) for (let r = 0xa1; r <= 0xfe; r++) ks.push(decodeCp949(Uint8Array.of(l, r))!)
    expect(ks).toHaveLength(2350)
    expect(ks.filter((c) => extChars.includes(c))).toEqual([])
    const all = new Set([...extChars, ...ks])
    expect(all.size).toBe(11172)
    expect([...all].every((c) => c >= '가' && c <= '힣')).toBe(true)
    // 유니코드 순서대로 배치한다
    expect([...extChars].sort()).toEqual(extChars)
  })

  it('확장 영역 밖의 코드(0xC6 0x53 이후)는 정의되지 않았다', () => {
    expect(decodeCp949(code('c653'))).toBeNull()
    expect(decodeCp949(code('c6a0'))).toBeNull()
  })

  it('잘못된 바이트와 끝에 한 바이트만 남은 파일은 거절한다(null)', () => {
    expect(decodeCp949(Uint8Array.of(0x80, 0x41))).toBeNull()
    expect(decodeCp949(Uint8Array.of(0xff, 0xa1))).toBeNull()
    expect(decodeCp949(Uint8Array.of(0x81, 0x5b))).toBeNull()
    expect(decodeCp949(Uint8Array.of(0x41, 0xb0))).toBeNull()
  })

  it('ASCII 는 그대로다', () => {
    expect(decodeCp949(new TextEncoder().encode('a,b\r\n'))).toBe('a,b\r\n')
  })
})
