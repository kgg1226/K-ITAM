// 리뷰 R-319 — 정의 표(`CHECK_DEFS[task].table`) 하나로 그린 완료 창 표가 변경 전 화면 함수 다섯의 결과와 같은지 확인한다.
// 아래 `old_*` 는 변경 전 `app/[locale]/settings/checks/page.tsx` 의 함수를 그대로 옮긴 것이다(이름 앞에 old_ 만 붙임).
import { describe, expect, it } from 'vitest'
import { CHANGE_ENUM_WORDS } from '@/core/domain/change-words'
import type { CheckCounts } from '@/core/domain/check-defs'
import { halfDays } from '@/core/domain/segregation'
import { common } from '@/core/locales/ko'
import { SHARED_HOLDER, assetListHref, contractListHref } from '@/core/ui/links'
import { checkTable } from './check-table'

const t = common.checks
type PeriodicCheckRowDto = {
  period: string
  vendorTable: CheckCounts['VENDOR_SECURITY_REVIEW'] | null
  siteWorkTable: CheckCounts['SITE_WORK_REVIEW'] | null
  violationTable: CheckCounts['VIOLATION_REVIEW'] | null
  wirelessTable: CheckCounts['WIRELESS_REVIEW'] | null
  workplaceTable: CheckCounts['WORKPLACE_REVIEW'] | null
}

function old_vendorTable(r: PeriodicCheckRowDto, locale: string) {
  const c = r.vendorTable
  if (!c) return undefined
  const w = t.vendorTable
  const lines: [string, number, boolean][] = [
    ['INCLUDED', c.included, false], ['GENERAL', c.general, false], ['NOT_NEEDED', c.notNeeded, false],
    ['NONE', c.none, true], ['UNRECORDED', c.unrecorded, true],
  ]
  return {
    caption: w.caption,
    head: [w.result, w.count, w.list],
    rows: [
      ...lines.map(([k, n, warnable]) => ({ cells: [
        { parts: [{ text: w.rows[k]! }] },
        { parts: [{ text: String(n), warn: warnable && n > 0 }], mono: true },
        { parts: [{ text: w.view, href: contractListHref(locale, { security: k }), newTab: true }] },
      ] })),
      { cells: [{ parts: [{ text: w.total }] }, { parts: [{ text: String(c.contracts) }], mono: true }, { parts: [{ text: '' }] }] },
    ],
  }
}

function old_siteWorkHref(locale: string, period: string, kind?: string): string {
  // 기간은 작업일로 거른다(`quarter`) — 기록한 시각(시작일 · 종료일 칸)이 아니라 분기 검토가 센 것과 같은 기준
  const q = new URLSearchParams({ entity: 'site_work', quarter: period })
  if (kind) q.set('siteKind', kind)
  return `/${locale}/settings/changes?${q.toString()}`
}

function old_siteWorkTable(r: PeriodicCheckRowDto, locale: string) {
  const c = r.siteWorkTable
  if (!c) return undefined
  const w = t.siteWorkTable
  return {
    caption: w.caption,
    head: [w.kind, w.count, w.vendor, w.list],
    rows: [
      ...SITE_WORK_KIND_ORDER.map((k) => ({ cells: [
        { parts: [{ text: CHANGE_ENUM_WORDS.SiteWorkKind![k]! }] },
        { parts: [{ text: String(c.byKind[k].count) }], mono: true },
        { parts: [{ text: String(c.byKind[k].vendor) }], mono: true },
        { parts: [{ text: w.view, href: old_siteWorkHref(locale, r.period, k), newTab: true }] },
      ] })),
      { cells: [
        { parts: [{ text: w.total }] }, { parts: [{ text: String(c.works) }], mono: true },
        { parts: [{ text: String(c.vendor) }], mono: true }, { parts: [{ text: '' }] },
      ] },
    ],
  }
}

const SITE_WORK_KIND_ORDER = ['INSPECT', 'PART', 'CONFIG', 'INSTALL', 'OTHER'] as const

function old_violationHref(locale: string, kind?: string, period?: string): string {
  const half = kind && period ? halfDays(period) : null
  return `/${locale}/violations${kind ? `?kind=${kind}${half ? `&from=${half.from}&to=${half.to}` : ''}` : ''}`
}

const VIOLATION_KIND_ORDER = ['ENDPOINT', 'CARRY_OVERDUE', 'LOAN_OVERDUE', 'PLEDGE_TRAINING'] as const

function old_violationTable(r: PeriodicCheckRowDto, locale: string) {
  const c = r.violationTable
  if (!c) return undefined
  const w = t.violationTable
  const num = (n: number, warn = false) => ({ parts: [{ text: String(n), ...(warn && n > 0 ? { warn: true } : {}) }], mono: true })
  const sum = (f: (x: { detected: number; acted: number }) => number) => Object.values(c.violations).reduce((s, x) => s + f(x), 0)
  return {
    caption: w.caption,
    head: [w.kind, w.detected, w.acted, w.open, w.list],
    rows: [
      ...VIOLATION_KIND_ORDER.map((k) => {
        const x = c.violations[k]
        return { cells: [
          { parts: [{ text: w.kinds[k]! }] }, num(x.detected), num(x.acted), num(x.detected - x.acted, true),
          { parts: [{ text: w.view, href: old_violationHref(locale, k, r.period), newTab: true }] },
        ] }
      }),
      { cells: [
        { parts: [{ text: w.total }] }, num(sum((x) => x.detected)), num(sum((x) => x.acted)), num(sum((x) => x.detected - x.acted), true), { parts: [{ text: '' }] },
      ] },
    ],
  }
}

function old_wirelessTable(r: PeriodicCheckRowDto, locale: string) {
  const c = r.wirelessTable
  if (!c) return undefined
  const w = t.wirelessTable
  const weakHref = assetListHref(locale, { mark: 'weak' })
  const row = (name: string, aps: number, weak: number) => ({ cells: [
    { parts: [{ text: name }] },
    { parts: [{ text: String(aps) }], mono: true },
    { parts: [{ text: String(weak), ...(weak > 0 ? { warn: true, href: weakHref, newTab: true } : {}) }], mono: true },
  ] })
  return {
    caption: w.caption,
    head: [w.kind, w.aps, w.weak],
    rows: [row(w.work, c.workAps, c.workWeak), row(w.guest, c.guestAps, c.guestWeak), row(w.total, c.aps, c.weak)],
  }
}

function old_workplaceTable(r: PeriodicCheckRowDto, locale: string) {
  const c = r.workplaceTable
  if (!c) return undefined
  const w = t.workplaceTable
  const secured = c.uncollected !== null && c.noncompliant !== null
  const failHref = assetListHref(locale, { holderId: SHARED_HOLDER, security: 'fail' })
  const num = (n: number) => ({ parts: [{ text: String(n) }], mono: true })
  const dash = { parts: [{ text: '—' }] }
  const sec = (uncollected: number, noncompliant: number) => [
    { parts: [{ text: String(uncollected), ...(uncollected > 0 ? { warn: true } : {}) }], mono: true },
    { parts: [{ text: String(noncompliant), ...(noncompliant > 0 ? { warn: true, href: failHref, newTab: true } : {}) }], mono: true },
  ]
  const row = (name: string, n: number, pcRow: boolean) => ({ cells: [
    { parts: [{ text: name }] }, num(n),
    ...(secured ? (pcRow ? sec(c.uncollected!, c.noncompliant!) : [dash, dash]) : []),
  ] })
  return {
    caption: w.caption,
    head: [w.kind, w.count, ...(secured ? [w.uncollected, w.noncompliant] : [])],
    rows: [row(w.pc, c.pcs, true), row(w.printer, c.printers, false), row(w.other, c.others, false), row(w.total, c.devices, true)],
  }
}

/** 변경 전 함수는 주황이 아닐 때 `warn: false` 를 싣기도 하고 빼기도 한다 — 그리는 결과가 같으므로 false 는 뺀 뒤 비교한다 */
function plain<T>(x: T): T {
  return JSON.parse(JSON.stringify(x, (k, v) => (k === 'warn' && v === false ? undefined : v)))
}

const row = (o: Partial<PeriodicCheckRowDto>): PeriodicCheckRowDto => ({
  period: '2026-Q4', vendorTable: null, siteWorkTable: null, violationTable: null, wirelessTable: null, workplaceTable: null, ...o,
})
const HALF = '2026-H2'

const vendors: CheckCounts['VENDOR_SECURITY_REVIEW'][] = [
  { contracts: 0, onetime: 0, included: 0, general: 0, notNeeded: 0, none: 0, unrecorded: 0, stale: 0 },
  { contracts: 12, onetime: 3, included: 5, general: 2, notNeeded: 1, none: 3, unrecorded: 1, stale: 2 },
  { contracts: 4, onetime: 0, included: 4, general: 0, notNeeded: 0, none: 0, unrecorded: 0, stale: 0 },
]
const kinds = (f: (i: number) => { count: number; vendor: number }) =>
  Object.fromEntries(['INSPECT', 'PART', 'CONFIG', 'INSTALL', 'OTHER'].map((k, i) => [k, f(i)])) as CheckCounts['SITE_WORK_REVIEW']['byKind']
const siteWorks: CheckCounts['SITE_WORK_REVIEW'][] = [
  { works: 0, vendor: 0, byKind: kinds(() => ({ count: 0, vendor: 0 })) },
  { works: 15, vendor: 6, byKind: kinds((i) => ({ count: i + 1, vendor: i % 2 ? i : 0 })) },
]
const vio = (f: (i: number) => { detected: number; acted: number }) =>
  Object.fromEntries(['ENDPOINT', 'CARRY_OVERDUE', 'LOAN_OVERDUE', 'PLEDGE_TRAINING'].map((k, i) => [k, f(i)])) as CheckCounts['VIOLATION_REVIEW']['violations']
const violations: CheckCounts['VIOLATION_REVIEW'][] = [
  { violations: vio(() => ({ detected: 0, acted: 0 })) },
  { violations: vio((i) => ({ detected: i * 3, acted: i * 2 })) },
  { violations: vio((i) => ({ detected: i, acted: i })) },
]
const wireless: CheckCounts['WIRELESS_REVIEW'][] = [
  { aps: 0, weak: 0, workAps: 0, workWeak: 0, guestAps: 0, guestWeak: 0 },
  { aps: 7, weak: 2, workAps: 5, workWeak: 0, guestAps: 2, guestWeak: 2 },
  { aps: 3, weak: 1, workAps: 2, workWeak: 1, guestAps: 1, guestWeak: 0 },
]
const workplaces: CheckCounts['WORKPLACE_REVIEW'][] = [
  { devices: 0, pcs: 0, printers: 0, others: 0, uncollected: null, noncompliant: null },
  { devices: 9, pcs: 5, printers: 3, others: 1, uncollected: null, noncompliant: null },
  { devices: 9, pcs: 5, printers: 3, others: 1, uncollected: 0, noncompliant: 0 },
  { devices: 9, pcs: 5, printers: 3, others: 1, uncollected: 2, noncompliant: 1 },
]

describe('완료 창 정의 표(리뷰 R-319) — 변경 전 화면 함수와 같은 결과', () => {
  it.each(vendors)('외부자 보안 이행 점검 %#', (c) => {
    expect(plain(checkTable('VENDOR_SECURITY_REVIEW', c, 'ko', '2026'))).toStrictEqual(plain(old_vendorTable(row({ vendorTable: c }), 'ko')))
  })
  it.each(siteWorks)('보호구역 작업 기록 검토 %#', (c) => {
    expect(plain(checkTable('SITE_WORK_REVIEW', c, 'ko', '2026-Q4'))).toStrictEqual(plain(old_siteWorkTable(row({ siteWorkTable: c }), 'ko')))
  })
  it.each(violations)('보안 위반 조치 검토 %#', (c) => {
    expect(plain(checkTable('VIOLATION_REVIEW', c, 'ko', HALF))).toStrictEqual(plain(old_violationTable(row({ period: HALF, violationTable: c }), 'ko')))
  })
  it.each(wireless)('비인가 무선 점검 %#', (c) => {
    expect(plain(checkTable('WIRELESS_REVIEW', c, 'ko', HALF))).toStrictEqual(plain(old_wirelessTable(row({ wirelessTable: c }), 'ko')))
  })
  it.each(workplaces)('업무환경 보안 점검 %#', (c) => {
    expect(plain(checkTable('WORKPLACE_REVIEW', c, 'ko', '2026-Q4'))).toStrictEqual(plain(old_workplaceTable(row({ workplaceTable: c }), 'ko')))
  })
  it('건수가 없거나 표 정의가 없는 업무는 표를 그리지 않는다', () => {
    expect(checkTable('VENDOR_SECURITY_REVIEW', null, 'ko', '2026')).toBeUndefined()
    expect(checkTable('LOG_REVIEW', { a: 1 }, 'ko', '2026-12')).toBeUndefined()
  })
  it('주황 숫자 · 링크는 1 이상일 때만 붙는다(변경 전과 같은 판정이 실제로 갈리는지)', () => {
    const on = checkTable('WIRELESS_REVIEW', wireless[1], 'ko', HALF)!
    expect(on.rows[1]!.cells[2]!.parts[0]).toStrictEqual({ text: '2', warn: true, href: assetListHref('ko', { mark: 'weak' }), newTab: true })
    expect(on.rows[0]!.cells[2]!.parts[0]).toStrictEqual({ text: '0' })
    const off = checkTable('WORKPLACE_REVIEW', workplaces[1], 'ko', '2026-Q4')!
    expect(off.head).toHaveLength(2)
  })
})
