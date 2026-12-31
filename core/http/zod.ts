// 여러 모듈의 api 가 함께 쓰는 입력 조각. 모듈끼리 zod 스키마를 주고받지 않게 여기에 둔다.
import { z } from 'zod'
import { isRealDay } from '@/core/domain/day'
import { moneyProblem, type MoneyProblem } from '@/core/domain/money-input'
import { PRICE_CURRENCIES, isPriceCurrency } from '@/core/domain/price-currency'
import { common } from '@/core/locales/ko'

/** 'YYYY-MM-DD'. 양식만 보지 않고 실제로 있는 날짜인지도 본다. */
export const zDay = z.string().refine(isRealDay, '있는 날짜가 아닙니다. YYYY-MM-DD 로 입력하십시오.')

/** uuid 한 개. 모듈마다 다시 적지 않는다. */
export const zUuid = z.string().uuid()

/** 질의 문자열에서 받은 uuid. 값이 없으면 undefined 로 떨어뜨린다. */
export const zOptionalUuid = zUuid.optional()

/** ISO 4217 세 자리 대문자. DB CHECK 와 같은 규칙이다. */
export const zCurrency = z.string().regex(/^[A-Z]{3}$/, '통화는 USD 처럼 세 자리 대문자로 입력하십시오.')

/**
 * 단가 칸(플랜 · 소프트웨어 단가)의 통화 — KRW 와 고시를 받아오는 통화만(03-decisions 13-176 ③, 리뷰 R-90 라).
 * 환율을 직접 적을 칸이 없어, 고시가 없는 통화는 "환율 없음" 으로 비용에서 빠진다. 계약 · 결제는 `zCurrency` 그대로다.
 */
export const zPriceCurrency = z.string().refine(isPriceCurrency, common.priceCurrencyOnly(PRICE_CURRENCIES))

/** 금액이 틀린 까닭마다 한 문장 — 까닭을 더하면 여기서 타입이 문장을 요구한다 */
const MONEY_TEXT: Record<MoneyProblem, string> = {
  notNumber: common.moneyNotNumber,
  negative: common.moneyNegative,
  tooBig: common.moneyTooBig,
  fraction: common.moneyFraction,
}

/**
 * 금액 문자열. 0 이상, 소수점은 두 자리까지, 정수부는 12자리까지 받는다. 틀리면 무엇이 틀렸는지 가른 문장
 * (`moneyProblem`, 03-decisions 13-176 ④ · 리뷰 R-90 마).
 *
 * 정수부 상한이 없으면 `Decimal(14,2)` 를 넘기는 값이 DB 까지 내려가
 * **400 이 날 자리에서 500 이 나간다.** 자리는 가장 넓은 칸(14,2)에 맞춘다.
 */
export const zMoney = z.string().superRefine((value, c) => {
  const problem = moneyProblem(value)
  if (problem) c.addIssue({ code: 'custom', message: MONEY_TEXT[problem] })
})

/** 질의 문자열의 참/거짓. `1` 과 `true` 를 모두 받는다. */
/**
 * 환율. 칸이 `Decimal(14,6)` 이므로 정수부 8자리·소수 6자리까지다.
 * `zMoney` 는 소수 2자리까지만 받아 고시 환율(1466.666667)을 거부했다 — 4-C 리뷰 높음 4.
 */
export const zFxRate = z
  .string()
  .regex(/^\d{1,8}(\.\d{1,6})?$/, '환율은 소수점 여섯 자리까지 입력하십시오.')

/** 원화 금액. 원에는 소수점이 없다. 환불은 앞에 - 를 붙인다. */
export const zWon = z
  .string()
  .regex(/^-?\d{1,12}$/, '원화 금액은 정수로 입력하십시오. 환불은 앞에 - 를 붙이십시오.')

export const zFlag = z.enum(['1', 'true']).transform(() => true)
