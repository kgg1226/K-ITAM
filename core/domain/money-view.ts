// 금액·환율의 화면 표기 — rulebook/04-ui "숫자". 외부 라이브러리를 쓰지 않는다.
//
// 다섯 화면 파일이 각자 만들었다가 같은 계약 금액이 목록에서는 `1,234.56`,
// 상세에서는 `1,234` 로 나갔다 — 한쪽은 숫자로, 한쪽은 정수부만 잘라 셌다(리뷰 01 R-6 가).
// `core/infra/money.ts` 는 Prisma 를 import 하므로 화면이 부를 자리가 아니다. 순수 함수라
// `day.ts` 의 D-day 표기처럼 여기 둔다.

/**
 * 원화 금액. `amountKrw` 와 그 합계 — 칸이 `Decimal(14,0)` 이라 정수다.
 * `BigInt` 로 세므로 14자리에서도 1원이 어긋나지 않는다. 문자열에 소수가 붙어 오면 정수부만 쓴다.
 */
export function won(v: string | bigint): string {
  const n = typeof v === 'bigint' ? v : BigInt(v.split('.')[0] || '0')
  return n.toLocaleString('ko-KR')
}

/**
 * 자기 통화로 적은 금액 — 계약 금액·외화 결제·플랜 단가. 칸이 `Decimal(14,2)` 다.
 * 정수로 자르면 외화 센트가 사라진다. 14자리는 배정밀도가 정확히 담는다.
 */
export function amount(v: string): string {
  return Number(v).toLocaleString('ko-KR', { maximumFractionDigits: 2 })
}

/**
 * 환율. 소수 여섯 자리까지 그대로 보여준다. `toLocaleString` 의 기본은 세 자리라
 * `1466.666667` 이 `1,466.667` 로 깎였다 — **보여준 환율로 보여준 금액이 나오지 않는다.**
 * 어느 환율을 썼는지 모르면 금액을 소명할 수 없다(03-flows 13).
 */
export function rate(v: string): string {
  return Number(v).toLocaleString('ko-KR', { maximumFractionDigits: 6 })
}
