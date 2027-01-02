// 스프레드시트의 수식 오류 값 판정(docs/flows/integrity.md 14 "수식 오류 값", 03-decisions 13-455 · 리뷰 R-423).
// 순수 함수 — 라이브러리를 쓰지 않는다(절대 규칙 5). 다섯 종류의 가져오기(자산 · 임직원 · 교육 이수 · 구매 정보 · 원격 접속 기록)가 이 파일 하나를 사용한다.
//
// 찾기 함수(VLOOKUP)로 만든 대장은 일치하는 행이 없으면 `#N/A` 를 표시하고, CSV 로 저장하면 그 글자가 그대로 남는다. 값으로 저장하면
// 기존 자산의 이름이 `#N/A` 로 변경되므로, 값 **전체**가 오류 값이면 그 행을 오류로 판정한다. `#3 회의실 모니터` · `C#` 처럼 일부만 비슷한 값은 아니다.

/** 오류 값의 꼴 — `#N/A` · `#DIV/0!` 와, `#` 뒤에 영문 대문자(밑줄 포함)와 `!` 또는 `?` 가 있는 값(`#REF!` · `#NAME?` · `#SPILL!` 등) */
const SHEET_ERROR = /^#(?:N\/A|DIV\/0!|[A-Z_]+[!?])$/

/** 값 전체가 스프레드시트의 수식 오류 값인가(앞뒤 공백은 제외하고 본다) */
export function isSheetError(value: string): boolean {
  return SHEET_ERROR.test(value.trim())
}

/** 오류 문구 — "열 이름: 이유(받은 값: …)." 형식(13-171 ④). 앞의 열 이름은 부르는 쪽의 열 이름이다 */
export const sheetErrorText = (column: string, got: string) =>
  `${column}: 수식 오류 값입니다(받은 값: ${got.trim()}). 엑셀 원본에서 수식을 확인하십시오.`

/**
 * 한 행에서 가져오는 열의 수식 오류 문구 — `at` 은 열 이름 → 열 위치. 오류 값이 있는 열마다 한 줄, 파일의 왼쪽부터.
 * 같은 칸의 다른 오류보다 먼저 판정하므로, 부르는 쪽은 이 결과가 있으면 그 행의 나머지 판정을 하지 않는다
 */
export function sheetErrorsOf(cells: readonly string[], at: Readonly<Record<string, number | undefined>>): string[] {
  return Object.entries(at)
    .filter((e): e is [string, number] => e[1] !== undefined)
    .sort((a, b) => a[1] - b[1])
    .flatMap(([column, i]) => {
      const v = cells[i] ?? ''
      return isSheetError(v) ? [sheetErrorText(column, v)] : []
    })
}
