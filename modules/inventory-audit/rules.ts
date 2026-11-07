// 실사의 순수 판단. DB 를 모른다.

/**
 * 유예 마감 = 회차 마감 시각 + 1개월(03-flows 9). **달력의 한 달**이다 — 30일로 세면 2월에
 * 마감한 회차와 3월에 마감한 회차의 유예가 달라진다. 말일에 마감하면 다음 달 같은 날이 없을
 * 수 있어 그 달의 말일로 맞춘다(1월 31일 → 2월 28일).
 */
export function graceUntilOf(closedAt: Date): Date {
  const d = new Date(closedAt)
  const day = d.getUTCDate()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() + 1)
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
  d.setUTCDate(Math.min(day, last))
  return d
}
