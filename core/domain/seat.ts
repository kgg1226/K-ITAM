// 좌석 사용률 색 등급. 소프트웨어 현황·상세·플랜 블록이 같은 눈금을 쓴다 —
// 파일마다 복사하면 한 곳만 고쳐져 화면끼리 색이 달라진다.

/**
 * design-system.md 의 다섯 단계.
 * 60% 미만 u0 / 60~79 u1 / 80~94 u2 / 95~100 u3 / 초과 u4.
 *
 * `null` 은 상한이 없는 플랜이라 막대를 그리지 않는다 — 빈 문자열을 돌려준다.
 * `0` 은 상한이 0 이라는 뜻이고 **한 명이라도 있으면 초과**다. 0 을 null 처럼
 * 다루면 초과한 막대가 "여유 있음" 색으로 칠해진다.
 */
export function seatClass(used: number, total: number | null): '' | 'u0' | 'u1' | 'u2' | 'u3' | 'u4' {
  if (total === null) return ''
  if (total === 0) return used > 0 ? 'u4' : 'u0'
  const r = (used / total) * 100
  if (r > 100) return 'u4'
  if (r >= 95) return 'u3'
  if (r >= 80) return 'u2'
  if (r >= 60) return 'u1'
  return 'u0'
}

/** 막대 너비(%). 상한을 넘겨도 칸을 넘지 않는다. */
export function seatWidth(used: number, total: number | null): number {
  if (total === null) return 0
  if (total === 0) return used > 0 ? 100 : 0
  return Math.min(100, (used / total) * 100)
}

/**
 * 좌석 상태(03-decisions ⑩ 용어) — 쓰는 좌석이 보유 좌석보다 많으면 `over`(넘긴 좌석 수와 함께), 그 밖에는 `ok` 다.
 * **쓰는 좌석이 보유와 같은 것은 따로 알리지 않는다** — 예전의 "좌석 한도 도달"(`full`)을 없앴다(03-decisions 13-65, 리뷰 R-48).
 * 상한이 없으면(`null`) 넘칠 수 없다. 상한 0 에 한 명이라도 있으면 초과다(03-flows 10).
 */
export function seatState(used: number, total: number | null): { kind: 'ok' } | { kind: 'over'; over: number } {
  if (total === null) return { kind: 'ok' }
  if (used > total) return { kind: 'over', over: used - total }
  return { kind: 'ok' }
}

/**
 * **할당하면 상한을 넘게 되는가**(03-decisions 13-223, 리뷰 R-123) — 넘는 할당을 막는 판정 하나. 화면(붉은 "{플랜} {사용}/{상한}" 과
 * 할당 단추 끄기)과 할당 service(같은 트랜잭션에서 거절)가 이것 하나를 쓴다.
 * 넘지 않으면 `null`, 넘으면 지금 쓰는 좌석 · 상한 · 할당한 뒤의 좌석 · 넘는 수를 낸다.
 *
 * - 상한이 없으면(`null`) 넘지 않는다. 더할 좌석이 0 이하면(좌석을 쓰지 않는 할당) 막지 않는다 — 이미 넘긴 플랜이어도 더 넘기지 않는다.
 * - 딱 채우는 것(9 / 10 에 한 명)은 넘는 것이 아니다. 이미 넘긴 플랜(11 / 10)에 한 명을 더하면 12 / 10 · 2석 초과다.
 * - 이미 넘긴 플랜에는 상한 아래가 될 때까지 시트를 쓰는 새 할당이 모두 넘는다(03-flows 10 "넘는 할당은 막는다").
 *
 * @param add 이번에 더할 좌석 수 — 좌석을 쓰는(`consumesSeat`) 계정만 센다
 */
export function seatOverAfter(
  used: number, total: number | null, add: number,
): { used: number; total: number; after: number; over: number } | null {
  if (total === null || add <= 0) return null
  const after = used + add
  return after > total ? { used, total, after, over: after - total } : null
}

/** 빈 좌석이 보유의 이 비율 이상이면 "빈 좌석 많음"(03-decisions 13-3) — 백분율 정수로 둔다(소수 비교를 피한다) */
export const IDLE_SEAT_PERCENT = 30

/**
 * 소프트웨어 목록 필터 버튼의 좌석 둘(03-decisions 13-3 · 13-65, 05-questions U12-2 (가)) — **상한 있는 플랜만** 본다.
 * 상한이 없는 플랜(`seatTotal` 이 null)과 좌석 정보가 숨겨진 플랜(`used` · `seatTotal` 이 없음)은 세지 않는다.
 *
 * - `over` — 쓰는 좌석 > 보유 좌석인 플랜이 하나라도(좌석 초과)
 * - `idle` — 빈 좌석이 보유의 30% 이상인 플랜이 하나라도(빈 좌석 많음). 0석 플랜은 비율이 없어 빼고, 초과한 플랜은 빈 좌석이 없다
 */
export function seatFlags(
  plans: readonly { used?: number; seatTotal?: number | null }[],
): { over: boolean; idle: boolean } {
  let over = false
  let idle = false
  for (const p of plans) {
    if (p.used === undefined || p.seatTotal === undefined || p.seatTotal === null) continue
    if (seatState(p.used, p.seatTotal).kind === 'over') over = true
    // 빈 좌석 ÷ 보유 ≥ 30% — 정수로 견준다(29% 는 빠지고 30% 는 든다)
    if (p.seatTotal > 0 && (p.seatTotal - p.used) * 100 >= p.seatTotal * IDLE_SEAT_PERCENT) idle = true
  }
  return { over, idle }
}

/**
 * 소프트웨어 한 줄의 좌석 합(U-12d, 정본 Ex03 "이용자 / 좌석" 칸 · "좌석 사용" 카드) — 플랜이 여럿이어도 한 줄에 숫자 하나 · 막대 하나.
 *
 * - **상한 있는 플랜만 더한다** — `used / total`. 상한 없는 플랜은 채울 상한이 없어 합에 넣지 않는다(screens.md "상한 없는 플랜").
 * - 상한 있는 플랜이 없고 상한 없는 플랜만 있으면 `unlimited` — 화면은 이용자 수(`members`)와 "무제한" 을 적고 막대를 그리지 않는다.
 * - 좌석이 숨김(`used` · `seatTotal` 이 없음)이면 `hidden` — 숫자를 그리지 않는다(정보 공개 범위 `software.seats`).
 * - `free` 는 플랜마다 남은 좌석의 합이다 — 한 플랜의 초과가 다른 플랜의 빈 좌석을 지우지 않는다.
 * - `over` 는 플랜마다 넘긴 좌석의 합이다 — 그래서 `total − used = free − over` 다. 카드에 둘을 함께 적어야
 *   "180석 중 34 사용 · 빈 좌석 147" 처럼 셈이 어긋나 보이지 않는다(리뷰 55).
 */
export type SeatSum =
  | { kind: 'hidden' }
  | { kind: 'none' }
  | { kind: 'unlimited'; members: number }
  | { kind: 'limited'; used: number; total: number; free: number; over: number }

export function seatSum(
  plans: readonly { used?: number; seatTotal?: number | null; members?: number }[],
): SeatSum {
  if (plans.length === 0) return { kind: 'none' }
  if (plans.every((p) => p.used === undefined || p.seatTotal === undefined)) return { kind: 'hidden' }
  let used = 0
  let total = 0
  let free = 0
  let over = 0
  let limited = 0
  let members = 0
  for (const p of plans) {
    if (p.used === undefined || p.seatTotal === undefined) continue
    if (p.seatTotal === null) {
      members += p.members ?? 0
      continue
    }
    limited += 1
    used += p.used
    total += p.seatTotal
    free += Math.max(0, p.seatTotal - p.used)
    over += Math.max(0, p.used - p.seatTotal)
  }
  return limited > 0 ? { kind: 'limited', used, total, free, over } : { kind: 'unlimited', members }
}
