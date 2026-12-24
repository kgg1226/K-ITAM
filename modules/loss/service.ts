// 보안 사고 신고와 판정(03-flows 8, 03-decisions 13-286 — 리뷰 R-240 에서 분실 처리를 넓힘). 층 2.
//
// 사고 상태는 자산(lifecycle 의 표)의 칸이다. 이 모듈은 자산을 직접 고치지 않는다 — 읽기는
// lifecycle.reads, 쓰기는 core/app/asset 의 changeIncident(상태 변경과 이력이 한 트랜잭션).

import { prisma } from '@/core/infra/db'
import { unitOfWork } from '@/core/infra/prisma/asset-repo'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canJudgeLoss, canReadLoss, canReportLost } from '@/core/domain/auth/policy'
import { Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import { changeIncident } from '@/core/app/asset/incident'
import { notify } from '@/core/app/notify'
import { actorPersonIds, listAccountLabels } from '@/core/app/account/names'
import { findIncidentAsset, listAssetBriefs, listAssetViolationsTx, listIncidentAssets, listIncidentEvents, listIncidentReportKinds } from '@/modules/lifecycle/reads'
import type { IncidentKind } from '@/core/domain/asset/types'
import type { Prisma } from '@prisma/client'
import { dayOf, dayToDate, kstToday, shiftDays } from '@/core/domain/day'
import { isFeatureOn } from '@/core/domain/features'
import { currentPeriod, periodDeadline, periodStartDay } from '@/core/domain/periodic-check'
import { writeChangeLog } from '@/core/app/record/change-log'
import {
  VIOLATION_RECENT_DAYS, kindCounts, openDays, violationActionProblem, violationDaysOf, violationDiff, violationKey, violationReviewCounts,
  type DetectedViolation, type ViolationAction, type ViolationKind, type ViolationReviewCounts,
} from './rules'
import { ko } from './locales/ko'
import { listPersonBriefsTx, listPersonViolationsTx, sameNameSubs } from '@/modules/directory/reads'
import type { IncidentEventRowDto, IncidentRowDto, IncidentYearDto, ReportTargetDto, ViolationRowDto, ViolationTargetDto, ViolationsDto } from './dto'

/** 신고 목록은 `loss` 조회(05-questions U3-9). 권한이 없으면 404 — 화면이 있다는 것도 드러내지 않는다(07-permissions). */
function requireRead(ctx: Ctx) {
  if (!canReadLoss(ctx)) throw new NotFound()
}

/** 판정 · 종결은 `loss` 수정. 목록을 못 보는 사람에게는 404, 목록만 보는 사람에게는 403. */
function requireJudge(ctx: Ctx) {
  requireRead(ctx)
  if (!canJudgeLoss(ctx)) throw new Forbidden()
}

/** 사유. 판정 사유에 무엇을 했는지 적는다 — 체크리스트 상태를 따로 저장하지 않는다(03-flows 8). */
function reasonOf(raw: string | null | undefined): string {
  const v = raw?.trim() ?? ''
  if (!v) throw new Invalid('사유를 적어야 합니다.')
  if (v.length > 200) throw new Invalid('사유는 200자까지입니다.')
  return v
}

/** 수행자 표시. `user` 는 core 소유라 창구로 읽는다(R-12). */
const actorNames = (ids: (string | null)[]) => listAccountLabels(ids)

// ── 신고 (확인 1: 사용자 재확인) ─────────────────────────

/** 신고할 수 있는 자산인가. 아니면 404 — 남의 자산이 있다는 것도 드러내지 않는다. */
async function reportable(ctx: Ctx, assetId: string) {
  const a = await findIncidentAsset(ctx, assetId)
  // 사용자가 이 사람에게 숨김이면 id 가 오지 않는다 — 남의 자산이라는 뜻이므로 비어 있는 것으로 판정한다(U4-3).
  if (!a || !canReportLost(ctx, { holderId: a.holderId ?? null }) || a.incidentStatus !== 'NONE' || a.opStatus === 'DISPOSED') {
    throw new NotFound()
  }
  return a
}

/** 신고 확인 화면에 다시 보여 줄 자산. */
export async function getReportTarget(ctx: Ctx, assetId: string): Promise<ReportTargetDto> {
  const a = await reportable(ctx, assetId)
  return {
    assetId: a.id, assetNo: a.assetNo, name: a.name, holderName: a.holderName ?? null,
    ...('holderId' in a ? { holderId: a.holderId } : {}),
  }
}

export async function reportLoss(ctx: Ctx, input: { assetId: string; reason: string; kind?: IncidentKind }): Promise<void> {
  const a = await reportable(ctx, input.assetId)
  const note = reasonOf(input.reason)
  const kind = input.kind ?? 'LOSS'
  await changeIncident(unitOfWork, {
    assetId: a.id, action: 'REPORT', actorId: ctx.userId, note, source: 'ui', kind,
  })
  // 커밋 뒤에 알린다 — 알림 실패가 신고를 되돌리지 않게(04-architecture "트랜잭션 경계").
  const asset = `${a.assetNo} ${a.name}`
  await notify({
    kind: 'LOST_REPORTED',
    href: '/incidents',
    title: ko.notifyTitle(ko.incidentKind[kind]!, asset),
    body: ko.notifyBody(ko.incidentKind[kind]!, asset, note),
    targetId: a.id,
  })
}

// ── 판정 (확인 2: 관리자) ─────────────────────────────────

/** 올해(한국 날짜) 1월 1일 0시부터 내년 1월 1일 0시 — 값 줄의 기간 */
function kstYear(): { year: string; from: Date; to: Date } {
  const year = kstToday().slice(0, 4)
  return { year, from: new Date(`${year}-01-01T00:00:00+09:00`), to: new Date(`${Number(year) + 1}-01-01T00:00:00+09:00`) }
}

export async function listIncidents(ctx: Ctx, filter: { kind?: IncidentKind | null } = {}): Promise<{
  awaiting: IncidentRowDto[]
  lost: IncidentRowDto[]
  recent: IncidentEventRowDto[]
  year: IncidentYearDto
}> {
  requireRead(ctx)
  const y = kstYear()
  const [assets, allEvents, yearKinds] = await Promise.all([
    listIncidentAssets(ctx), listIncidentEvents(ctx, 100), listIncidentReportKinds(ctx, y.from, y.to),
  ])
  // "종류" 선택 칸 — 판정 대기 표 · 최근 처리에 건다(분실로 확정한 자산 표는 분실뿐이라 걸지 않는다)
  const kindOk = (k: IncidentKind | null) => !filter.kind || k === filter.kind
  const events = allEvents.filter((e) => kindOk(e.kind))
  // 자산마다 지금 상태가 된 가장 최근 사건 — 신고 사유나 실사 승격을 함께 보여 준다
  const cause = new Map<string, (typeof events)[number]>()
  for (const e of events) {
    if ((e.type === 'LOST_REPORT' || e.type === 'AUDIT_ESCALATE') && !cause.has(e.assetId)) cause.set(e.assetId, e)
  }
  const recent = events.slice(0, 30)
  const awaiting = assets.filter((a) => (a.incidentStatus === 'SUSPECT_LOST' || a.incidentStatus === 'INVESTIGATING') && kindOk(a.incidentKind))
  const shownActor = (e: (typeof events)[number]) => e.source !== 'system' && e.actorId
  const [names, persons] = await Promise.all([
    actorNames(events.map((e) => e.actorId)),
    actorPersonIds(recent.map((e) => (shownActor(e) ? e.actorId : null))),
  ])
  // 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) — 판정을 기다리는 표의 사용자(이름이 보일 때만 — 숨김과 없음이 둘 다 null 이라
  // `holderId` 칸이 있는지로 가른다)와 최근 기록의 수행자(이어진 임직원이 있을 때만)
  const subs = await sameNameSubs(ctx, [...awaiting.map((a) => ('holderId' in a ? a.holderId : null)), ...persons.values()])
  const row = (a: (typeof assets)[number], withSub: boolean): IncidentRowDto => ({
    assetId: a.id,
    assetNo: a.assetNo,
    name: a.name,
    // `asset.holder` 가 숨김이면 lifecycle 이 빼서 준다(loss 조회만 받은 사람) — 화면은 "—" 로 그린다
    holderName: a.holderName ?? null,
    ...('holderId' in a ? { holderId: a.holderId } : {}),
    ...(withSub && 'holderId' in a && a.holderId && subs.has(a.holderId) ? { holderSub: subs.get(a.holderId)! } : {}),
    incidentStatus: a.incidentStatus as IncidentRowDto['incidentStatus'],
    kind: a.incidentKind ?? 'LOSS',
    auditUnchecked: a.auditUnchecked,
    highConfidentiality: a.ciaC >= 3,
    version: a.version,
    reportedAt: cause.get(a.id)?.at ?? null,
    reportNote: cause.get(a.id)?.note ?? null,
  })
  const actorSubOf = (e: (typeof events)[number]) => {
    const pid = shownActor(e) ? persons.get(e.actorId!) : undefined
    return pid && subs.has(pid) ? { actorSub: subs.get(pid)! } : {}
  }
  return {
    awaiting: awaiting.map((a) => row(a, true)),
    // 분실 확정 표는 사용자 칸이 없다 — 보조 글도 싣지 않는다
    lost: assets.filter((a) => a.incidentStatus === 'LOST').map((a) => row(a, false)),
    recent: recent.map((e) => ({
      id: e.id, at: e.at, assetId: e.assetId, assetNo: e.assetNo,
      type: e.type as IncidentEventRowDto['type'], note: e.note, kind: e.kind,
      actor: e.source === 'system' ? null : (e.actorId ? names.get(e.actorId) ?? null : null),
      ...actorSubOf(e),
    })),
    year: { year: y.year, counts: kindCounts(yearKinds) },
  }
}

/**
 * 오늘 할 일의 "판정 대기" 카드(screens.md "대시보드", 단계 U-7 · 13-286 ②) — 판정을 기다리는 사고(분실 의심 · 조사 중 — 분실 외 종류 포함)와 그 가운데
 * 아직 조사를 시작하지 않은(분실 의심) 수. 확정된 분실(`LOST`)은 폐기를 기다리는 것이라 세지 않는다.
 */
export async function countOpenIncidents(ctx: Ctx): Promise<{ open: number; notStarted: number }> {
  requireRead(ctx)
  const assets = await listIncidentAssets(ctx)
  const open = assets.filter((a) => a.incidentStatus === 'SUSPECT_LOST' || a.incidentStatus === 'INVESTIGATING')
  return { open: open.length, notStarted: open.filter((a) => a.incidentStatus === 'SUSPECT_LOST').length }
}

/** 확정 — 분실 의심·조사 중에서. 분실은 분실(LOST)로, 다른 종류는 "조치 완료" 로 없음으로 돌아간다(03-flows 8). */
export async function confirmLoss(
  ctx: Ctx,
  input: { assetId: string; reason: string; version: number },
): Promise<void> {
  requireJudge(ctx)
  await changeIncident(unitOfWork, {
    assetId: input.assetId, action: 'CONFIRM', actorId: ctx.userId,
    note: reasonOf(input.reason), source: 'ui', version: input.version,
  })
}

/** 종결 — 오탐·정상 종결, 그리고 분실 확정 뒤 되찾음. 기록은 남는다. */
export async function dismissLoss(
  ctx: Ctx,
  input: { assetId: string; reason: string; version: number },
): Promise<void> {
  requireJudge(ctx)
  await changeIncident(unitOfWork, {
    assetId: input.assetId, action: 'DISMISS', actorId: ctx.userId,
    note: reasonOf(input.reason), source: 'ui', version: input.version,
  })
}

// ── 보안 위반 조치(03-flows 46 · 26 "보안 위반 조치 검토 줄", 03-decisions 13-325 · 리뷰 R-277) ──────────────

const violationOn = (ctx: Ctx) => isFeatureOn(ctx.features, 'violation-action')
/** 조치 필요 기준 일수 — 설치처 설정값(05-operations `VIOLATION_ACTION_DAYS`) */
const violationDays = (): number => violationDaysOf(process.env.VIOLATION_ACTION_DAYS)
/** 화면 보조 줄의 기준 일수 — 설정값이라 권한 판정 없음 */
export const getViolationDays = violationDays

/** 지금 위반인 대상 — 자산 쪽은 lifecycle, 사람 쪽은 directory 가 받은 `tx` 로 읽는다. PC 관리 프로그램 연동이 없으면 `ENDPOINT` 를 보지 않는다(`skip`) */
async function detectViolationsTx(tx: Prisma.TransactionClient, today: string): Promise<{ found: DetectedViolation[]; skip: Set<string> }> {
  const [assets, people] = await Promise.all([listAssetViolationsTx(tx, today), listPersonViolationsTx(tx, today)])
  const next = (day: string) => shiftDays(day, 1)
  const found: DetectedViolation[] = [
    ...assets.carry.map((a) => ({ kind: 'CARRY_OVERDUE' as const, assetId: a.assetId, personId: null, detectedOn: next(a.due) })),
    ...assets.loan.map((a) => ({ kind: 'LOAN_OVERDUE' as const, assetId: a.assetId, personId: null, detectedOn: next(a.due) })),
    ...(assets.endpoint ?? []).map((id) => ({ kind: 'ENDPOINT' as const, assetId: id, personId: null, detectedOn: today })),
    ...people.map((p) => ({ kind: 'PLEDGE_TRAINING' as const, assetId: null, personId: p.personId, detectedOn: today })),
  ]
  return { found, skip: new Set(assets.endpoint === null ? ['ENDPOINT'] : []) }
}

/**
 * 작업 `violation-sync`(30분마다, 05-operations · 03-flows 46 "수집") — 지금 위반인 대상마다 열린 줄이 없으면 만들고, 풀린 대상의 열린 줄은 닫는다.
 * 한 트랜잭션. 판정 기록이라 변경 이력에 남기지 않는다(`periodic_check_target` 과 같다). 기능이 꺼져 있으면 작업이 돌지 않는다(`slot.jobs` 의 `feature`)
 */
export async function runViolationSync(now: Date = new Date()): Promise<{ opened: number; closed: number }> {
  const today = kstToday(now)
  return prisma.$transaction(async (tx) => {
    const { found, skip } = await detectViolationsTx(tx, today)
    const open = await tx.violationCase.findMany({ where: { resolvedAt: null }, select: { id: true, openKey: true, kind: true } })
    const diff = violationDiff(found, open.map((o) => ({ id: o.id, openKey: o.openKey ?? '', kind: o.kind })), skip)
    if (diff.close.length > 0) {
      await tx.violationCase.updateMany({ where: { id: { in: diff.close } }, data: { resolvedAt: now, openKey: null } })
    }
    if (diff.open.length > 0) {
      await tx.violationCase.createMany({
        data: diff.open.map((d) => ({
          kind: d.kind, assetId: d.assetId, personId: d.personId, openKey: violationKey(d), detectedOn: dayToDate(d.detectedOn),
        })),
        skipDuplicates: true,
      })
    }
    return { opened: diff.open.length, closed: diff.close.length }
  })
}

type CaseRow = Awaited<ReturnType<typeof caseRows>>[number]
const caseRows = (where: Prisma.ViolationCaseWhereInput) => prisma.violationCase.findMany({
  where, orderBy: [{ detectedOn: 'asc' }, { createdAt: 'asc' }],
  select: { id: true, kind: true, assetId: true, personId: true, detectedOn: true, resolvedAt: true, action: true, actionOn: true, memo: true },
  take: 500,
})

/** 줄의 대상 칸 — 자산은 lifecycle 의 목록용 모양(사용자 이름은 공개 범위대로), 사람은 이름 · 조직 */
async function caseTargets(ctx: Ctx, rows: readonly CaseRow[], today: string): Promise<(r: CaseRow) => ViolationTargetDto> {
  const assetIds = rows.flatMap((r) => (r.assetId ? [r.assetId] : []))
  const personIds = rows.flatMap((r) => (r.personId ? [r.personId] : []))
  const [assets, people, lapses] = await Promise.all([
    listAssetBriefs(ctx, assetIds),
    listPersonBriefsTx(prisma, personIds),
    personIds.length > 0 ? listPersonViolationsTx(prisma, today) : Promise.resolve([]),
  ])
  const person = new Map(people.map((p) => [p.id, p]))
  const lapse = new Map(lapses.map((l) => [l.personId, l]))
  return (r) => {
    if (r.assetId) {
      const a = assets.get(r.assetId)
      return {
        type: 'asset', assetId: r.assetId, assetNo: a?.assetNo ?? '—', holderName: a?.holderName ?? null,
        ...(a && 'holderId' in a ? { holderId: a.holderId ?? null } : {}),
      }
    }
    const p = person.get(r.personId!)
    const l = lapse.get(r.personId!)
    return {
      type: 'person', personId: r.personId!, name: p?.name ?? '—', org: p?.org ?? null,
      reasons: [...(l?.pledge ? ['pledge' as const] : []), ...(l?.training ? ['training' as const] : [])],
    }
  }
}

/** "조치 필요" 탭(03-flows 46 "탭") — 기준 일수를 채운 열린 줄(해당 없음 제외)과 최근 처리(90일 안에 닫힌 줄 · 해당 없음으로 닫은 줄) */
export async function listViolations(
  ctx: Ctx, filter: { kind?: ViolationKind | null; from?: string | null; to?: string | null } = {}, now: Date = new Date(),
): Promise<ViolationsDto> {
  if (!violationOn(ctx)) throw new NotFound()
  requireRead(ctx)
  const today = kstToday(now)
  const days = violationDays()
  // 주소 조건(13-360 ④) — 종류와 탐지일 범위(반기 완료 창 "보기 →"), 두 표 모두에 건다
  const range = filter.from || filter.to
    ? { detectedOn: { ...(filter.from ? { gte: dayToDate(filter.from) } : {}), ...(filter.to ? { lte: dayToDate(filter.to) } : {}) } } : {}
  const kind = filter.kind ? { kind: filter.kind } : {}
  const since = new Date(now.getTime() - VIOLATION_RECENT_DAYS * 86_400_000)
  const [open, closed] = await Promise.all([
    caseRows({ ...kind, resolvedAt: null, AND: [{ detectedOn: { lte: dayToDate(shiftDays(today, -days)) } }, range] }),
    caseRows({ ...kind, ...range, OR: [{ resolvedAt: { gte: since } }, { resolvedAt: null, action: 'NOT_APPLICABLE' }] }),
  ])
  const due = open.filter((r) => r.action !== 'NOT_APPLICABLE')
  const target = await caseTargets(ctx, [...due, ...closed], today)
  const row = (r: CaseRow): ViolationRowDto => {
    const detectedOn = dayOf(r.detectedOn)!
    return {
      id: r.id, kind: r.kind, target: target(r), detectedOn, days: openDays(detectedOn, today),
      action: r.action, actionOn: dayOf(r.actionOn), memo: r.memo,
      closed: r.resolvedAt ? { how: 'RESOLVED', on: kstToday(r.resolvedAt) } : r.action === 'NOT_APPLICABLE' ? { how: 'NOT_APPLICABLE', on: dayOf(r.actionOn)! } : null,
    }
  }
  const recent = closed.map(row).sort((a, b) => (b.closed!.on > a.closed!.on ? 1 : b.closed!.on < a.closed!.on ? -1 : 0))
  return { days, today, open: due.map(row), recent, canAct: canJudgeLoss(ctx) }
}

/** 오늘 할 일 "조치 필요 n건"(03-flows 46) — 탭 표의 줄 수. 기능이 꺼졌거나 보안 사고 조회가 없으면 0 */
export async function countViolations(ctx: Ctx, now: Date = new Date()): Promise<number> {
  if (!violationOn(ctx) || !canReadLoss(ctx)) return 0
  const cutoff = dayToDate(shiftDays(kstToday(now), -violationDays()))
  return prisma.violationCase.count({
    where: { resolvedAt: null, detectedOn: { lte: cutoff }, OR: [{ action: null }, { action: { not: 'NOT_APPLICABLE' } }] },
  })
}

/** 조치 기록(03-flows 46 "조치 기록") — `loss` 수정. 열린 줄만. 줄의 조치 칸을 바꾸고 같은 트랜잭션에 변경 이력 `VIOLATION_ACTION` */
export async function recordViolationAction(
  ctx: Ctx, id: string, input: { action: string; actionOn: string; memo?: string | null }, now: Date = new Date(),
): Promise<void> {
  if (!violationOn(ctx)) throw new NotFound()
  requireJudge(ctx)
  const today = kstToday(now)
  const memo = input.memo?.trim() ?? ''
  await prisma.$transaction(async (tx) => {
    const c = await tx.violationCase.findUnique({
      where: { id }, select: { id: true, kind: true, assetId: true, personId: true, detectedOn: true, resolvedAt: true, action: true, actionOn: true, memo: true },
    })
    if (!c) throw new NotFound()
    if (c.resolvedAt) throw new Invalid(ko.violation.closedAlready)
    const bad = violationActionProblem({ action: input.action, actionOn: input.actionOn, memo }, dayOf(c.detectedOn)!, today)
    if (bad) throw new Invalid(ko.violation.problem[bad])
    const after = { action: input.action as ViolationAction, actionOn: input.actionOn, memo: memo || null }
    await tx.violationCase.update({
      where: { id }, data: { action: after.action, actionOn: dayToDate(after.actionOn), memo: after.memo, actedBy: ctx.userId, actedAt: now },
    })
    const subject = c.assetId
      ? (await listAssetBriefs(ctx, [c.assetId])).get(c.assetId)?.assetNo ?? '—'
      : (await listPersonBriefsTx(tx, [c.personId!]))[0]?.name ?? '—'
    await writeChangeLog(tx, ctx, {
      entity: 'violation_case', entityId: id, type: 'VIOLATION_ACTION', action: 'UPDATE',
      label: `${ko.violationKind[c.kind]} · ${subject}`,
      before: c.action ? { action: c.action, actionOn: dayOf(c.actionOn), memo: c.memo } : null,
      after,
    })
  })
}

/**
 * 정기 점검 "보안 위반 조치 검토" 건수(04-architecture `checkCounts`, 03-flows 26 "세는 범위") — 받은 `tx` 로만. 그 반기에 탐지되어 기준 일수를 채운 줄의
 * 종류별 탐지 · 조치 수
 */
export async function countViolationReviewTx(tx: Prisma.TransactionClient, period: string, now: Date = new Date()): Promise<ViolationReviewCounts> {
  const today = kstToday(now)
  const p = period || currentPeriod('HALF', today)
  const from = periodStartDay('HALF', p)
  const to = periodDeadline('HALF', p)
  const rows = await tx.violationCase.findMany({
    where: { detectedOn: { gte: dayToDate(from), lte: dayToDate(to) } }, select: { kind: true, detectedOn: true, resolvedAt: true, action: true },
  })
  return violationReviewCounts(
    rows.map((r) => ({ kind: r.kind, detectedOn: dayOf(r.detectedOn)!, resolvedOn: r.resolvedAt ? kstToday(r.resolvedAt) : null, action: r.action })),
    from, to, today, violationDays(),
  )
}
