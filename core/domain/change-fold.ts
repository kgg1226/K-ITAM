// 변경 이력 "자동 수집 접힌 줄"(screens 변경 이력, 03-decisions 13-349 ⑥ · 03-flows 41 · 리뷰 R-293).
// 수행자가 "자동 수집"(source collect)인 할당 · 해제 기록은 한국 날짜 하루에 한 줄로 접는다. 건수는 접은 줄 하나로 센다.
// 내보내기는 접지 않는다 — 이 규칙은 화면 목록과 화면의 건수에만 쓴다.
import { kstDayOf } from './day'

/** 접는 작업 — 업무 도구 자동 반영이 남기는 할당 · 해제(03-flows 41 "반영"), 임직원 자동 반영의 등록(14-3, 13-357 ③) */
export const FOLD_TYPES = ['ACCOUNT_ASSIGN', 'ACCOUNT_RELEASE', 'PERSON_CREATE'] as const

/** 접을 줄이면 그 한국 날짜(yyyy-mm-dd), 아니면 null */
export function collectFoldDay(r: { source: string; type: string; at: Date | string }): string | null {
  if (r.source !== 'collect' || !(FOLD_TYPES as readonly string[]).includes(r.type)) return null
  return kstDayOf(typeof r.at === 'string' ? new Date(r.at) : r.at)
}

export type Folded<T> = { kind: 'row'; row: T } | { kind: 'fold'; day: string; rows: T[]; assigned: number; released: number; joined: number }

/** 시각 순서 그대로 두고, 같은 날의 접을 줄은 그날 처음 나온 자리에 한 줄로 모은다 */
export function foldCollectRows<T extends { source: string; type: string; at: string }>(rows: T[]): Folded<T>[] {
  const out: Folded<T>[] = []
  const byDay = new Map<string, Extract<Folded<T>, { kind: 'fold' }>>()
  for (const r of rows) {
    const day = collectFoldDay(r)
    if (!day) { out.push({ kind: 'row', row: r }); continue }
    let g = byDay.get(day)
    if (!g) {
      g = { kind: 'fold', day, rows: [], assigned: 0, released: 0, joined: 0 }
      byDay.set(day, g)
      out.push(g)
    }
    g.rows.push(r)
    if (r.type === 'ACCOUNT_ASSIGN') g.assigned += 1
    else if (r.type === 'PERSON_CREATE') g.joined += 1
    else g.released += 1
  }
  return out
}
