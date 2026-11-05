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
