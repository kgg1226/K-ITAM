// 분실 신고와 판정(03-flows 8). 층 2.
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
import { findIncidentAsset, listIncidentAssets, listIncidentEvents } from '@/modules/lifecycle/reads'
import { sameNameSubs } from '@/modules/directory/reads'
import type { IncidentEventRowDto, IncidentRowDto, ReportTargetDto } from './dto'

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

export async function reportLoss(ctx: Ctx, input: { assetId: string; reason: string }): Promise<void> {
  const a = await reportable(ctx, input.assetId)
  const note = reasonOf(input.reason)
  await changeIncident(unitOfWork, {
    assetId: a.id, action: 'REPORT', actorId: ctx.userId, note, source: 'ui',
  })
  // 커밋 뒤에 알린다 — 알림 실패가 신고를 되돌리지 않게(04-architecture "트랜잭션 경계").
  await notify({
    kind: 'LOST_REPORTED',
    href: '/incidents',
    title: `분실 신고 — ${a.assetNo} ${a.name}`,
    body: `${a.assetNo} ${a.name} 이(가) 분실 의심으로 신고되었습니다. 사유: ${note}\n분실 처리 화면에서 체크리스트를 보고 판정하십시오.`,
    targetId: a.id,
  })
}

// ── 판정 (확인 2: 관리자) ─────────────────────────────────

export async function listIncidents(ctx: Ctx): Promise<{
  awaiting: IncidentRowDto[]
  lost: IncidentRowDto[]
  recent: IncidentEventRowDto[]
}> {
  requireRead(ctx)
  const [assets, events] = await Promise.all([listIncidentAssets(ctx), listIncidentEvents(ctx, 100)])
  // 자산마다 지금 상태가 된 가장 최근 사건 — 신고 사유나 실사 승격을 함께 보여 준다
  const cause = new Map<string, (typeof events)[number]>()
  for (const e of events) {
    if ((e.type === 'LOST_REPORT' || e.type === 'AUDIT_ESCALATE') && !cause.has(e.assetId)) cause.set(e.assetId, e)
  }
  const recent = events.slice(0, 30)
  const awaiting = assets.filter((a) => a.incidentStatus === 'SUSPECT_LOST' || a.incidentStatus === 'INVESTIGATING')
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
      type: e.type as IncidentEventRowDto['type'], note: e.note,
      actor: e.source === 'system' ? null : (e.actorId ? names.get(e.actorId) ?? null : null),
      ...actorSubOf(e),
    })),
  }
}

/**
 * 오늘 할 일의 "분실 자산" 카드(screens.md "대시보드", 단계 U-7) — 판정을 기다리는 자산(분실 의심 · 조사 중)과 그 가운데
 * 아직 조사를 시작하지 않은(분실 의심) 수. 확정된 분실(`LOST`)은 폐기를 기다리는 것이라 세지 않는다.
 */
export async function countOpenIncidents(ctx: Ctx): Promise<{ open: number; notStarted: number }> {
  requireRead(ctx)
  const assets = await listIncidentAssets(ctx)
  const open = assets.filter((a) => a.incidentStatus === 'SUSPECT_LOST' || a.incidentStatus === 'INVESTIGATING')
  return { open: open.length, notStarted: open.filter((a) => a.incidentStatus === 'SUSPECT_LOST').length }
}

/** 분실 확정 — 분실 의심·조사 중에서. */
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
