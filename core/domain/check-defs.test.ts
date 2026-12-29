// 정기 점검 업무 정의(리뷰 R-318) — 정의가 빠진 업무는 타입 검사에서 실패하고, 저장된 건수 14종을 읽은 결과가 변경 전 함수와 같다.
import { describe, expect, expectTypeOf, it } from 'vitest'
import { CHECK_DEFS, readCheckCounts, type CheckCounts, type CheckDef, type CountedCheck } from './check-defs'
import { CHECK_TASKS, checkCycleOf, type CheckTask } from './periodic-check'

// ── 변경 전(main 0a83dc42 의 core/slots.ts · core/app/record/periodic-check.ts)을 그대로 옮긴 기준 ──

type OldCounts = {
  ACCOUNT_REVIEW: { accounts: number; adminOnly: number; needsCheck: number }
  TRAINING_REVIEW: { completed: number; missing: number }
  SOFTWARE_REVIEW: { software: number; noReview: number; conditional: number; apps?: number; undecided?: number }
  KEY_ROLE_REVIEW: { people: number; roles: number }
  DR_TEST: { core: number; none: number; untested: number; stale: number; over: number }
  PUBLIC_SERVER_REVIEW: { servers: number; wide: number }
  INSTALL_LOCATION_REVIEW: { locations: { name: string; protectedZone: boolean | null; count: number }[]; unassigned: number }
  WIRELESS_REVIEW: { aps: number; weak: number; workAps: number; workWeak: number; guestAps: number; guestWeak: number }
  WORKPLACE_REVIEW: { devices: number; pcs: number; printers: number; others: number; uncollected: number | null; noncompliant: number | null }
  INTERNET_CONTROL_REVIEW: { people: number; devices: number; noDevice: number }
  VENDOR_SECURITY_REVIEW: { contracts: number; onetime: number; included: number; general: number; notNeeded: number; none: number; unrecorded: number; stale: number }
  SITE_WORK_REVIEW: { works: number; vendor: number; byKind: Record<'INSPECT' | 'PART' | 'CONFIG' | 'INSTALL' | 'OTHER', { count: number; vendor: number }> }
  VIOLATION_REVIEW: { violations: Record<'ENDPOINT' | 'CARRY_OVERDUE' | 'LOAN_OVERDUE' | 'PLEDGE_TRAINING', { detected: number; acted: number }> }
  INCIDENT_DRILL_REVIEW: {
    drills: number; judged: number; minutes: number
    rows: { kind: 'LOSS' | 'MALWARE' | 'LEAK' | 'CARRY' | 'OTHER'; reportedAt: string; judgedAt: string | null; checksDone: number | null; checksTotal: number | null }[]
  }
}

const OLD_COUNTED = ['ACCOUNT_REVIEW', 'TRAINING_REVIEW', 'SOFTWARE_REVIEW', 'KEY_ROLE_REVIEW', 'DR_TEST', 'PUBLIC_SERVER_REVIEW', 'INSTALL_LOCATION_REVIEW', 'WIRELESS_REVIEW', 'WORKPLACE_REVIEW', 'INTERNET_CONTROL_REVIEW', 'VENDOR_SECURITY_REVIEW', 'SITE_WORK_REVIEW', 'VIOLATION_REVIEW', 'INCIDENT_DRILL_REVIEW'] as const
const OLD_TARGETED = ['REMOVABLE_MEDIA_REVIEW', 'KEY_ROLE_REVIEW', 'DR_TEST', 'PUBLIC_SERVER_REVIEW', 'SECURITY_SYSTEM_REVIEW', 'INSTALL_LOCATION_REVIEW', 'PROTECTIVE_EQUIPMENT_REVIEW', 'WIRELESS_REVIEW', 'INTERNET_CONTROL_REVIEW', 'VENDOR_SECURITY_REVIEW', 'SITE_WORK_REVIEW']
const OLD_SLOTS = {
  notes: ['LOG_REVIEW', 'SOFTWARE_REVIEW'],
  items: ['SECURITY_SYSTEM_REVIEW', 'PROTECTIVE_EQUIPMENT_REVIEW', 'INTERNET_CONTROL_REVIEW'],
  people: ['INTERNET_CONTROL_REVIEW'],
  done: ['PROTECTIVE_EQUIPMENT_REVIEW'],
} as const
const OLD_CYCLE: Record<Exclude<CheckTask, 'REMOVABLE_MEDIA_REVIEW'>, string> = {
  LOG_REVIEW: 'MONTHLY', MONTHLY_EXPORT: 'MONTHLY', SERVER_OS_UPDATE: 'MONTHLY', RESTORE_REHEARSAL: 'QUARTERLY', CLOUD_REVIEW: 'QUARTERLY',
  ASSET_AUDIT: 'YEARLY', PERMISSION_REVIEW: 'YEARLY', SECRET_ROTATION: 'YEARLY', NETWORK_MAP_REVIEW: 'YEARLY', CARRY_REVIEW: 'QUARTERLY',
  ACCOUNT_REVIEW: 'HALF', OPS_ACCESS_REVIEW: 'YEARLY', TRAINING_REVIEW: 'YEARLY', SOFTWARE_REVIEW: 'YEARLY', KEY_ROLE_REVIEW: 'YEARLY',
  DR_TEST: 'YEARLY', PUBLIC_SERVER_REVIEW: 'QUARTERLY', SECURITY_SYSTEM_REVIEW: 'QUARTERLY', INSTALL_LOCATION_REVIEW: 'YEARLY',
  PROTECTIVE_EQUIPMENT_REVIEW: 'QUARTERLY', SEGREGATION_REVIEW: 'HALF', WIRELESS_REVIEW: 'HALF', WORKPLACE_REVIEW: 'QUARTERLY',
  INTERNET_CONTROL_REVIEW: 'QUARTERLY', VENDOR_SECURITY_REVIEW: 'YEARLY', SITE_WORK_REVIEW: 'QUARTERLY', VIOLATION_REVIEW: 'HALF', INCIDENT_DRILL_REVIEW: 'YEARLY',
}

/** 변경 전 `countsOf` 그대로 */
function oldCountsOf(task: CheckTask, v: unknown): OldCounts[keyof OldCounts] | null {
  if (typeof v !== 'object' || v === null) return null
  const o = v as Record<string, unknown>
  const n = (k: string) => (typeof o[k] === 'number' ? o[k] : null)
  if (task === 'ACCOUNT_REVIEW') {
    const [accounts, adminOnly, needsCheck] = [n('accounts'), n('adminOnly'), n('needsCheck')]
    return accounts === null || adminOnly === null || needsCheck === null ? null : { accounts, adminOnly, needsCheck }
  }
  if (task === 'TRAINING_REVIEW') {
    const [completed, missing] = [n('completed'), n('missing')]
    return completed === null || missing === null ? null : { completed, missing }
  }
  if (task === 'SOFTWARE_REVIEW') {
    const [software, noReview, conditional, apps, undecided] = [n('software'), n('noReview'), n('conditional'), n('apps'), n('undecided')]
    if (software === null || noReview === null || conditional === null) return null
    return { software, noReview, conditional, ...(apps !== null && undecided !== null ? { apps, undecided } : {}) }
  }
  if (task === 'KEY_ROLE_REVIEW') {
    const [people, roles] = [n('people'), n('roles')]
    return people === null || roles === null ? null : { people, roles }
  }
  if (task === 'DR_TEST') {
    const [core, none, untested, stale, over] = [n('core'), n('none'), n('untested'), n('stale'), n('over')]
    return core === null || none === null || untested === null || stale === null || over === null ? null : { core, none, untested, stale, over }
  }
  if (task === 'PUBLIC_SERVER_REVIEW') {
    const [servers, wide] = [n('servers'), n('wide')]
    return servers === null || wide === null ? null : { servers, wide }
  }
  if (task === 'INSTALL_LOCATION_REVIEW') {
    const unassigned = n('unassigned')
    if (unassigned === null || !Array.isArray(o.locations)) return null
    const locations = (o.locations as unknown[]).flatMap((x) => {
      if (typeof x !== 'object' || x === null) return []
      const r = x as Record<string, unknown>
      if (typeof r.name !== 'string' || typeof r.count !== 'number') return []
      return [{ name: r.name, count: r.count, protectedZone: typeof r.protectedZone === 'boolean' ? r.protectedZone : null }]
    })
    return { locations, unassigned }
  }
  if (task === 'WIRELESS_REVIEW') {
    const v = [n('aps'), n('weak'), n('workAps'), n('workWeak'), n('guestAps'), n('guestWeak')]
    if (v.some((x) => x === null)) return null
    const [aps, weak, workAps, workWeak, guestAps, guestWeak] = v as number[]
    return { aps: aps!, weak: weak!, workAps: workAps!, workWeak: workWeak!, guestAps: guestAps!, guestWeak: guestWeak! }
  }
  if (task === 'INTERNET_CONTROL_REVIEW') {
    const [people, devices, noDevice] = [n('people'), n('devices'), n('noDevice')]
    return people === null || devices === null || noDevice === null ? null : { people, devices, noDevice }
  }
  if (task === 'VENDOR_SECURITY_REVIEW') {
    const v = [n('contracts'), n('onetime'), n('included'), n('general'), n('notNeeded'), n('none'), n('unrecorded'), n('stale')]
    if (v.some((x) => x === null)) return null
    const [contracts, onetime, included, general, notNeeded, none, unrecorded, stale] = v as number[]
    return { contracts: contracts!, onetime: onetime!, included: included!, general: general!, notNeeded: notNeeded!, none: none!, unrecorded: unrecorded!, stale: stale! }
  }
  if (task === 'VIOLATION_REVIEW') {
    const by = typeof o.violations === 'object' && o.violations !== null ? o.violations as Record<string, unknown> : null
    if (!by) return null
    const violations = {} as OldCounts['VIOLATION_REVIEW']['violations']
    for (const k of ['ENDPOINT', 'CARRY_OVERDUE', 'LOAN_OVERDUE', 'PLEDGE_TRAINING'] as const) {
      const c = by[k] as Record<string, unknown> | undefined
      if (!c || typeof c.detected !== 'number' || typeof c.acted !== 'number') return null
      violations[k] = { detected: c.detected, acted: c.acted }
    }
    return { violations }
  }
  if (task === 'INCIDENT_DRILL_REVIEW') {
    const [drills, judged, minutes] = [n('drills'), n('judged'), n('minutes')]
    if (drills === null || judged === null || minutes === null || !Array.isArray(o.rows)) return null
    const kinds = ['LOSS', 'MALWARE', 'LEAK', 'CARRY', 'OTHER'] as const
    const rows: OldCounts['INCIDENT_DRILL_REVIEW']['rows'] = []
    const num = (v: unknown) => (typeof v === 'number' ? v : null)
    for (const r of o.rows as unknown[]) {
      const x = (typeof r === 'object' && r !== null ? r : {}) as Record<string, unknown>
      const kind = kinds.find((k) => k === x.kind)
      if (!kind || typeof x.reportedAt !== 'string') return null
      rows.push({ kind, reportedAt: x.reportedAt, judgedAt: typeof x.judgedAt === 'string' ? x.judgedAt : null, checksDone: num(x.checksDone), checksTotal: num(x.checksTotal) })
    }
    return { drills, judged, minutes, rows }
  }
  if (task === 'SITE_WORK_REVIEW') {
    const works = n('works'); const vendor = n('vendor')
    const by = typeof o.byKind === 'object' && o.byKind !== null ? o.byKind as Record<string, unknown> : null
    if (works === null || vendor === null || !by) return null
    const byKind = {} as OldCounts['SITE_WORK_REVIEW']['byKind']
    for (const k of ['INSPECT', 'PART', 'CONFIG', 'INSTALL', 'OTHER'] as const) {
      const c = by[k] as Record<string, unknown> | undefined
      if (!c || typeof c.count !== 'number' || typeof c.vendor !== 'number') return null
      byKind[k] = { count: c.count, vendor: c.vendor }
    }
    return { works, vendor, byKind }
  }
  if (task === 'WORKPLACE_REVIEW') {
    const v = [n('devices'), n('pcs'), n('printers'), n('others')]
    if (v.some((x) => x === null)) return null
    const [devices, pcs, printers, others] = v as number[]
    return { devices: devices!, pcs: pcs!, printers: printers!, others: others!, uncollected: n('uncollected'), noncompliant: n('noncompliant') }
  }
  return null
}

// ── 저장값 예시 — 업무마다 맞는 값 하나와 그 값을 비튼 것들 ──

const kinds = <K extends string>(ks: readonly K[], f: (i: number) => object) => Object.fromEntries(ks.map((k, i) => [k, f(i)]))
const SITE_KINDS = ['INSPECT', 'PART', 'CONFIG', 'INSTALL', 'OTHER'] as const
const VIOLATION_KINDS = ['ENDPOINT', 'CARRY_OVERDUE', 'LOAN_OVERDUE', 'PLEDGE_TRAINING'] as const

const GOOD: Record<(typeof OLD_COUNTED)[number], Record<string, unknown>> = {
  ACCOUNT_REVIEW: { accounts: 12, adminOnly: 1, needsCheck: 0 },
  TRAINING_REVIEW: { completed: 40, missing: 2 },
  SOFTWARE_REVIEW: { software: 30, noReview: 3, conditional: 1, apps: 5, undecided: 2 },
  KEY_ROLE_REVIEW: { people: 4, roles: 2 },
  DR_TEST: { core: 6, none: 1, untested: 2, stale: 0, over: 1 },
  PUBLIC_SERVER_REVIEW: { servers: 3, wide: 1 },
  INSTALL_LOCATION_REVIEW: { locations: [{ name: '본사 전산실', protectedZone: true, count: 9 }, { name: '지점 창고', protectedZone: null, count: 2 }], unassigned: 1 },
  WIRELESS_REVIEW: { aps: 5, weak: 1, workAps: 3, workWeak: 0, guestAps: 2, guestWeak: 1 },
  WORKPLACE_REVIEW: { devices: 7, pcs: 4, printers: 2, others: 1, uncollected: 1, noncompliant: 0 },
  INTERNET_CONTROL_REVIEW: { people: 8, devices: 9, noDevice: 1 },
  VENDOR_SECURITY_REVIEW: { contracts: 6, onetime: 2, included: 3, general: 1, notNeeded: 1, none: 1, unrecorded: 0, stale: 2 },
  SITE_WORK_REVIEW: { works: 5, vendor: 2, byKind: kinds(SITE_KINDS, (i) => ({ count: i, vendor: i % 2 })) },
  VIOLATION_REVIEW: { violations: kinds(VIOLATION_KINDS, (i) => ({ detected: i + 1, acted: i })) },
  INCIDENT_DRILL_REVIEW: {
    drills: 2, judged: 1, minutes: 95,
    rows: [
      { kind: 'LOSS', reportedAt: '2026-03-02T01:00:00.000Z', judgedAt: '2026-03-02T02:35:00.000Z', checksDone: 3, checksTotal: 4 },
      { kind: 'MALWARE', reportedAt: '2026-09-10T05:00:00.000Z', judgedAt: null, checksDone: null, checksTotal: null },
    ],
  },
}

/** 맞는 값을 비튼 것 — 칸 빼기 · 글자로 바꾸기 · null · 배열 · 덧붙인 칸 · 업무별 예외 */
function variants(task: (typeof OLD_COUNTED)[number]): unknown[] {
  const g = GOOD[task]
  const out: unknown[] = [g, null, undefined, 3, 'x', [], [g], { ...g, extra: 1 }]
  for (const k of Object.keys(g)) {
    const { [k]: _drop, ...rest } = g
    out.push(rest, { ...g, [k]: String(g[k]) }, { ...g, [k]: null }, { ...g, [k]: {} }, { ...g, [k]: [] })
  }
  const add = (...xs: unknown[]) => out.push(...xs)
  switch (task) {
    case 'SOFTWARE_REVIEW': {
      const { apps: _a, undecided: _u, ...base } = g
      add(base, { ...base, apps: 5 }, { ...base, undecided: 2 }, { ...base, apps: '5', undecided: 2 })
      break
    }
    case 'WORKPLACE_REVIEW': {
      const { uncollected: _u, noncompliant: _n, ...base } = g
      add(base, { ...base, uncollected: null, noncompliant: null }, { ...base, uncollected: '1' })
      break
    }
    case 'INSTALL_LOCATION_REVIEW':
      add(
        { ...g, locations: [] },
        { ...g, locations: [null, 3, 'x', { name: 'A', count: 1 }, { name: 1, count: 1 }, { name: 'B', count: '2' }, { name: 'C', count: 2, protectedZone: 'yes' }] },
        { ...g, locations: { name: 'A', count: 1 } },
      )
      break
    case 'INCIDENT_DRILL_REVIEW': {
      const rows = (g.rows as Record<string, unknown>[])
      add(
        { ...g, rows: [] },
        { ...g, rows: [...rows, null] },
        { ...g, rows: [{ ...rows[0], kind: 'FIRE' }] },
        { ...g, rows: [{ ...rows[0], reportedAt: 1 }] },
        { ...g, rows: [{ ...rows[0], judgedAt: 5, checksDone: '3', checksTotal: undefined }] },
        { ...g, rows: [{ kind: 'OTHER', reportedAt: '2026-01-01T00:00:00.000Z' }] },
      )
      break
    }
    case 'SITE_WORK_REVIEW':
    case 'VIOLATION_REVIEW': {
      const key = task === 'SITE_WORK_REVIEW' ? 'byKind' : 'violations'
      const by = g[key] as Record<string, Record<string, unknown>>
      const first = Object.keys(by)[0]!
      const { [first]: _drop, ...less } = by
      add(
        { ...g, [key]: less },
        { ...g, [key]: { ...by, [first]: null } },
        { ...g, [key]: { ...by, [first]: 7 } },
        { ...g, [key]: { ...by, [first]: { ...by[first], count: '1', detected: '1' } } },
        { ...g, [key]: { ...by, EXTRA: { count: 1, vendor: 1, detected: 1, acted: 1 } } },
        { ...g, [key]: [] },
      )
      break
    }
  }
  return out
}

describe('업무 정의 — 업무마다 하나', () => {
  it('정의가 빠진 업무는 타입 검사에서 실패한다', () => {
    // @ts-expect-error — 업무 하나만 적은 정의 표는 `Record<CheckTask, CheckDef>` 를 채우지 못한다
    const partial = { LOG_REVIEW: CHECK_DEFS.LOG_REVIEW } satisfies Record<CheckTask, CheckDef>
    expect(Object.keys(partial)).toEqual(['LOG_REVIEW'])
    expect(Object.keys(CHECK_DEFS).sort()).toEqual([...CHECK_TASKS].sort())
  })

  it('주기 · 대상 없음 판정 · 갈래가 변경 전 목록과 같다', () => {
    for (const t of CHECK_TASKS) if (t !== 'REMOVABLE_MEDIA_REVIEW') expect([t, checkCycleOf(t, 'YEAR')]).toEqual([t, OLD_CYCLE[t]])
    expect(CHECK_TASKS.filter((t) => CHECK_DEFS[t].target)).toEqual(OLD_TARGETED)
    expect(CHECK_TASKS.filter((t) => 'counts' in CHECK_DEFS[t])).toEqual(OLD_COUNTED)
    for (const [slot, want] of Object.entries(OLD_SLOTS)) {
      expect(CHECK_TASKS.filter((t) => (CHECK_DEFS[t].slots as readonly string[]).includes(slot))).toEqual(want)
    }
  })

  it('건수 타입이 변경 전 타입과 같다', () => {
    expectTypeOf<CountedCheck>().toEqualTypeOf<keyof OldCounts>()
    for (const t of OLD_COUNTED) expect(t).toBeTypeOf('string')
    expectTypeOf<CheckCounts['ACCOUNT_REVIEW']>().toEqualTypeOf<OldCounts['ACCOUNT_REVIEW']>()
    expectTypeOf<CheckCounts['TRAINING_REVIEW']>().toEqualTypeOf<OldCounts['TRAINING_REVIEW']>()
    expectTypeOf<CheckCounts['SOFTWARE_REVIEW']>().toEqualTypeOf<OldCounts['SOFTWARE_REVIEW']>()
    expectTypeOf<CheckCounts['KEY_ROLE_REVIEW']>().toEqualTypeOf<OldCounts['KEY_ROLE_REVIEW']>()
    expectTypeOf<CheckCounts['DR_TEST']>().toEqualTypeOf<OldCounts['DR_TEST']>()
    expectTypeOf<CheckCounts['PUBLIC_SERVER_REVIEW']>().toEqualTypeOf<OldCounts['PUBLIC_SERVER_REVIEW']>()
    expectTypeOf<CheckCounts['INSTALL_LOCATION_REVIEW']>().toEqualTypeOf<OldCounts['INSTALL_LOCATION_REVIEW']>()
    expectTypeOf<CheckCounts['WIRELESS_REVIEW']>().toEqualTypeOf<OldCounts['WIRELESS_REVIEW']>()
    expectTypeOf<CheckCounts['WORKPLACE_REVIEW']>().toEqualTypeOf<OldCounts['WORKPLACE_REVIEW']>()
    expectTypeOf<CheckCounts['INTERNET_CONTROL_REVIEW']>().toEqualTypeOf<OldCounts['INTERNET_CONTROL_REVIEW']>()
    expectTypeOf<CheckCounts['VENDOR_SECURITY_REVIEW']>().toEqualTypeOf<OldCounts['VENDOR_SECURITY_REVIEW']>()
    expectTypeOf<CheckCounts['SITE_WORK_REVIEW']>().toEqualTypeOf<OldCounts['SITE_WORK_REVIEW']>()
    expectTypeOf<CheckCounts['VIOLATION_REVIEW']>().toEqualTypeOf<OldCounts['VIOLATION_REVIEW']>()
    expectTypeOf<CheckCounts['INCIDENT_DRILL_REVIEW']>().toEqualTypeOf<OldCounts['INCIDENT_DRILL_REVIEW']>()
  })
})

describe('저장된 건수 읽기 — 변경 전 함수와 같은 결과', () => {
  it.each(OLD_COUNTED)('%s', (task) => {
    const vs = variants(task)
    expect(vs.length).toBeGreaterThan(10)
    for (const v of vs) expect(readCheckCounts(task, v)).toStrictEqual(oldCountsOf(task, v))
    expect(readCheckCounts(task, GOOD[task])).not.toBeNull()
  })

  it('건수를 남기지 않는 업무는 늘 null', () => {
    for (const t of CHECK_TASKS.filter((x) => !(OLD_COUNTED as readonly string[]).includes(x))) {
      expect(readCheckCounts(t, { accounts: 1, adminOnly: 0, needsCheck: 0 })).toBeNull()
    }
  })
})
