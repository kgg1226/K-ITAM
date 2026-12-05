// 금액 칸의 틀림 문구 — 무엇이 틀렸는지 가른다(03-decisions 13-176 ④, rulebook 03-service, 리뷰 R-90 마). 순수 함수만.
//
// 예전에는 음수 · 13자리 · 글자 모두 "금액은 숫자로 적으십시오. 소수점은 두 자리까지입니다." 하나였다 — -5 를 친 사람에게
// "숫자로" 라고 말했다(QA 순회 2026-12-04 둘째 #11). 받는 값은 그대로다: 0 이상, 정수부 12자리(가장 넓은 칸 `Decimal(14,2)`)까지,
// 소수 둘째 자리까지. api 의 `zMoney`(core/http/zod)가 이 함수 하나를 쓰고, 까닭에 맞는 문장(core/locales `common.money*`)을
// 고른다 — core/domain 은 core/locales 를 읽지 못한다(절대 규칙 5 · tests/arch/layer).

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
