// 고시 응답을 읽는 순수 부분. **DB 를 import 하지 않는다** —
// 섞어 두면 파싱 하나를 보려고 DB 를 띄워야 한다.

/** `JPY(100)` → `JPY` 와 100. 엔화는 100 단위로 고시된다. */
export function parseUnit(raw: string): { currency: string; per: number } {
  const m = /^([A-Za-z]{3})\s*(?:\((\d+)\))?/.exec(raw.trim())
  if (!m) return { currency: raw.trim().toUpperCase(), per: 1 }
  const per = Number(m[2] ?? 1)
  return { currency: m[1]!.toUpperCase(), per: per > 0 ? per : 1 }
}

/** `1,466.67` → `1466.67`. 쉼표가 남으면 Decimal 이 거부한다. */
export function parseRate(raw: string): string | null {
  const v = raw.replace(/,/g, '').trim()
  return /^\d+(\.\d+)?$/.test(v) && Number(v) > 0 ? v : null
}

/** 1 성공 / 2 DATA 코드 오류 / 3 인증키 오류 / 4 일일 한도 초과 */
export const RESULT_MESSAGE: Record<number, string> = {
  2: 'DATA 코드가 올바르지 않습니다',
  3: '인증키가 올바르지 않습니다',
  4: '일일 조회 한도를 넘겼습니다',
}
