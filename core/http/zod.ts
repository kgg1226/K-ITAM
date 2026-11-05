// 여러 모듈의 api 가 함께 쓰는 입력 조각. 모듈끼리 zod 스키마를 주고받지 않게 여기에 둔다.
import { z } from 'zod'
import { isRealDay } from '@/core/domain/day'

/** 'YYYY-MM-DD'. 양식만 보지 않고 실제로 있는 날짜인지도 본다. */
export const zDay = z.string().refine(isRealDay, '있는 날짜가 아닙니다. YYYY-MM-DD 로 적습니다.')

/** uuid 한 개. 모듈마다 다시 적지 않는다. */
export const zUuid = z.string().uuid()

/** 질의 문자열에서 받은 uuid. 값이 없으면 undefined 로 떨어뜨린다. */
export const zOptionalUuid = zUuid.optional()

/** ISO 4217 세 자리 대문자. DB CHECK 와 같은 규칙이다. */
export const zCurrency = z.string().regex(/^[A-Z]{3}$/, '통화는 USD 처럼 세 자리 대문자로 적습니다.')

/**
 * 금액 문자열. 소수점은 두 자리까지, 정수부는 12자리까지 받는다.
 *
 * 정수부 상한이 없으면 `Decimal(14,2)` 를 넘기는 값이 DB 까지 내려가
 * **400 이 날 자리에서 500 이 나간다.** 자리는 가장 넓은 칸(14,2)에 맞춘다.
 */
export const zMoney = z.string().regex(
  /^\d{1,12}(\.\d{1,2})?$/,
  '금액은 숫자로 적습니다. 소수점은 두 자리까지입니다.',
)

/** 질의 문자열의 참/거짓. `1` 과 `true` 를 모두 받는다. */
export const zFlag = z.enum(['1', 'true']).transform(() => true)
