// CP949(확장 완성형, windows-949) 해석. 순수 함수 — 라이브러리 · 대조표를 쓰지 않는다(절대 규칙 5, 03-decisions 13-445 · 리뷰 R-415).
//
// Node 의 `TextDecoder('euc-kr')` 는 ICU 해석기라 KS X 1001 영역(두 바이트 모두 0xA1~0xFE)만 해석한다. WHATWG 표준과 달리 CP949 확장 영역의
// 한글 8,822자와 € · ® 는 해석하지 못한다 — 2027-01-02 `node:26-alpine`(26.15.1)에서 6,473자는 오류, 2,349자는 오류 없이 C1 제어 문자와
// 다른 글자로 해석되었다. 그래서 KS X 1001 영역은 그 해석기로 표를 만들고, 확장 영역은 코드 순서로 계산한다.
//
// 확장 한글은 현대 한글 11,172자(U+AC00~U+D7A3)에서 KS X 1001 의 2,350자를 제외한 나머지를 유니코드 순서대로 다음 코드에 배치한 것이다.
//   첫 바이트 0x81~0xA0: 둘째 바이트 0x41~0x5A · 0x61~0x7A · 0x81~0xFE
//   첫 바이트 0xA1~0xC6: 둘째 바이트 0x41~0x5A · 0x61~0x7A · 0x81~0xA0 (0xC6 은 0x52 까지 — 8,822자에서 끝난다)
// Python `cp949` 의 두 바이트 코드 17,048개와 대조하는 시험은 `cp949.test.ts`.

/** 두 바이트 코드 → UTF-16 코드. 0 은 정의되지 않은 코드 */
let table: Uint16Array | null = null

const isTrail = (r: number, lead: number) =>
  (r >= 0x41 && r <= 0x5a) || (r >= 0x61 && r <= 0x7a) || (r >= 0x81 && r <= (lead < 0xa1 ? 0xfe : 0xa0))

function cp949Table(): Uint16Array {
  if (table) return table
  const t = new Uint16Array(0x10000)
  const ks = new TextDecoder('euc-kr', { fatal: true })
  const inKs = new Uint8Array(0x10000)
  for (let l = 0xa1; l <= 0xfe; l++) {
    for (let r = 0xa1; r <= 0xfe; r++) {
      let c: string
      try {
        c = ks.decode(Uint8Array.of(l, r))
      } catch {
        continue // 정의되지 않은 코드
      }
      const u = c.charCodeAt(0)
      // 사용자 정의 영역(U+E000~U+F8FF)은 CP949 에서 정의되지 않은 코드다
      if (c.length !== 1 || (u >= 0xe000 && u <= 0xf8ff)) continue
      t[(l << 8) | r] = u
      if (u >= 0xac00 && u <= 0xd7a3) inKs[u] = 1
    }
  }
  // KS X 1001:1998 에 더해진 두 글자 — ICU 해석기는 오류를 낸다
  t[0xa2e6] = 0x20ac // €
  t[0xa2e7] = 0x00ae // ®
  let u = 0xac00
  for (let l = 0x81; l <= 0xc6 && u <= 0xd7a3; l++) {
    for (let r = 0x41; r <= 0xfe && u <= 0xd7a3; r++) {
      if (!isTrail(r, l)) continue
      while (u <= 0xd7a3 && inKs[u]) u++
      if (u > 0xd7a3) break
      t[(l << 8) | r] = u++
    }
  }
  table = t
  return t
}

/** CP949 바이트 → 글자. 정의되지 않은 코드나 끝에 한 바이트만 남은 코드가 있으면 null */
export function decodeCp949(bytes: Uint8Array): string | null {
  const t = cp949Table()
  const out = new Uint16Array(bytes.length)
  let n = 0
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]!
    if (b < 0x80) {
      out[n++] = b
      continue
    }
    if (i + 1 >= bytes.length) return null
    const c = t[(b << 8) | bytes[++i]!]!
    if (c === 0) return null
    out[n++] = c
  }
  return new TextDecoder('utf-16le').decode(out.subarray(0, n))
}

let known: Set<number> | null = null
/** CP949 로 저장할 수 있는 글자인가 */
export function inCp949(ch: string): boolean {
  if (ch.length !== 1) return false
  const u = ch.charCodeAt(0)
  if (u < 0x80) return true
  known ??= new Set(cp949Table())
  return known.has(u)
}
