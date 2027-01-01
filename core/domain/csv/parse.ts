// CSV 읽기. 순수 함수 — 라이브러리를 쓰지 않는다(core/domain, 절대 규칙 5).
// RFC 4180: 쉼표 구분, 큰따옴표로 감싼 칸 안의 쉼표·줄바꿈·"" 를 받는다. UTF-8 BOM 을 떼고
// CRLF·LF 를 모두 받는다. 빈 줄은 버린다.
// 칸마다 내보내기(write.ts)가 붙인 수식 방지 기호 `'` 를 뗀다(`unguardCell`, 03-flows 14 "내보낸 파일을 다시 가져올 때").
// 열 제목과 값은 `normalizeText` 로 정규화한다(rulebook 03-service "입력 글자의 정규화", 13-436 · 리뷰 R-395).

import { normalizeText } from '../text-normalize'

export class CsvError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CsvError'
  }
}

/**
 * 내보내기가 붙인 수식 방지 기호를 뗀다(03-decisions 13-402 ④ · 리뷰 R-355). 첫 글자가 `'` 이고 둘째 글자가 `write.ts` 가 막는
 * 글자(`=` `+` `-` `@` 탭 · CR)일 때만 — `'abc` 처럼 원래 `'` 로 시작한 값은 그대로다. 원래 값이 `'=` 로 시작한 경우와는 구분하지 않는다.
 */
export function unguardCell(v: string): string {
  return v.length >= 2 && v[0] === "'" && /[=+\-@\t\r]/.test(v[1]!) ? v.slice(1) : v
}

export function parseCsv(text: string): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  let line = 1

  const endCell = () => { row.push(unguardCell(normalizeText(cell))); cell = '' }
  const endRow = () => {
    endCell()
    if (!(row.length === 1 && row[0] === '')) rows.push(row)
    row = []
  }

  for (let i = 0; i < src.length; i++) {
    const c = src[i]!
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++ }
        else quoted = false
      } else {
        if (c === '\n') line++
        cell += c
      }
      continue
    }
    if (c === '"') {
      if (cell !== '') throw new CsvError(`${line}번째 줄: 칸 중간에 따옴표가 있습니다. 칸 전체를 따옴표로 감싸야 합니다.`)
      quoted = true
    } else if (c === ',') endCell()
    else if (c === '\r') { if (src[i + 1] !== '\n') { endRow(); line++ } }
    else if (c === '\n') { endRow(); line++ }
    else cell += c
  }
  if (quoted) throw new CsvError('따옴표가 닫히지 않았습니다.')
  if (cell !== '' || row.length > 0) endRow()
  return rows
}
