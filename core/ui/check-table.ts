// 정기 점검 완료 창의 읽기 전용 표 · 줄 끝 링크(screens "정기 점검", 03-flows 26, 리뷰 R-318 · R-319).
// 어느 화면 · 어떤 필터인지, 표의 줄 · 열 · 주황 기준은 업무 정의(`core/domain/check-defs.ts`)가 정하고, 여기는 주소와 칸으로 옮긴다.
import { checkDefOf, tableCell, tableColumns, type CheckLink, type TableCellValue, type TableRow } from '@/core/domain/check-defs'
import { CHANGE_ENUM_WORDS } from '@/core/domain/change-words'
import type { CheckTask } from '@/core/domain/periodic-check'
import { halfDays } from '@/core/domain/segregation'
import { common } from '@/core/locales/ko'
import type { AutoCell } from '@/core/ui/check-dialog'
import { type AssetListQuery, accountListHref, assetListHref, contractListHref, locationsHref, peopleHref, softwareListHref } from '@/core/ui/links'

/** 완료 창 자동 표(`CheckRecord` 의 `autoTable`) */
export type AutoTable = { caption: string; head: string[]; rows: { cells: AutoCell[] }[]; more?: string }

/** 정의의 링크 하나의 주소 — 종류(`kind`)가 있으면 그 종류만(작업 기록은 그 분기, 조치 필요는 그 반기) */
export function linkHref(locale: string, link: CheckLink, period: string): string {
  if ('path' in link) return `/${locale}${link.path}`
  if ('to' in link) return link.to === 'locations' ? locationsHref(locale) : link.to === 'siteWork' ? siteWorkHref(locale, period, link.kind) : violationHref(locale, link.kind, period)
  switch (link.list) {
    case 'assets': return assetListHref(locale, link.q as AssetListQuery)
    case 'accounts': return accountListHref(locale, link.q as Parameters<typeof accountListHref>[1])
    case 'people': return peopleHref(locale, link.q as Parameters<typeof peopleHref>[1])
    case 'software': return softwareListHref(locale, link.q as Parameters<typeof softwareListHref>[1])
    case 'contracts': return contractListHref(locale, link.q as Parameters<typeof contractListHref>[1])
  }
}

/** 변경 이력 "작업 기록" — 그 분기, 작업 종류를 주면 그 종류만(03-flows 45 "변경 이력") */
export function siteWorkHref(locale: string, period: string, kind?: string): string {
  // 기간은 작업일로 거른다(`quarter`) — 기록한 시각(시작일 · 종료일 칸)이 아니라 분기 검토가 센 것과 같은 기준
  const q = new URLSearchParams({ entity: 'site_work', quarter: period })
  if (kind) q.set('siteKind', kind)
  return `/${locale}/settings/changes?${q.toString()}`
}

/** 조치 필요 탭 — 종류를 주면 그 종류만(03-flows 46 "탭") */
/** 조치 필요 탭 주소(13-360 ④) — 종류별 "보기 →" 는 종류 + 그 반기의 탐지일 범위를 주소 조건으로 건다 */
export function violationHref(locale: string, kind?: string, period?: string): string {
  const half = kind && period ? halfDays(period) : null
  return `/${locale}/violations${kind ? `?kind=${kind}${half ? `&from=${half.from}&to=${half.to}` : ''}` : ''}`
}

/** 표 글 묶음의 열쇠(`rows.NONE`) 또는 상태값 표기 하나 */
function wordOf(words: Record<string, unknown>, label: TableRow['label']): string {
  if (typeof label !== 'string') return CHANGE_ENUM_WORDS[label.enum]![label.key]!
  let x: unknown = words
  for (const k of label.split('.')) x = (x as Record<string, unknown>)[k]
  return x as string
}

/**
 * 완료 창 읽기 전용 표(03-flows 26 업무별 줄, 리뷰 R-319) — 정해진 줄 × 숫자 열은 업무 정의의 `table` 하나로 그린다.
 * 숫자는 고정폭, 주황 · 숫자 링크(새 창)는 1 이상일 때만, 줄 끝 목록 칸은 "보기 →"(새 창), 합계 줄의 목록 칸은 비운다
 */
export function checkTable(task: CheckTask, counts: unknown, locale: string, period: string): AutoTable | undefined {
  const table = checkDefOf(task).table
  if (!table || !counts) return undefined
  const w = common.checks[table.words] as unknown as Record<string, unknown>
  const cols = tableColumns(table, counts)
  const num = (c: TableCellValue): AutoCell => c === null
    ? { parts: [{ text: '—' }] }
    : { parts: [{ text: String(c.n), ...(c.warn ? { warn: true } : {}), ...(c.link ? { href: linkHref(locale, c.link, period), newTab: true } : {}) }], mono: true }
  return {
    caption: w.caption as string,
    head: [wordOf(w, table.head[0]!), ...cols.map((i) => wordOf(w, table.head[i + 1]!)), ...(table.list ? [w.list as string] : [])],
    rows: table.rows.map((row) => ({ cells: [
      { parts: [{ text: wordOf(w, row.label) }] },
      ...cols.map((i) => num(tableCell(row.cells[i] ?? null, counts))),
      ...(table.list ? [row.link ? { parts: [{ text: w.view as string, href: linkHref(locale, row.link, period), newTab: true }] } : { parts: [{ text: '' }] }] : []),
    ] })),
  }
}
