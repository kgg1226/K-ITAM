// 시험용 CP949 인코더 — `core/domain/csv/cp949.ts` 의 해석을 거꾸로 찾는다(리뷰 R-415). 한국어 Windows 엑셀의 "CSV(쉼표로 분리)" 파일을 흉내 낸다
import { decodeCp949 } from '@/core/domain/csv/cp949'
import { toCsv } from '@/core/domain/csv/write'

let reverse: Map<string, [number, number]> | null = null

/**
 * `lossy` 이면 CP949 에 없는 글자를 `?` 로 대체한다 — 엑셀의 "CSV(쉼표로 분리)" 저장과 같다(flows/integrity 14, 리뷰 R-422).
 * 보조 평면 글자(그림 문자)는 `?` 하나다(Python `cp949` errors=replace 와 같다)
 */
export function encodeCp949(text: string, lossy = false): Uint8Array {
  if (!reverse) {
    reverse = new Map()
    for (let l = 0x81; l <= 0xfe; l++) {
      for (let r = 0x41; r <= 0xfe; r++) {
        const c = decodeCp949(Uint8Array.of(l, r))
        if (c !== null && !reverse.has(c)) reverse.set(c, [l, r])
      }
    }
  }
  const out: number[] = []
  for (const ch of text) {
    const u = ch.codePointAt(0)!
    if (u < 0x80) { out.push(u); continue }
    const b = reverse.get(ch)
    if (!b && lossy) { out.push(0x3f); continue }
    if (!b) throw new Error(`CP949 로 저장할 수 없는 글자: ${ch}`)
    out.push(...b)
  }
  return Uint8Array.from(out)
}

/** 엑셀의 "CSV(쉼표로 분리)" 파일 — CP949, BOM 없음, CRLF */
export function cp949Csv(header: string[], rows: string[][], lossy = false): Uint8Array {
  return encodeCp949(toCsv(header, rows).slice(1), lossy)
}
