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
 * 좌석 상태(03-decisions ⑩ 용어) — 쓰는 좌석이 보유 좌석보다 많으면 `over`(넘긴 좌석 수와 함께), 같으면 `full`.
 * 상한이 없거나(`null`) 아무도 쓰지 않는 상한 0 은 `ok` 다 — 0석에 0명은 "한도 도달" 로 부를 일이 아니다.
 */
export function seatState(used: number, total: number | null): { kind: 'ok' } | { kind: 'full' } | { kind: 'over'; over: number } {
  if (total === null) return { kind: 'ok' }
  if (used > total) return { kind: 'over', over: used - total }
  if (used === total && total > 0) return { kind: 'full' }
  return { kind: 'ok' }
}
