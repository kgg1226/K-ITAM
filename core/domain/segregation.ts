// 직무 분리 보완 검토(03-flows 26 "직무 분리 보완 검토 줄", 03-decisions 13-318 · 리뷰 R-270). 순수 함수만 — 외부 라이브러리 없음.

/** 표의 줄 순서(디자인 합의 segregation-survey 6절) — 폐기 · 권한 변경 · 퇴사 처리 · 파기 · 가져오기 취소 · 자기 요청 처리 */
export const SEG_KINDS = ['DISPOSE', 'PERMISSION', 'LEFT', 'PURGE', 'IMPORT_REVERT', 'SELF_REQUEST'] as const
export type SegKind = (typeof SEG_KINDS)[number]

/** 남기는 건수(02-data-model `periodic_check.counts`) — 처리자(`user.id`, 없으면 null)마다의 줄은 1건 이상만 */
export type SegregationCounts = {
  superadmins: number
  kinds: Record<SegKind, number>
  byActor: { kind: SegKind; actor: string | null; count: number }[]
}

/** 종류 · 처리자마다 하나씩 받은 기록을 센다 — `byActor` 는 표 줄 순서 · 처리자 id 순 */
export function tallySegregation(superadmins: number, hits: readonly { kind: SegKind; actor: string | null }[]): SegregationCounts {
  const kinds = Object.fromEntries(SEG_KINDS.map((k) => [k, 0])) as Record<SegKind, number>
  const by = new Map<string, { kind: SegKind; actor: string | null; count: number }>()
  for (const h of hits) {
    kinds[h.kind] += 1
    const key = `${h.kind}|${h.actor ?? ''}`
    const cur = by.get(key)
    if (cur) cur.count += 1
    else by.set(key, { kind: h.kind, actor: h.actor, count: 1 })
  }
  const order = (k: SegKind) => SEG_KINDS.indexOf(k)
  const byActor = [...by.values()].sort((a, b) => order(a.kind) - order(b.kind) || (a.actor ?? '').localeCompare(b.actor ?? ''))
  return { superadmins, kinds, byActor }
}

/** 값 줄의 기간 — "2026년 상반기" · "2026년 하반기"(기준 그림 segregation-1222). `YYYY-Hn` 이 아니면 그대로 */
export function halfLabel(period: string): string {
  const m = /^(\d{4})-H([12])$/.exec(period)
  return m ? `${m[1]}년 ${m[2] === '1' ? '상반기' : '하반기'}` : period
}

/** 반기의 첫날 · 마지막 날(한국 날짜) — 건수를 세는 범위 */
export function halfDays(period: string): { from: string; to: string } | null {
  const m = /^(\d{4})-H([12])$/.exec(period)
  if (!m) return null
  return m[2] === '1' ? { from: `${m[1]}-01-01`, to: `${m[1]}-06-30` } : { from: `${m[1]}-07-01`, to: `${m[1]}-12-31` }
}

/**
 * 검토자 미리 선택(13-318 ③) — 최고 관리자가 둘 이상이면 기록하는 본인이 아닌 최고 관리자 가운데 선택할 수 있는 첫 사람.
 * 한 명이면 비운다(사람이 고른다)
 */
export function defaultReviewer(superadminPersons: readonly (string | null)[], me: string | null, choosable: ReadonlySet<string>): string | null {
  if (superadminPersons.length < 2) return null
  return superadminPersons.find((p): p is string => p !== null && p !== me && choosable.has(p)) ?? null
}
