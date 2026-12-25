// 보안 사고 신고와 판정(03-flows 8, 03-decisions 13-286 — 리뷰 R-240 에서 분실 처리를 넓힘). 층 2.
//
// 사고 상태는 자산(lifecycle 의 표)의 칸이다. 이 모듈은 자산을 직접 고치지 않는다 — 읽기는
// lifecycle.reads, 쓰기는 core/app/asset 의 changeIncident(상태 변경과 이력이 한 트랜잭션).

import { prisma } from '@/core/infra/db'
import { reposIn, unitOfWork } from '@/core/infra/prisma/asset-repo'
import type { UnitOfWork } from '@/core/domain/asset/repo'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canJudgeLoss, canReadLoss, canReportLost } from '@/core/domain/auth/policy'
import { Conflict, Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import { changeIncident } from '@/core/app/asset/incident'
import { notify } from '@/core/app/notify'
import { actorPersonIds, listAccountLabels } from '@/core/app/account/names'
import { findIncidentAsset, findIncidentReportTx, listAssetBriefs, listDrillAssetChoices, listAssetViolationsTx, listIncidentAssets, listIncidentEvents, listIncidentReportKinds } from '@/modules/lifecycle/reads'
import type { IncidentKind } from '@/core/domain/asset/types'
import type { Prisma } from '@prisma/client'
import { dayOf, dayToDate, kstToday, shiftDays } from '@/core/domain/day'
import { isFeatureOn } from '@/core/domain/features'
import { currentPeriod, elapsedMinutes, periodDeadline, periodStartDay } from '@/core/domain/periodic-check'
import { writeChangeLog } from '@/core/app/record/change-log'
import {
  canStartDrill, VIOLATION_RECENT_DAYS, kindCounts, openDays, violationActionProblem, violationDaysOf, violationDiff, violationKey, violationReviewCounts,
  type DetectedViolation, type ViolationAction, type ViolationKind, type ViolationReviewCounts,
} from './rules'
import { ko } from './locales/ko'
import { listPersonBriefsTx, listPersonViolationsTx, sameNameSubs } from '@/modules/directory/reads'
import type { DrillAssetChoiceDto, DrillRowDto, IncidentEventRowDto, IncidentRowDto, IncidentYearDto, ReportTargetDto, ViolationRowDto, ViolationTargetDto, ViolationsDto } from './dto'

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

/** 고를 수 있는 사유 — 비면 null(훈련 → 실제 변경, 03-flows 8) */
function optionalReasonOf(raw: string | null | undefined): string | null {
  const v = raw?.trim() ?? ''
  if (v.length > 200) throw new Invalid('사유는 200자까지입니다.')
  return v || null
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

// ── 사고 대응 모의훈련(03-flows 8 "훈련 신고의 자리와 규칙" · 26 "사고 대응 모의훈련 줄", 03-decisions 13-343 · 리뷰 R-289) ──────────────
// 훈련은 자산 칸(사고 상태 · 종류 · 운영 상태)과 자산 이력을 건드리지 않는다 — 기록은 `incident_drill` 과 변경 이력뿐이다.
// 올해 건수 줄 · 판정 대기 원 · 알림 · 최근 처리에서 빠진다(그 셋은 자산 칸 · 자산 이력을 읽어서 저절로 빠진다)

const drillOn = (ctx: Ctx) => isFeatureOn(ctx.features, 'incident-drill')
const DRILL_KINDS: readonly IncidentKind[] = ['LOSS', 'MALWARE', 'LEAK', 'CARRY', 'OTHER']
/** 확인 항목 수 — 화면 목록(locales `checklist`)과 같은 수. 판정 때 함께 남긴다 */
const checksOf = (kind: IncidentKind) => ko.checklist[kind]?.length ?? 0

/** 훈련 신고의 자산 후보(13-362 부품) — 볼 수 있는 폐기 전 자산. 기능이 꺼졌거나 신고 목록을 못 보면 404 */
export async function listDrillAssets(ctx: Ctx, q: string): Promise<DrillAssetChoiceDto[]> {
  if (!canStartDrill(ctx)) throw new NotFound()
  const rows = await listDrillAssetChoices(ctx, q, 20)
  return rows.map((r) => ({ id: r.id, name: r.name, code: r.assetNo, orgName: r.sub, status: 'ACTIVE' as const }))
}

/**
 * 훈련 신고 — 자산을 고르면 그 자산이 이 사람에게 보이고 폐기 전이어야 하고, 신고 목록을 못 보는 사람은 실제 신고처럼 자기 자산만(03-flows 8 ①).
 * 자산 없이는 신고 목록을 보는 사람만(②). 자산 상태는 그대로, 알리지 않는다
 */
export async function reportDrill(ctx: Ctx, input: { assetId?: string | null; reason: string; kind?: IncidentKind }): Promise<void> {
  if (!drillOn(ctx)) throw new NotFound()
  const note = reasonOf(input.reason)
  const kind = input.kind ?? 'LOSS'
  let asset: { id: string; assetNo: string } | null = null
  if (input.assetId) {
    const a = await findIncidentAsset(ctx, input.assetId)
    if (!a || a.opStatus === 'DISPOSED') throw new NotFound()
    if (!canReadLoss(ctx) && !canReportLost(ctx, { holderId: a.holderId ?? null })) throw new NotFound()
    asset = { id: a.id, assetNo: a.assetNo }
  } else if (!canReadLoss(ctx)) {
    throw new NotFound()
  }
  await prisma.$transaction(async (tx) => {
    const row = await tx.incidentDrill.create({
      data: { kind, assetId: asset?.id ?? null, reportNote: note, reportedBy: ctx.userId },
      select: { id: true, reportedAt: true },
    })
    await writeChangeLog(tx, ctx, {
      entity: 'incident_drill', entityId: row.id, type: 'INCIDENT_DRILL_REPORT', action: 'CREATE',
      label: `${ko.incidentKind[kind]} · ${asset?.assetNo ?? ko.drill.noAsset}`,
      after: { kind, assetId: asset?.id ?? null, assetNo: asset?.assetNo ?? null, reportNote: note },
    })
  })
}

/** 판정 — 확정 · 종결 모두 사유를 받는다. 체크한 확인 항목 수와 항목 수를 함께 남긴다(덜 끝내도 판정할 수 있다). 자산 상태는 그대로 */
export async function recordDrillJudgment(
  ctx: Ctx, input: { id: string; result: 'CONFIRMED' | 'DISMISSED'; reason: string; version: number; checksDone: number }, now: Date = new Date(),
): Promise<void> {
  if (!drillOn(ctx)) throw new NotFound()
  requireJudge(ctx)
  const note = reasonOf(input.reason)
  await prisma.$transaction(async (tx) => {
    const d = await tx.incidentDrill.findUnique({ where: { id: input.id }, select: { id: true, kind: true, result: true, switchedAt: true, version: true, asset: { select: { assetNo: true } } } })
    if (!d) throw new NotFound()
    // 실제 사고로 바꾼 훈련도 판정하지 않는다 — 그 판정은 실제 신고 쪽에서
    if (d.result || d.switchedAt) throw new Conflict(ko.drill.judgedAlready)
    const total = checksOf(d.kind)
    if (!Number.isInteger(input.checksDone) || input.checksDone < 0 || input.checksDone > total) throw new Invalid(ko.failed)
    const done = await tx.incidentDrill.updateMany({
      where: { id: d.id, version: input.version, result: null, switchedAt: null },
      data: { result: input.result, judgeNote: note, judgedBy: ctx.userId, judgedAt: now, checksDone: input.checksDone, checksTotal: total, version: { increment: 1 } },
    })
    if (done.count !== 1) throw new Conflict(ko.stale)
    await writeChangeLog(tx, ctx, {
      entity: 'incident_drill', entityId: d.id, type: 'INCIDENT_DRILL_JUDGE', action: 'UPDATE',
      label: `${ko.incidentKind[d.kind]} · ${d.asset?.assetNo ?? ko.drill.noAsset}`,
      before: { result: null },
      after: { result: input.result, judgeNote: note, checksDone: input.checksDone, checksTotal: total },
    })
  })
}

/** 받은 tx 안에서 도는 작업 단위 — 자산 사고 상태 변경(core)과 훈련 줄 · 변경 이력을 한 트랜잭션에 둔다(절대 규칙 6) */
const inTx = (tx: Prisma.TransactionClient): UnitOfWork => ({ run: (fn) => fn(reposIn(tx)) })

/**
 * 훈련 → 실제(03-flows 8 "훈련 ↔ 실제 변경의 처리", 13-368 ⑤) — 판정 전 · 자산을 고른 훈련만. 자산은 실제 신고와 같이 분실 의심이 되고(이력 `LOST_REPORT`,
 * 사유는 훈련 신고 사유), 훈련 줄은 `switchedAt` 이 차서 목록 · 점검 표에서 빠진다. 커밋 뒤 실제 신고와 같은 알림
 */
export async function recordDrillToReal(ctx: Ctx, input: { id: string; version: number; reason?: string | null }): Promise<void> {
  if (!drillOn(ctx)) throw new NotFound()
  requireJudge(ctx)
  const reason = optionalReasonOf(input.reason)
  const d = await prisma.incidentDrill.findUnique({ where: { id: input.id }, select: { id: true, kind: true, assetId: true, reportNote: true, result: true, switchedAt: true } })
  if (!d) throw new NotFound()
  if (d.result || d.switchedAt) throw new Conflict(ko.drill.judgedAlready)
  if (!d.assetId) throw new Invalid(ko.drill.toRealNoAsset)
  const a = await findIncidentAsset(ctx, d.assetId)
  if (!a || a.opStatus === 'DISPOSED') throw new NotFound()
  if (a.incidentStatus !== 'NONE') throw new Conflict(ko.drill.toRealBusy)
  await prisma.$transaction(async (tx) => {
    const done = await tx.incidentDrill.updateMany({
      where: { id: d.id, version: input.version, result: null, switchedAt: null },
      data: { switchedAt: new Date(), version: { increment: 1 } },
    })
    if (done.count !== 1) throw new Conflict(ko.stale)
    await changeIncident(inTx(tx), { assetId: a.id, action: 'REPORT', actorId: ctx.userId, note: d.reportNote, source: 'ui', kind: d.kind, version: a.version })
    await writeChangeLog(tx, ctx, {
      entity: 'incident_drill', entityId: d.id, type: 'INCIDENT_DRILL_TO_REAL', action: 'UPDATE',
      label: `${ko.incidentKind[d.kind]} · ${a.assetNo}`,
      before: { switched: false },
      after: { switched: true, assetNo: a.assetNo, ...(reason ? { reason } : {}) },
    })
  })
  const asset = `${a.assetNo} ${a.name}`
  await notify({
    kind: 'LOST_REPORTED', href: '/incidents',
    title: ko.notifyTitle(ko.incidentKind[d.kind]!, asset),
    body: ko.notifyBody(ko.incidentKind[d.kind]!, asset, d.reportNote),
    targetId: a.id,
  })
}

/**
 * 실제 → 훈련(03-flows 8 "훈련 ↔ 실제 변경의 처리", 13-368 ⑤) — 사람이 올린 신고(분실 의심)만, 사유 필수. 자산 사고 상태를 신고 전으로 돌리고(이력 `LOST_TO_DRILL`,
 * 할 일 알림 처리 완료), 원래 신고의 시각 · 계정 · 사유 · 종류로 훈련 줄을 만든다. 변경 이력 한 줄에 "자산 상태 되돌림"
 */
export async function recordRealToDrill(ctx: Ctx, input: { assetId: string; version: number; reason: string }): Promise<void> {
  if (!drillOn(ctx)) throw new NotFound()
  requireJudge(ctx)
  const reason = reasonOf(input.reason)
  const a = await findIncidentAsset(ctx, input.assetId)
  if (!a) throw new NotFound()
  if (a.incidentStatus !== 'SUSPECT_LOST') throw new Conflict(ko.drill.toDrillNotReport)
  await prisma.$transaction(async (tx) => {
    const report = await findIncidentReportTx(tx, a.id)
    if (!report) throw new Conflict(ko.drill.toDrillNotReport)
    const kind = a.incidentKind ?? report.kind
    await changeIncident(inTx(tx), { assetId: a.id, action: 'TO_DRILL', actorId: ctx.userId, note: reason, source: 'ui', version: input.version })
    const row = await tx.incidentDrill.create({
      data: { kind, assetId: a.id, reportNote: report.note ?? reason, reportedBy: report.actorId ?? ctx.userId, reportedAt: report.at },
      select: { id: true },
    })
    await writeChangeLog(tx, ctx, {
      entity: 'incident_drill', entityId: row.id, type: 'INCIDENT_DRILL_FROM_REAL', action: 'CREATE',
      label: `${ko.incidentKind[kind]} · ${a.assetNo} · ${ko.drill.assetReverted}`,
      before: { incidentStatus: 'SUSPECT_LOST' },
      after: { incidentStatus: 'NONE', kind, assetNo: a.assetNo, reason },
    })
  })
}

/** 판정 대기 표의 훈련 행 — 판정 전 훈련, 신고 순(최근이 위). 기능이 꺼졌으면 빈 목록 */
export async function listOpenDrills(ctx: Ctx, filter: { kind?: IncidentKind | null } = {}): Promise<DrillRowDto[]> {
  requireRead(ctx)
  if (!drillOn(ctx)) return []
  const rows = await prisma.incidentDrill.findMany({
    where: { result: null, switchedAt: null, ...(filter.kind ? { kind: filter.kind } : {}) },
    select: { id: true, kind: true, assetId: true, reportNote: true, reportedAt: true, version: true },
    orderBy: { reportedAt: 'desc' }, take: 200,
  })
  const briefs = await listAssetBriefs(ctx, rows.map((r) => r.assetId).filter((x): x is string => Boolean(x)))
  return rows.map((r) => {
    const a = r.assetId ? briefs.get(r.assetId) : undefined
    return {
      id: r.id, kind: r.kind, version: r.version, reportNote: r.reportNote, reportedAt: r.reportedAt.toISOString(),
      asset: a ? { id: a.id, assetNo: a.assetNo, name: a.name } : null,
      checksTotal: checksOf(r.kind),
    }
  })
}

/**
 * 정기 점검 "사고 대응 모의훈련" 건수(04-architecture `checkCounts`, 03-flows 26) — 받은 `tx` 로만. 그 해(한국 날짜)에 신고된 훈련의 수 · 판정한 수 ·
 * 판정한 훈련의 걸린 시간 합(분)과 표의 줄(신고 순)
 */
export async function countDrillReviewTx(tx: Prisma.TransactionClient, period: string, now: Date = new Date()): Promise<{
  drills: number; judged: number; minutes: number
  rows: { kind: IncidentKind; reportedAt: string; judgedAt: string | null; checksDone: number | null; checksTotal: number | null }[]
}> {
  const p = period || currentPeriod('YEARLY', kstToday(now))
  const from = new Date(`${periodStartDay('YEARLY', p)}T00:00:00+09:00`)
  const to = new Date(`${Number(p.slice(0, 4)) + 1}-01-01T00:00:00+09:00`)
  const rows = await tx.incidentDrill.findMany({
    where: { reportedAt: { gte: from, lt: to }, switchedAt: null },
    select: { kind: true, reportedAt: true, judgedAt: true, checksDone: true, checksTotal: true },
    orderBy: { reportedAt: 'asc' },
  })
  const judged = rows.filter((r) => r.judgedAt)
  return {
    drills: rows.length, judged: judged.length,
    minutes: judged.reduce((s, r) => s + elapsedMinutes(r.reportedAt, r.judgedAt!), 0),
    rows: rows.filter((r) => DRILL_KINDS.includes(r.kind)).map((r) => ({
      kind: r.kind, reportedAt: r.reportedAt.toISOString(), judgedAt: r.judgedAt?.toISOString() ?? null,
      checksDone: r.checksDone, checksTotal: r.checksTotal,
    })),
  }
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
