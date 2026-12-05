// 단가 칸이 받는 통화(03-decisions 13-176 ③, 리뷰 R-90 라). 순수 값만.
//
// 플랜 · 소프트웨어 단가에는 환율을 직접 적을 칸이 없다 — 비용은 고시 환율로만 원화가 된다. 그래서 고시를 받아오는 통화가
// 아니면 "환율 없음" 으로 비용에서 빠졌다("ABC" 를 받았다, QA 순회 2026-12-04 둘째 #10). 계약 · 결제는 환율을 직접 적을 수
// 있어 지금처럼 세 자리 대문자를 받는다(`zCurrency`). 이미 저장된 다른 통화는 바꾸지 않는다.

/** 고시를 받아오는 통화 — `core/app/fx` 가 이 목록만 저장한다. 바꾸면 단가 칸이 받는 통화도 함께 바뀐다 */
export const FX_CURRENCIES = ['USD', 'JPY', 'EUR', 'CNH', 'GBP'] as const

/** 단가 칸이 받는 통화 — 원화와 고시를 받아오는 통화. 고르기 칸의 차례도 이것이다 */
export const PRICE_CURRENCIES = ['KRW', ...FX_CURRENCIES] as const

export type PriceCurrency = (typeof PRICE_CURRENCIES)[number]

export function isPriceCurrency(code: string): code is PriceCurrency {
  return (PRICE_CURRENCIES as readonly string[]).includes(code)
}
