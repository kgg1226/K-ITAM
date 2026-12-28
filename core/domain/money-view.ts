// 금액·환율의 화면 표기 — rulebook/04-ui "숫자". 외부 라이브러리를 쓰지 않는다.
//
// 다섯 화면 파일이 각자 만들었다가 같은 계약 금액이 목록에서는 `1,234.56`,
// 상세에서는 `1,234` 로 나갔다 — 한쪽은 숫자로, 한쪽은 정수부만 잘라 셌다(리뷰 01 R-6 가).
// `core/infra/money.ts` 는 Prisma 를 import 하므로 화면이 부를 자리가 아니다. 순수 함수라
// `day.ts` 의 D-day 표기처럼 여기 둔다.
//
// **금액은 통화 기호를 숫자 앞에 붙인다** — `₩4,812,000` · `$693.00`. 숫자 뒤에 "원" 을 붙이지 않는다.
// 음수는 부호를 기호 앞에 둔다 — `-₩12,000`(2026-11-24, 운영자 — rulebook 04-ui "숫자").

/** 통화 기호(rulebook 04-ui "숫자"). 표에 없는 통화는 ISO 코드를 앞에 띄어 쓴다(`SGD 1,200.00`). */
const SYMBOL: Record<string, string> = { KRW: '₩', USD: '$', EUR: '€', JPY: '¥', GBP: '£', CNY: 'CN¥' }

/** 소수 자리가 없는 통화(ISO 4217 의 보조 단위 0). 원화 · 엔화는 정수로 적는다. */
const NO_MINOR = new Set(['KRW', 'JPY'])

function prefix(currency: string): string {
  return SYMBOL[currency] ?? `${currency} `
}

/** 통화 기호 — 대시보드 외화 문구의 "$1 = ₩1,385" 처럼 단위만 적을 때(03-flows 13 "외화 문구"). 표에 없으면 ISO 코드. */
export function currencySymbol(currency: string): string {
  return SYMBOL[currency] ?? currency
}

/** 부호를 기호 앞에 둔다 — `-₩12,000`. */
function signed(digits: string, sym: string): string {
  return digits.startsWith('-') ? `-${sym}${digits.slice(1)}` : `${sym}${digits}`
}

/**
 * 원화 금액. `amountKrw` 와 그 합계 — 칸이 `Decimal(14,0)` 이라 정수다.
 * `BigInt` 로 세므로 14자리에서도 1원이 어긋나지 않는다. 문자열에 소수가 붙어 오면 정수부만 쓴다.
 */
export function won(v: string | bigint): string {
  const n = typeof v === 'bigint' ? v : BigInt(v.split('.')[0] || '0')
  return signed(n.toLocaleString('ko-KR'), SYMBOL.KRW!)
}

/**
 * 원화 금액을 만 원 단위 소수 첫째 자리로 — 월간 비용 막대 위 합계(03-decisions 13-380 ②, 리뷰 R-312). 칸 하나가 73px 이라 여덟 자리
 * 금액(`₩68,479,815`)이 넘쳤다. 원 ÷ 10,000 을 소수 첫째 자리에서 반올림(5 는 올림)하고, 쉼표는 정수 부분에만 둔다 —
 * `₩6,813.0만` · `₩195.5만` · `₩0.5만`. ₩0 은 `₩0` 그대로. 원 단위 전체 금액은 부르는 쪽이 `won` 으로 title 에 적는다(13-380 ③).
 * `BigInt` 로 세므로 반올림 전 값이 배정밀도를 넘어도 어긋나지 않는다.
 */
export function manWon(v: string | bigint): string {
  const n = typeof v === 'bigint' ? v : BigInt(v.split('.')[0] || '0')
  if (n === 0n) return won(0n)
  const abs = n < 0n ? -n : n
  const tenths = (abs + 500n) / 1000n
  const text = `${(tenths / 10n).toLocaleString('ko-KR')}.${tenths % 10n}만`
  return signed(n < 0n ? `-${text}` : text, SYMBOL.KRW!)
}

/**
 * 자기 통화로 적은 금액 — 계약 금액·외화 결제·플랜 단가. 칸이 `Decimal(14,2)` 다.
 * 정수로 자르면 외화 센트가 사라진다. 14자리는 배정밀도가 정확히 담는다.
 * 외화는 소수 둘째 자리까지 늘 적는다(`$693.00`). 원화 · 엔화는 정수다.
 *
 * 통화가 비어 있으면(플랜 단가는 통화를 비워 둘 수 있다) 기호 없이 숫자만 적는다 — 모르는 통화를 짐작하지 않는다.
 */
export function amount(v: string, currency: string | null): string {
  const n = Number(v)
  if (!currency) return n.toLocaleString('ko-KR', { maximumFractionDigits: 2 })
  const digits = NO_MINOR.has(currency) ? 0 : 2
  const text = n.toLocaleString('ko-KR', { minimumFractionDigits: digits, maximumFractionDigits: digits })
  return signed(text, prefix(currency))
}

/**
 * 환율. 소수 여섯 자리까지 그대로 보여준다. `toLocaleString` 의 기본은 세 자리라
 * `1466.666667` 이 `1,466.667` 로 깎였다 — **보여준 환율로 보여준 금액이 나오지 않는다.**
 * 어느 환율을 썼는지 모르면 금액을 소명할 수 없다(03-flows 13).
 */
export function rate(v: string): string {
  return Number(v).toLocaleString('ko-KR', { maximumFractionDigits: 6 })
}

/** 건수 — 필터 버튼의 숫자처럼 천 단위 쉼표만 붙인다(rulebook 04-ui "숫자"). 숫자 표기는 이 파일에만 둔다. */
export function countText(n: number): string {
  return n.toLocaleString('ko-KR')
}

/**
 * 증감률 — 재무 개요의 전월 대비처럼 소수 첫째 자리 · 천 단위 쉼표, **늘어난 값은 `+` 를 붙인다**(색만으로 가르지 않는다,
 * 리뷰 R-98 · 리뷰 143). `+12,737.7%` · `-0.1%` · `0.0%`. 견줄 수 없는 값(`null`)은 부르는 쪽이 "—" 로 적는다.
 */
export function changeText(p: number): string {
  const text = p.toLocaleString('ko-KR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  return `${p > 0 ? '+' : ''}${text}%`
}
