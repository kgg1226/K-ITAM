// 금액 칸의 틀림 문구 — 무엇이 틀렸는지 가른다(03-decisions 13-176 ④, rulebook 03-service, 리뷰 R-90 마). 순수 함수만.
//
// 예전에는 음수 · 13자리 · 글자 모두 "금액은 숫자로 적으십시오. 소수점은 두 자리까지입니다." 하나였다 — -5 를 친 사람에게
// "숫자로" 라고 말했다(QA 순회 2026-12-04 둘째 #11). 받는 값은 그대로다: 0 이상, 정수부 12자리(가장 넓은 칸 `Decimal(14,2)`)까지,
// 소수 둘째 자리까지. api 의 `zMoney`(core/http/zod)가 이 함수 하나를 쓰고, 까닭에 맞는 문장(core/locales `common.money*`)을
// 고른다 — core/domain 은 core/locales 를 읽지 못한다(절대 규칙 5 · tests/arch/layer).
//
// 입력한 글자의 해석(`readMoneyInput` · `readSeatInput`)도 이 파일 하나다 — rulebook/03-service "숫자 입력의 해석"(13-440 · 리뷰 R-401).
// 화면에 표시된 형식(`₩1,200,000` · `$1,234.56` · `1,466.666667`)을 붙여 넣어도 같은 값으로 저장한다. 해석할 수 없는 입력은
// **변환하지 않고 그대로 돌려준다** — 부르는 쪽이 그대로 전송하고 api 의 검사(`zMoney` · `zWon` · `zFxRate`)가 기존 문구로 거절한다.
// 글자를 임의로 삭제하면 입력한 값과 다른 숫자가 오류 없이 저장된다(구매가 `1,200,000.00` → ₩120,000,000 이 그랬다).

import { currencySymbol } from './money-view'

/** 정수부 자리 상한 — 넘기면 `Decimal(14,2)` 를 넘어 DB 에서 500 이 난다 */
export const MONEY_INT_DIGITS = 12
/** 소수 자리 상한 — 보조 단위(센트 등) */
export const MONEY_FRAC_DIGITS = 2

/** 금액 글이 틀린 까닭 — 숫자 꼴이 아님 · 음수 · 정수부가 김 · 소수가 김 */
export type MoneyProblem = 'notNumber' | 'negative' | 'tooBig' | 'fraction'

/**
 * 금액 글이 틀렸으면 까닭, 맞으면 `null`. 보는 차례 — 숫자 꼴이 아님 → 음수 → 정수부가 김 → 소수가 김.
 *
 * @example moneyProblem('-5') // 'negative'
 * @example moneyProblem('1234567890123') // 'tooBig'
 * @example moneyProblem('1.005') // 'fraction'
 * @example moneyProblem('1,000') // 'notNumber'
 */
export function moneyProblem(text: string): MoneyProblem | null {
  const m = /^(-)?(\d+)(?:\.(\d+))?$/.exec(text)
  if (!m) return 'notNumber'
  if (m[1]) return 'negative'
  if (m[2]!.length > MONEY_INT_DIGITS) return 'tooBig'
  if (m[3] !== undefined && m[3].length > MONEY_FRAC_DIGITS) return 'fraction'
  return null
}

// ── 입력한 글자의 해석(13-440 · 리뷰 R-401) ──────────────

export type MoneyInputOptions = {
  /** 그 칸에서 선택한 통화. 기호(`currencySymbol`)와 ISO 코드를 제외한다. 원화는 숫자 뒤의 "원" 도 제외한다. 비우면 기호를 받지 않는다 */
  currency?: string | null
  /** 원 단위 칸과 시트 수 — `.00` 만 제외하고, 0이 아닌 소수는 해석하지 않는다 */
  whole?: boolean
}

/** 세 자리마다 쉼표가 있거나 쉼표가 없는 정수부, 그 뒤 소수부 */
const NUMBER = /^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?$/

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 앞에 붙는 통화 표시(기호 · 코드)와 뒤에 붙는 통화 표시(코드 · 원화의 "원") */
function marks(currency: string | null | undefined): { before: RegExp | null; after: RegExp | null } {
  if (!currency) return { before: null, after: null }
  const code = escapeRe(currency)
  const sym = escapeRe(currencySymbol(currency))
  const before = new RegExp(`^(?:${sym === code ? code : `${sym}|${code}`})\\s*`, 'i')
  const after = new RegExp(`\\s*(?:${code}${currency === 'KRW' ? '|원' : ''})$`, 'i')
  return { before, after }
}

/**
 * 입력한 글자를 api 가 받는 숫자 글자로 해석한다. 해석할 수 없으면 앞뒤 공백만 제외한 입력 그대로다.
 * 빈 칸은 `''`.
 *
 * - 앞뒤 공백, 세 자리마다 있는 쉼표를 제외한다.
 * - 선택한 통화의 기호 또는 코드, 원화의 "원" 을 제외한다. 부호는 기호 앞(`-₩12,000`)이나 뒤(`₩-12,000`)에 둘 수 있다.
 * - `whole` 칸은 `.00` 을 제외하고, 0이 아닌 소수는 반올림하지 않는다(해석하지 않음).
 * - 다른 통화의 기호, 세 자리가 아닌 쉼표(`12,00`), 그 밖의 글자는 해석하지 않는다.
 */
export function readMoneyInput(raw: string, o: MoneyInputOptions = {}): string {
  const text = raw.trim()
  if (text === '') return ''
  let t = text
  let negative = false
  if (t.startsWith('-')) { negative = true; t = t.slice(1).trimStart() }
  const { before, after } = marks(o.currency)
  if (before && before.test(t)) {
    t = t.replace(before, '')
    if (!negative && t.startsWith('-')) { negative = true; t = t.slice(1).trimStart() }
  }
  if (after && after.test(t)) t = t.replace(after, '')
  const m = NUMBER.exec(t)
  if (!m) return text
  const int = m[1]!.replaceAll(',', '')
  const frac = m[2]
  let out = int
  if (frac !== undefined) {
    if (o.whole) {
      if (!/^0+$/.test(frac)) return text
    } else {
      out = `${int}.${frac}`
    }
  }
  return negative ? `-${out}` : out
}

/**
 * 시트 수 칸 — 비우면 `null`(상한 없음), 0 이상 정수로 해석되면 숫자, 해석할 수 없으면 **입력한 글자 그대로**(api 가 거절한다).
 * `Number('abc')` 는 `NaN` 이고 JSON 으로 `null` 이 되어 "상한 없음" 으로 저장됐다 — 그렇게 바꾸지 않는다.
 */
export function readSeatInput(raw: string): number | string | null {
  const v = readMoneyInput(raw, { whole: true })
  if (v === '') return null
  return /^\d+$/.test(v) && Number.isSafeInteger(Number(v)) ? Number(v) : v
}
