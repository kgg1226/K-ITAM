// 정기 점검(03-flows 26, 03-decisions 13-249, 리뷰 R-188 — ISMS-P 2.9.3 · 2.10.2 · 2.5.5 · 2.1.3 · 2.9.5).
//
// 표 `periodic_check` 는 core 의 것이다(02-data-model — `log_review` 옆). 로그 점검 줄은 ip-guard 의 `log_review` 를 **읽기만** 한다 —
// 기록은 로그인 이력 화면과 같은 창구(`/api/ip-guard/log-review`)로 남겨 두 화면이 같은 한 줄을 본다(13-249 ⑤).
// 조회 · 저장 모두 줄마다 서버가 판정한다(`canCheckTask`, 절대 규칙 7). 볼 줄이 없으면 탭이 없다(404).

import type { Prisma } from '@prisma/client'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canAutoCompleteCheck, canCheckTask, canSeePeriodicChecks } from '@/core/domain/auth/policy'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { kstToday } from '@/core/domain/day'
import {
  CHECK_FEATURE, CHECK_TASKS, CHECK_VIA_TASK, itemsOutcome, checkCycleOf, checkTargetSince, checkMemoError, checkTarget, checkTargetAfterAbsent, isCheckDue, isStoredCheckTask, periodLabel, previousPeriod, currentPeriod,
  type CheckCycle, type CheckItemResult, type CheckVia, type CheckResult, type CheckTask, type MediaReviewCycle, type StoredCheckTask,
} from '@/core/domain/periodic-check'
import { common } from '@/core/locales/ko'
import { prisma } from '@/core/infra/db'
import { actorNameLabeler } from '@/core/app/account/names'
import { writeChangeLog } from '@/core/app/record/change-log'
import { latestOsUpdateFor, type OsUpdateRow } from '@/core/app/record/os-update'
import { featureOnSince } from '@/core/app/settings/features'
import { publicServerTable, type PublicServerTable } from '@/core/app/asset/public'
import { reviewerChoicesIn, segregationCountsIn, superadminsIn, type ReviewerChoice } from '@/core/app/record/segregation'
import { defaultReviewer, halfLabel, type SegregationCounts } from '@/core/domain/segregation'
import {
  ITEMIZED_CHECKS, NOTED_CHECKS, TARGETED_CHECKS, checkItemsOf, checkNotesOf, checkPeopleOf, checksWithoutTarget, runCheckCounts, runCheckDone,
  type CheckCounts, type CheckItem, type CheckNotes, type CheckPerson, type CountedCheck, type NotedCheck, type TargetedCheck,
} from '@/core/slots'

/** 정기 점검 줄 하나 — 화면으로 보내는 값(절대 규칙 2). 메모는 싣지 않는다 — 변경 이력 · 내보내기에 남는다 */
export type PeriodicCheckRowDto = {
  task: CheckTask
  cycle: CheckCycle
  /** `YYYY-MM` · `YYYY-Qn` · `YYYY` — 기록할 때 그대로 돌려보낸다 */
  period: string
  periodLabel: string
  /** 한국 날짜 `YYYY-MM-DD` */
  deadline: string
  overdue: boolean
  /** `via` 는 자동 완료의 출처(13-385 · 리뷰 R-317) — 화면이 회색 "자동" 태그와 `title` 을 그린다. 직접 기록은 null */
  done: { day: string; checker: string; result: CheckResult; via: CheckVia | null } | null
  /** 완료 때 함께 남긴 건수 — 계정 검토(13-259) · 교육 이수 확인(13-284) · 도입 소프트웨어 재검토(13-285). 그 밖의 업무 · 미완료는 null. 모양은 `task` 로 가른다 */
  counts: CheckCounts[CountedCheck] | null
  /** 상태 뒤에 붙이는 지금의 건수(04-architecture `checkNotes`, 13-290 ④ · 리뷰 R-244) — 로그 점검의 "원장에 없는 이메일 n". 건 모듈이 없거나 0 이면 null */
  note: CheckNotes[NotedCheck] | null
  /**
   * 서버 OS 업데이트 줄(13-312 · 리뷰 R-264)만 — 그 대상 기간의 가장 늦은 적용 기록(03-flows 26 "서버 OS 업데이트 줄").
   * 이 줄인데 null 이면 화면이 주황 "적용 기록 없음" 을 그린다. 다른 업무는 늘 null
   */
  osUpdate: { from: string; to: string; ok: boolean } | null
  /** 공개 서버 점검 줄(13-319 ④ · 리뷰 R-271)의 미완료 줄만 — 완료 창 표(자산 · 공인 IP · 열린 포트 · 판정 시각). 다른 업무 · 완료 줄은 null */
  publicServers: PublicServerTable | null
  /**
   * 보안시스템 정책 검토 · 보호설비 점검 줄(13-314 · 13-317)의 미완료 줄만 — 완료 창 표에 미리 채울 대상 자산(자산번호 순). 다른 업무 · 완료 줄은 null.
   * 빈 배열이면 "대상 없음"(이번 분기에 주기가 돌아온 설비 없음) — 완료 기록 버튼이 없고 기한 지남 · 대시보드 원에 세지 않는다
   */
  items: CheckItem[] | null
  /** 보안시스템 정책 검토 완료 줄만 — 상태 뒤 "자산 n · 이상 있음 n"(남긴 `items` 에서 셈). 다른 업무 · 미완료는 null */
  itemCounts: { assets: number; issues: number } | null
  /** 설치 위치 현행화 줄(13-316 · 리뷰 R-268)의 미완료 줄만 — 완료 창 표(위치 · 보호구역 · 대수 · 위치 미지정). 완료 때 남길 건수와 같은 함수로 미리 센다 */
  locationTable: CheckCounts['INSTALL_LOCATION_REVIEW'] | null
  /** 비인가 무선 점검 줄(13-320 · 리뷰 R-272)의 미완료 줄만 — 완료 창 표(업무 · 외부인 · 합계 × 등록 AP · 약한 설정). 완료 때 남길 건수와 같은 함수로 미리 센다 */
  wirelessTable: CheckCounts['WIRELESS_REVIEW'] | null
  /** 업무환경 보안 점검(03-flows 26 · 13-321 · R-273) 미완료 줄만 — 완료 창 읽기 전용 표(공용 PC · 복합기 · 그 밖 · 합계). 대상 없음이 없다 */
  workplaceTable: CheckCounts['WORKPLACE_REVIEW'] | null
  /**
   * 인터넷 접속 통제 확인(03-flows 26 · 13-322 · R-274) 미완료 줄만 — 완료 창 자동 입력 줄 "대상 n명 · 단말 m대 · 단말 없음 k명". 완료 때 남길 건수와 같은 함수로 미리 센다.
   * `missing` 은 k 를 누르면 펼칠 단말 없는 대상자(13-358, 화면용 — 기록에 남기지 않는다)
   */
  internetLine: (CheckCounts['INTERNET_CONTROL_REVIEW'] & { missing: CheckPerson[] }) | null
  /** 외부자 보안 이행 점검(03-flows 26 · 13-323 · R-275) 미완료 줄만 — 완료 창 자동 줄 · 결과별 표. 완료 때 남길 건수와 같은 함수로 미리 센다 */
  vendorTable: CheckCounts['VENDOR_SECURITY_REVIEW'] | null
  /** 보호구역 작업 기록 검토(03-flows 26 · 13-324 · R-276) 미완료 줄만 — 완료 창 자동 줄 · 종류별 표. 줄의 분기로, 완료 때 남길 건수와 같은 함수로 미리 센다 */
  siteWorkTable: CheckCounts['SITE_WORK_REVIEW'] | null
  /** 보안 위반 조치 검토(03-flows 26 · 13-325 · R-277) 미완료 줄만 — 완료 창 자동 줄 · 종류별 표. 줄의 반기로, 완료 때 남길 건수와 같은 함수로 미리 센다 */
  violationTable: CheckCounts['VIOLATION_REVIEW'] | null
  /** 사고 대응 모의훈련(03-flows 26 · 13-343 ④ · R-289) 미완료 줄만 — 완료 창 표 · 0건 줄. 줄의 해로, 완료 때 남길 건수와 같은 함수로 미리 센다 */
  drillTable: CheckCounts['INCIDENT_DRILL_REVIEW'] | null
  /**
   * 직무 분리 보완 검토 줄(13-318 · 리뷰 R-270)의 미완료 줄만 — 완료 창의 값 줄 · 표 · 검토자 선택 칸. 다른 업무 · 완료 줄은 null.
   * `actors` 는 처리자 열의 이름(최고 관리자가 둘 이상일 때만 그린다), `reviewer` 는 미리 선택할 사람(이름 · 소속 · 상태 — 후보는 화면이 검색형 칸으로 찾는다, 13-362), `me` 는 고를 수 없는 본인(person.id)
   */
  segregation: SegregationTableDto | null
}

export type SegregationTableDto = {
  line: string
  counts: SegregationCounts
  actors: Record<string, string>
  reviewer: ReviewerChoice | null
  me: string | null
}

export type PeriodicChecksDto = {
  rows: PeriodicCheckRowDto[]
  /**
   * 줄을 그리지 않는 업무(03-flows 26 "대상 없음", 13-326 ① · 13-346) — 구획 아래 "대상 없음 n건" 에 이름 · 사유로. 사유 글은 화면이 locales 에서.
   * `NONE` 지금 대상이 없음, `NEXT_PERIOD` 대상이 이번 기간 안에 생겨 다음 기간부터 보임
   */
  noTarget: { task: TargetedCheck; cycle: CheckCycle; reason: 'NONE' | 'NEXT_PERIOD' }[]
}

/** 이 사람이 볼 수 있는 업무 — 없으면 탭이 없다 */
function visibleTasks(ctx: Ctx): CheckTask[] {
  if (!canSeePeriodicChecks(ctx)) throw new NotFound()
  return CHECK_TASKS.filter((t) => canCheckTask(ctx, t))
}

/** 오늘 볼 수 있는 기간 둘(바로 앞 · 지금) — 그 밖의 기록은 읽지 않는다 */
function periodsToRead(cycle: CheckCycle, today: string): string[] {
  const now = currentPeriod(cycle, today)
  return [previousPeriod(cycle, now), now]
}

/** 보조저장매체 실태 점검 주기 — 설정 한 줄(13-255). 설정 줄이 없으면 기본 반기 */
async function mediaCycle(tx: Pick<Prisma.TransactionClient, 'appSetting'> = prisma): Promise<MediaReviewCycle> {
  const s = await tx.appSetting.findUnique({ where: { id: 1 }, select: { mediaReviewCycle: true } })
  return s?.mediaReviewCycle ?? 'HALF'
}

type DoneRow = { period: string; at: Date; by: string; result: CheckResult; via?: CheckVia | null; counts?: unknown; items?: unknown }

async function doneOf(tasks: readonly CheckTask[], today: string, media: MediaReviewCycle): Promise<Map<CheckTask, DoneRow[]>> {
  const out = new Map<CheckTask, DoneRow[]>(tasks.map((t) => [t, []]))
  const stored = tasks.filter(isStoredCheckTask)
  const wanted = [...new Set(stored.flatMap((t) => periodsToRead(checkCycleOf(t, media), today)))]
  const [checks, reviews] = await Promise.all([
    stored.length === 0 ? [] : prisma.periodicCheck.findMany({
      where: { task: { in: stored }, period: { in: wanted } },
      select: { task: true, period: true, checkedAt: true, checkedBy: true, result: true, via: true, counts: true, items: true },
    }),
    tasks.includes('LOG_REVIEW')
      ? prisma.logReview.findMany({
        where: { month: { in: periodsToRead('MONTHLY', today) } },
        select: { month: true, reviewedAt: true, reviewedBy: true, result: true },
      })
      : [],
  ])
  for (const c of checks) out.get(c.task)?.push({ period: c.period, at: c.checkedAt, by: c.checkedBy, result: c.result, via: c.via, counts: c.counts, items: c.items })
  for (const r of reviews) out.get('LOG_REVIEW')?.push({ period: r.month, at: r.reviewedAt, by: r.reviewedBy, result: r.result })
  return out
}

/** 저장된 건수(json)를 그 업무의 모양으로 — 모양이 아니면 null(그리지 않는다) */
function countsOf(task: CheckTask, v: unknown): CheckCounts[CountedCheck] | null {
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
    // 원장에 없는 앱(03-flows 47) — 기능이 켜졌던 해만 남는다. 둘 다 있을 때만 싣는다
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
    const violations = {} as CheckCounts['VIOLATION_REVIEW']['violations']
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
    const rows: CheckCounts['INCIDENT_DRILL_REVIEW']['rows'] = []
    const num = (v: unknown) => (typeof v === 'number' ? v : null)
    for (const r of o.rows as unknown[]) {
      const x = (typeof r === 'object' && r !== null ? r : {}) as Record<string, unknown>
      const kind = kinds.find((k) => k === x.kind)
      if (!kind || typeof x.reportedAt !== 'string') return null
      rows.push({
        kind, reportedAt: x.reportedAt, judgedAt: typeof x.judgedAt === 'string' ? x.judgedAt : null,
        checksDone: num(x.checksDone), checksTotal: num(x.checksTotal),
      })
    }
    return { drills, judged, minutes, rows }
  }
  if (task === 'SITE_WORK_REVIEW') {
    const works = n('works'); const vendor = n('vendor')
    const by = typeof o.byKind === 'object' && o.byKind !== null ? o.byKind as Record<string, unknown> : null
    if (works === null || vendor === null || !by) return null
    const kinds = ['INSPECT', 'PART', 'CONFIG', 'INSTALL', 'OTHER'] as const
    const byKind = {} as CheckCounts['SITE_WORK_REVIEW']['byKind']
    for (const k of kinds) {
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
    // 미수집 · 미준수는 PC 관리 프로그램 연동이 없던 때 null 로 남는다
    return { devices: devices!, pcs: pcs!, printers: printers!, others: others!, uncollected: n('uncollected'), noncompliant: n('noncompliant') }
  }
  return null
}

/** 대상 자산 줄을 채우는 업무(`ITEMIZED_CHECKS`)의 지금 대상 — 대상 없음으로 숨긴 업무는 읽지 않는다 */
async function itemsOfTasks(tasks: readonly CheckTask[], none: ReadonlySet<string>, today: string): Promise<Map<CheckTask, CheckItem[]>> {
  const out = new Map<CheckTask, CheckItem[]>()
  for (const t of ITEMIZED_CHECKS) {
    if (!tasks.includes(t) || none.has(t)) continue
    const rows = await checkItemsOf(t, prisma as unknown as Prisma.TransactionClient, today)
    if (rows) out.set(t, rows)
  }
  return out
}

/** 남긴 `items` 에서 "자산 n · 이상 있음 n" — 모양이 다르면 null */
function itemCountsOf(v: unknown): { assets: number; issues: number } | null {
  if (!Array.isArray(v)) return null
  return { assets: v.length, issues: v.filter((x) => (x as { result?: unknown })?.result === 'ISSUE').length }
}

/** 서버 OS 업데이트 줄이 보이면 그 줄의 대상 기간 적용 기록(13-312 · 리뷰 R-264) — 기간 → 가장 늦은 한 줄 */
async function osUpdatesOf(tasks: readonly CheckTask[], today: string, done: Map<CheckTask, DoneRow[]>): Promise<Map<string, OsUpdateRow>> {
  const out = new Map<string, OsUpdateRow>()
  if (!tasks.includes('SERVER_OS_UPDATE')) return out
  const target = checkTarget('MONTHLY', today, new Set((done.get('SERVER_OS_UPDATE') ?? []).map((d) => d.period)))
  const row = await latestOsUpdateFor(target.period)
  if (row) out.set(target.period, row)
  return out
}

/** 대상을 판정하는 업무의 "마지막으로 대상이 없다고 본 시각"(`periodic_check_target`, 13-346) — 기록이 없으면 빠진다 */
async function lastAbsentOf(tasks: readonly CheckTask[]): Promise<Map<CheckTask, Date>> {
  const asked = TARGETED_CHECKS.filter((t) => tasks.includes(t))
  if (asked.length === 0) return new Map()
  const got = await prisma.periodicCheckTarget.findMany({ where: { task: { in: [...asked] } }, select: { task: true, lastAbsentAt: true } })
  return new Map(got.map((g) => [g.task as CheckTask, g.lastAbsentAt]))
}

/**
 * 작업 `check-targets`(매일 00:05 KST, 05-operations · 03-decisions 13-346 ②). 대상을 판정하는 업무를 모두 묻고, **대상이 없는 업무만**
 * `lastAbsentAt` 을 지금으로 덮어쓴다 — 대상이 있으면 건드리지 않는다. 판정 보조 기록이라 change_log 를 남기지 않는다(13-346 ⑤).
 * 실패하면 이전 값이 그대로 남는다(다음 날 다시 본다).
 */
export async function recordCheckTargets(now: Date = new Date()): Promise<{ absent: number }> {
  const none = [...await checksWithoutTarget(TARGETED_CHECKS)]
  if (none.length === 0) return { absent: 0 }
  await prisma.$transaction(none.map((task) => prisma.periodicCheckTarget.upsert({
    where: { task }, create: { task, lastAbsentAt: now }, update: { lastAbsentAt: now },
  })))
  return { absent: none.length }
}

/** 볼 수 있는 업무 가운데 건수를 붙이는 업무(`NOTED_CHECKS`)의 지금 건수 — 모듈이 판정한다(core 는 모듈을 모른다) */
async function notesOf(ctx: Ctx, tasks: readonly CheckTask[]): Promise<Map<CheckTask, CheckNotes[NotedCheck]>> {
  const asked = NOTED_CHECKS.filter((t) => tasks.includes(t))
  const out = new Map<CheckTask, CheckNotes[NotedCheck]>()
  await Promise.all(asked.map(async (task) => {
    const n = await checkNotesOf(ctx, task)
    if (n) out.set(task, n)
  }))
  return out
}

/**
 * 직무 분리 보완 검토 완료 창(13-318 · 리뷰 R-270) — 오늘 줄의 반기를 세고 검토자 선택 칸을 채운다. 저장 때는 같은 트랜잭션에서 다시 센다.
 * 줄의 기간(그 줄이 정한 반기)으로 센다
 */
async function segregationTableOf(ctx: Ctx, period: string): Promise<SegregationTableDto> {
  const db = prisma as unknown as Prisma.TransactionClient
  const [counts, admins] = await Promise.all([segregationCountsIn(db, period), superadminsIn(db)])
  const name = await actorNameLabeler(counts.byActor.map((a) => a.actor))
  const adminPersons = admins.map((a) => a.personId)
  const choosable = await reviewerChoicesIn(db, adminPersons.filter((p): p is string => p !== null && p !== ctx.personId))
  const pick = defaultReviewer(adminPersons, ctx.personId, new Set(choosable.map((r) => r.id)))
  return {
    line: common.checks.segregation.line(counts.superadmins, halfLabel(period)),
    counts,
    actors: Object.fromEntries(counts.byActor.map((a) => [a.actor ?? '', name(a.actor)])),
    reviewer: choosable.find((r) => r.id === pick) ?? null,
    me: ctx.personId,
  }
}


/** 정기 점검 탭(screens "정기 점검") — 볼 수 있는 업무마다 오늘의 줄 하나 */
export async function listPeriodicChecks(ctx: Ctx, now: Date = new Date()): Promise<PeriodicChecksDto> {
  const tasks = visibleTasks(ctx)
  const today = kstToday(now)
  const media = await mediaCycle()
  const done = await doneOf(tasks, today, media)
  const name = await actorNameLabeler([...done.values()].flat().map((d) => d.by))
  const osRows = await osUpdatesOf(tasks, today, done)
  // 기능을 다시 켠 업무는 꺼져 있던 동안 끝난 기간을 묻지 않는다(03-flows 37 "켜기")
  const since = await featureOnSince([...new Set(tasks.flatMap((t) => CHECK_FEATURE[t] ?? []))])
  // 대상이 없는 업무는 줄을 그리지 않는다(13-326 ①) — 기한 지남이어도 같다. 판정은 그 업무를 가진 모듈이(`checkTargets`)
  const none = await checksWithoutTarget(tasks)
  // 대상이 이번 기간 안에 생겼으면 다음 기간부터(13-346 ③) — 매일 작업이 남긴 "마지막으로 없다고 본 시각"
  const absent = await lastAbsentOf(tasks)
  const notes = await notesOf(ctx, tasks)
  const publicTable = tasks.includes('PUBLIC_SERVER_REVIEW') ? await publicServerTable() : null
  const itemRows = await itemsOfTasks(tasks, none, today)
  const locationTable = tasks.includes('INSTALL_LOCATION_REVIEW') && !(none as Set<string>).has('INSTALL_LOCATION_REVIEW')
    ? countsOf('INSTALL_LOCATION_REVIEW', await runCheckCounts('INSTALL_LOCATION_REVIEW', prisma as unknown as Prisma.TransactionClient, '')) as CheckCounts['INSTALL_LOCATION_REVIEW'] | null
    : null
  const wirelessTable = tasks.includes('WIRELESS_REVIEW') && !(none as Set<string>).has('WIRELESS_REVIEW')
    ? countsOf('WIRELESS_REVIEW', await runCheckCounts('WIRELESS_REVIEW', prisma as unknown as Prisma.TransactionClient, '')) as CheckCounts['WIRELESS_REVIEW'] | null
    : null
  const workplaceTable = tasks.includes('WORKPLACE_REVIEW')
    ? countsOf('WORKPLACE_REVIEW', await runCheckCounts('WORKPLACE_REVIEW', prisma as unknown as Prisma.TransactionClient, '')) as CheckCounts['WORKPLACE_REVIEW'] | null
    : null
  const internetCounts = tasks.includes('INTERNET_CONTROL_REVIEW') && !(none as Set<string>).has('INTERNET_CONTROL_REVIEW')
    ? countsOf('INTERNET_CONTROL_REVIEW', await runCheckCounts('INTERNET_CONTROL_REVIEW', prisma as unknown as Prisma.TransactionClient, '')) as CheckCounts['INTERNET_CONTROL_REVIEW'] | null
    : null
  // 단말 없는 대상자 펼침 목록(13-358) — 0명이면 읽지 않는다
  const internetLine = internetCounts
    ? { ...internetCounts, missing: internetCounts.noDevice > 0 ? await checkPeopleOf('INTERNET_CONTROL_REVIEW', prisma as unknown as Prisma.TransactionClient) : [] }
    : null
  const vendorTable = tasks.includes('VENDOR_SECURITY_REVIEW') && !(none as Set<string>).has('VENDOR_SECURITY_REVIEW')
    ? countsOf('VENDOR_SECURITY_REVIEW', await runCheckCounts('VENDOR_SECURITY_REVIEW', prisma as unknown as Prisma.TransactionClient, '')) as CheckCounts['VENDOR_SECURITY_REVIEW'] | null
    : null
  const noTarget: PeriodicChecksDto['noTarget'] = []
  const rows = tasks.flatMap((task): PeriodicCheckRowDto[] => {
    const cycle = checkCycleOf(task, media)
    if ((none as Set<string>).has(task)) {
      noTarget.push({ task: task as TargetedCheck, cycle, reason: 'NONE' })
      return []
    }
    const mine = done.get(task) ?? []
    const f = CHECK_FEATURE[task]
    const periods = new Set(mine.map((d) => d.period))
    const sinceOn = checkTargetSince(cycle, today, periods, f ? since.get(f) ?? null : null)
    if (!sinceOn) return []
    const lastAbsent = absent.get(task)
    const target = lastAbsent ? checkTargetAfterAbsent(cycle, today, periods, sinceOn, kstToday(lastAbsent)) : sinceOn
    if (!target) {
      noTarget.push({ task: task as TargetedCheck, cycle, reason: 'NEXT_PERIOD' })
      return []
    }
    const hit = mine.find((d) => d.period === target.period)
    const os = task === 'SERVER_OS_UPDATE' ? osRows.get(target.period) ?? null : null
    // 주기가 돌아온 설비가 0대(13-317 ③) — 줄은 그리되 기한 지남으로 보지 않는다
    const nothingDue = !hit && itemRows.get(task)?.length === 0
    return [{
      task, cycle, period: target.period, periodLabel: periodLabel(target.period), deadline: target.deadline, overdue: target.overdue && !nothingDue,
      done: hit ? { day: kstToday(hit.at), checker: name(hit.by), result: hit.result, via: hit.via ?? null } : null,
      counts: hit ? countsOf(task, hit.counts) : null,
      note: notes.get(task) ?? null,
      osUpdate: os ? { from: os.from, to: os.to, ok: os.result === 'OK' } : null,
      publicServers: task === 'PUBLIC_SERVER_REVIEW' && !hit ? publicTable : null,
      items: !hit ? itemRows.get(task) ?? null : null,
      itemCounts: hit ? itemCountsOf(hit.items) : null,
      locationTable: task === 'INSTALL_LOCATION_REVIEW' && !hit ? locationTable : null,
      wirelessTable: task === 'WIRELESS_REVIEW' && !hit ? wirelessTable : null,
      workplaceTable: task === 'WORKPLACE_REVIEW' && !hit ? workplaceTable : null,
      internetLine: task === 'INTERNET_CONTROL_REVIEW' && !hit ? internetLine : null,
      vendorTable: task === 'VENDOR_SECURITY_REVIEW' && !hit ? vendorTable : null,
      siteWorkTable: null,
      violationTable: null,
      drillTable: null,
      segregation: null,
    }]
  })
  // 직무 분리 보완 검토(13-318) — 미완료 줄만 그 반기를 센다
  for (const r of rows) if (r.task === 'SEGREGATION_REVIEW' && !r.done) r.segregation = await segregationTableOf(ctx, r.period)
  // 보호구역 작업 기록 검토(13-324 ②) — 미완료 줄만 그 분기를 센다
  for (const r of rows) {
    if (r.task === 'SITE_WORK_REVIEW' && !r.done) {
      r.siteWorkTable = countsOf('SITE_WORK_REVIEW', await runCheckCounts('SITE_WORK_REVIEW', prisma as unknown as Prisma.TransactionClient, r.period)) as CheckCounts['SITE_WORK_REVIEW'] | null
    }
    // 보안 위반 조치 검토(13-325 ②) — 미완료 줄만 그 반기를 센다
    if (r.task === 'VIOLATION_REVIEW' && !r.done) {
      r.violationTable = countsOf('VIOLATION_REVIEW', await runCheckCounts('VIOLATION_REVIEW', prisma as unknown as Prisma.TransactionClient, r.period)) as CheckCounts['VIOLATION_REVIEW'] | null
    }
    // 사고 대응 모의훈련(13-343 ④) — 미완료 줄만 그 해를 센다
    if (r.task === 'INCIDENT_DRILL_REVIEW' && !r.done) {
      r.drillTable = countsOf('INCIDENT_DRILL_REVIEW', await runCheckCounts('INCIDENT_DRILL_REVIEW', prisma as unknown as Prisma.TransactionClient, r.period)) as CheckCounts['INCIDENT_DRILL_REVIEW'] | null
    }
  }
  return { rows, noTarget }
}

/**
 * 대시보드 오늘 할 일 "정기 점검 n건"(03-flows 26 "대시보드") — 볼 수 있는 줄 가운데 **기한이 지났거나 기한까지 14일 이하인 미완료**
 * 수와 그중 기한 지남 수(13-326 ③ · 리뷰 R-278 — 13-249 의 "미완료 수" 를 대신한다). 대상 없음으로 숨긴 업무는 줄이 없어 세지 않는다
 */
export async function countOpenPeriodicChecks(ctx: Ctx, now: Date = new Date()): Promise<{ open: number; overdue: number }> {
  const { rows } = await listPeriodicChecks(ctx, now)
  const today = kstToday(now)
  // "대상 없음"(주기가 돌아온 설비 0대, 13-317 ③)은 세지 않는다
  const due = rows.filter((r) => !(r.items && r.items.length === 0) && isCheckDue(r, today))
  return { open: due.length, overdue: due.filter((r) => r.overdue).length }
}

/**
 * 완료 기록(03-flows 26 "입력" · "고침 · 지움" · "기록"). 기간은 서버가 오늘로 다시 정한 대상과 같아야 한다 — 화면을 연 뒤 다른 사람이
 * 그 기간을 마쳤으면 "이미 점검 기록이 있습니다" 로 거절한다. 같은 업무 · 기간 두 번째 저장도 같다(`(task, period)` 유일).
 * 저장과 같은 트랜잭션에 `PERIODIC_CHECK` 한 줄(after = 업무 · 대상 기간 · 결과 · 메모). 로그 점검은 여기로 오지 않는다(ip-guard 창구).
 * 계정 검토(13-259 ②)는 같은 트랜잭션 안에서 그 시점의 계정 건수를 세어 `counts` 에 함께 남긴다(계정 모듈의 `checkCounts` — core 는 모듈을 모른다).
 */
export async function createPeriodicCheck(
  ctx: Ctx, input: { task: string; period: string; result: CheckResult; memo: string; items?: CheckItemResult[]; reviewerId?: string }, now: Date = new Date(),
): Promise<void> {
  if (!isStoredCheckTask(input.task) || !canCheckTask(ctx, input.task)) throw new NotFound()
  const task: StoredCheckTask = input.task
  // 검토자(13-318 ② · 리뷰 R-270) — 직무 분리 보완 검토만, 그 업무는 필수
  const segregation = task === 'SEGREGATION_REVIEW'
  if (!segregation && input.reviewerId !== undefined) throw new Invalid(common.failed)
  if (segregation && !input.reviewerId) throw new Invalid(common.checks.segregation.reviewerRequired)
  const itemized = (ITEMIZED_CHECKS as readonly string[]).includes(task)
  if (!itemized && input.items) throw new Invalid(common.failed)
  // 자산마다의 결과(13-314 · 리뷰 R-266) — 한 줄이라도 이상 있음이면 전체 결과는 이상 있음으로 정하고, 위 메모는 묻지 않는다(줄 메모가 근거)
  const outcome = itemized ? itemsOutcome(input.items ?? []) : null
  if (outcome && 'bad' in outcome) throw new Invalid(outcome.why === 'required' ? common.reviewMemoRequired : common.reviewMemoTooLong)
  const forced = outcome && 'result' in outcome && outcome.result === 'ISSUE'
  let result: CheckResult = forced ? 'ISSUE' : input.result
  const bad = checkMemoError(forced ? 'OK' : input.result, input.memo)
  if (bad === 'required') throw new Invalid(common.reviewMemoRequired)
  if (bad === 'tooLong') throw new Invalid(common.reviewMemoTooLong)
  const today = kstToday(now)
  const memo = input.memo.trim() || null
  try {
    await prisma.$transaction(async (tx) => {
      const cycle = checkCycleOf(task, await mediaCycle(tx))
      const done = await tx.periodicCheck.findMany({
        where: { task, period: { in: periodsToRead(cycle, today) } }, select: { period: true },
      })
      const f = CHECK_FEATURE[task]
      const since = f ? (await featureOnSince([f])).get(f) ?? null : null
      const periods = new Set(done.map((d) => d.period))
      const sinceOn = checkTargetSince(cycle, today, periods, since)
      // 대상이 이번 기간 안에 생긴 업무는 화면과 같은 기간만 받는다(13-346 ③)
      const absent = (TARGETED_CHECKS as readonly string[]).includes(task)
        ? await tx.periodicCheckTarget.findUnique({ where: { task }, select: { lastAbsentAt: true } }) : null
      const target = sinceOn && absent ? checkTargetAfterAbsent(cycle, today, periods, sinceOn, kstToday(absent.lastAbsentAt)) : sinceOn
      if (!target || target.period !== input.period || done.some((d) => d.period === target.period)) throw new Conflict(common.reviewDone)
      // 직무 분리 보완 검토(13-318) — 그 반기를 같은 트랜잭션에서 다시 센다. 검토자는 재직 · 휴직 임직원 가운데 본인이 아닌 사람
      let reviewer: { id: string; name: string } | null = null
      if (segregation) {
        const [pick] = input.reviewerId ? await reviewerChoicesIn(tx, [input.reviewerId]) : []
        if (!pick || pick.id === ctx.personId) throw new Invalid(common.checks.segregation.reviewerBad)
        reviewer = { id: pick.id, name: pick.name }
      }
      const counts = segregation ? await segregationCountsIn(tx, target.period) : await runCheckCounts(task, tx, target.period)
      // 사고 대응 모의훈련(03-flows 26 · 13-343 ④) — 그 해 훈련이 0건이면 결과는 이상 있음으로 정하고 메모(개선 사항)는 필수. 화면도 잠그지만 서버가 정한다
      if (task === 'INCIDENT_DRILL_REVIEW' && (counts as { drills?: number } | null)?.drills === 0) {
        if (memo === null) throw new Invalid(common.reviewMemoRequired)
        result = 'ISSUE'
      }
      // 대상 자산 줄을 같은 트랜잭션에서 다시 읽어 화면이 보낸 줄과 맞춘다 — 더해지거나 빠졌으면 거절(03-flows 26 "보안시스템 정책 검토 줄")
      const want = itemized ? await checkItemsOf(task, tx, today) : null
      // 주기가 돌아온 설비가 0대면 기록할 것이 없다(13-317 ③ — 화면에도 버튼이 없다)
      if (want && want.length === 0) throw new Conflict(common.checks.securityTable.changed)
      let items: (CheckItem & { result: CheckResult; memo: string | null })[] | null = null
      if (want) {
        const got = new Map((input.items ?? []).map((it) => [it.assetId, it]))
        if (got.size !== want.length || (input.items ?? []).length !== want.length || want.some((w) => !got.has(w.assetId))) {
          throw new Conflict(common.checks.securityTable.changed)
        }
        items = want.map((w) => {
          const it = got.get(w.assetId)!
          // 화면용 title(kindTitle)은 남기지 않는다 — 기록은 자산번호 · 이름 · 종류 · 결과 · 메모(02-data-model `items`)
          return {
            assetId: w.assetId, assetNo: w.assetNo, name: w.name, ...(w.kind ? { kind: w.kind } : {}),
            result: it.result, memo: it.memo.trim() || null,
          }
        })
      }
      // 서버 OS 업데이트(13-312 · 리뷰 R-264) — 그 달 적용 기록을 완료 기록과 함께 남긴다(없으면 null). 완료는 막지 않는다
      const os = task === 'SERVER_OS_UPDATE' ? await latestOsUpdateFor(target.period, tx) : undefined
      const row = await tx.periodicCheck.create({
        data: {
          task, period: target.period, result, memo, checkedBy: ctx.userId, checkedAt: now,
          ...(counts ? { counts } : {}),
          ...(items ? { items } : {}),
          ...(reviewer ? { reviewerId: reviewer.id } : {}),
        },
      })
      // 완료 뒤 같은 트랜잭션에서 잇는 일(04-architecture `checkDone`) — 보호설비의 마지막 점검일을 완료일로(13-317 ②)
      if (items) await runCheckDone(task, tx, items, today)
      await writeChangeLog(tx, ctx, {
        entity: 'periodic_check', entityId: row.id, type: 'PERIODIC_CHECK',
        label: `${common.checks.task[task]} · ${periodLabel(target.period)}`, action: 'CREATE',
        after: {
          task, period: target.period, result, memo, ...(counts ?? {}), ...(items ? { items } : {}),
          ...(reviewer ? { reviewerId: reviewer.id, reviewer: reviewer.name } : {}),
          ...(os === undefined ? {} : { osFrom: os?.from ?? null, osTo: os?.to ?? null, osResult: os?.result ?? null }),
        },
      })
    })
  } catch (e) {
    if (typeof e === 'object' && e !== null && (e as { code?: string }).code === 'P2002') throw new Conflict(common.reviewDone)
    throw e
  }
}

/**
 * 자동 완료 기록(03-flows 26 "자동 완료", 03-decisions 13-385 · 리뷰 R-317) — 실사 회차 마감 · 구성도 새 버전 저장 · 교육 이수 가져오기(34)가
 * **부르는 쪽의 트랜잭션 안에서** 쓴다. 원 작업과 완료 기록이 한 경계다(절대 규칙 6). 올해(`currentPeriod`) 기록이 이미 있으면 아무것도 하지
 * 않고(덮지 않는다), 지난 기간 기록은 만들지 않는다. 남길 수 없는 사람이면(`canAutoCompleteCheck`) 남기지 않는다(원 작업은 그대로).
 * 결과 `OK`, 메모 없음, 점검자 = 원 작업을 한 계정, 건수는 직접 완료와 같은 세기(`runCheckCounts`), `via` = 출처.
 * 직접 기록과 동시에 저장되어 `(task, period)` 유일 제약에 걸려도 원 작업을 실패시키지 않는다 — `ON CONFLICT DO NOTHING`(createMany
 * skipDuplicates)로 넣어 트랜잭션이 깨지지 않게 한다. 변경 이력 `PERIODIC_CHECK` 의 `after.via` 에도 출처를 적는다.
 */
export async function completeCheckAutoIn(
  tx: Prisma.TransactionClient, ctx: Ctx, via: CheckVia, now: Date = new Date(),
): Promise<boolean> {
  if (!canAutoCompleteCheck(ctx, via)) return false
  const task = CHECK_VIA_TASK[via]
  const period = currentPeriod(checkCycleOf(task, await mediaCycle(tx)), kstToday(now))
  const done = await tx.periodicCheck.findUnique({ where: { task_period: { task, period } }, select: { id: true } })
  if (done) return false
  const counts = await runCheckCounts(task, tx, period)
  const id = crypto.randomUUID()
  const put = await tx.periodicCheck.createMany({
    data: [{ id, task, period, result: 'OK', memo: null, checkedBy: ctx.userId, checkedAt: now, via, ...(counts ? { counts } : {}) }],
    skipDuplicates: true,
  })
  if (put.count === 0) return false
  await writeChangeLog(tx, ctx, {
    entity: 'periodic_check', entityId: id, type: 'PERIODIC_CHECK',
    label: `${common.checks.task[task]} · ${periodLabel(period)}`, action: 'CREATE',
    after: { task, period, result: 'OK', memo: null, via, ...(counts ?? {}) },
  })
  return true
}
