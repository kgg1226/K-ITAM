// CSV 쓰기. 순수 함수 — 라이브러리를 쓰지 않는다(core/domain, 절대 규칙 5).
// **CSV 를 만드는 곳은 여기 하나다**(rulebook 03-service "파일로 내보내는 CSV").
// tests/arch/csv.test.ts 가 다른 파일이 직접 만드는 것을 막는다.

/** 칸에 넣을 수 있는 값. 날짜·불리언은 부르는 쪽이 글자로 바꿔 넘긴다 — 표기가 화면마다 다르다. */
export type CsvCell = string | number | null | undefined

/**
 * 엑셀이 수식으로 읽는 첫 글자. 자산 이름에 `=HYPERLINK(...)` 를 적어 두면 증적을 연 사람의
 * 엑셀에서 실행된다(CSV 수식 주입). 탭·CR 도 엑셀이 앞 공백을 걷어낸 뒤 수식으로 읽는 길이다.
 */
const FORMULA_START = /^[=+\-@\t\r]/

/** 칸 하나. 문자열은 따옴표로 감싸고, 수식으로 읽힐 문자열 앞에는 `'` 를 붙인다. */
export function csvCell(v: CsvCell): string {
  if (v === null || v === undefined) return ''
  // 숫자는 숫자로 둔다 — 음수 금액에 ' 가 붙으면 엑셀이 글자로 읽는다
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : ''
  const s = FORMULA_START.test(v) ? `'${v}` : v
  return `"${s.replace(/"/g, '""')}"`
}

/** 머리글과 행으로 파일 하나. UTF-8 BOM(엑셀이 한글을 읽도록)과 CRLF. */
export function toCsv(header: string[], rows: CsvCell[][]): string {
  const lines = [header, ...rows].map((r) => r.map(csvCell).join(','))
  return '﻿' + lines.join('\r\n') + '\r\n'
}
