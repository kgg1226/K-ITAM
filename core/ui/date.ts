import { isRealDay, kstStamp } from '@/core/domain/day'

/**
 * **화면 날짜 표기 하나**(03-decisions 9-5, design-system "날짜") — 모든 화면이 이 함수로 날짜를 적는다(step-U U-12a 완료 조건 3-1).
 *
 * | 받는 값 | 화면 |
 * |---|---|
 * | `2026-11-25` (날짜 칸) | `2026/11/25` |
 * | `2026-11` (달) | `2026/11` |
 * | `2026-11-25 14:01` (`kstStamp` 가 만든 한국 시각) | `2026/11/25 14:01` |
 * | `2026-11-25T05:01:00.000Z` (저장 시각, UTC) | 한국 시각으로 — `2026/11/25 14:01`, `{ time: false }` 면 `2026/11/25` |
 *
 * DB · API · CSV 의 값은 ISO 그대로다 — 이 함수는 화면에 그릴 때만 부른다. 비었으면 `—`.
 * 읽을 수 없는 글자는 그대로 돌려준다(값을 지우거나 지어내지 않는다).
 */
export function showDate(v: string | null | undefined, opts: { time?: boolean; empty?: string } = {}): string {
  if (v === null || v === undefined || v === '') return opts.empty ?? '—'
  let s = v
  // 저장 시각(UTC 순간)은 한국 시각으로 바꾼 뒤 적는다 — UTC 날짜를 그대로 자르면 09시 전이 전날이 된다
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) {
    const k = kstStamp(s)
    if (!k) return v
    s = opts.time === false ? k.slice(0, 10) : k
  } else if (opts.time === false) {
    s = s.slice(0, 10)
  }
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?( \d{2}:\d{2})?$/.exec(s)
  if (!m) return v
  return `${m[1]}/${m[2]}${m[3] ? `/${m[3]}` : ''}${m[4] ?? ''}`
}

/**
 * **글 속의 날짜**를 화면 꼴로 — 서버가 저장해 둔 문구(비용 행 메모 `중도 해지 (2026-12-03)` 같은 것)에 든 ISO 날짜만
 * `showDate` 로 바꾸고 나머지 글자는 그대로 둔다(2026-12-04, 03-decisions 13-174 ④, design-system "날짜" v3.1 · v3.2).
 * 저장값은 ISO 그대로다 — 이 함수도 화면에 그릴 때만 부른다. 시각이 붙은 값(`T…`)이나 더 긴 숫자의 일부는 건드리지 않는다.
 */
export function showDatesIn(text: string): string {
  return text.replace(/(?<![\d-])\d{4}-\d{2}-\d{2}(?![\d-]|T\d)/g, (d) => showDate(d))
}

/**
 * 날짜 입력 칸의 글자를 ISO 로 — `2026/11/25` · `2026-11-25` · `2026.11.25` · `20261125` 를 받는다. 달 칸(`month`)은 `2026/11` 꼴.
 * 비었으면 `''`, 읽을 수 없거나 없는 날(2월 30일)이면 `null`.
 */
export function parseDateInput(text: string, opts: { month?: boolean } = {}): string | null {
  const t = text.trim()
  if (t === '') return ''
  if (opts.month) {
    const m = /^(\d{4})[/.-]?(\d{1,2})$/.exec(t)
    if (!m) return null
    const mm = Number(m[2])
    return mm >= 1 && mm <= 12 ? `${m[1]}-${String(mm).padStart(2, '0')}` : null
  }
  const m = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/.exec(t) ?? /^(\d{4})(\d{2})(\d{2})$/.exec(t)
  if (!m) return null
  const iso = `${m[1]}-${String(Number(m[2])).padStart(2, '0')}-${String(Number(m[3])).padStart(2, '0')}`
  return isRealDay(iso) ? iso : null
}
