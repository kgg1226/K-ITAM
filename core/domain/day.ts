// 날짜 한 칸(YYYY-MM-DD)을 다루는 순수 함수. 외부 라이브러리를 쓰지 않는다.
//
// 시각 규정 — docs/design/05-operations.md
//  - 날짜만 쓰는 칸(보증·EOL·보관 기한)은 UTC 자정으로 저장하고 자른 문자열로 읽는다. 왕복이 어긋나지 않는다.
//  - "오늘" 은 한국 시각으로 센다. 자산번호의 연도도 한국 달력 연도다.
//    UTC 로 세면 한국에서 1월 1일 오전 8시에 등록한 자산에 작년 연도가 붙는다.
const KST_OFFSET_MS = 9 * 60 * 60 * 1000

export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * 실제로 있는 날짜인지 본다.
 * `Date.parse` 만으로는 안 된다 — '2026-02-31' 을 3월 3일로 굴려서 통과시킨다.
 */
export function isRealDay(value: string): boolean {
  if (!DAY_RE.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

/** 한국 시각 기준 오늘. 'YYYY-MM-DD' */
export function kstToday(now: Date = new Date()): string {
  return new Date(now.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10)
}

/** 한국 달력 연도. 자산번호의 {YYYY} 가 이 값을 쓴다. */
export function kstYear(now: Date = new Date()): number {
  return Number(kstToday(now).slice(0, 4))
}

/** 저장된 시각(UTC)을 한국 시각 'YYYY-MM-DD HH:mm' 으로. 화면에 그대로 적는다. */
export function kstStamp(at: Date | string): string {
  const d = typeof at === 'string' ? new Date(at) : at
  if (Number.isNaN(d.getTime())) return ''
  return new Date(d.getTime() + KST_OFFSET_MS).toISOString().replace('T', ' ').slice(0, 16)
}

/** 날짜 칸을 화면용 문자열로. 저장이 UTC 자정이므로 그대로 자른다. */
export function dayOf(d: Date | null): string | null {
  return d ? d.toISOString().slice(0, 10) : null
}

/** 화면에서 받은 'YYYY-MM-DD' 를 저장용 Date 로. */
export function dayToDate(day: string): Date {
  return new Date(`${day}T00:00:00Z`)
}

/** 두 날짜 사이의 날수. 뒤가 앞보다 이르면 음수. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}
