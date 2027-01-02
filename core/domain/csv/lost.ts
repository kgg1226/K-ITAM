// CP949 파일에서 저장되지 않은 글자의 판정(docs/flows/integrity.md 14 "내보낸 파일을 다시 가져올 때" · 14-1, 03-decisions 13-454 · 리뷰 R-422).
// 순수 함수 — 라이브러리를 쓰지 않는다(절대 규칙 5). 자산 가져오기(integrity)와 임직원 가져오기(directory)가 이 파일 하나를 사용한다.
//
// 엑셀의 "CSV(쉼표로 분리)" 는 CP949 에 없는 글자(`é` `–` `‑` `国` 그림 문자 등)를 `?` 나 비슷한 글자로 대체해 저장하므로 파일에서 원래 글자를
// 복원할 수 없다. 그래서 기존 값에서 **CP949 에 없는 글자의 위치만 다르면** 기존 값을 유지하고, 그 밖에 `?` 가 있는 값은 오류로 알린다.
// 이 판정은 CP949 로 해석한 파일(`decodeCsvBytes` 의 encoding 'cp949')에만 적용한다 — UTF-8 파일의 `?` 는 그대로 저장한다.

import { inCp949 } from './cp949'
import type { CsvEncoding } from './decode'

/** 문구(flows/integrity 14 표) — 앞의 열 이름은 부르는 쪽의 열 이름이다 */
export const lostText = {
  kept: (column: string) => `${column}: 파일에 저장되지 않은 글자가 있어 기존 값을 유지합니다.`,
  error: (column: string, got: string) =>
    `${column}: ?로 저장된 글자가 있습니다(받은 값: ${got}). 엑셀 원본을 "CSV UTF-8(쉼표로 분리)" 형식으로 저장하십시오.`,
}

/**
 * 기존 값에서 CP949 에 없는 글자의 위치만 다른가. CP949 에 없는 글자 하나는 받은 값의 아무 글자 하나에 대응한다 — 보조 평면 글자(그림 문자)는
 * UTF-16 두 단위라 엑셀이 `?` 둘로 저장할 수 있어 한 글자 또는 두 글자에 대응한다. 대체된 글자의 종류(`?` · `e`)는 지정하지 않는다
 * (survey/csv-roundtrip-survey 7절 — 실제 엑셀의 글자별 결과는 확인하지 못함).
 * 정규식을 만들지 않고 위치 집합으로 비교한다 — 그림 문자가 이어진 값에서 되추적이 길어지지 않게
 */
export function onlyLostDiffers(existing: string | null | undefined, got: string): boolean {
  if (!existing || existing === got) return false
  const want = [...existing] // 코드 포인트 단위
  const have = got // UTF-16 단위로 센다 — 받은 `?` 둘이 한 글자에 대응할 수 있다
  let at = new Set<number>([0])
  let lost = false
  for (const ch of want) {
    const next = new Set<number>()
    if (inCp949(ch)) {
      for (const i of at) if (have.startsWith(ch, i)) next.add(i + ch.length)
    } else {
      lost = true
      for (const i of at) {
        // 받은 값의 한 글자(코드 포인트) — 보조 평면 글자를 그대로 둔 경우도 포함
        const cp = have.codePointAt(i)
        if (cp === undefined) continue
        next.add(i + (cp > 0xffff ? 2 : 1))
        if (ch.length === 2 && i + 2 <= have.length) next.add(i + 2)
      }
    }
    if (next.size === 0) return false
    at = next
  }
  return lost && at.has(have.length)
}

/**
 * 한 칸의 판정. `keep` 은 기존 값을 유지(변경으로 집계하지 않음), `error` 는 `?` 로 저장된 글자가 있어 오류, null 은 판정 대상 아님.
 * 기존 값에 이미 있는 `?` 는 변경이 아니다. 기존 값이 없는 칸(신규 행)의 `?` 는 오류다
 */
export function judgeLost(encoding: CsvEncoding, existing: string | null | undefined, got: string): 'keep' | 'error' | null {
  if (encoding !== 'cp949' || !got) return null
  if (onlyLostDiffers(existing, got)) return 'keep'
  if (got.includes('?') && got !== existing) return 'error'
  return null
}
