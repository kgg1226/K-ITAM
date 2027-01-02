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

/**
 * 주소의 정렬 기준 시각 — 시각 형식(ISO)이 아니거나 미래이면 지금(screens/inventory-audit "자동 확인", 리뷰 R-435). 손으로 고친 주소가
 * 확인한 줄을 앞에 끌어오지 못하게 지금보다 뒤는 받지 않는다
 */
export function auditAtOf(raw: string | undefined, now: Date): Date {
  if (!raw || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(raw)) return now
  const t = Date.parse(raw)
  return Number.isNaN(t) || t > now.getTime() ? now : new Date(t)
}
