// 연 1회 실사(03-flows 9). 층 2.
//
// 회차·항목은 이 모듈의 표다. 자산의 실사 미확인 표시와 이력은 core/app/asset/audit 가 남기고,
// 둘을 **한 트랜잭션에서** 바꾼다(reposIn) — 절대 규칙 6. 자산은 lifecycle.reads 로만 읽는다.
//
// 항목(audit_item) 행은 그 자체가 확인 기록이라 change_log 를 따로 남기지 않는다
// (03-service "이력을 따로 남기지 않는 자리"). 회차를 열고 닫는 일은 남긴다.

import { prisma } from '@/core/infra/db'
import type { AuditItemStatus, Prisma } from '@prisma/client'
import { reposIn } from '@/core/infra/prisma/asset-repo'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canReadAudit, canRunAudit } from '@/core/domain/auth/policy'
import { auditCompletesCheck } from '@/core/domain/periodic-check'
import { completeCheckAutoIn } from '@/core/app/record/periodic-check'
import { Conflict, Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import { kstStamp, kstToday, daysBetween, kstDayOf } from '@/core/domain/day'
import { writeChangeLog } from '@/core/app/record/change-log'
import { escalateAuditMiss, recordAuditCheck, recordAuditCheckMany, recordAuditMissMany } from '@/core/app/asset/audit'
import { AUDIT_SEEN_DAYS, endpointSeenSinceIn } from '@/core/app/endpoint/read'
import { notify } from '@/core/app/notify'
import {
  findAssetIdByNo, listAssetBriefs, listAssetNos, listAuditAutoIdsIn, listAuditTargetIds, listAuditUncheckedIdsIn, listAuditVerdicts, listAuditGoneIdsIn, listLastVerdictAtIn,
} from '@/modules/lifecycle/reads'
import { sameNameSubs } from '@/modules/directory/reads'
import type { AuditAutoProvider, AuditCheckByNoDto, AuditExportBriefDto, AuditExportDto, AuditItemDto, AuditPageDto, AuditPastDto, AuditRoundSummaryDto, AuditStatus } from './dto'
import { LIST_PAGE_SIZE, LIST_PAGE_SIZES, pageRange, sizeParam, type PageRange } from '@/core/domain/page-range'
import { graceUntilOf } from './rules'

/** 실사 회차 · 결과는 `asset` 조회(05-questions U3-9). 권한이 없으면 404 — 화면이 있다는 것도 드러내지 않는다(07-permissions). */
function requireRead(ctx: Ctx) {
  if (!canReadAudit(ctx)) throw new NotFound()
}

/** 회차 열기 · 확인 · 마감은 `asset` 수정. 조회만 가진 사람에게는 403. */
function requireAudit(ctx: Ctx) {
  requireRead(ctx)
  if (!canRunAudit(ctx)) throw new Forbidden()
}

type ItemRowFull = Prisma.AuditItemGetPayload<Record<string, never>>

/** 항목 행을 화면 줄로 — 자산번호 · 이름 · 사용자는 lifecycle 에서 읽는다. 받은 순서를 지킨다. */
async function itemsOf(ctx: Ctx, rows: readonly ItemRowFull[]): Promise<AuditItemDto[]> {
  const briefs = await listAssetBriefs(ctx, rows.map((r) => r.assetId))
  // 조사 대상의 판정 결과 — 승격 뒤 첫 판정(13-428 · 리뷰 R-385)
  const verdicts = await listAuditVerdicts(ctx, rows.filter((r) => r.status === 'ESCALATED' && r.escalatedAt)
    .map((r) => ({ assetId: r.assetId, since: r.escalatedAt! })))
  const today = kstToday()
  return rows.map((r) => {
    const a = briefs.get(r.assetId)
    const verdict = verdicts.get(r.assetId)
    return {
      ...(verdict ? { verdict } : {}),
      id: r.id,
      assetId: r.assetId,
      assetNo: a?.assetNo ?? '—',
      name: a?.name ?? '—',
      holderName: a?.holderName ?? null,
      ...(a && 'holderId' in a ? { holderId: a.holderId } : {}),
      status: r.status as AuditStatus,
      checkedAt: r.checkedAt ? kstStamp(r.checkedAt) : null,
      graceUntil: r.graceUntil ? kstStamp(r.graceUntil) : null,
      graceDaysLeft: r.graceUntil ? daysBetween(today, kstDayOf(r.graceUntil)!) : null,
      escalatedAt: r.escalatedAt ? kstStamp(r.escalatedAt) : null,
      ...(r.autoProvider && r.autoSeenAt ? { auto: { provider: r.autoProvider as AuditAutoProvider, seenOn: kstToday(r.autoSeenAt) } } : {}),
    }
  })
}

/**
 * 조건에 맞는 항목을 자산번호 순으로 한 쪽만(screens/inventory-audit "페이지 나눔", 리뷰 R-380). `before` 를 받으면 그 시각 이전에 확인한
 * 항목을 뒤에 둔다 — 화면을 연 시각이라 이후에 확인한 줄은 쪽을 옮겨도 자리가 그대로다(screens/inventory-audit "자동 확인" 의 순서, 리뷰 R-435). 순서를 정하려고 항목 id 와
 * 자산번호만 모두 읽고, 화면 줄(이름 · 사용자 · 같은 이름 보조 글)은 그 쪽의 줄만 읽는다 — 자산 5,000대에서도 한 쪽 크기만 내려간다.
 */
async function pageOfItems(
  ctx: Ctx, where: Prisma.AuditItemWhereInput, page: number, size: number, before?: Date,
): Promise<{ items: AuditItemDto[]; range: PageRange; shown: number }> {
  const all = await prisma.auditItem.findMany({ where, select: { id: true, assetId: true, status: true, checkedAt: true } })
  const gone = await listAuditGoneIdsIn(prisma, all.filter(isOpenStatus).map((k) => k.assetId))
  // 확인 · 판정으로 끝난 유예 중 항목도 그리지 않는다(13-434 · 리뷰 R-393)
  const ended = new Set((await missingRowsIn(prisma, { id: { in: all.filter((k) => k.status === 'MISSING').map((k) => k.id) } }))
    .filter((m) => !m.live).map((m) => m.id))
  const keys = all.filter((k) => !(isOpenStatus(k) && gone.has(k.assetId)) && !ended.has(k.id))
  const nos = await listAssetNos(ctx, keys.map((k) => k.assetId))
  const late = (k: (typeof keys)[number]) => (before && k.status === 'CHECKED' && k.checkedAt && k.checkedAt < before ? 1 : 0)
  const order = keys
    .map((k) => ({ id: k.id, no: nos.get(k.assetId) ?? '—', late: late(k) }))
    .sort((x, y) => x.late - y.late || x.no.localeCompare(y.no) || x.id.localeCompare(y.id))
  const range = pageRange(order.length, size, page)
  const ids = order.slice(range.skip, range.skip + size).map((o) => o.id)
  const rows = ids.length === 0 ? [] : await prisma.auditItem.findMany({ where: { id: { in: ids } } })
  const byId = new Map(rows.map((r) => [r.id, r]))
  const items = await itemsOf(ctx, ids.map((id) => byId.get(id)!).filter(Boolean))
  return { items: await withHolderSubs(ctx, items), range, shown: order.length }
}

/**
 * 보이는 줄의 사용자에게 "조직 · 직책" — 같은 이름일 때만(screens "사람 이름 옆 보조 글", 리뷰 R-57). id 는 lifecycle 이 이름과 같은
 * 판정으로 낸다 — 가린 줄은 넘기지 않는다. 화면에 그릴 줄만 받는다(지난 회차는 유예 · 승격 줄만).
 */
async function withHolderSubs(ctx: Ctx, items: AuditItemDto[]): Promise<AuditItemDto[]> {
  const subs = await sameNameSubs(ctx, items.map((i) => i.holderId))
  return items.map((i) => (i.holderId && i.holderName && subs.has(i.holderId) ? { ...i, holderSub: subs.get(i.holderId)! } : i))
}

type RoundRow = { id: string; name: string; status: string; openedAt: Date; closedAt: Date | null; version: number }
/** `excluded` 는 회차 시작 뒤 폐기 · 분실 확정(화면에 보임, 분실은 13-461 · 리뷰 R-428), `settled` 는 확인 · 판정으로 끝난 유예 중 항목(대상 수에만 든다) */
type Counts = Record<AuditStatus, number> & { excluded: number; excludedLost: number; settled: number; auto: number }

/** 회차별 상태 건수 — 항목을 읽지 않고 집계로 센다(리뷰 R-380) */
async function countsOf(roundIds: readonly string[]): Promise<Map<string, Counts>> {
  const out = new Map<string, Counts>()
  if (roundIds.length === 0) return out
  const groups = await prisma.auditItem.groupBy({ by: ['roundId', 'status'], where: { roundId: { in: [...roundIds] } }, _count: { _all: true } })
  for (const id of roundIds) out.set(id, { PENDING: 0, CHECKED: 0, MISSING: 0, ESCALATED: 0, excluded: 0, excludedLost: 0, settled: 0, auto: 0 })
  for (const g of groups) out.get(g.roundId)![g.status as AuditStatus] = g._count._all
  // 자동으로 확인한 항목 — "n대 중 m대 확인(자동 k대)"(screens/inventory-audit "자동 확인", 리뷰 R-435)
  const autos = await prisma.auditItem.groupBy({
    by: ['roundId'], where: { roundId: { in: [...roundIds] }, status: 'CHECKED', autoProvider: { not: null } }, _count: { _all: true },
  })
  for (const g of autos) out.get(g.roundId)!.auto = g._count._all
  // 회차를 시작한 뒤 폐기한 자산의 확인 전 · 유예 중 항목은 건수에서 뺀다(docs/flows/inventory-audit, 13-428 · 리뷰 R-385)
  const disposed = await goneItemsIn(prisma, { roundId: { in: [...roundIds] } })
  for (const d of disposed) {
    const c = out.get(d.roundId)!
    c[d.status] -= 1
    if (d.why === 'LOST') c.excludedLost += 1
    else c.excluded += 1
  }
  // 다른 회차에서 확인했거나 보안 사고에서 판정한 자산의 유예 중 항목은 미확인으로 세지 않는다(13-434 · 리뷰 R-393)
  const gone = new Set(disposed.map((d) => d.id))
  for (const m of await missingRowsIn(prisma, { roundId: { in: [...roundIds] } })) {
    if (m.live || gone.has(m.id)) continue
    const c = out.get(m.roundId)!
    c.MISSING -= 1
    c.settled += 1
  }
  return out
}

type MissingRow = { id: string; assetId: string; roundId: string; graceUntil: Date | null; live: boolean }

/**
 * 조건에 맞는 유예 중(`MISSING`) 항목과 그 항목이 아직 미확인인지(`live`) — 미확인은 회차의 항목이 아니라 자산으로 판정한다
 * (docs/flows/inventory-audit "여러 회차에 걸친 미확인", 13-434 · 리뷰 R-393). 자산에 실사 미확인 표시가 있고(확인 · 판정 · 폐기로 내려감)
 * 그 회차를 마감한 뒤에 판정이 없어야 한다 — 판정 뒤에 다른 회차에서 다시 미확인이 되어 표시가 올라가도 판정 전의 항목은 끝난 것이다.
 */
async function missingRowsIn(tx: Prisma.TransactionClient, where: Prisma.AuditItemWhereInput): Promise<MissingRow[]> {
  const rows = await tx.auditItem.findMany({
    where: { AND: [where, { status: 'MISSING' }] },
    select: { id: true, assetId: true, roundId: true, graceUntil: true, round: { select: { closedAt: true } } },
  })
  const ids = rows.map((r) => r.assetId)
  const flagged = await listAuditUncheckedIdsIn(tx, ids)
  const verdictAt = await listLastVerdictAtIn(tx, ids)
  return rows.map((r) => {
    const v = verdictAt.get(r.assetId)
    const judged = v !== undefined && (!r.round.closedAt || v.getTime() >= r.round.closedAt.getTime())
    return { id: r.id, assetId: r.assetId, roundId: r.roundId, graceUntil: r.graceUntil, live: flagged.has(r.assetId) && !judged }
  })
}

/** 가장 이른 유예 마감 — 한 자산이 여러 회차에서 미확인이면 먼저 시작한 유예의 마감을 쓴다(13-434 ③) */
function earliestGrace(rows: readonly MissingRow[]): Map<string, Date> {
  const out = new Map<string, Date>()
  for (const r of rows) {
    if (!r.graceUntil) continue
    const cur = out.get(r.assetId)
    if (!cur || r.graceUntil < cur) out.set(r.assetId, r.graceUntil)
  }
  return out
}

/** 확인 전(`PENDING`) · 유예 중(`MISSING`) — 자산을 폐기하면 대상에서 빠지는 상태. 확인 · 승격은 기록이라 남긴다(13-428) */
const OPEN_STATUSES = ['PENDING', 'MISSING'] as const
type OpenStatus = (typeof OPEN_STATUSES)[number]
const isOpenStatus = (i: { status: AuditItemStatus }): i is { status: OpenStatus } & typeof i =>
  (OPEN_STATUSES as readonly string[]).includes(i.status)

/** 조건에 맞는 확인 전 · 유예 중 항목 중 자산이 폐기 · 분실 확정된 것 — 회차를 연 때는 둘 다 아닌 자산만 넣으므로 모두 회차 시작 뒤의 일이다 */
type GoneItem = { id: string; assetId: string; roundId: string; status: OpenStatus; why: 'DISPOSED' | 'LOST' }
async function goneItemsIn(tx: Prisma.TransactionClient, where: Prisma.AuditItemWhereInput): Promise<GoneItem[]> {
  const rows = await tx.auditItem.findMany({
    where: { AND: [where, { status: { in: [...OPEN_STATUSES] } }] }, select: { id: true, assetId: true, roundId: true, status: true },
  })
  const gone = await listAuditGoneIdsIn(tx, rows.map((r) => r.assetId))
  return rows.flatMap((r) => {
    const why = gone.get(r.assetId)
    return why ? [{ ...(r as Omit<GoneItem, 'why'>), why }] : []
  })
}

function summaryOf(r: RoundRow, c: Counts): AuditRoundSummaryDto {
  return {
    id: r.id,
    name: r.name,
    status: r.status as 'OPEN' | 'CLOSED',
    openedAt: kstStamp(r.openedAt),
    closedAt: r.closedAt ? kstStamp(r.closedAt) : null,
    version: r.version,
    total: c.PENDING + c.CHECKED + c.MISSING + c.ESCALATED + c.settled,
    checked: c.CHECKED,
    pending: c.PENDING,
    missing: c.MISSING,
    escalated: c.ESCALATED,
    excluded: c.excluded,
    excludedLost: c.excludedLost,
    auto: c.auto,
  }
}

/** 표 한 쪽 건수 — 자산 목록과 같은 고르기 값 · 기본 50건(screens/inventory-audit "페이지 나눔") */
export const AUDIT_PAGE_SIZES = LIST_PAGE_SIZES
export const AUDIT_PAGE_SIZE = LIST_PAGE_SIZE
/** 지난 회차 표에 처음 보일 줄 수 — 넘으면 "전체 n대 보기" */
export const AUDIT_PAST_LIMIT = 50

type PageAsk = { page?: number; size?: number }
const sizeOf = (size: number | undefined) => sizeParam(size, AUDIT_PAGE_SIZES, AUDIT_PAGE_SIZE)

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const PAST_OPEN_ITEMS: Prisma.AuditItemWhereInput = { status: { in: ['MISSING', 'ESCALATED'] } }

// ── 조회 ─────────────────────────────────────────────────

/**
 * 열린 회차와 그 항목 한 쪽. 없으면 null — 화면이 "회차 열기" 를 보여 준다. 건수("n대 중 m대 확인")는 쪽 · 필터와 관계없이 회차 전체다.
 * `onlyPending` 이면 아직 확인하지 않은 항목만 쪽을 나눈다. 확인하지 않은 항목을 먼저, `at`(화면을 연 시각) 이전에 확인한 항목을 뒤에 둔다.
 */
export async function findOpenAuditRound(ctx: Ctx, ask: PageAsk & { onlyPending?: boolean; at?: Date } = {}): Promise<AuditPageDto | null> {
  requireRead(ctx)
  const r = await prisma.auditRound.findFirst({ where: { status: 'OPEN' } })
  if (!r) return null
  const counts = (await countsOf([r.id])).get(r.id)!
  const page = await pageOfItems(ctx, { roundId: r.id, ...(ask.onlyPending ? { status: 'PENDING' } : {}) }, ask.page ?? 1, sizeOf(ask.size), ask.at ?? new Date())
  return { ...summaryOf(r, counts), ...page }
}

/**
 * 오늘 할 일의 "실사 미확인" 카드(screens.md "대시보드", 단계 U-7) — 아직 미확인인 유예 중 항목이 있는 **자산** 수와 가장 가까운 유예 마감까지
 * 남은 날(지났으면 음수). 두 회차에서 미확인인 자산도 한 대로 센다 — 자산 목록 "실사 미확인" 필터 결과와 같다(13-434 ④ · 리뷰 R-393).
 * 유예 중에 폐기 · 확인 · 판정한 자산은 세지 않는다(13-428 · 13-434).
 */
export async function countUnconfirmed(ctx: Ctx): Promise<{ missing: number; nearestGraceDays: number | null }> {
  requireRead(ctx)
  const live = (await missingRowsIn(prisma, {})).filter((r) => r.live)
  const first = [...earliestGrace(live).values()].sort((a, b) => a.getTime() - b.getTime())[0]
  return { missing: new Set(live.map((r) => r.assetId)).size, nearestGraceDays: first ? daysBetween(kstToday(), kstDayOf(first)!) : null }
}

/**
 * 닫힌 회차들(최근 10개). 유예 중(MISSING) · 승격(ESCALATED) 항목은 회차가 닫혀도 계속 보여 준다 — 회차마다 처음 50줄만 싣고
 * `more` 로 "전체 n대 보기" 를 알린다(screens/inventory-audit "페이지 나눔"). 건수는 집계로 센다(리뷰 R-380).
 */
export async function listAuditRounds(ctx: Ctx): Promise<AuditPastDto[]> {
  requireRead(ctx)
  const rounds = await prisma.auditRound.findMany({ where: { status: 'CLOSED' }, orderBy: { openedAt: 'desc' }, take: 10 })
  const counts = await countsOf(rounds.map((r) => r.id))
  const out: AuditPastDto[] = []
  for (const r of rounds) {
    const c = counts.get(r.id)!
    const open = c.MISSING + c.ESCALATED
    const { items } = open === 0 ? { items: [] } : await pageOfItems(ctx, { roundId: r.id, ...PAST_OPEN_ITEMS }, 1, AUDIT_PAST_LIMIT)
    out.push({ ...summaryOf(r, c), items, more: open > AUDIT_PAST_LIMIT })
  }
  return out
}

/** 지난 회차 하나의 미확인 · 조사 대상 전체 — "전체 n대 보기" 로 연 표(열린 회차와 같은 쪽 이동). 없거나 열린 회차면 null */
export async function findPastAuditRound(ctx: Ctx, id: string, ask: PageAsk = {}): Promise<AuditPageDto | null> {
  requireRead(ctx)
  if (!UUID.test(id)) return null // 주소를 손으로 고친 값 — 질의 전에 거른다
  const r = await prisma.auditRound.findFirst({ where: { id, status: 'CLOSED' } })
  if (!r) return null
  const counts = (await countsOf([r.id])).get(r.id)!
  const page = await pageOfItems(ctx, { roundId: r.id, ...PAST_OPEN_ITEMS }, ask.page ?? 1, sizeOf(ask.size))
  return { ...summaryOf(r, counts), ...page }
}

// ── 회차 ─────────────────────────────────────────────────

/**
 * 회차를 연다. 폐기 · 분실 확정하지 않은 모든 자산이 대상이다. 열린 회차는 하나뿐(부분 유니크). 같은 트랜잭션에서 자동 확인을 한 번
 * 실행한다(docs/flows/inventory-audit "자동 확인", 13-469 · 리뷰 R-435) — 매일 작업과 같은 함수다.
 */
export async function createAuditRound(ctx: Ctx, input: { name: string }): Promise<{ id: string }> {
  requireAudit(ctx)
  const name = input.name.trim()
  if (!name) throw new Invalid('회차 이름을 입력해야 합니다. 예: 2026 연간 실사')
  const targets = await listAuditTargetIds(ctx)
  return prisma.$transaction(async (tx) => {
    if (await tx.auditRound.findFirst({ where: { status: 'OPEN' }, select: { id: true } })) {
      throw new Conflict('이미 열린 실사 회차가 있습니다. 마감한 뒤 새로 여십시오.')
    }
    const round = await tx.auditRound.create({ data: { name, openedBy: ctx.userId } })
    await tx.auditItem.createMany({ data: targets.map((assetId) => ({ roundId: round.id, assetId })) })
    await writeChangeLog(tx, ctx, {
      entity: 'audit_round', entityId: round.id,
      type: 'AUDIT_ROUND_OPEN', label: `${name} — 대상 ${targets.length}대`,
      action: 'CREATE', after: { ...round, itemCount: targets.length },
    })
    await autoCheckIn(tx, round, round.openedAt)
    return { id: round.id }
  }, BULK_TX)
}

/**
 * 자동 확인(docs/flows/inventory-audit "자동 확인", 13-469 · 리뷰 R-435) — 열린 회차의 확인 전 항목 가운데 회차를 시작한 시각의 7일 전 이후에
 * PC 관리 프로그램에 접속했고 사고 상태가 `NONE` 인 자산을 확인함으로 바꾼다. 줄 끝 [확인] 과 같이 그 자산의 아직 미확인인 지난 회차 항목도
 * 함께 확인하고(13-434), 확인자는 비우고 공급자와 그때의 마지막 접속 시각을 남긴다. 자산에는 수행자 없는 `AUDIT_CHECK` 한 줄.
 *
 * 사람이 먼저 확인한 항목은 상태 조건으로 건너뛰고, 실제로 바꾼 항목의 자산에만 이력을 남긴다 — 같은 때 사람의 확인과 겹쳐도 이력은 한 줄이다.
 * 공급자를 설정하지 않았으면 접속 기록이 비어 아무것도 바꾸지 않는다. 트랜잭션은 부르는 쪽이 연다.
 *
 * @returns 이번에 확인한 자산 수
 */
async function autoCheckIn(tx: Prisma.TransactionClient, round: { id: string; openedAt: Date }, at: Date): Promise<number> {
  const pending = await tx.auditItem.findMany({ where: { roundId: round.id, status: 'PENDING' }, select: { id: true, assetId: true } })
  if (pending.length === 0) return 0
  const seen = await endpointSeenSinceIn(tx, pending.map((p) => p.assetId), new Date(round.openedAt.getTime() - AUDIT_SEEN_DAYS * DAY_MS))
  if (seen.size === 0) return 0
  const ok = await listAuditAutoIdsIn(tx, [...seen.keys()])
  const targets = pending.filter((p) => ok.has(p.assetId))
  if (targets.length === 0) return 0
  const missing = (await missingRowsIn(tx, { assetId: { in: targets.map((t) => t.assetId) } })).filter((m) => m.live)
  const items = [...targets, ...missing]
  // 접속 시각이 같은 항목끼리 묶어 바꾼다 — 근거 시각은 자산마다 다르다
  const bySeen = new Map<number, string[]>()
  for (const it of items) {
    const ms = seen.get(it.assetId)!.lastSeenAt.getTime()
    bySeen.set(ms, [...(bySeen.get(ms) ?? []), it.id])
  }
  const provider = seen.get(targets[0].assetId)!.provider
  for (const [ms, ids] of bySeen) {
    for (let i = 0; i < ids.length; i += MISS_CHUNK) {
      await tx.auditItem.updateMany({
        where: { id: { in: ids.slice(i, i + MISS_CHUNK) }, status: { in: ['PENDING', 'MISSING'] } },
        data: { status: 'CHECKED', checkedBy: null, checkedAt: at, graceUntil: null, autoProvider: provider, autoSeenAt: new Date(ms) },
      })
    }
  }
  const done = new Set<string>()
  const ids = items.map((it) => it.id)
  for (let i = 0; i < ids.length; i += MISS_CHUNK) {
    const rows = await tx.auditItem.findMany({
      where: { id: { in: ids.slice(i, i + MISS_CHUNK) }, status: 'CHECKED', checkedAt: at, checkedBy: null, autoProvider: provider },
      select: { assetId: true },
    })
    for (const r of rows) done.add(r.assetId)
  }
  await recordAuditCheckMany(reposIn(tx), { assetIds: [...done] })
  return targets.filter((t) => done.has(t.assetId)).length
}

const DAY_MS = 86_400_000

/**
 * 매일 06:15(기기 수집 06:00 다음) — 열린 회차가 있으면 자동 확인을 실행한다(작업 `audit-auto-check`). 기능이 꺼져 있으면 예약이 부르지 않고,
 * 공급자가 없거나 열린 회차가 없으면 아무것도 하지 않는다. 마감한 회차는 대상이 아니다 — 유예 중인 자산은 직접 확인한다.
 */
export async function runAuditAutoCheck(now = new Date()): Promise<{ checked: number }> {
  const round = await prisma.auditRound.findFirst({ where: { status: 'OPEN' }, select: { id: true, openedAt: true } })
  if (!round) return { checked: 0 }
  const checked = await prisma.$transaction(async (tx) => {
    // 그 사이 마감했으면 바꾸지 않는다
    if (!(await tx.auditRound.findFirst({ where: { id: round.id, status: 'OPEN' }, select: { id: true } }))) return 0
    return autoCheckIn(tx, round, now)
  }, BULK_TX)
  return { checked }
}

type ItemRow = { id: string; assetId: string; status: AuditItemStatus; round: { status: string } }

/** 확인할 수 있는 항목인가 — 열린 회차의 아직(PENDING), 또는 회차와 무관하게 유예 중(MISSING). */
const checkable = (item: ItemRow) => (item.round.status === 'OPEN' && item.status === 'PENDING') || item.status === 'MISSING'

/**
 * 자산을 확인한다 — 열린 회차의 아직(`PENDING`) 항목과 아직 미확인인 지난 회차의 유예 중(`MISSING`) 항목을 같은 시각 · 같은 확인자의
 * 확인함으로 바꾸고, 자산에 `AUDIT_CHECK` 한 줄을 남긴다(docs/flows/inventory-audit "여러 회차에 걸친 미확인", 13-434 ① · 리뷰 R-393).
 * 줄 끝 "확인" 과 "자산번호로 확인" 이 함께 쓰는 한 길이다(13-180 "같은 함수 · 같은 이력") — 트랜잭션은 부르는 service 함수가 연다.
 *
 * @returns 확인한 항목이 있으면 true
 */
async function checkAssetIn(tx: Prisma.TransactionClient, ctx: Ctx, assetId: string, at: Date): Promise<boolean> {
  const pending = await tx.auditItem.findMany({ where: { assetId, status: 'PENDING', round: { status: 'OPEN' } }, select: { id: true } })
  const missing = (await missingRowsIn(tx, { assetId })).filter((m) => m.live)
  const ids = [...pending, ...missing].map((i) => i.id)
  if (ids.length === 0) return false
  const r = await tx.auditItem.updateMany({
    where: { id: { in: ids }, status: { in: ['PENDING', 'MISSING'] } },
    data: { status: 'CHECKED', checkedBy: ctx.userId, checkedAt: at, graceUntil: null },
  })
  if (r.count !== ids.length) throw new Conflict('그 사이 항목이 변경되었습니다. 화면을 새로고침하십시오.')
  await recordAuditCheck(reposIn(tx), { assetId, actorId: ctx.userId })
  return true
}

/**
 * 확인. 열린 회차의 미확인 항목, 그리고 닫힌 회차의 유예 중(MISSING) 항목을 확인할 수 있다. 어느 줄에서 확인하든 그 자산의 열린 회차 ·
 * 지난 회차 항목이 함께 확인된다(13-434 ①).
 */
export async function checkAuditItem(ctx: Ctx, input: { itemId: string }): Promise<{ checkedAt: string }> {
  requireAudit(ctx)
  return prisma.$transaction(async (tx) => {
    const item = await tx.auditItem.findUnique({ where: { id: input.itemId }, include: { round: true } })
    if (!item) throw new NotFound()
    if ((await listAuditGoneIdsIn(tx, [item.assetId])).size > 0) throw new Conflict('이 회차의 대상이 아닙니다.')
    if (!checkable(item)) {
      throw new Conflict(item.status === 'CHECKED' ? '이미 확인한 자산입니다.' : '조사 대상으로 넘어간 자산은 보안 사고 화면에서 판정합니다.')
    }
    // 판정으로 끝난 유예 중 항목 — 표에 그리지 않는 줄이다(13-434 ②)
    if (item.status === 'MISSING' && !(await missingRowsIn(tx, { id: item.id }))[0]?.live) throw new Conflict('이 회차의 대상이 아닙니다.')
    const at = new Date()
    if (!(await checkAssetIn(tx, ctx, item.assetId, at))) throw new Conflict('그 사이 항목이 변경되었습니다. 화면을 새로고침하십시오.')
    // 화면은 표 전체를 다시 받지 않고 그 줄과 건수만 바꾼다(screens/inventory-audit "페이지 나눔") — 확인 시각을 돌려준다
    return { checkedAt: kstStamp(at) }
  })
}

/**
 * 자산번호로 확인(03-flows 9 "자산번호로 확인", 13-180). 열린 회차가 있을 때만 받는다 — 화면도 그때만 칸을 그린다.
 *
 * - 그 자산의 확인할 수 있는 항목(열린 회차의 아직 · 아직 미확인인 유예 중)을 위 `checkAssetIn` 으로 함께 확인한다. 새 회차를 연 뒤에도
 *   지난 회차의 유예 중 항목이 남아 있을 수 있는데, 자산 앞에 선 사람이 한 번 친 번호로 둘 다 확인된다(`AUDIT_CHECK` 한 줄, 13-434 ①).
 * - 확인할 것이 없고 열린 회차에서 이미 확인했으면 "이미 확인함" — 이력을 다시 남기지 않는다.
 * - 그 밖(없는 번호 · 폐기 · 회차 뒤 등록 · 조사 대상으로 넘어간 것)은 한 가지 답 "대상 아님" — 번호가 있는지 떠보는 길이 되지 않게
 *   자산번호 · 이름을 돌려주지 않는다.
 */
export async function checkAuditByAssetNo(ctx: Ctx, input: { assetNo: string }): Promise<AuditCheckByNoDto> {
  requireAudit(ctx)
  const assetId = await findAssetIdByNo(ctx, input.assetNo)
  const brief = assetId ? (await listAssetBriefs(ctx, [assetId])).get(assetId) : undefined
  return prisma.$transaction(async (tx) => {
    if (!(await tx.auditRound.findFirst({ where: { status: 'OPEN' }, select: { id: true } }))) {
      throw new Conflict('열린 실사 회차가 없습니다. 회차를 연 뒤 확인하십시오.')
    }
    // 폐기한 자산은 이미 확인한 회차가 있어도 대상이 아니다(screens/inventory-audit "폐기한 자산과 판정이 끝난 자산", 13-428)
    if (!assetId || (await listAuditGoneIdsIn(tx, [assetId])).size > 0) return { result: 'NOT_TARGET' as const }
    const shown = { assetNo: brief?.assetNo ?? input.assetNo.trim(), name: brief?.name ?? '' }
    const at = new Date()
    if (await checkAssetIn(tx, ctx, assetId, at)) return { result: 'CHECKED' as const, ...shown, checkedAt: kstStamp(at) }
    const doneInOpen = await tx.auditItem.count({ where: { assetId, status: 'CHECKED', round: { status: 'OPEN' } } })
    return doneInOpen > 0 ? { result: 'ALREADY' as const, ...shown } : { result: 'NOT_TARGET' as const }
  })
}

/**
 * 마감. 확인하지 못한 항목이 미확인이 되고 자산에 실사 미확인 표시, 1개월 유예가 시작된다. 대상 1대 이상 · 미확인 0대이면 같은 트랜잭션에서
 * 정기 점검 "자산 실사" 의 올해 기록을 남긴다(03-flows 9 · 26 "자동 완료", 13-385 · 리뷰 R-317).
 */
export async function closeAuditRound(ctx: Ctx, input: { roundId: string; version: number }): Promise<{ missing: number }> {
  requireAudit(ctx)
  return prisma.$transaction(async (tx) => {
    const before = await tx.auditRound.findUnique({ where: { id: input.roundId } })
    if (!before || before.status !== 'OPEN') throw new NotFound()
    const now = new Date()
    const r = await tx.auditRound.updateMany({
      where: { id: before.id, status: 'OPEN', version: input.version },
      data: { status: 'CLOSED', closedBy: ctx.userId, closedAt: now, version: { increment: 1 } },
    })
    if (r.count === 0) throw new Conflict('그 사이 회차가 변경되었습니다. 화면을 새로고침하십시오.')

    // 회차를 시작한 뒤 폐기 · 분실 확정한 자산은 미확인으로 처리하지 않는다 — 항목은 확인 전으로 남고 건수에서 빠진다(13-428 · 리뷰 R-385, 13-461 · 리뷰 R-428)
    const all = await tx.auditItem.findMany({ where: { roundId: before.id, status: 'PENDING' }, select: { id: true, assetId: true } })
    const gone = await listAuditGoneIdsIn(tx, all.map((p) => p.assetId))
    const pending = all.filter((p) => !gone.has(p.assetId))
    // 지난 회차에서도 아직 미확인인 자산은 먼저 시작한 유예의 마감을 쓴다 — 유예 만료 · 조사 대상 전환이 자산당 한 번이다(13-434 ③ · 리뷰 R-393)
    const earlier = earliestGrace((await missingRowsIn(tx, { assetId: { in: pending.map((p) => p.assetId) } })).filter((m) => m.live))
    const byGrace = new Map<number, string[]>()
    const fresh = graceUntilOf(now).getTime()
    for (const p of pending) {
      const g = earlier.get(p.assetId)?.getTime() ?? fresh
      byGrace.set(g, [...(byGrace.get(g) ?? []), p.id])
    }
    for (const [g, ids] of byGrace) {
      for (let i = 0; i < ids.length; i += MISS_CHUNK) {
        await tx.auditItem.updateMany({
          where: { id: { in: ids.slice(i, i + MISS_CHUNK) }, status: 'PENDING' },
          data: { status: 'MISSING', graceUntil: new Date(g) },
        })
      }
    }
    // 자산 표시 · 이력은 일괄로 — 미확인 수천 대에서도 제한 시간 안에 끝난다(리뷰 R-380)
    await recordAuditMissMany(reposIn(tx), { assetIds: pending.map((p) => p.assetId), actorId: ctx.userId })

    const after = await tx.auditRound.findUniqueOrThrow({ where: { id: before.id } })
    await writeChangeLog(tx, ctx, {
      entity: 'audit_round', entityId: before.id,
      type: 'AUDIT_ROUND_CLOSE', label: `${before.name} — 미확인 ${pending.length}대`,
      action: 'UPDATE', before, after,
    })
    const targets = (await tx.auditItem.count({ where: { roundId: before.id } })) - (all.length - pending.length)
    if (auditCompletesCheck(targets, pending.length)) await completeCheckAutoIn(tx, ctx, 'AUDIT', now)
    return { missing: pending.length }
  }, BULK_TX)
}

/** 마감에서 미확인으로 바꾸는 항목 id 묶음 크기 — 질의 변수 상한 안 */
const MISS_CHUNK = 1000

/** 대량 작업의 트랜잭션 제한 — 다른 대량 작업(CSV 적용 · 임직원 동기화)과 같은 120초(리뷰 R-380) */
const BULK_TX = { timeout: 120_000, maxWait: 10_000 } as const

// ── 유예 만료 (매일 03:00) ───────────────────────────────

/**
 * 유예가 지난 미확인 자산을 조사 대상으로 올린다. 자산마다 한 트랜잭션 — 하나가 실패해도 나머지는 올라간다. 자동으로 분실 확정하지 않는다(03-flows 9).
 *
 * 미확인은 자산으로 판정한다(13-434 · 리뷰 R-393). 다른 회차에서 확인했거나 판정 · 폐기로 끝난 항목은 올리지 않고, 두 회차에서 미확인인 자산은
 * 가장 이른 유예 마감에 두 항목을 함께 올린다. 판정하지 않은 조사 대상 항목이 이미 있는 자산은 항목만 넘기고 사고 상태 · 알림은 다시 내지 않는다
 * — 조사 대상 전환과 알림은 자산당 한 번이다.
 */
export async function runAuditEscalation(now = new Date()): Promise<{ escalated: number }> {
  const live = (await missingRowsIn(prisma, {})).filter((m) => m.live)
  const grace = earliestGrace(live)
  const due = [...grace].filter(([, g]) => g < now).map(([assetId]) => assetId)
  const already = await escalatedOpenIn(prisma, due)
  let escalated = 0
  for (const assetId of due) {
    await prisma.$transaction(async (tx) => {
      const ids = (await missingRowsIn(tx, { assetId })).filter((m) => m.live).map((m) => m.id)
      if (ids.length === 0) return // 그 사이 확인 · 판정했다
      await tx.auditItem.updateMany({ where: { id: { in: ids }, status: 'MISSING' }, data: { status: 'ESCALATED', escalatedAt: now } })
      if (already.has(assetId)) return
      await escalateAuditMiss(reposIn(tx), { assetId })
      escalated += 1
    })
  }
  if (escalated > 0) {
    await notify({
      kind: 'AUDIT_ESCALATED',
      href: '/incidents',
      title: `실사 미확인 자산 ${escalated}대가 조사 대상이 되었습니다`,
      body: `유예(1개월)가 지나도록 확인되지 않은 자산 ${escalated}대를 조사 대상으로 올렸습니다. 보안 사고 화면에서 확정하거나 종결하십시오.`,
      dedupeKey: `audit-escalate:${kstToday(now)}`,
    })
  }
  return { escalated }
}

/** 받은 자산 중 판정하지 않은 조사 대상(`ESCALATED`) 항목이 있는 것 — 올린 뒤에 분실 확정 · 종결이 없다(13-434 ③) */
async function escalatedOpenIn(tx: Prisma.TransactionClient, assetIds: readonly string[]): Promise<Set<string>> {
  if (assetIds.length === 0) return new Set()
  const rows = await tx.auditItem.findMany({ where: { assetId: { in: [...assetIds] }, status: 'ESCALATED' }, select: { assetId: true, escalatedAt: true } })
  const verdictAt = await listLastVerdictAtIn(tx, rows.map((r) => r.assetId))
  return new Set(rows.filter((r) => {
    const v = verdictAt.get(r.assetId)
    return !v || (r.escalatedAt !== null && r.escalatedAt > v)
  }).map((r) => r.assetId))
}

// ── 즉시 내보내기 (단계 U-12i) — evidence 가 reads 로 쓴다 ──

const latestRound = () => prisma.auditRound.findFirst({ orderBy: { openedAt: 'desc' } })

/**
 * 가장 최근 회차(열림 · 마감 무관)의 결과 — 즉시 내보내기 "자산 실사 결과"(03-flows 15). 회차가 없으면 null.
 * 항목은 `limit` 건까지(부르는 쪽이 넘침을 판정). 권한은 실사 화면과 같다(`canReadAudit`).
 */
export async function getLatestAuditForExport(ctx: Ctx, limit: number): Promise<AuditExportDto | null> {
  requireRead(ctx)
  const round = await latestRound()
  if (!round) return null
  const items = await prisma.auditItem.findMany({
    where: { roundId: round.id },
    orderBy: { id: 'asc' },
    take: limit,
    select: { assetId: true, status: true, checkedBy: true, checkedAt: true, graceUntil: true, autoProvider: true },
  })
  return {
    round: { name: round.name, status: round.status, openedOn: kstDayOf(round.openedAt) ?? '', closedOn: kstDayOf(round.closedAt) },
    items: items.map((i) => ({
      assetId: i.assetId, status: i.status, checkedBy: i.checkedBy, autoProvider: (i.autoProvider as AuditAutoProvider | null) ?? null,
      checkedAt: i.checkedAt ? kstStamp(i.checkedAt) : null, graceUntil: kstDayOf(i.graceUntil),
    })),
  }
}

/** 내보내기 화면의 대상 줄 — 가장 최근 회차의 이름과 항목 수. 회차가 없으면 null. */
export async function getLatestAuditBrief(ctx: Ctx): Promise<AuditExportBriefDto | null> {
  requireRead(ctx)
  const round = await latestRound()
  if (!round) return null
  return { name: round.name, items: await prisma.auditItem.count({ where: { roundId: round.id } }) }
}
