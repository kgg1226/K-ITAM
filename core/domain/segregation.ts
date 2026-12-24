// 직무 분리 보완 검토(03-flows 26 "직무 분리 보완 검토 줄", 03-decisions 13-318 · 리뷰 R-270). 순수 함수만 — 외부 라이브러리 없음.
import { countText } from './money-view'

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

/**
 * 완료 창 "보기 →" 가 변경 이력에 거는 작업 조건(13-356 ① · 리뷰 R-270) — 주소 `work=` 에만 있고 화면 필터 칸에는 없다(② 새 필터 칸 없음).
 * 대상 종류 · 기간은 기존 필터 값으로 함께 건다. 자기 요청 처리는 작업 종류가 아니라 "처리한 사람 = 요청한 사람" 인 요청의 기록이다
 */
export const CHANGE_WORKS = {
  LEFT: { types: ['PERSON_LEFT'], entity: 'person' },
  PURGE: { types: ['PERSON_DISPOSE'], entity: 'person' },
  IMPORT_REVERT: { types: ['IMPORT_REVERT'], entity: 'import_batch' },
  SELF_REQUEST: { types: null, entity: null },
} as const satisfies Record<string, { types: readonly string[] | null; entity: string | null }>
export type ChangeWork = keyof typeof CHANGE_WORKS

/** 주소 값 → 아는 작업 조건만(모르는 값 · 여럿은 무시) */
export function changeWorkOf(v: unknown): ChangeWork | null {
  return typeof v === 'string' && Object.hasOwn(CHANGE_WORKS, v) ? (v as ChangeWork) : null
}

/** 결과 문장의 기간(13-356 ③) — 반기와 맞으면 "2026년 하반기", 아니면 날짜 범위. `title` 은 늘 날짜 범위 */
export function rangeWords(from: string | undefined, to: string | undefined): { text: string; title: string } | null {
  if (!from && !to) return null
  const title = `${(from ?? '').replaceAll('-', '/')} ~ ${(to ?? '').replaceAll('-', '/')}`
  const m = from && to && /^(\d{4})-(01-01|07-01)$/.exec(from)
  if (m) {
    const half = `${m[1]}-H${m[2] === '01-01' ? 1 : 2}`
    if (halfDays(half)?.to === to) return { text: halfLabel(half), title }
  }
  return { text: title, title }
}

/** 결과 문장 "퇴사 처리만 · 2026년 하반기 · n건"(13-356 ③) — 작업 이름은 완료 창 표의 줄 이름 */
export function workSentence(name: string, range: { text: string } | null, count: number): string {
  return [`${name}만`, range?.text, `${countText(count)}건`].filter(Boolean).join(' · ')
}
