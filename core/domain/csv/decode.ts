// CSV 파일의 바이트를 글자로 해석한다(03-flows 14 "가져오는 칸", 03-decisions 13-445 · 리뷰 R-415). 순수 함수 — 라이브러리를 쓰지 않는다(절대 규칙 5).
// 다섯 종류의 가져오기(자산 · 임직원 · 교육 이수 · 구매 정보 · 원격 접속 기록)가 이 함수 하나를 사용한다 — 다른 파일의 `new TextDecoder` 는
// 구조 테스트(tests/arch/csv-decode.test.ts)가 거부한다.
//
// UTF-8(BOM 허용)로 해석하고, 실패하면 **BOM 이 없을 때만** CP949 로 해석한다. CP949 는 한국어 Windows 의 엑셀이 "CSV(쉼표로 분리)" 로 저장하는
// 형식이다. UTF-8 BOM 이 있는데 UTF-8 로 해석하지 못하는 파일은 손상된 파일이므로 CP949 로 다시 해석하지 않는다(다른 글자로 잘못 해석될 수 있다).
//
// CP949 는 `cp949.ts` 가 해석한다 — Node 의 `euc-kr` 해석기(ICU)는 CP949 확장 한글 8,822자를 해석하지 못한다.

import { decodeCp949 } from './cp949'
import { CsvError } from './parse'

/** 두 형식으로 모두 해석하지 못할 때의 문구(docs/screens/integrity.md "제외되는 열의 안내") */
export const CSV_UNREADABLE = 'CSV 파일을 읽을 수 없습니다. 엑셀에서 CSV 형식으로 다시 저장하십시오.'

export type CsvEncoding = 'utf-8' | 'cp949'

const hasUtf8Bom = (b: Uint8Array) => b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf

/** 바이트 → 글자와 해석한 형식. 해석하지 못하면 `CsvError(CSV_UNREADABLE)` */
export function decodeCsvBytes(bytes: Uint8Array): { text: string; encoding: CsvEncoding } {
  try {
    // BOM 은 TextDecoder 가 제거한다(ignoreBOM 기본값 false)
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'utf-8' }
  } catch {
    if (hasUtf8Bom(bytes)) throw new CsvError(CSV_UNREADABLE)
  }
  const text = decodeCp949(bytes)
  if (text === null) throw new CsvError(CSV_UNREADABLE)
  return { text, encoding: 'cp949' }
}

/** 바이트 → 글자. 해석하지 못하면 `CsvError(CSV_UNREADABLE)` */
export function decodeCsv(bytes: Uint8Array): string {
  return decodeCsvBytes(bytes).text
}
