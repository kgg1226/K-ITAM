// CSV 읽기. 순수 함수 — 라이브러리를 쓰지 않는다(core/domain, 절대 규칙 5).
// RFC 4180: 쉼표 구분, 큰따옴표로 감싼 칸 안의 쉼표·줄바꿈·"" 를 받는다. UTF-8 BOM 을 떼고
// CRLF·LF 를 모두 받는다. 빈 줄은 버린다.

export class CsvError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CsvError'
  }
}

export function parseCsv(text: string): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  let line = 1

  const endCell = () => { row.push(cell); cell = '' }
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
