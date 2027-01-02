import { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import { cleanFileName } from '@/core/domain/text-normalize'
import type { FilterOp } from '@/core/domain/multi-filter'
import { SYSTEM_CTX, type Ctx } from '@/core/domain/auth/ctx'
import {
  canAcceptManager, canAssignManager, canDeleteSoftware, canManageAccount, canManageAccountOf, canManageJobGrade, canReadAllAccounts,
  canRequestAccount, canReadSoftware, canSeeCost, canSeeField, isHiddenFromReaders, isSuperadmin,
} from '@/core/domain/auth/policy'
import { parseRaise } from '@/core/domain/raise'
import { seatOverAfter } from '@/core/domain/seat'
import { dayOf, dayToDate, kstDayOf, kstToday } from '@/core/domain/day'
import { fileStore } from '@/core/infra/file-store'
import { log, errFields } from '@/core/infra/log'
import { PRICE_BASIS_DEFAULT, isPriceBasisMonths } from '@/core/domain/plan-price'
import { readJobDefaultRequestsFrom, saveJobDefaultRequests } from '@/core/app/settings/module-setting'
import { Conflict, Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import { common } from '@/core/locales/ko'
import { listOwnChanges, writeChangeLog, writeCollectChangeLog, writeSystemChangeLog } from '@/core/app/record/change-log'
import { actorNameLabeler } from '@/core/app/account/names'
import { canSeal, open as openSecret, seal as sealSecret } from '@/core/infra/secret-box'
import { isFeatureOn } from '@/core/domain/features'
import { featuresNow } from '@/core/app/settings/features'
import {
  hasWorkspaceConn, listSealedWorkspaceConns, listWorkspaceConnMeta, openWorkspaceConn, removeWorkspaceConn, resealWorkspaceConn, saveWorkspaceConn,
} from '@/core/app/workspace/connection'
import {
  fetchSeats, overPlans, parseSeatConn, realSeatFetch, reconcileSeats, seatEmailOf, seatHintOf, seatReasonOf, verifySeatConn,
  type SeatFailReason, type SeatFetch, type SeatProvider, type SeatSnapshot,
} from './seat-sync'
import { endpointProvider, intuneEnvSet, probeIntune, INTUNE_PERMISSION } from '@/core/app/endpoint'
import type { MicrosoftConn } from '@/core/app/workspace/http'
import { autoLinkOf, fetchUnlistedApps, similarSoftware, softwareIndex, type FoundApp } from './unlisted-apps'
import { notify, resolveNotices } from '@/core/app/notify'
import {
  REASON_RECEIVER_LEFT, assertManagerCandidate, latestRequestReasons, managerReasonOf, recordManagerChange,
  reportManagerAction, reportManagerAutoCancel, reportManagerReject,
} from '@/core/app/access/manager'
import { money } from '@/core/infra/money'
import type { SearchHit } from '@/core/slots'
import {
  findJobRoleNameTx, getPersonEmail, getPersonStatus, listAssignablePeople, listJobAssignedSince, listJobRoleNames, listPersonEmails, listPersonJobLabels,
  listPeopleForSeats, listPersonJobs, listPersonNames, sameNameSubs } from '@/modules/directory/reads'
import {
  SOFTWARE_ACCOUNT_PAGE_SIZE, accountChipCounts, accountPool, assignChoicesOf, filterSoftwareAccounts, grantBasisOf, jobDefaultSince, pickAccountChip,
  JOB_DEFAULT_MAX_ITEMS, PLAN_ORDER_KEYS, leaveAccountsOf, leaveSharedOf, softwareDeleteBlocked, type JobDefaultItem,
  REVIEW_FILTER_RESULT, SOFTWARE_REVIEW_FILE_MAX_BYTES, countSoftwareReviews, reviewDayError, type ReviewFilter, type SoftwareReviewResult,
} from './rules'
import { pageRange } from '@/core/domain/page-range'
import { personSubText, withPersonSub } from '@/core/domain/person-sub'
import type {
  AccessRecordDto, AccountDto, AccountExportRowDto, JobRolePeopleDto, AccountRequestKind, AccountRequestStatus, AccountStatus, AssignChoicesDto, AssignResultDto,
  JobDefaultChoiceDto, JobDefaultRequestsDto, JobDefaultsDto, LeaveAccountsDto, MyRequestDto, PendingRequestDto, PersonLicensesDto, PlanDto, ReclaimRowDto,
  RecentSeatChangeDto, RequestBoxDto, SeatFactsDto, SeatHolderDto, SoftwareAccountPageDto, SoftwareDto, SoftwareType, PlanCostBasisDto, PlanMonthBasisDto,
  SoftwareReviewDto,
  SeatChecksDto, SeatConnectionDto, SeatSkuChoiceDto, SoftwareSeatAutoDto, UnlistedAppRowDto, UnlistedAppsDto,
} from './dto'
import { fields, forecastRef, managerFilterOf } from './visibility'
import { ko } from './locales/ko'
import type { IntegrationStatus } from '@/core/domain/integration'
import { partText } from '@/core/infra/text-match'

/**
 * 플랜의 순서 하나 — 순서 값 → 먼저 만든 것 → id(03-decisions 13-176 ②, rules `PLAN_ORDER_KEYS`, 리뷰 R-90 가).
 * 플랜을 늘어놓거나 "첫 플랜" 을 고르는 곳은 모두 이것을 쓴다. 계정처럼 플랜에 딸린 줄은 `planOrderVia` 로 같은 순서를 탄다.
 */
const PLAN_ORDER = PLAN_ORDER_KEYS.map((k) => ({ [k]: 'asc' }) as Prisma.LicensePlanOrderByWithRelationInput)
const planOrderVia = () => PLAN_ORDER.map((plan) => ({ plan }))

function requireRead(ctx: Ctx) {
  // 없는 것과 권한 없는 것을 구분해 응답하지 않는다 — 04-architecture.
  if (!canReadSoftware(ctx)) throw new NotFound()
}

function requireManage(ctx: Ctx) {
  if (!canManageAccount(ctx)) throw new Forbidden()
}

/** 그 소프트웨어의 할당 · 해제 — `software` 수정 또는 그 소프트웨어의 관리 책임자(07-permissions, 단계 U-5). */
function requireManageOf(ctx: Ctx, sw: { managerId: string | null }) {
  if (!canManageAccountOf(ctx, sw)) throw new Forbidden()
}

/**
 * 관리 책임자 **자격으로** 한 일인가 — `software` 수정 권한 없이 그 소프트웨어를 맡아서 할 수 있는 경우(03-flows 21 "보고").
 * 권한이 있는 사람이 마침 관리 책임자이기도 하면 권한으로 한 일이다 — 이미 위임받은 사람이라 보고하지 않는다.
 */
const asManager = (ctx: Ctx, sw: { managerId: string | null }) => !canManageAccount(ctx) && canManageAccountOf(ctx, sw)

/** 이력의 `after` 에 함께 적는 관리 책임자 표시 · 요청 · 경로(03-flows 21 "기록"). 권한으로 한 일이고 요청도 없으면 비어 있다. */
type Mark = { byManager: boolean; requestId?: string; path?: string }
const markOf = (m: Mark) => ({
  ...(m.byManager ? { byManager: true } : {}),
  ...(m.requestId ? { requestId: m.requestId } : {}),
  ...(m.path ? { path: m.path } : {}),
})

/** 화면 경로 — 변경 이력과 처리 내역 알림에 그대로 적는다. */
const PATH_ACCOUNTS = '소프트웨어 상세 › 계정'
const PATH_REQUESTS = '소프트웨어 상세 › 할당·해제 요청'

type SwBrief = { id: string; name: string; managerId: string | null }
const SW_BRIEF = { id: true, name: true, managerId: true } as const

/** 관리 책임자가 처리한 일의 보고 — core 의 한 곳(`reportManagerAction`)으로 보낸다. 소프트웨어 이름이 대상이다. */
const reportOn = (ctx: Ctx, sw: { id: string; name: string }, what: string, path: string, self?: { note: string }) =>
  reportManagerAction(ctx, { id: sw.id, label: sw.name, href: `/software/${sw.id}` }, what, path, self)

/** 소프트웨어 · 플랜 지우기는 `software` 삭제다 — 편집(수정)과 따로 준다(05-questions U3-9). */
function requireDelete(ctx: Ctx) {
  if (!canDeleteSoftware(ctx)) throw new Forbidden()
}

const CURRENCY = /^[A-Z]{3}$/
/** 금액 칸의 가장 넓은 자리. Decimal(14,2) 를 넘기면 DB 가 거부한다. */
const MAX_MONEY = 10 ** 12

// ── 좌석 집계 ─────────────────────────────────────────
// 세는 기준은 하나다 — consumesSeat 가 켜진 ACTIVE 계정. 관리자 여부는 보지 않는다.
// **정지(SUSPENDED)는 세지 않는다** — 쓰지 못하게 막아 둔 계정이므로 이용자가 아니다.
// docs/design/03-flows.md 10.

/**
 * 플랜별 숫자 두 가지. **좌석과 이용자 수는 다른 숫자다.**
 *
 * `used` 는 좌석을 차지하는 계정만 센다 — 상한과 견주는 숫자다.
 * `members` 는 그 플랜을 쓰는 활성 계정을 전부 센다 — 뷰어처럼 좌석을 세지 않는
 * 플랜에서 화면이 보여줄 숫자가 이것이다. `used` 를 쓰면 뷰어가 늘 0 명으로 보인다.
 */
async function planCounts(
  softwareIds: string[],
): Promise<Map<string, { used: number; members: number }>> {
  const out = new Map<string, { used: number; members: number }>()
  if (softwareIds.length === 0) return out

  const rows = await prisma.softwareAccount.groupBy({
    by: ['planId', 'consumesSeat'],
    where: { softwareId: { in: softwareIds }, status: 'ACTIVE' },
    _count: { _all: true },
  })
  for (const r of rows) {
    if (!r.planId) continue
    const got = out.get(r.planId) ?? { used: 0, members: 0 }
    got.members += r._count._all
    if (r.consumesSeat) got.used += r._count._all
    out.set(r.planId, got)
  }
  return out
}

/** 한국 달 `YYYY-MM` */
const monthOfDay = (day: string) => day.slice(0, 7)

/**
 * **그 달의 좌석 · 단가 줄을 지금 값으로 고쳐 쓴다**(02-data-model "plan_seat_month", 03-decisions 13-121 ① · 13-125, 리뷰 R-38).
 * 좌석 · 단가 · 상한을 바꾸는 함수가 **같은 트랜잭션 안에서** 바꾼 뒤에 부른다(절대 규칙 6) — 지난 달 줄은 건드리지 않는다.
 * 줄을 갖는 것은 단가가 있는 플랜 · 이 달 줄이 이미 있는 플랜이다(단가를 지운 달은 그 달 줄이 "단가 없음" 으로 남는다).
 * 쓰는 좌석은 `consumesSeat` 인 활성 계정 수 — 좌석 바 · 좌석 초과와 같은 수다(`planCounts`). 원화는 적지 않는다(13-125).
 */
async function recordPlanMonths(
  tx: Prisma.TransactionClient,
  planIds: readonly (string | null | undefined)[],
  day = kstToday(),
): Promise<void> {
  const ids = [...new Set(planIds.filter((x): x is string => !!x))]
  if (ids.length === 0) return
  const period = monthOfDay(day)
  const [plans, used, existing] = await Promise.all([
    tx.licensePlan.findMany({
      where: { id: { in: ids } },
      select: { id: true, softwareId: true, seatTotal: true, unitPrice: true, unitPriceMonths: true, currency: true },
    }),
    tx.softwareAccount.groupBy({
      by: ['planId'], where: { planId: { in: ids }, status: 'ACTIVE', consumesSeat: true }, _count: { _all: true },
    }),
    tx.planSeatMonth.findMany({ where: { planId: { in: ids }, period }, select: { planId: true } }),
  ])
  const usedOf = new Map(used.map((u) => [u.planId, u._count._all]))
  const has = new Set(existing.map((r) => r.planId))
  for (const p of plans) {
    if (p.unitPrice === null && !has.has(p.id)) continue
    const values = {
      seatCap: p.seatTotal, seatsUsed: usedOf.get(p.id) ?? 0,
      unitPrice: p.unitPrice, unitPriceMonths: p.unitPriceMonths, currency: p.currency,
    }
    await tx.planSeatMonth.upsert({
      where: { planId_period: { planId: p.id, period } },
      create: { planId: p.id, softwareId: p.softwareId, period, ...values },
      update: values,
    })
  }
}

/**
 * 작업 `plan-seat-month`(05-operations, 03-decisions 13-126) — **이 달 줄이 없는 단가 플랜**에 줄을 만든다. 값은 그 플랜의 가장 최근
 * 줄(지난 달)을 옮기고, 지난 줄이 없으면 지금 값이다. 이미 있으면 둔다 — 그 달에 바꾼 트랜잭션이 먼저 만든 줄을 덮지 않는다.
 * 매일 00:10(한국 시각) 돌아 놓친 날을 채운다. 같은 날 두 번 돌아도 한 줄이다(`(planId, period)` 유니크 · 없을 때만 만든다).
 *
 * @returns 만든 줄 수
 */
export async function runPlanSeatMonth(now = new Date()): Promise<{ created: number; period: string }> {
  const period = monthOfDay(kstToday(now))
  const plans = await prisma.licensePlan.findMany({
    where: { unitPrice: { not: null }, seatMonths: { none: { period } } },
    select: { id: true },
  })
  let created = 0
  for (const { id } of plans) {
    created += await prisma.$transaction(async (tx) => {
      if (await tx.planSeatMonth.findUnique({ where: { planId_period: { planId: id, period } } })) return 0
      const last = await tx.planSeatMonth.findFirst({ where: { planId: id, period: { lt: period } }, orderBy: { period: 'desc' } })
      if (!last) {
        await recordPlanMonths(tx, [id], `${period}-01`)
        return 1
      }
      await tx.planSeatMonth.create({
        data: {
          planId: id, softwareId: last.softwareId, period, seatCap: last.seatCap, seatsUsed: last.seatsUsed,
          unitPrice: last.unitPrice, unitPriceMonths: last.unitPriceMonths, currency: last.currency,
        },
      })
      return 1
    })
  }
  return { created, period }
}

/** 상한이 없는 플랜은 넘길 수가 없다. 0 을 돌려준다. */
function overOf(seatTotal: number | null, used: number): number {
  return seatTotal === null ? 0 : Math.max(0, used - seatTotal)
}

type PlanRow = Prisma.LicensePlanGetPayload<Record<string, never>>

function toPlanDto(
  ctx: Ctx,
  p: PlanRow,
  n: { used: number; members: number },
): PlanDto {
  // 칸마다 정보 공개 범위를 따른다(07-permissions, 단계 U-4). 숨긴 칸은 보내지 않는다.
  // 플랜 단가는 금액이라 항목이 `cost` 다 — 비용 권한이 없어도 최고 관리자가 공개하면 보인다(05-questions X-1 · U4-4).
  return {
    id: p.id, version: p.version, softwareId: p.softwareId,
    ...(canSeeField(ctx, fields.plan) ? { name: p.name } : {}),
    ...(canSeeField(ctx, fields.seats)
      ? { seatTotal: p.seatTotal, used: n.used, members: n.members, over: overOf(p.seatTotal, n.used) }
      : {}),
    ...(canSeeField(ctx, fields.planPrice) ? { unitPrice: money(p.unitPrice), unitPriceMonths: p.unitPriceMonths } : {}),
    currency: p.currency,
    order: p.order,
    isDefault: p.isDefault,
  }
}

/** 소프트웨어의 계정 수 — 좌석 정보(`software.seats`)와 같이 간다. */
const countOf = (ctx: Ctx, n: number) => (canSeeField(ctx, fields.seats) ? { accountCount: n } : {})

const NO_SEATS = { used: 0, members: 0 }

// ── 소프트웨어 조회 ───────────────────────────────────

/**
 * `managerLeft` — 맡은 사람이 퇴사해 **관리 책임자 재지정이 필요한** 소프트웨어만(05-questions U5-7 (나)). 회수 대기에 넣지 않고
 * 목록에서 거른다 — 하드웨어 자산의 같은 거르기와 같다(02-data-model).
 */
export type SoftwareFilter = {
  type?: SoftwareType; q?: string; managerLeft?: boolean; managerId?: string
  /** 보안 검토(03-flows 35 · 리뷰 R-239) — 검토 없음 · 가장 늦은 결론이 조건부 · 보류 */
  review?: ReviewFilter
  /** 읽을 줄 수(기본 500). 즉시 내보내기는 상한보다 한 줄 더 읽어 넘침을 안다 — 몰래 자르지 않는다(03-flows 15) */
  limit?: number
}

/** 관리 책임자 · 이관 대기를 읽는 모양 — 목록과 상세가 같이 쓴다. */
const MANAGER_INCLUDE = {
  manager: { select: { name: true, status: true, org: { select: { name: true } } } },
  managerPending: { select: { name: true } },
} as const

type ManagerRow = {
  id: string
  managerId: string | null
  managerPendingId: string | null
  manager: { name: string; status: string; org: { name: string } | null } | null
  managerPending: { name: string } | null
}

/**
 * 관리 책임자 칸과 이 사람이 할 수 있는 것. 이름은 정보 공개 범위 `software.manager` 를 따른다(07-permissions) —
 * 숨김이면 관리 책임자 · 이관 대기 칸을 빼고, 판정 결과(`can`)만 보낸다.
 */
function managerPart(ctx: Ctx, r: ManagerRow): Pick<SoftwareDto, 'manager' | 'managerPending' | 'can'> {
  const can = {
    manage: canManageAccountOf(ctx, r),
    assignManager: canAssignManager(ctx),
    acceptManager: canAcceptManager(ctx, r),
    // 플랜 단가 칸(`software.planPrice`)이 이 사람에게 보이는가 — 플랜이 하나도 없어도 플랜 추가 칸이 단가를 물을지 안다
    seePlanPrice: canSeeField(ctx, fields.planPrice),
  }
  // 이관을 받을 본인에게는 이름이 숨김이어도 이관 대기를 보인다 — 자기에게 온 요청이다
  if (!canSeeField(ctx, fields.manager, r) && !can.acceptManager) return { can }
  return {
    can,
    manager: r.manager && r.managerId
      ? { id: r.managerId, name: r.manager.name, orgName: r.manager.org?.name ?? null, left: r.manager.status === 'LEFT' }
      : null,
    managerPending: r.managerPending ? { name: r.managerPending.name } : null,
  }
}

/**
 * `managerPart` 가 보인 관리 책임자 · 이관 대기에 "조직 · 직책" 을 더한다 — 같은 이름의 사람이 둘 이상일 때만(screens "사람 이름 옆
 * 보조 글", 리뷰 R-57). 숨긴 칸(`undefined`)은 넘기지 않는다 — 가린 이름에는 보조 글도 없다(절대 규칙 2). 소프트웨어 현황 · 상세가 쓴다.
 */
async function withManagerSubs(
  ctx: Ctx, list: { part: ReturnType<typeof managerPart>; r: ManagerRow }[],
): Promise<ReturnType<typeof managerPart>[]> {
  const subs = await sameNameSubs(ctx, list.flatMap(({ part, r }) => [part.manager ? r.managerId : null, part.managerPending ? r.managerPendingId : null]))
  const subOf = (id: string | null) => (id && subs.has(id) ? { sub: subs.get(id)! } : {})
  return list.map(({ part, r }) => ({
    ...part,
    ...(part.manager ? { manager: { ...part.manager, ...subOf(r.managerId) } } : {}),
    ...(part.managerPending ? { managerPending: { ...part.managerPending, ...subOf(r.managerPendingId) } } : {}),
  }))
}

/** 전체 검색의 "소프트웨어" 묶음(step-U U-10). 소프트웨어 목록과 같은 조회 권한 — 이름 · 공급사로 찾고 플랜 수를 보인다. */
export async function listSoftwareHits(ctx: Ctx, q: string, limit: number): Promise<SearchHit[]> {
  requireRead(ctx)
  const ci = partText(q)
  const rows = await prisma.software.findMany({
    where: { OR: [{ name: ci }, { vendor: ci }] },
    // 플랜 수에 기본 플랜은 세지 않는다(03-decisions 13-123 — 플랜을 따로 두지 않은 소프트웨어는 "플랜 0개")
    select: { id: true, name: true, vendor: true, _count: { select: { plans: { where: { isDefault: false } } } } },
    orderBy: { name: 'asc' },
    take: limit,
  })
  return rows.map((r) => ({
    kind: 'software', id: r.id, label: r.name, href: `/software/${r.id}`,
    sub: [r.vendor ?? '', `플랜 ${r._count.plans}개`].filter(Boolean).join(' · '),
  }))
}

export async function listSoftware(ctx: Ctx, f: SoftwareFilter = {}): Promise<SoftwareDto[]> {
  requireRead(ctx)
  const byReview = f.review ? await reviewWhere(f.review) : null
  const rows = await prisma.software.findMany({
    where: {
      ...(byReview ?? {}),
      ...(f.type ? { type: f.type } : {}),
      ...(f.q
        ? {
            OR: [
              { name: partText(f.q) },
              { vendor: partText(f.q) },
            ],
          }
        : {}),
      ...(f.managerLeft ? { manager: { status: 'LEFT' as const } } : {}),
      ...(managerFilterOf(ctx, f.managerId) ? { managerId: f.managerId } : {}),
    },
    include: {
      plans: { orderBy: PLAN_ORDER },
      // 해제된 계정은 세지 않는다. 그래야 listAccounts 의 기본 조회와 숫자가 맞는다.
      _count: { select: { accounts: { where: { status: { not: 'RELEASED' } } } } },
      ...MANAGER_INCLUDE,
    },
    orderBy: { name: 'asc' },
    ...(f.limit ? { take: f.limit } : {}),
  })

  const [used, managers] = await Promise.all([
    planCounts(rows.map((r) => r.id)),
    withManagerSubs(ctx, rows.map((r) => ({ part: managerPart(ctx, r), r }))),
  ])
  return rows.map((r, i) => ({
    id: r.id, version: r.version, name: r.name, vendor: r.vendor,
    type: r.type as SoftwareType, note: r.note, companyWide: r.companyWide,
    plans: r.plans.map((p) => toPlanDto(ctx, p, used.get(p.id) ?? NO_SEATS)),
    ...countOf(ctx, r._count.accounts),
    ...managers[i]!,
  }))
}

export async function getSoftware(ctx: Ctx, id: string): Promise<SoftwareDto> {
  requireRead(ctx)
  const r = await prisma.software.findUnique({
    where: { id },
    include: {
      plans: { orderBy: PLAN_ORDER },
      _count: { select: { accounts: { where: { status: { not: 'RELEASED' } } } } },
      ...MANAGER_INCLUDE,
    },
  })
  if (!r) throw new NotFound(id)
  const [used, [manager], review] = await Promise.all([
    planCounts([r.id]), withManagerSubs(ctx, [{ part: managerPart(ctx, r), r }]), latestReviewOf(r.id),
  ])
  return {
    id: r.id, version: r.version, name: r.name, vendor: r.vendor,
    type: r.type as SoftwareType, note: r.note, companyWide: r.companyWide,
    plans: r.plans.map((p) => toPlanDto(ctx, p, used.get(p.id) ?? NO_SEATS)),
    ...countOf(ctx, r._count.accounts),
    ...manager!,
    review,
  }
}

// ── 도입 보안 검토(03-flows 35, 03-decisions 13-285 · 리뷰 R-239) ──────────────

/** 가장 늦은 기록의 순서 — 검토일이 늦은 것, 같은 날이면 늦게 기록한 것 */
const REVIEW_ORDER = [{ reviewedOn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }] satisfies Prisma.SoftwareReviewOrderByWithRelationInput[]

async function latestReviewOf(softwareId: string): Promise<SoftwareReviewDto | null> {
  const row = await prisma.softwareReview.findFirst({
    where: { softwareId }, orderBy: REVIEW_ORDER, select: { id: true, reviewedOn: true, result: true, fileKey: true },
  })
  return row ? { id: row.id, day: dayOf(row.reviewedOn)!, result: row.result, hasFile: row.fileKey !== null } : null
}

/** 소프트웨어마다 가장 늦은 결론 — 기록이 있는 소프트웨어만. 한 해 수십 줄이라 한 번에 읽는다 */
async function latestResults(db: Pick<Prisma.TransactionClient, 'softwareReview'> = prisma): Promise<Map<string, SoftwareReviewResult>> {
  const rows = await db.softwareReview.findMany({
    orderBy: [{ softwareId: 'asc' }, ...REVIEW_ORDER], distinct: ['softwareId'], select: { softwareId: true, result: true },
  })
  return new Map(rows.map((r) => [r.softwareId, r.result]))
}

/** 목록 "보안 검토" 선택 칸 — 검토 없음은 기록이 없는 것, 조건부 · 보류는 가장 늦은 결론 */
async function reviewWhere(f: ReviewFilter): Promise<Prisma.SoftwareWhereInput> {
  const want = REVIEW_FILTER_RESULT[f]
  if (want === null) return { reviews: { none: {} } }
  const ids = [...(await latestResults())].filter(([, r]) => r === want).map(([id]) => id)
  return { id: { in: ids } }
}

export type SoftwareReviewInput = {
  softwareId: string
  /** 한국 날짜 `YYYY-MM-DD` */
  reviewedOn: string
  result: SoftwareReviewResult
  file?: { name: string; bytes: Uint8Array }
}

/**
 * 보안 검토 기록(03-flows 35) — `software` 수정 또는 그 소프트웨어의 관리 책임자(할당과 같은 사람). 다시 검토하면 새 줄을 더하고
 * 지난 줄은 남긴다. 문서는 FileStore `software-reviews/<id>` 에 먼저 두고, 트랜잭션이 실패하면 지운다(서약서와 같은 순서).
 */
export async function recordSoftwareReview(ctx: Ctx, input: SoftwareReviewInput, now: Date = new Date()): Promise<{ id: string }> {
  requireRead(ctx)
  const bad = reviewDayError(input.reviewedOn, kstToday(now))
  if (bad) throw new Invalid(bad === 'future' ? ko.reviewFuture : ko.reviewDayShape)
  const file = input.file
  if (file && file.bytes.byteLength === 0) throw new Invalid(ko.reviewEmptyFile)
  if (file && file.bytes.byteLength > SOFTWARE_REVIEW_FILE_MAX_BYTES) throw new Invalid(ko.reviewTooBig)
  const sw = await prisma.software.findUnique({ where: { id: input.softwareId }, select: { id: true, name: true, managerId: true } })
  if (!sw) throw new NotFound(input.softwareId)
  requireManageOf(ctx, sw)
  const id = crypto.randomUUID()
  const fileKey = file ? `software-reviews/${id}` : null
  const filename = file ? cleanFileName(file.name) : null
  if (file && fileKey) await fileStore().put(fileKey, file.bytes, 'application/octet-stream')
  try {
    await prisma.$transaction(async (tx) => {
      await tx.softwareReview.create({
        data: {
          id, softwareId: sw.id, reviewedOn: dayToDate(input.reviewedOn), result: input.result, fileKey, filename,
          size: file?.bytes.byteLength ?? null, createdBy: ctx.userId, createdAt: now,
        },
      })
      await writeChangeLog(tx, ctx, {
        entity: 'software', entityId: sw.id, type: 'SW_REVIEW', label: sw.name, action: 'CREATE',
        after: { reviewedOn: input.reviewedOn, result: input.result, filename, ...markOf({ byManager: asManager(ctx, sw) }) },
      })
    })
  } catch (e) {
    if (fileKey) await fileStore().delete(fileKey).catch(() => {})
    throw e
  }
  return { id }
}

/**
 * 검토 문서 다운로드 — 절대 규칙 7 의 "첨부 다운로드" 지점(07-permissions "내려받기 지점"). 정책을 먼저 묻고, 검토 행이 주소의
 * 소프트웨어 것인지 확인한 뒤에 파일을 읽는다. 아니면 없는 것과 같다.
 */
export async function getSoftwareReviewFile(ctx: Ctx, softwareId: string, reviewId: string): Promise<{ filename: string; bytes: Uint8Array }> {
  if (!canReadSoftware(ctx)) throw new NotFound()
  const row = await prisma.softwareReview.findUnique({ where: { id: reviewId }, select: { softwareId: true, fileKey: true, filename: true } })
  if (!row || row.softwareId !== softwareId || !row.fileKey) throw new NotFound()
  const bytes = await fileStore().get(row.fileKey)
  if (!bytes) throw new NotFound()
  return { filename: row.filename ?? 'file', bytes }
}

/** 정기 점검 "도입 소프트웨어 재검토" 건수(04-architecture `checkCounts`) — 받은 `tx` 로만 */
export async function countSoftwareReviewTx(tx: Prisma.TransactionClient): Promise<{ software: number; noReview: number; conditional: number }> {
  const [ids, latest] = await Promise.all([tx.software.findMany({ select: { id: true } }), latestResults(tx)])
  return countSoftwareReviews(ids.map((r) => latest.get(r.id) ?? null))
}

/**
 * 여러 소프트웨어의 이름만. 계약 목록이 대상 이름을 채울 때 쓴다 —
 * 건마다 getSoftware 를 부르면 질의가 건수의 세 배로 늘어난다.
 */
export async function listSoftwareNames(
  ctx: Ctx,
  ids: string[],
): Promise<Map<string, string>> {
  requireRead(ctx)
  if (ids.length === 0) return new Map()
  const rows = await prisma.software.findMany({
    where: { id: { in: [...new Set(ids)] } },
    select: { id: true, name: true },
  })
  return new Map(rows.map((r) => [r.id, r.name]))
}

/**
 * 소프트웨어마다 관리자가 적은 내년 예상 인상률(02-data-model `expectedRaisePct`, 03-decisions 13-189, 리뷰 R-101) — 적은 것만.
 * 재무 "내년 예상" 과 소프트웨어 상세 · 수정의 칸이 cost 에서 읽는다. 값은 소수 한 자리 %. 금액 공개 판정은 읽는 cost 가 한다.
 */
export async function listSoftwareRaises(ctx: Ctx, ids?: readonly string[]): Promise<Map<string, number>> {
  requireRead(ctx)
  const rows = await prisma.software.findMany({
    where: { expectedRaisePct: { not: null }, ...(ids ? { id: { in: [...new Set(ids)] } } : {}) },
    select: { id: true, expectedRaisePct: true },
  })
  return new Map(rows.map((r) => [r.id, Number(r.expectedRaisePct!.toString())]))
}

/**
 * 여러 플랜의 이름과 소프트웨어를 한 번에. 계약이 한 플랜을 덮을 때(contract_target.planId) cost 가
 * 대상 이름을 채우고, 그 플랜이 계약의 소프트웨어 것인지 미리 본다(03-flows 13 "플랜별 갱신일").
 */
export async function listPlanBriefs(
  ctx: Ctx,
  ids: string[],
): Promise<Map<string, { softwareId: string; name: string }>> {
  requireRead(ctx)
  if (ids.length === 0) return new Map()
  const rows = await prisma.licensePlan.findMany({
    where: { id: { in: [...new Set(ids)] } },
    select: { id: true, softwareId: true, name: true },
  })
  return new Map(rows.map((r) => [r.id, { softwareId: r.softwareId, name: r.name }]))
}

// ── 소프트웨어 쓰기 ───────────────────────────────────

export type SoftwareInput = {
  name: string
  vendor: string | null
  type: SoftwareType
  note: string | null
  /** 전사 공통(02-data-model software.companyWide, 단계 U-8). 비우면 끔 */
  companyWide?: boolean
  /**
   * 기본 플랜의 좌석 상한 · 단가(02-data-model license_plan.isDefault, 03-decisions 13-123, 리뷰 R-38) — 만들 때만. 비우면 상한 · 단가 없음.
   * 단가를 실으면 플랜 단가 쓰기 권한(`software.planPrice`)이 있어야 한다 — 플랜 추가와 같다
   */
  defaultPlan?: { seatTotal: number | null; unitPrice: string | null; unitPriceMonths?: number | null; currency: string | null }
  /** 원장에 없는 앱의 "새로 등록"(03-flows 47 · 리뷰 R-301) — 만들 때만. 같은 트랜잭션에서 그 앱을 잇는다 */
  unlistedApp?: { provider: 'MICROSOFT'; appKey: string }
}

/** 기본 플랜의 이름 — 따로 정하지 않는다(03-decisions 13-123). 플랜 요약 표 · 계정 표에 이 글자로 보인다 */
export const DEFAULT_PLAN_NAME = '기본 플랜'

function isUnique(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002'
}

export async function createSoftware(ctx: Ctx, input: SoftwareInput): Promise<{ id: string; defaultPlanId: string }> {
  requireManage(ctx)
  const name = input.name.trim()
  if (!name) throw new Invalid('이름을 입력해야 합니다.')
  const dp = input.defaultPlan ?? { seatTotal: null, unitPrice: null, unitPriceMonths: null, currency: null }
  requirePlanPriceWrite(ctx, dp.unitPrice != null || dp.unitPriceMonths != null || dp.currency != null)
  const unitPriceMonths = priceMonthsOf(dp.unitPrice, dp.unitPriceMonths)
  assertPlan({ ...dp, unitPriceMonths })

  try {
    return await prisma.$transaction(async (tx) => {
      const row = await tx.software.create({
        data: { name, vendor: input.vendor, type: input.type, note: input.note, companyWide: input.companyWide ?? false },
      })
      await writeChangeLog(tx, ctx, {
        entity: 'software', entityId: row.id, type: 'SW_CREATE',
        label: row.name, action: 'CREATE', after: row,
      })
      // 기본 플랜 — 소프트웨어마다 하나, 저절로(13-123). 단가가 있으면 이 달 줄(13-121 ①)
      const plan = await tx.licensePlan.create({
        data: {
          softwareId: row.id, name: DEFAULT_PLAN_NAME, isDefault: true,
          seatTotal: dp.seatTotal, unitPrice: dp.unitPrice, unitPriceMonths, currency: dp.currency,
        },
      })
      await writeChangeLog(tx, ctx, {
        entity: 'license_plan', entityId: plan.id, type: 'PLAN_CREATE',
        label: `${row.name} · ${plan.name}`, action: 'CREATE', after: plan,
      })
      await recordPlanMonths(tx, [plan.id])
      // 원장에 없는 앱의 "새로 등록"(03-flows 47 · R-301) — 같은 트랜잭션에서 잇는다
      if (input.unlistedApp) {
        const { key, row: app } = await openUnlistedTx(tx, ctx, input.unlistedApp)
        await linkUnlistedTx(tx, ctx, key, app, { id: row.id, name: row.name }, new Date())
      }
      // 기본 플랜 id — 등록 창의 "연동 라이선스"(13-351)를 같은 저장 요청으로 이어 저장한다
      return { id: row.id, defaultPlanId: plan.id }
    })
  } catch (e) {
    if (isUnique(e)) throw new Conflict('같은 이름의 소프트웨어가 이미 등록되어 있습니다.')
    throw e
  }
}

export async function updateSoftware(
  ctx: Ctx,
  input: Partial<SoftwareInput> & { id: string; version: number; expectedRaisePct?: string | null },
): Promise<void> {
  requireManage(ctx)
  const name = input.name?.trim()
  if (input.name !== undefined && !name) throw new Invalid('이름을 입력해야 합니다.')
  // 내년 예상 인상률(02-data-model `expectedRaisePct`, 03-decisions 13-189, 리뷰 R-101) — 금액을 보는 칸이라 화면은 비용을 볼 때만 연다.
  // 쓰기도 같은 판정: `cost` 조회 권한이 없거나 내년 예상 비용(`cost.forecast`)이 숨김이면 이 칸을 받지 않는다(조회를 숨긴 사람에게 칸이 있다는
  // 것도 알리지 않는다 — 다른 칸은 그대로 고친다)
  let raise: number | null | undefined
  if (input.expectedRaisePct !== undefined) {
    if (!canSeeCost(ctx) || isHiddenFromReaders(ctx, forecastRef)) throw new Forbidden()
    raise = input.expectedRaisePct === null ? null : parseRaise(input.expectedRaisePct)
    if (raise === undefined) throw new Invalid('내년 예상 인상률은 -50 ~ 100 사이의 숫자로, 소수 한 자리까지 입력합니다. 비우면 자동으로 정합니다.')
  }

  try {
    await prisma.$transaction(async (tx) => {
      const before = await tx.software.findUnique({ where: { id: input.id } })
      if (!before) throw new NotFound(input.id)

      const { count } = await tx.software.updateMany({
        where: { id: input.id, version: input.version },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(input.vendor !== undefined ? { vendor: input.vendor } : {}),
          ...(input.type !== undefined ? { type: input.type } : {}),
          ...(input.note !== undefined ? { note: input.note } : {}),
          ...(input.companyWide !== undefined ? { companyWide: input.companyWide } : {}),
          ...(raise !== undefined ? { expectedRaisePct: raise === null ? null : new Prisma.Decimal(raise.toFixed(1)) } : {}),
          version: { increment: 1 },
        },
      })
      if (count === 0) throw new Conflict(common.stale)

      const after = await tx.software.findUnique({ where: { id: input.id } })
      await writeChangeLog(tx, ctx, {
        entity: 'software', entityId: input.id, type: 'SW_UPDATE',
        label: after!.name, action: 'UPDATE', before, after,
      })
    })
  } catch (e) {
    if (isUnique(e)) throw new Conflict('같은 이름의 소프트웨어가 이미 등록되어 있습니다.')
    throw e
  }
}

export async function deleteSoftware(ctx: Ctx, id: string): Promise<void> {
  requireDelete(ctx)
  const reviewKeys: string[] = []
  await prisma.$transaction(async (tx) => {
    const before = await tx.software.findUnique({ where: { id } })
    if (!before) throw new NotFound(id)

    // 딸린 것이 있으면 막는다. DB 도 막지만 메시지가 없다. **넷을 다 센 뒤 걸린 것만 한 문장으로**(13-176 ⑦, 리뷰 R-90 다) —
    // 하나씩 막으면 하나를 치우고 다시 눌러야 다음 까닭이 보였다. 기본 플랜은 세지 않는다 — 계정이 없으면 함께 지운다(13-123).
    // 기본 플랜의 달별 비용 기록은 지난 달 줄이 있으면 막고(13-121 ③), 이 달 줄만 있으면 함께 지운다
    const period = monthOfDay(kstToday())
    const [plans, accounts, requests, jobDefaults, contractTargets, pastCost] = [
      await tx.licensePlan.count({ where: { softwareId: id, isDefault: false } }),
      await tx.softwareAccount.count({ where: { softwareId: id } }),
      await tx.accountRequest.count({ where: { softwareId: id } }),
      await tx.jobDefaultPlan.count({ where: { softwareId: id } }),
      await tx.contractTarget.count({ where: { softwareId: id } }),
      await tx.planSeatMonth.count({ where: { softwareId: id, period: { lt: period } } }),
    ]
    const blocked = softwareDeleteBlocked({ plans, accounts, requests, jobDefaults, contractTargets, pastCost })
    if (blocked) throw new Conflict(blocked)
    await tx.planSeatMonth.deleteMany({ where: { softwareId: id } })
    await tx.licensePlan.deleteMany({ where: { softwareId: id, isDefault: true } })
    // 보안 검토 줄은 함께 지운다(03-flows 35 "지움") — 파일은 트랜잭션 뒤에
    const reviews = await tx.softwareReview.findMany({ where: { softwareId: id, fileKey: { not: null } }, select: { fileKey: true } })
    reviewKeys.push(...reviews.map((r) => r.fileKey!))
    await tx.softwareReview.deleteMany({ where: { softwareId: id } })

    await tx.software.delete({ where: { id } })
    await writeChangeLog(tx, ctx, {
      entity: 'software', entityId: id, type: 'SW_DELETE',
      label: before.name, action: 'DELETE', before,
    })
  })
  for (const k of reviewKeys) {
    await fileStore().delete(k).catch((e) => {
      log.warn({ softwareId: id, ...errFields(e) }, '검토 줄은 삭제했으나 검토 문서 파일을 삭제하지 못했다')
    })
  }
}

// ── 플랜 ──────────────────────────────────────────────

export type PlanInput = {
  softwareId: string
  name: string
  /** null 이면 좌석 상한이 없다. 0 과 뜻이 다르다. */
  seatTotal: number | null
  unitPrice: string | null
  /**
   * 단가 기준 — 그 단가가 몇 달 치인가(03-flows 10 "플랜 단가와 단가 기준", 03-decisions 13-66). 단가를 적고 이것을 비우면 월(1)이다.
   * 단가가 없으면 함께 비운다 — 보내도 버린다.
   */
  unitPriceMonths?: number | null
  currency: string | null
  order?: number
  /**
   * 기본 플랜의 계정을 이 플랜으로 옮긴다(03-decisions 13-123, screens "플랜을 처음 더하면 … 옮길까요?"). 옮긴 뒤 기본 플랜이 비고
   * 지난 달 비용 기록이 없으면 기본 플랜을 지운다. 만들 때만 쓴다
   */
  moveDefaultAccounts?: boolean
}

/** 저장할 단가 기준 — 단가가 없으면 없고, 있으면 보낸 값 · 지금 값 · 월(1) 순서다. 단가와 짝이다(CHECK). */
function priceMonthsOf(unitPrice: string | null, given: number | null | undefined, current: number | null = null): number | null {
  if (unitPrice === null) return null
  return given ?? current ?? PRICE_BASIS_DEFAULT
}

function assertPlan(input: Pick<PlanInput, 'seatTotal' | 'unitPrice' | 'currency'> & { unitPriceMonths: number | null }) {
  if (input.unitPriceMonths !== null && !isPriceBasisMonths(input.unitPriceMonths)) {
    throw new Invalid('단가 기준은 월 · 분기 · 반기 · 연 · 2년 ~ 10년 가운데 하나여야 합니다.')
  }
  if (input.seatTotal !== null && (!Number.isInteger(input.seatTotal) || input.seatTotal < 0)) {
    throw new Invalid('시트 수는 0 이상의 정수이거나 비어 있어야 합니다.')
  }
  if (input.currency !== null && !CURRENCY.test(input.currency)) {
    throw new Invalid('통화는 USD 처럼 세 자리 대문자로 입력하십시오.')
  }
  if (input.unitPrice !== null) {
    const n = Number(input.unitPrice)
    if (!Number.isFinite(n) || n < 0) throw new Invalid('단가는 0 이상의 숫자여야 합니다.')
    // 상한을 보지 않으면 Decimal 자리를 넘겨 400 이 날 자리에서 500 이 나간다.
    if (n >= MAX_MONEY) throw new Invalid('단가가 너무 큽니다.')
  }
}

/**
 * **숨긴 칸은 쓰지도 못한다**(07-permissions "숨긴 칸은 쓰기도 막는다", 03-decisions 13-85). 플랜 단가(`software.planPrice`)가 이
 * 사람에게 숨김인데 요청이 단가 · 단가 기준 · 통화를 고치려 하면 거절한다 — 권한 없음과 같은 답. 쓰기가 읽기를 우회하지 않게.
 * 그 칸을 싣지 않은 요청(이름 · 좌석 상한만)은 그대로 받는다.
 */
/** 대량 작업의 트랜잭션 제한 — CSV 적용 · 임직원 동기화와 같은 120초(리뷰 R-380) */
const BULK_TX = { timeout: 120_000, maxWait: 10_000 } as const

function requirePlanPriceWrite(ctx: Ctx, writesPrice: boolean) {
  if (writesPrice && !canSeeField(ctx, fields.planPrice)) throw new Forbidden()
}

/**
 * 이름 있는 플랜을 더할 때 기본 플랜을 걷는다(03-decisions 13-123). `move` 면 기본 플랜의 계정을 새 플랜으로 옮긴다 — 계정마다 `ACCOUNT_UPDATE`
 * 한 줄(플랜을 바꾼 것과 같다). 그 뒤 기본 플랜이 비고 지난 달 비용 기록이 없으면 지운다(`PLAN_DELETE`) — 빈 "기본 플랜" 줄이 플랜 요약 표에 남지 않게.
 * 지난 달 기록이 있으면 남긴다(13-121 ③). 남은 기본 플랜의 id 를 돌려준다(이 달 줄을 고쳐 쓰게).
 */
async function retireDefaultPlan(
  tx: Prisma.TransactionClient, ctx: Ctx, softwareId: string, toPlanId: string, label: string, move: boolean,
): Promise<{ defaultPlanId: string | null }> {
  const def = await tx.licensePlan.findFirst({ where: { softwareId, isDefault: true }, include: { software: { select: { name: true } } } })
  if (!def || def.id === toPlanId) return { defaultPlanId: null }
  const accounts = move ? await tx.softwareAccount.findMany({ where: { planId: def.id } }) : []
  // 계정은 한 번에 옮기고(리뷰 R-380 — 계정 수천 개도 제한 시간 안에), 이력은 계정마다 한 줄
  if (accounts.length > 0) {
    const n = await tx.softwareAccount.updateMany({ where: { id: { in: accounts.map((a) => a.id) }, planId: def.id }, data: { planId: toPlanId, version: { increment: 1 } } })
    if (n.count !== accounts.length) throw new Conflict('그 사이 계정이 변경되었습니다. 화면을 새로고침하십시오.')
  }
  for (const a of accounts) {
    await writeChangeLog(tx, ctx, {
      entity: 'software_account', entityId: a.id, type: 'ACCOUNT_UPDATE',
      label, action: 'UPDATE', before: { planId: a.planId }, after: { planId: toPlanId },
    })
  }
  const period = monthOfDay(kstToday())
  const [left, past] = await Promise.all([
    tx.softwareAccount.count({ where: { planId: def.id } }),
    tx.planSeatMonth.count({ where: { planId: def.id, period: { lt: period } } }),
  ])
  if (left > 0 || past > 0) return { defaultPlanId: def.id }
  await tx.planSeatMonth.deleteMany({ where: { planId: def.id, period } })
  // 직무 기본 라이선스 · 요청이 가리키면 외래 키가 막는다 — 그때는 남긴다(지우지 못하는 것이 잃는 것보다 낫다).
  // 업무 도구 연동 라이선스가 연결돼 있어도 남긴다 — 플랜을 처음 더해도 연결은 기본 플랜에 그대로 남는다(13-351 ③)
  const refs = await Promise.all([
    tx.jobDefaultPlan.count({ where: { planId: def.id } }), tx.accountRequest.count({ where: { planId: def.id } }),
    tx.seatSyncSku.count({ where: { planId: def.id } }),
  ])
  if (refs[0] + refs[1] + refs[2] > 0) return { defaultPlanId: def.id }
  await tx.licensePlan.delete({ where: { id: def.id } })
  await writeChangeLog(tx, ctx, {
    entity: 'license_plan', entityId: def.id, type: 'PLAN_DELETE', label: `${def.software.name} · ${def.name}`, action: 'DELETE', before: def,
  })
  return { defaultPlanId: null }
}

export async function createPlan(ctx: Ctx, input: PlanInput): Promise<{ id: string }> {
  requireManage(ctx)
  // 만들 때는 api 가 단가 · 통화 칸을 요구한다 — 빈 값(`null`)은 "단가 없음" 이라 숨김인 사람도 보낼 수 있다. 값이 있으면 쓰기다
  requirePlanPriceWrite(ctx, input.unitPrice != null || input.unitPriceMonths != null || input.currency != null)
  const name = input.name.trim()
  if (!name) throw new Invalid('플랜 이름을 입력해야 합니다.')
  const unitPriceMonths = priceMonthsOf(input.unitPrice, input.unitPriceMonths)
  assertPlan({ ...input, unitPriceMonths })

  try {
    return await prisma.$transaction(async (tx) => {
      const sw = await tx.software.findUnique({ where: { id: input.softwareId } })
      if (!sw) throw new NotFound(input.softwareId)

      const row = await tx.licensePlan.create({
        data: {
          softwareId: input.softwareId, name,
          seatTotal: input.seatTotal,
          unitPrice: input.unitPrice,
          unitPriceMonths,
          currency: input.currency,
          order: input.order ?? 0,
        },
      })
      await writeChangeLog(tx, ctx, {
        entity: 'license_plan', entityId: row.id, type: 'PLAN_CREATE',
        label: `${sw.name} · ${row.name}`, action: 'CREATE', after: row,
      })
      // 이름 있는 플랜을 더하면 기본 플랜을 걷는다(03-decisions 13-123, screens "플랜을 처음 더하면 … 옮길까요?") — 옮기기를 고르면
      // 계정을 이 플랜으로 옮기고, 기본 플랜이 비고 지난 달 비용 기록이 없으면 지운다. 계정이 남으면(옮기지 않음) 기본 플랜도 남는다
      const moved = await retireDefaultPlan(tx, ctx, input.softwareId, row.id, `${sw.name} · ${row.name}`, input.moveDefaultAccounts ?? false)
      // 단가 플랜이면 이 달 줄(13-121 ①). 기본 플랜이 남았으면 그 줄도 고쳐 쓴다
      await recordPlanMonths(tx, [row.id, moved.defaultPlanId])
      return { id: row.id }
    }, BULK_TX) // 기본 플랜 계정 이동이 수천 개일 수 있다(리뷰 R-380)
  } catch (e) {
    if (isUnique(e)) throw new Conflict('같은 이름의 플랜이 이미 있습니다.')
    throw e
  }
}

export async function updatePlan(
  ctx: Ctx,
  input: Omit<Partial<PlanInput>, 'softwareId'> & { id: string; version: number },
): Promise<void> {
  requireManage(ctx)
  // 고칠 때는 칸을 실은 것 자체가 쓰기다 — 빈 값(`null`)은 단가를 지운다. 볼 수 없는 단가를 지우는 것도 막는다
  requirePlanPriceWrite(ctx, input.unitPrice !== undefined || input.unitPriceMonths !== undefined || input.currency !== undefined)
  const name = input.name?.trim()
  if (input.name !== undefined && !name) throw new Invalid('플랜 이름을 입력해야 합니다.')

  try {
    await prisma.$transaction(async (tx) => {
      const before = await tx.licensePlan.findUnique({
        where: { id: input.id },
        include: { software: { select: { name: true } } },
      })
      if (!before) throw new NotFound(input.id)

      const unitPrice = input.unitPrice !== undefined ? input.unitPrice : money(before.unitPrice)
      // 단가와 짝 — 단가를 지우면 기준도 지우고, 단가가 있으면 보낸 값 · 지금 값 · 월 순서로 채운다
      const unitPriceMonths = priceMonthsOf(unitPrice, input.unitPriceMonths, before.unitPriceMonths)
      assertPlan({
        seatTotal: input.seatTotal !== undefined ? input.seatTotal : before.seatTotal,
        unitPrice,
        unitPriceMonths,
        currency: input.currency !== undefined ? input.currency : before.currency,
      })

      const { count } = await tx.licensePlan.updateMany({
        where: { id: input.id, version: input.version },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(input.seatTotal !== undefined ? { seatTotal: input.seatTotal } : {}),
          ...(input.unitPrice !== undefined ? { unitPrice: input.unitPrice } : {}),
          unitPriceMonths,
          ...(input.currency !== undefined ? { currency: input.currency } : {}),
          ...(input.order !== undefined ? { order: input.order } : {}),
          version: { increment: 1 },
        },
      })
      if (count === 0) throw new Conflict(common.stale)

      const after = await tx.licensePlan.findUnique({ where: { id: input.id } })
      // 상한 · 단가가 바뀌었을 수 있다 — 이 달 줄을 지금 값으로(13-121 ①)
      await recordPlanMonths(tx, [input.id])
      await writeChangeLog(tx, ctx, {
        entity: 'license_plan', entityId: input.id, type: 'PLAN_UPDATE',
        label: `${before.software.name} · ${after!.name}`, action: 'UPDATE', before, after,
      })
    })
  } catch (e) {
    if (isUnique(e)) throw new Conflict('같은 이름의 플랜이 이미 있습니다.')
    throw e
  }
}

export async function deletePlan(ctx: Ctx, id: string): Promise<void> {
  requireDelete(ctx)
  await prisma.$transaction(async (tx) => {
    const before = await tx.licensePlan.findUnique({
      where: { id },
      include: { software: { select: { name: true } } },
    })
    if (!before) throw new NotFound(id)

    const accounts = await tx.softwareAccount.count({ where: { planId: id } })
    if (accounts > 0) throw new Conflict(`이 플랜을 쓰는 계정이 ${accounts}개 있어 삭제할 수 없습니다.`)
    // 달별 비용 기록(13-121 ③ — 지우지 않는 표). 지난 달 줄이 있으면 막는다 — 이미 센 비용이 사라지지 않게. 이 달 줄만 있으면 함께 지운다
    const period = monthOfDay(kstToday())
    const past = await tx.planSeatMonth.count({ where: { planId: id, period: { lt: period } } })
    if (past > 0) throw new Conflict('이 플랜의 월별 비용 기록이 있어 삭제할 수 없습니다. 단가를 삭제하고 시트를 비워 두십시오.')
    await tx.planSeatMonth.deleteMany({ where: { planId: id, period } })

    // 이 플랜만 덮는 계약이 있으면 외래키(Restrict)가 막는다. 계약은 cost(층 2)의 표라 여기서 세지 않는다 —
    // 거절을 문구로만 바꾼다(02-data-model contract_target).
    try {
      await tx.licensePlan.delete({ where: { id } })
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2003') {
        throw new Conflict('이 플랜만 덮는 계약이 있어 삭제할 수 없습니다. 계약에서 플랜을 먼저 제외하십시오.')
      }
      throw e
    }
    await writeChangeLog(tx, ctx, {
      entity: 'license_plan', entityId: id, type: 'PLAN_DELETE',
      label: `${before.software.name} · ${before.name}`, action: 'DELETE', before,
    })
  })
}

/**
 * 화면 · 내보내기가 플랜 이름을 읽을 때 함께 읽는 칸(03-decisions 13-127, 리뷰 R-38) — 기본 플랜인지와 그 소프트웨어의 플랜 수.
 * `shownPlanName` 이 이 값으로 "기본 플랜 하나뿐인가" 를 판정한다.
 */
const PLAN_PICK = { select: { name: true, isDefault: true, software: { select: { _count: { select: { plans: true } } } } } } as const
type PlanPick = { name: string; isDefault: boolean; software: { _count: { plans: number } } }

/**
 * 화면 · 내보내기에 적을 플랜 이름(03-decisions 13-127). **기본 플랜 하나뿐인 소프트웨어면 빈 글자** — 플랜 이름을 어디에도 보이지 않는다
 * (화면은 빈 칸, 내보내기는 빈 열). 다른 플랜과 함께 남은 기본 플랜은 "기본 플랜" 그대로. 플랜이 없으면 `null`.
 */
function shownPlanName(plan: PlanPick | null | undefined): string | null {
  if (!plan) return null
  return plan.isDefault && plan.software._count.plans <= 1 ? '' : plan.name
}

// ── 계정 ──────────────────────────────────────────────
// isAdmin 과 consumesSeat 는 별개 축이다. 좌석 집계는 consumesSeat 만 센다 — 03-flows 10.

type AccountRow = Prisma.SoftwareAccountGetPayload<{
  include: {
    software: { select: { name: true } }
    plan: typeof PLAN_PICK
    person: { select: { name: true; status: true } }
    sharedAccountResponsible: { select: { name: true; status: true } }
    sharedAccountResponsiblePending: { select: { name: true } }
  }
}>

const ACCOUNT_INCLUDE = {
  software: { select: { name: true } },
  plan: PLAN_PICK,
  person: { select: { name: true, status: true } },
  sharedAccountResponsible: { select: { name: true, status: true } },
  sharedAccountResponsiblePending: { select: { name: true } },
} as const

/**
 * `seeAll` 이 아니면 계정 식별자를 보내지 않는다.
 * 자기 계정의 식별자는 본인이 이미 아는 값이므로 그때는 보낸다.
 * 공용 계정의 식별자는 `shared.loginId` 를 따른다 — 책임자를 넘긴다(05-questions X-7, 판정은 U-5 에서 넓어진다).
 */
function toAccountDto(ctx: Ctx, r: AccountRow, seeAll: boolean, byCreator: ReadonlySet<string>): AccountDto {
  const loginId = r.isShared
    ? canSeeField(ctx, fields.loginId, { managerId: r.sharedAccountResponsibleId })
    : seeAll || r.personId !== null
  return {
    id: r.id, version: r.version,
    softwareId: r.softwareId, softwareName: r.software.name,
    planId: r.planId,
    ...(canSeeField(ctx, fields.plan) ? { planName: shownPlanName(r.plan) } : {}),
    personId: r.personId, personName: r.person?.name ?? null,
    isAdmin: r.isAdmin, consumesSeat: r.consumesSeat, isShared: r.isShared,
    sharedAccountResponsibleId: r.sharedAccountResponsibleId, sharedAccountResponsibleName: r.sharedAccountResponsible?.name ?? null,
    ...(loginId ? { loginId: r.loginId } : {}),
    status: r.status as AccountStatus,
    assignedOn: kstDayOf(r.createdAt) ?? '',
    // 회수 대기와 같은 기준(RECLAIM_WHERE) — 해제되지 않았고 사용자 또는 공용 계정 책임자가 퇴사했다.
    // 사람의 퇴사 여부가 드러나므로 **회수 대기 묶음을 보는 사람(모든 계정 조회)에게만** 싣는다 — 그 소프트웨어의
    // 관리 책임자는 계정 표를 보지만 회수 대기는 보지 않는다(account-list 의 `canReadAllAccounts`)
    reclaim: !canReadAllAccounts(ctx) || r.status === 'RELEASED' ? null
      : r.person?.status === 'LEFT' ? 'HOLDER_LEFT'
      : r.isShared && r.sharedAccountResponsible?.status === 'LEFT' ? 'RESPONSIBLE_LEFT'
      : r.autoMissingAt ? 'SEAT_MISSING'
      : null,
    // 업무 도구 자동 반영으로 들어온 할당(03-flows 41) — 회색 "자동" 태그 · title. 직접 수정했으면 싣지 않는다
    ...(r.autoProvider && !r.autoOff ? { auto: { provider: r.autoProvider, syncedAt: r.autoSyncedAt?.toISOString() ?? null } } : {}),
    ...(r.isShared
      ? {
          shared: {
            pending: r.sharedAccountResponsiblePending
              ? { name: r.sharedAccountResponsiblePending.name, byCreator: byCreator.has(r.id) }
              : null,
            can: {
              record: canManageAccountOf(ctx, sharedOf(r)),
              assignManager: canAssignManager(ctx),
              acceptManager: canAcceptManager(ctx, { managerPendingId: r.sharedAccountResponsiblePendingId }),
            },
          },
        }
      : {}),
  }
}

export type AccountFilter = {
  softwareId?: string
  personId?: string
  planId?: string
  isShared?: boolean
  status?: AccountStatus
  /** 기본은 해제된 계정을 숨긴다. 해제 이력을 볼 때만 켠다. */
  includeReleased?: boolean
  /**
   * 필터 버튼 "확인 필요"(03-decisions 13-4) — 회수 대기와 같은 기준: 퇴사자가 쓰는 계정 · 책임자가 퇴사한 공용 계정(해제됨 제외).
   */
  needsCheck?: boolean
  /** 필터 버튼 "관리 전용"(13-4) — 플랜 없이 좌석을 쓰지 않는 계정(03-flows 10, GWS 수퍼관리자 같은 것) */
  adminOnly?: boolean
  /**
   * 할 일 줄(확인 필요 · 관리 전용)의 묶음(03-decisions 13-7, R-36) — 한 계정이 둘을 함께 가질 수 있다(퇴사자가 쓰던 관리 전용 계정).
   * 기본 OR. 둘 다 고르지 않았거나 하나만 골랐으면 뜻이 없다
   */
  viewOp?: FilterOp
  /** 여러 개 고른 소프트웨어 · 계정 상태(R-36) — 값이 하나뿐인 줄이라 늘 OR. 하나만 받는 `softwareId` · `status` 와 함께 오면 둘 다 걸린다 */
  softwareIds?: string[]
  statuses?: AccountStatus[]
}

/** 계정 목록 필터 버튼의 건수(13-4) — 확인 필요 · 전체 · 관리 전용 */
export type AccountViewCounts = { check: number; all: number; admin: number }

/**
 * 계정 목록의 조건 하나 — 목록과 필터 버튼 건수가 같은 것을 지난다(04-ui "필터 버튼": 같은 조건 · 같은 권한).
 * `all` 이 아니면 자기 계정(공용 계정 목록이면 자기가 책임자인 것)으로 좁힌다 — 함정 27: 화면의 필터는 인가가 아니다.
 */
function accountWhere(ctx: Ctx, f: AccountFilter, all: boolean): Prisma.SoftwareAccountWhereInput {
  // 할 일 줄(13-4 · 13-7) — 한 줄 안은 OR(기본) 또는 AND, 줄 사이는 AND
  const views = [...(f.needsCheck ? [RECLAIM_WHERE] : []), ...(f.adminOnly ? [ADMIN_ONLY_WHERE] : [])]
  const statusGiven = Boolean(f.status) || (f.statuses?.length ?? 0) > 0
  return {
    AND: [
      {
        ...(f.softwareId ? { softwareId: f.softwareId } : {}),
        ...(f.planId ? { planId: f.planId } : {}),
        ...(f.isShared !== undefined ? { isShared: f.isShared } : {}),
        ...(f.status ? { status: f.status } : {}),
        ...(f.includeReleased || statusGiven ? {} : { status: { not: 'RELEASED' as const } }),
        // USER 는 자기 계정만. 질의로 남의 id 를 넣어도 자기 것으로 덮는다. 공용 계정 목록에서는 자기가 책임자이거나 이관을
        // 기다리는 계정도 본다 — 그 계정의 관리 책임자다(07-permissions "공용 계정 — 계정 정보 보기", 단계 U-5b)
        ...(all
          ? (f.personId ? { personId: f.personId } : {})
          : f.isShared
            ? { OR: [{ sharedAccountResponsibleId: ctx.personId }, { sharedAccountResponsiblePendingId: ctx.personId }] }
            : { personId: ctx.personId }),
      },
      ...(f.softwareIds?.length ? [{ softwareId: { in: f.softwareIds } }] : []),
      ...(f.statuses?.length ? [{ status: { in: f.statuses } }] : []),
      ...(f.viewOp === 'and' || views.length < 2 ? views : [{ OR: views }]),
    ],
  }
}

/** 관리 전용 계정 — 플랜이 없고 좌석을 쓰지 않는다(03-flows 10 "플랜 없음" 과 "상한 없음" 은 다른 뜻) */
const ADMIN_ONLY_WHERE = { planId: null, consumesSeat: false } satisfies Prisma.SoftwareAccountWhereInput

/**
 * 계정 목록. **USER 는 자기 계정만 본다** — 07-permissions.
 *
 * 좌석 숫자는 전사 공개지만 계정 식별자와 관리자 여부는 아니다. 화면이 거르는 것에
 * 맡기지 않고 질의에서 좁힌다 — 함정 27: 화면의 필터는 인가가 아니다.
 */
/**
 * @param opts.withPerson 사용자의 이메일 · 직무 이름을 함께 싣는다 — 소프트웨어 상세 계정 표(03-decisions 13-36)만 켠다.
 *   directory 가 `person.email` · `person.job` 공개 범위로 거른 값이다(받은 쪽은 다시 거르지 않는다). 모든 계정을 보는
 *   사람에게만 — 자기 계정만 보는 사람의 표에는 사용자 칸이 없다.
 * @param opts.withSameName 개인 계정 사용자의 "조직 · 직책"(`personSub`) — 같은 이름일 때만. 계정 관리 목록(R-54) · 소프트웨어 상세
 *   계정 표(R-57)가 켠다.
 * @param opts.withResponsibleSub 공용 계정 책임자 · 이관 대기의 "조직 · 직책" — 같은 이름일 때만. 공용 계정 카드(R-57)만 켠다.
 */
export async function listAccounts(
  ctx: Ctx, f: AccountFilter = {}, opts: { withPerson?: boolean; withSameName?: boolean; withResponsibleSub?: boolean } = {},
): Promise<AccountDto[]> {
  requireRead(ctx)
  // 그 소프트웨어의 관리 책임자는 그 소프트웨어의 계정 표를 본다(07-permissions "관리 책임자가 맡은 객체에 할 수 있는 것")
  const sw = f.softwareId ? await prisma.software.findUnique({ where: { id: f.softwareId }, select: { managerId: true } }) : null
  const all = canReadAllAccounts(ctx) || (sw !== null && canManageAccountOf(ctx, sw))
  // 자기 계정도 볼 수 없는 상태(임직원 연결이 없는 계정)면 빈 목록이다.
  if (!all && !ctx.personId) return []

  const rows = await prisma.softwareAccount.findMany({
    where: accountWhere(ctx, f, all),
    include: ACCOUNT_INCLUDE,
    orderBy: [{ software: { name: 'asc' } }, { person: { name: 'asc' } }],
  })
  // 이관 대기 중인 공용 계정 — 그 지정이 공용 계정을 만들며 고른 것인지(받는 사람 상자의 문장, 리뷰 R-76 나)
  const byCreator = await pendingByCreator(rows.filter((r) => r.isShared && r.sharedAccountResponsiblePendingId).map((r) => r.id))
  const plain = rows.map((r) => toAccountDto(ctx, r, all, byCreator))
  // 계정 관리 목록의 사용자 — 같은 이름일 때만 "조직 · 직책"(03-decisions 13-135 · 리뷰 R-54). 이름이 보이는 줄만 넘긴다.
  // 공용 계정 카드의 책임자 · 이관 대기(리뷰 R-57) — 책임자 이름은 공개 범위 표에 없어 늘 보인다
  const shown = [
    ...(opts.withSameName ? plain.filter((a) => !a.isShared && a.personName).map((a) => a.personId) : []),
    ...(opts.withResponsibleSub
      ? rows.filter((r) => r.isShared).flatMap((r) => [r.sharedAccountResponsible ? r.sharedAccountResponsibleId : null, r.sharedAccountResponsiblePendingId])
      : []),
  ]
  const subs = opts.withSameName || opts.withResponsibleSub ? await sameNameSubs(ctx, shown) : null
  const subOf = (id: string | null) => (id && subs?.has(id) ? subs.get(id)! : undefined)
  const list = subs
    ? plain.map((a, i) => {
      const r = rows[i]!
      if (!a.isShared) {
        const sub = opts.withSameName && a.personName ? subOf(a.personId) : undefined
        return sub ? { ...a, personSub: sub } : a
      }
      if (!opts.withResponsibleSub) return a
      const responsible = a.sharedAccountResponsibleName ? subOf(r.sharedAccountResponsibleId) : undefined
      const pending = a.shared?.pending ? subOf(r.sharedAccountResponsiblePendingId) : undefined
      return {
        ...a,
        ...(responsible ? { responsibleSub: responsible } : {}),
        ...(pending && a.shared?.pending ? { shared: { ...a.shared, pending: { ...a.shared.pending, sub: pending } } } : {}),
      }
    })
    : plain
  if (!opts.withPerson || !all) return list
  const ids = [...new Set(rows.flatMap((r) => (r.personId && !r.isShared ? [r.personId] : [])))]
  const [emails, jobs] = await Promise.all([listPersonEmails(ctx, ids), listPersonJobLabels(ctx, ids)])
  return list.map((a) => {
    if (!a.personId || a.isShared) return a
    const email = emails.get(a.personId)
    const job = jobs.get(a.personId)
    return { ...a, ...(email !== undefined ? { personEmail: email } : {}), ...(job ? { personJob: job.jobRoleName } : {}) }
  })
}

/**
 * 소프트웨어 상세의 계정 목록 한 쪽(03-decisions 13-64, 리뷰 R-37). 그 소프트웨어의 계정(해제됨 제외)을 `listAccounts` 와 같은
 * 판정으로 읽어 — 남의 계정을 볼 수 없는 사람에게는 자기 계정만 — 플랜 칩 · 검색으로 거르고 20명씩 나눈다. 공용 계정도 든다.
 * 거르는 규칙은 `rules.ts`(`filterSoftwareAccounts`)이고, 이름 · 로그인 아이디가 가려진 사람은 그 칸으로 찾을 수 없다.
 * `pool` 은 거른 목록 전체(쪽과 관계없이)에서 고를 수 있는 계정의 가벼운 목록이다 — 쪽을 넘는 선택 · 직무로 고르기(13-82).
 */
export async function listSoftwareAccountPage(
  ctx: Ctx,
  softwareId: string,
  f: { chip?: string; q?: string; page?: number } = {},
): Promise<SoftwareAccountPageDto> {
  const [all, plans] = await Promise.all([
    // 계정 줄의 사용자 — 같은 이름일 때만 "조직 · 직책"(리뷰 R-57)
    listAccounts(ctx, { softwareId }, { withPerson: true, withSameName: true }),
    prisma.licensePlan.findMany({ where: { softwareId }, select: { id: true }, orderBy: PLAN_ORDER }),
  ])
  const planIds = plans.map((p) => p.id)
  const chip = pickAccountChip(f.chip, planIds)
  const q = (f.q ?? '').trim().slice(0, 100)
  const picked = filterSoftwareAccounts(all, chip, q)
  const range = pageRange(picked.length, SOFTWARE_ACCOUNT_PAGE_SIZE, f.page ?? 1)
  return {
    rows: picked.slice(range.skip, range.skip + SOFTWARE_ACCOUNT_PAGE_SIZE),
    total: picked.length,
    page: range.page,
    chip,
    q,
    counts: accountChipCounts(all, planIds),
    // 쪽을 나누기 전의 거른 목록에서 — 그래서 다른 쪽의 계정도 고르고 풀 수 있다(13-82). 보이는 계정만 든다(같은 판정)
    pool: accountPool(picked),
  }
}

/**
 * 좌석 사용자 이름 — `software.holder` 가 이 사람에게 보일 때만(05-questions U4-2 (나)). 소프트웨어 상세가 쓴다.
 * 남의 계정을 모두 보는 사람(`software` 조회)은 계정 표를 받으므로 이것을 부르지 않는다. **로그인 아이디 ·
 * 관리자 여부는 담지 않는다.** 해제된 계정과 공용 계정은 넣지 않는다. 숨김이면 빈 목록이다.
 */
export async function listSeatHolders(ctx: Ctx, softwareId: string): Promise<SeatHolderDto[]> {
  requireRead(ctx)
  if (!canSeeField(ctx, fields.holder)) return []
  const rows = await prisma.softwareAccount.findMany({
    where: { softwareId, isShared: false, personId: { not: null }, status: { not: 'RELEASED' } },
    select: { planId: true, plan: { select: { ...PLAN_PICK.select, order: true } }, person: { select: { id: true, name: true } } },
    orderBy: [...planOrderVia(), { person: { name: 'asc' } }],
  })
  const seePlan = canSeeField(ctx, fields.plan)
  // 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) — 이름이 숨김이면 위에서 빈 목록이라 여기 오지 않는다
  const subs = await sameNameSubs(ctx, rows.map((r) => r.person!.id))
  return rows.map((r) => ({
    planId: r.planId,
    ...(seePlan ? { planName: shownPlanName(r.plan) } : {}),
    personId: r.person!.id,
    personName: r.person!.name,
    ...(subs.has(r.person!.id) ? { personSub: subs.get(r.person!.id)! } : {}),
  }))
}

/**
 * 대시보드 비용의 좌석 나누기 재료(`SeatFactsDto`). 화면에는 `cost` 가 묶은 금액만 그린다 — 카드를 그릴지는 `cost` 가
 * `cost.dashSoftware` 로 정한다(05-questions X-1). 좌석은 위 "좌석 집계" 와 같은 기준이다.
 */
/**
 * 플랜 단가로 세는 비용의 재료(03-flows 13 "플랜 단가로 세는 비용", 리뷰 R-38). `cost` 가 원화로 바꿔 셈한다(13-125 — 환율은 cost 의 것).
 * 단가가 있는 플랜과 기간 안에 달별 줄이 있는 플랜만 돌려준다 — 그 밖의 플랜은 계약으로 센다. `software` 조회 권한이 있어야 한다.
 */
export async function listPlanCostBasis(
  ctx: Ctx,
  range: { from: string; to: string; softwareIds?: readonly string[] },
): Promise<PlanCostBasisDto[]> {
  requireRead(ctx)
  const swWhere = range.softwareIds ? { softwareId: { in: [...range.softwareIds] } } : {}
  const plans = await prisma.licensePlan.findMany({
    where: { ...swWhere, OR: [{ unitPrice: { not: null } }, { seatMonths: { some: { period: { gte: range.from, lte: range.to } } } }] },
    select: {
      id: true, name: true, isDefault: true, softwareId: true, seatTotal: true, unitPrice: true, unitPriceMonths: true, currency: true,
      software: { select: { name: true } },
      seatMonths: { where: { period: { gte: range.from, lte: range.to } }, orderBy: { period: 'asc' } },
    },
    orderBy: [{ softwareId: 'asc' }, ...PLAN_ORDER],
  })
  if (plans.length === 0) return []
  const used = await prisma.softwareAccount.groupBy({
    by: ['planId'], where: { planId: { in: plans.map((p) => p.id) }, status: 'ACTIVE', consumesSeat: true }, _count: { _all: true },
  })
  const usedOf = new Map(used.map((u) => [u.planId, u._count._all]))
  const show = { name: canSeeField(ctx, fields.plan), seats: canSeeField(ctx, fields.seats), price: canSeeField(ctx, fields.planPrice) }
  return plans.map((p) => ({
    planId: p.id, softwareId: p.softwareId, softwareName: p.software.name, planName: p.name, isDefault: p.isDefault, show,
    live: {
      seatCap: p.seatTotal, seatsUsed: usedOf.get(p.id) ?? 0,
      unitPrice: money(p.unitPrice), unitPriceMonths: p.unitPriceMonths, currency: p.currency,
    },
    months: new Map(p.seatMonths.map((r) => [r.period, {
      seatCap: r.seatCap, seatsUsed: r.seatsUsed, unitPrice: money(r.unitPrice), unitPriceMonths: r.unitPriceMonths, currency: r.currency,
    }])),
  }))
}

export async function listSeatFacts(ctx: Ctx): Promise<SeatFactsDto> {
  requireRead(ctx)
  const [software, seats] = await Promise.all([
    prisma.software.findMany({
      select: { id: true, name: true, plans: { select: { id: true, seatTotal: true }, orderBy: PLAN_ORDER } },
      orderBy: { name: 'asc' },
    }),
    prisma.softwareAccount.findMany({
      where: { status: 'ACTIVE', consumesSeat: true, planId: { not: null } },
      select: { softwareId: true, planId: true, personId: true, isShared: true },
    }),
  ])
  const bySw = new Map<string, SeatFactsDto['software'][number]['seats']>()
  for (const s of seats) {
    const list = bySw.get(s.softwareId) ?? []
    list.push({ planId: s.planId!, personId: s.personId, shared: s.isShared })
    bySw.set(s.softwareId, list)
  }
  return {
    software: software.map((x) => ({ id: x.id, name: x.name, plans: x.plans, seats: bySw.get(x.id) ?? [] })),
    show: { seats: canSeeField(ctx, fields.seats), holder: canSeeField(ctx, fields.holder) },
  }
}

/**
 * 대시보드 "최근 변경" 의 소프트웨어 할당 · 해제(screens.md "대시보드", 단계 U-7b) — `change_log` 의 `ACCOUNT_ASSIGN` ·
 * `ACCOUNT_RELEASE` 를 최근 순으로. 사용자 이름은 그 소프트웨어의 `software.holder`, 플랜 이름은 `software.plan` 이
 * 보일 때만 담는다(이 모듈이 거른다 — 05-questions U4-4). 공용 계정은 사람이 없다.
 */
export async function listRecentSeatChanges(ctx: Ctx, limit: number): Promise<RecentSeatChangeDto[]> {
  requireRead(ctx)
  const rows = await listOwnChanges('software_account', ['ACCOUNT_ASSIGN', 'ACCOUNT_RELEASE'], limit)
  const facts = rows.map((r) => {
    const a = (r.type === 'ACCOUNT_RELEASE' ? r.before : r.after) as Record<string, unknown> | null
    const str = (k: string) => (a && typeof a[k] === 'string' ? (a[k] as string) : null)
    return { r, softwareId: str('softwareId'), planId: str('planId'), personId: str('personId'), shared: a?.isShared === true }
  })
  const swIds = [...new Set(facts.map((f) => f.softwareId).filter((x): x is string => x !== null))]
  const planIds = [...new Set(facts.map((f) => f.planId).filter((x): x is string => x !== null))]
  const [software, plans, names] = await Promise.all([
    prisma.software.findMany({ where: { id: { in: swIds } }, select: { id: true, name: true, managerId: true } }),
    prisma.licensePlan.findMany({ where: { id: { in: planIds } }, select: { id: true, ...PLAN_PICK.select } }),
    listPersonNames(ctx, facts.map((f) => f.personId).filter((x): x is string => x !== null)),
  ])
  const sw = new Map(software.map((s) => [s.id, s]))
  // 기본 플랜 하나뿐이면 이름을 보이지 않는다(13-127)
  const plan = new Map(plans.map((p) => [p.id, shownPlanName(p)]))
  return facts.map(({ r, softwareId, planId, personId, shared }) => {
    const s = softwareId ? sw.get(softwareId) : undefined
    const own = { managerId: s?.managerId ?? null }
    return {
      id: r.id, at: r.at, kind: r.type === 'ACCOUNT_RELEASE' ? 'RELEASE' as const : 'ASSIGN' as const,
      softwareId, softwareName: s?.name ?? r.label ?? '', shared, actorId: r.actorId,
      ...(canSeeField(ctx, fields.plan, own) ? { planName: planId ? plan.get(planId) ?? null : null } : {}),
      // 이름과 id 를 한 판정으로 — id 는 같은 이름 판정에만 쓰고 화면에 보내지 않는다(asset-map 이 거른다, 리뷰 R-57)
      ...(canSeeField(ctx, fields.holder, own) ? { personName: personId ? names.get(personId) ?? null : null, personId } : {}),
    }
  })
}

export type AssignInput = {
  softwareId: string
  planId: string | null
  /** 공용계정이면 비운다. */
  personId: string | null
  isAdmin: boolean
  consumesSeat: boolean
  isShared: boolean
  /** 공용계정이면 반드시 있어야 한다. */
  sharedAccountResponsibleId: string | null
  loginId: string | null
  /** 공용계정이면 접근 가능자 명단을 함께 적는다 — 03-flows 11. */
  access?: string[]
}

/**
 * 퇴사자가 아닌지. 휴직(ON_LEAVE)은 통과한다 — 돌아올 사람의 계정을 끊지 않는다.
 *
 * 상태는 **directory 의 reads 를 거쳐** 읽는다. 이름을 함께 읽는 조인과 달리
 * 판단에 쓰는 값은 그 모듈이 뜻을 바꿀 때 한 곳만 보면 되게 둔다 — 절대 규칙 3.
 * 트랜잭션 밖 읽기지만, 퇴사 처리와 계정 할당이 같은 순간에 겹칠 일은 없다.
 */
async function assertNotLeft(ctx: Ctx, personId: string, role: '사용자' | '관리 책임자') {
  if ((await getPersonStatus(ctx, personId)) === 'LEFT') {
    throw new Conflict(`퇴사한 임직원을 ${role}로 지정할 수 없습니다.`)
  }
}

/** 끝난 계정은 더 고치지 않는다. 세 곳이 같은 검사를 쓴다. */
function assertOpen(status: string) {
  if (status === 'RELEASED') throw new Conflict('해제된 계정은 수정할 수 없습니다.')
}

/** 공용계정과 개인 계정의 칸을 가린다. DB CHECK 도 막지만 메시지를 준다. */
function assertShape(input: {
  isShared: boolean; personId: string | null; sharedAccountResponsibleId: string | null
  consumesSeat: boolean; planId: string | null; access?: string[]
}) {
  if (input.isShared) {
    if (input.personId) throw new Invalid('공용 계정에는 사용자를 지정하지 않습니다.')
    if (!input.sharedAccountResponsibleId) throw new Invalid('공용 계정에는 관리 책임자가 있어야 합니다.')
  } else {
    if (!input.personId) throw new Invalid('사용자를 선택해야 합니다.')
    if (input.sharedAccountResponsibleId) throw new Invalid('개인 계정에는 관리 책임자를 지정하지 않습니다.')
    // 접근자 명단은 공용계정 전용 표다. 개인 계정 행이 섞이면 증적에 주인 없는 줄이 생긴다.
    if ((input.access ?? []).length > 0) {
      throw new Invalid('개인 계정에는 접근 가능자 명단을 입력하지 않습니다.')
    }
  }
  // 플랜 없이 좌석을 쓴다고 적으면 어느 좌석 바에도 나타나지 않는 계정이 된다.
  if (input.consumesSeat && !input.planId) {
    throw new Invalid('시트를 소비하는 계정은 플랜을 선택해야 합니다.')
  }
}

/** 그 플랜이 이 소프트웨어의 것인지. DB 복합 외래키도 막지만 메시지를 준다. */
async function assertPlanOf(
  tx: Prisma.TransactionClient,
  softwareId: string,
  planId: string | null,
) {
  if (!planId) return
  const plan = await tx.licensePlan.findUnique({ where: { id: planId } })
  if (!plan) throw new NotFound(planId)
  if (plan.softwareId !== softwareId) {
    throw new Invalid('다른 소프트웨어의 플랜을 선택할 수 없습니다.')
  }
}

/**
 * **넘는 할당은 막는다**(03-flows 10 "좌석을 넘겨 할당할 때", 03-decisions 13-223, 리뷰 R-123) — 서버가 지키는 불변식.
 * 플랜 줄을 잠근 뒤(`FOR UPDATE`) 쓰는 시트(`consumesSeat` · 활성)를 세고 `add` 를 더해 상한을 넘으면 거절한다. 같은 플랜에 두 사람이
 * 같은 때 할당해도 둘째는 첫째가 커밋한 뒤에 세므로 하나만 들어간다. 화면을 거치지 않은 요청 · 시트 수가 숨김인 할당자도 여기서 막힌다.
 * 상한이 없거나 더할 시트가 없으면 묻지 않는다 — 이미 넘긴 플랜이어도 시트를 쓰지 않는 할당 · 해제는 막지 않는다.
 * 문구는 화면의 붉은 숫자 줄과 같은 `seatCapLabel` — "{플랜} 시트 {사용}/{상한}, 상한 초과로 할당 불가". 단 시트 수(`software.seats`)가
 * 숨김인 사람에게는 수를, 플랜 이름(`software.plan`)이 숨김인 사람에게는 이름을 싣지 않는다 — 거절 문구로 숨긴 칸이 새지 않게(07-permissions,
 * security-audit 안내 모드).
 */
async function assertSeatRoom(
  tx: Prisma.TransactionClient,
  ctx: Ctx,
  planId: string | null,
  add: number,
): Promise<void> {
  if (!planId || add <= 0) return
  await tx.$queryRaw`SELECT 1 FROM license_plan WHERE id = ${planId}::uuid FOR UPDATE`
  const plan = await tx.licensePlan.findUnique({ where: { id: planId }, select: { name: true, seatTotal: true } })
  if (!plan || plan.seatTotal === null) return
  const used = await tx.softwareAccount.count({
    where: { planId, consumesSeat: true, status: 'ACTIVE' },
  })
  if (!seatOverAfter(used, plan.seatTotal, add)) return
  const name = canSeeField(ctx, fields.plan) ? plan.name : null
  throw new Conflict(canSeeField(ctx, fields.seats) ? ko.seatCapLabel(name ?? ko.seatCapPlan, used, plan.seatTotal) : ko.seatCapHidden)
}

export async function assignAccount(ctx: Ctx, input: AssignInput): Promise<AssignResultDto> {
  assertShape(input)
  if (input.isShared && (input.access ?? []).length === 0) {
    throw new Invalid('공용 계정은 접근 가능자 명단을 함께 입력해야 합니다.')
  }
  const sw = await prisma.software.findUnique({ where: { id: input.softwareId }, select: SW_BRIEF })
  if (!sw) throw new NotFound(input.softwareId)
  requireManageOf(ctx, sw)
  // 공용계정을 만드는 일은 소프트웨어 관리 책임자의 몫이 아니다 — 공용 계정 책임은 따로다(단계 U-5b)
  if (input.isShared) requireManage(ctx)
  // 공용 계정은 만든 사람이 임시 책임자다. 임직원과 이어지지 않은 계정(설치 때의 기본 계정)은 맡을 수 없으므로, 관리 책임자를 지정할 수 있는
  // 최고 관리자만 만들고 선택한 사람이 바로 책임자가 된다(03-flows 21 "공용 계정을 만들 때")
  if (input.isShared && !ctx.personId && !canAssignManager(ctx)) throw new Invalid('임직원과 연결된 계정만 공용 계정을 등록할 수 있습니다.')
  const byManager = asManager(ctx, sw)
  const out = await withUniqueMessage(() =>
    prisma.$transaction((tx) => assignAccountTx(tx, ctx, input, sw, { byManager, ...(byManager ? { path: PATH_ACCOUNTS } : {}) })),
  )
  if (byManager) await reportOn(ctx, sw, `${input.personId ? '계정을 할당했습니다' : '계정을 등록했습니다'}`, PATH_ACCOUNTS)
  // 다른 사람을 골랐으면 그 사람에게 이관 요청 알림 — 커밋 뒤에(알림 실패가 만들기를 되돌리지 않게)
  const chosen = input.sharedAccountResponsibleId
  if (input.isShared && chosen && !ctx.personId) {
    await notifySharedAssigned(await sharedFor(prisma, out.id), chosen)
  } else if (input.isShared && chosen && chosen !== ctx.personId) {
    await notifySharedTransfer(await sharedFor(prisma, out.id), chosen, REASON_SHARED_CREATE, '공용 계정을 등록한 사람이 회원님을')
  }
  return out
}

/** 같은 사람 · 같은 플랜 계정이 이미 있으면 부분 유니크가 막는다 — 그 말을 사람이 읽을 말로 바꾼다. */
async function withUniqueMessage<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (e) {
    if (isUnique(e)) throw new Conflict('이 사람은 이미 같은 플랜의 계정을 갖고 있습니다.')
    throw e
  }
}

/**
 * **활성 계정이 생기면 그 사람 · 소프트웨어의 대기 할당 요청을 거둔다**(03-flows 21 "계정이 생기면", 05-questions U8-2 (가)).
 * 계정을 만든 트랜잭션 안에서 부른다. `JOB_DEFAULT` 는 모두, `SELF` 는 플랜을 고르지 않았거나 같은 플랜일 때 — 다른 플랜을
 * 달라는 본인 요청은 남긴다. 요청을 처리해 만든 계정이면 그 요청은 이미 `DONE` 이라 걸리지 않는다. 이력 `ACCOUNT_REQUEST_CANCEL`.
 */
async function cancelFulfilledRequests(
  tx: Prisma.TransactionClient, ctx: Ctx,
  a: { personId: string; softwareId: string; planId: string | null; accountId: string; label: string },
): Promise<void> {
  const stale = await tx.accountRequest.findMany({
    where: {
      personId: a.personId, softwareId: a.softwareId, kind: 'ASSIGN', status: 'PENDING',
      OR: [{ source: 'JOB_DEFAULT' }, { source: 'SELF', planId: null }, ...(a.planId ? [{ source: 'SELF' as const, planId: a.planId }] : [])],
    },
    select: { id: true, source: true },
  })
  for (const r of stale) {
    const { count } = await tx.accountRequest.updateMany({
      where: { id: r.id, status: 'PENDING' },
      data: { status: 'CANCELLED', handledBy: ctx.userId, handledAt: new Date() },
    })
    if (count === 0) continue
    await writeChangeLog(tx, ctx, {
      entity: 'account_request', entityId: r.id, type: 'ACCOUNT_REQUEST_CANCEL', label: a.label, action: 'UPDATE',
      before: { status: 'PENDING' }, after: { status: 'CANCELLED', reason: REASON_FULFILLED, accountId: a.accountId, source: r.source },
    })
  }
  // 거둔 뒤 열린 요청이 0건이면 할당·해제 요청 알림도 처리 완료(13-428 · 리뷰 R-386)
  if (stale.length > 0) await resolveRequestNotices(tx, a.softwareId)
}

/** 이력에 남는 정리 사유(03-flows 21) */
const REASON_FULFILLED = '계정 생김'
const REASON_LEFT = '퇴사'
const REASON_JOB_CHANGED = '직무 변경'

/**
 * 할당의 안쪽 — **트랜잭션을 받는다**(05-questions U5-5). 요청 처리가 같은 트랜잭션에서 부른다 — 요청 · 계정 · 이력이
 * 함께 바뀐다(절대 규칙 6). 인가는 부르는 쪽이 한다.
 */
async function assignAccountTx(
  tx: Prisma.TransactionClient, ctx: Ctx, input: AssignInput, sw: SwBrief, mark: Mark,
): Promise<AssignResultDto> {
  {
    {
      await assertPlanOf(tx, input.softwareId, input.planId)
      if (input.personId) await assertNotLeft(ctx, input.personId, '사용자')
      // 공용 계정 — 만든 사람이 임시 책임자, 고른 사람이 다르면 대기 칸에서 이관 확인(03-flows 21 "공용 계정을 만들 때", R-30).
      // 만든 사람 · 고른 사람 모두 지정할 수 있는 사람이어야 한다(로그인 계정이 이어진 재직 · 휴직자).
      const chosen = input.isShared ? input.sharedAccountResponsibleId : null
      const maker = input.isShared ? ctx.personId : null
      // 만든 사람이 임직원과 이어지지 않은 최고 관리자면 임시 책임자가 없다 — 고른 사람이 바로 책임자다
      if (maker) await assertManagerCandidate(tx, maker)
      if (chosen && chosen !== maker) await assertManagerCandidate(tx, chosen)

      // 시트를 쓰는 할당이면 상한을 넘지 않는지 — 계정을 만들기 전에, 같은 트랜잭션에서(13-223)
      if (input.consumesSeat) await assertSeatRoom(tx, ctx, input.planId, 1)

      const row = await tx.softwareAccount.create({
        data: {
          softwareId: input.softwareId, planId: input.planId, personId: input.personId,
          isAdmin: input.isAdmin, consumesSeat: input.consumesSeat, isShared: input.isShared,
          sharedAccountResponsibleId: maker ?? input.sharedAccountResponsibleId, loginId: input.loginId,
        },
      })

      // 공용계정은 만들 때부터 명단을 남긴다. 시점마다 쌓이는 표다 — 03-flows 11.
      const access = input.access ?? []
      await assertPeopleExist(tx, access)
      if (access.length > 0) {
        await tx.sharedAccountAccess.createMany({
          data: access.map((personId) => ({
            accountId: row.id, personId, recordedBy: ctx.userId ?? 'system',
          })),
        })
      }

      await writeChangeLog(tx, ctx, {
        entity: 'software_account', entityId: row.id, type: 'ACCOUNT_ASSIGN',
        label: sw.name, action: 'CREATE', after: { ...row, ...markOf(mark) },
      })
      if (chosen) {
        if (chosen === maker || !maker) {
          // 본인을 골랐으면 곧바로 맡는다 — 단계 "확인". 임직원과 이어지지 않은 최고 관리자가 골랐으면 단계 "지정"
          await recordManagerChange(tx, ctx, {
            object: 'shared', id: row.id, label: sw.name, step: maker ? 'ACCEPT' : 'ASSIGN', reason: REASON_SHARED_CREATE,
            before: { managerId: null, pendingId: null }, after: { managerId: chosen, pendingId: null },
          })
        } else {
          await requestSharedTransferTx(tx, ctx, await sharedFor(tx, row.id), chosen, REASON_SHARED_CREATE)
        }
      }
      if (row.personId) await cancelFulfilledRequests(tx, ctx, { personId: row.personId, softwareId: row.softwareId, planId: row.planId, accountId: row.id, label: sw.name })
      // 좌석이 늘었다 — 그 플랜의 이 달 줄을 지금 값으로(13-121 ①)
      await recordPlanMonths(tx, [input.planId])
      return { id: row.id }
    }
  }
}

/**
 * 할당 묶음이 고를 수 있는 사람과 직무(03-flows 10 "여러 건을 한 번에"). **직무를 그룹으로 쓴다** —
 * 새 표 없이 `directory` 의 읽기 창구로 사람을 받아 직무별 재직자로 묶는다.
 * 소프트웨어 현황·상세(`cost`)와 계정 관리가 모두 이것 하나를 부른다 — 화면마다 따로 묶지 않는다.
 */
export async function getAssignChoices(ctx: Ctx, softwareId?: string): Promise<AssignChoicesDto> {
  // 소프트웨어를 넘기면 그 소프트웨어의 관리 책임자도 받는다 — 상세의 할당 묶음(단계 U-5)
  const sw = softwareId ? await prisma.software.findUnique({ where: { id: softwareId }, select: SW_BRIEF }) : null
  if (sw) requireManageOf(ctx, sw)
  else requireManage(ctx)
  // 시트 상한 줄의 [시트 추가] 는 플랜을 고칠 수 있는 사람(`software` 수정)에게만 — 관리 책임자 자격만으로는 아니다(13-223)
  return { ...assignChoicesOf(await listAssignablePeople(ctx)), canEditPlan: canManageAccount(ctx) }
}

/**
 * 할당 칸의 "직무로 선택"(03-decisions 13-367 ⑤) — 그 직무의 재직자 이름 · 조직. 칩으로 일괄 더할 사람이라 20명 제한이 없다.
 * 범위는 `getAssignChoices` 의 직무 묶음과 같다(재직자만, 휴직 · 퇴사 제외). 권한도 같다 — 소프트웨어를 주면 그 관리 책임자도 읽는다.
 */
export async function listJobRolePeople(ctx: Ctx, jobRoleId: string, softwareId?: string): Promise<JobRolePeopleDto> {
  const sw = softwareId ? await prisma.software.findUnique({ where: { id: softwareId }, select: SW_BRIEF }) : null
  if (softwareId && !sw) throw new NotFound(softwareId)
  if (sw) requireManageOf(ctx, sw)
  else requireManage(ctx)
  const people = await listAssignablePeople(ctx)
  return {
    rows: people
      .filter((p) => p.status === 'ACTIVE' && p.jobRoleId === jobRoleId)
      .map((p) => ({ id: p.id, name: p.name, orgName: p.orgName ?? null, status: 'ACTIVE' as const })),
  }
}

export type AccountPatch = {
  id: string
  version: number
  planId?: string | null
  isAdmin?: boolean
  consumesSeat?: boolean
  loginId?: string | null
  status?: Exclude<AccountStatus, 'RELEASED'>
}

export async function updateAccount(ctx: Ctx, input: AccountPatch): Promise<AssignResultDto> {
  const keys = ['planId', 'isAdmin', 'consumesSeat', 'loginId', 'status'] as const
  if (keys.every((k) => input[k] === undefined)) throw new Invalid('수정할 내용이 없습니다.')
  const sw = await softwareOfAccount(input.id)
  requireManageOf(ctx, sw)
  if (sw.isShared) requireManage(ctx)
  const byManager = asManager(ctx, sw)

  const out = await withUniqueMessage(() => prisma.$transaction(async (tx) => {
      const before = await tx.softwareAccount.findUnique({
        where: { id: input.id },
        include: { software: { select: { name: true } } },
      })
      if (!before) throw new NotFound(input.id)
      assertOpen(before.status)

      const planId = input.planId !== undefined ? input.planId : before.planId
      const consumesSeat =
        input.consumesSeat !== undefined ? input.consumesSeat : before.consumesSeat
      await assertPlanOf(tx, before.softwareId, planId)
      if (consumesSeat && !planId) {
        throw new Invalid('시트를 소비하는 계정은 플랜을 선택해야 합니다.')
      }
      // 고친 뒤 이 계정이 시트를 새로 차지하면(다른 플랜으로 옮김 · 시트 소비를 켬 · 다시 활성) 할당과 같이 상한을 본다(13-223).
      // 같은 플랜에서 이미 차지하던 시트는 더하지 않는다 — 이미 넘긴 플랜에서 관리자 여부 · 식별자만 고치는 것은 막지 않는다
      const status = input.status ?? before.status
      const holds = before.consumesSeat && before.status === 'ACTIVE' && before.planId === planId
      if (consumesSeat && status === 'ACTIVE' && !holds) await assertSeatRoom(tx, ctx, planId, 1)

      const { count } = await tx.softwareAccount.updateMany({
        where: { id: input.id, version: input.version },
        data: {
          ...(input.planId !== undefined ? { planId: input.planId } : {}),
          ...(input.isAdmin !== undefined ? { isAdmin: input.isAdmin } : {}),
          ...(input.consumesSeat !== undefined ? { consumesSeat: input.consumesSeat } : {}),
          ...(input.loginId !== undefined ? { loginId: input.loginId } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          // 자동으로 들어온 할당을 사람이 고쳤다 — 다음 수집이 덮지도 해제하지도 않는다(03-flows 41 "직접 수정")
          ...(before.autoProvider ? { autoOff: true } : {}),
          version: { increment: 1 },
        },
      })
      if (count === 0) throw new Conflict(common.stale)

      const after = await tx.softwareAccount.findUnique({ where: { id: input.id } })
      // 플랜 · 좌석 · 상태가 바뀌면 옮기기 전 · 뒤 플랜의 이 달 줄을 지금 값으로(13-121 ①)
      await recordPlanMonths(tx, [before.planId, planId])
      await writeChangeLog(tx, ctx, {
        entity: 'software_account', entityId: input.id, type: 'ACCOUNT_UPDATE',
        label: before.software.name, action: 'UPDATE', before,
        after: { ...after, ...markOf({ byManager, ...(byManager ? { path: PATH_ACCOUNTS } : {}) }) },
      })
      return { id: input.id }
    }))
  if (byManager) await reportOn(ctx, sw, '계정을 수정했습니다', PATH_ACCOUNTS)
  return out
}

/** 계정이 속한 소프트웨어 — 판정에 쓴다. 없는 계정이면 404. */
async function softwareOfAccount(accountId: string): Promise<SwBrief & { isShared: boolean }> {
  const a = await prisma.softwareAccount.findUnique({
    where: { id: accountId },
    select: { isShared: true, software: { select: SW_BRIEF } },
  })
  if (!a) throw new NotFound(accountId)
  return { ...a.software, isShared: a.isShared }
}

/**
 * 해제. 행을 지우지 않고 `RELEASED` 로 둔다 — 누가 언제 썼는지가 남아야 한다.
 * 부분 유니크가 `RELEASED` 를 비껴가므로 같은 사람에게 다시 할당할 수 있다.
 */
export async function releaseAccount(
  ctx: Ctx,
  input: { id: string; version: number },
): Promise<void> {
  const sw = await softwareOfAccount(input.id)
  requireManageOf(ctx, sw)
  if (sw.isShared) requireManage(ctx)
  const byManager = asManager(ctx, sw)
  await prisma.$transaction((tx) => releaseAccountTx(tx, ctx, input, { byManager, ...(byManager ? { path: PATH_ACCOUNTS } : {}) }))
  if (byManager) await reportOn(ctx, sw, '계정을 해제했습니다', PATH_ACCOUNTS)
}

/** 해제의 안쪽 — 트랜잭션을 받는다(05-questions U5-5). 인가는 부르는 쪽이 한다. */
async function releaseAccountTx(
  tx: Prisma.TransactionClient, ctx: Ctx, input: { id: string; version: number }, mark: Mark,
): Promise<void> {
    const before = await tx.softwareAccount.findUnique({
      where: { id: input.id },
      include: { software: { select: { name: true } } },
    })
    if (!before) throw new NotFound(input.id)
    if (before.status === 'RELEASED') throw new Conflict('이미 해제된 계정입니다.')

    const { count } = await tx.softwareAccount.updateMany({
      where: { id: input.id, version: input.version },
      data: { status: 'RELEASED', autoMissingAt: null, version: { increment: 1 } },
    })
    if (count === 0) throw new Conflict(common.stale)

    // 좌석이 줄었다 — 그 플랜의 이 달 줄을 지금 값으로(13-121 ①)
    await recordPlanMonths(tx, [before.planId])
    await writeChangeLog(tx, ctx, {
      entity: 'software_account', entityId: input.id, type: 'ACCOUNT_RELEASE',
      label: before.software.name, action: 'UPDATE',
      before, after: { ...before, status: 'RELEASED', ...markOf(mark) },
    })
}

// ── 공용계정 ──────────────────────────────────────────

// 공용계정 책임자를 바꾸는 길은 아래 "관리 책임자 지정과 이관 확인" 의 공용 계정 흐름 하나다 — 최고 관리자가 지정하고
// 받는 사람이 접근자 명단과 함께 확인한다(03-decisions 8-3, 05-questions U5-9 (ㄱ), 단계 U-5b).

/**
 * 명단에 적힌 사람이 실제로 있는지. 없는 uuid 를 그냥 넣으면 외래키 위반이
 * 409 "다른 자료가 이 값을 참조하고 있어…" 로 나가 뜻이 정반대가 된다.
 */
async function assertPeopleExist(tx: Prisma.TransactionClient, ids: string[]) {
  if (ids.length === 0) return
  const unique = [...new Set(ids)]
  const found = await tx.person.count({ where: { id: { in: unique } } })
  if (found !== unique.length) throw new Invalid('명단에 없는 임직원이 섞여 있습니다.')
}

/** 공용 계정 화면 경로 — 이력과 처리 내역 알림에 그대로 적는다(단계 U-5b). */
const PATH_SHARED = '공용 계정'

/** 공용 계정의 관리 책임자 판정 — 책임자 칸을 `{ managerId }` 로 넘긴다(05-questions X-7, step-U U-5b). */
const sharedOf = (a: { sharedAccountResponsibleId: string | null }) => ({ managerId: a.sharedAccountResponsibleId })

/**
 * 명단만 기록한다. 연 1회 실사에서 부른다 — 03-flows 11. `software` 수정 또는 **그 공용 계정의 관리 책임자**(07-permissions
 * "관리 책임자가 맡은 객체에 할 수 있는 것" — 접근자 명단 기록, 단계 U-5b). 맡지 않은 계정은 없는 것과 같다.
 */
export async function recordAccess(
  ctx: Ctx,
  input: { accountId: string; personIds: string[] },
): Promise<{ recorded: number }> {
  if (input.personIds.length === 0) throw new Invalid('명단이 비어 있습니다.')

  const done = await prisma.$transaction(async (tx) => {
    const account = await tx.softwareAccount.findUnique({
      where: { id: input.accountId },
      include: { software: { select: { name: true } } },
    })
    if (!account || !canManageAccountOf(ctx, sharedOf(account))) throw new NotFound(input.accountId)
    if (!account.isShared) throw new Invalid('공용 계정이 아닙니다.')
    assertOpen(account.status)
    const byManager = !canManageAccount(ctx)

    await assertPeopleExist(tx, input.personIds)
    await tx.sharedAccountAccess.createMany({
      data: input.personIds.map((personId) => ({
        accountId: input.accountId, personId, recordedBy: ctx.userId ?? 'system',
      })),
    })
    await writeChangeLog(tx, ctx, {
      entity: 'software_account', entityId: input.accountId, type: 'SHARED_ACCESS_RECORD',
      label: account.software.name, action: 'UPDATE',
      after: { access: input.personIds, ...markOf({ byManager, path: PATH_SHARED }) },
    })
    return { byManager, label: `${account.software.name} 공용 계정` }
  })
  // 관리 책임자 자격으로 기록했으면 최고 관리자에게 알린다 — 커밋 뒤(03-flows 21 "보고")
  if (done.byManager) {
    await reportManagerAction(ctx, { id: input.accountId, label: done.label, href: '/accounts/shared' }, '접근 가능자 명단을 기록했습니다', PATH_SHARED)
  }
  return { recorded: input.personIds.length }
}

/**
 * 시점별 기록을 최신 순으로. 현재 명단을 덮어쓰지 않으므로 같은 사람이 여러 번 나온다.
 * **명단이 숨김이면 `null`** — 빈 목록 `[]` 은 볼 수 있고 기록이 없을 때만이다. 화면은 `null` 이면 "접근 가능자" 줄을 그리지
 * 않는다 — 숨긴 것과 없는 것을 한 말로 적지 않는다(03-decisions 13-171 ②, 리뷰 R-76 다).
 */
export async function listAccessRecords(
  ctx: Ctx,
  accountId: string,
): Promise<AccessRecordDto[] | null> {
  // 누가 공용계정에 접근할 수 있는지가 담긴 목록이다 — `software` 조회 또는 그 계정의 관리 책임자(07-permissions 동작 표
  // "공용계정 접근자 명단 조회", 단계 U-5b). 맡지 않은 계정은 없는 것과 같다.
  const account = await prisma.softwareAccount.findUnique({ where: { id: accountId }, select: { sharedAccountResponsibleId: true } })
  if (!account) throw new NotFound(accountId)
  if (!canReadAllAccounts(ctx) && !canManageAccountOf(ctx, sharedOf(account))) throw new NotFound(accountId)
  // 접근자 명단은 `shared.access` 를 따른다 — 책임자를 넘긴다(05-questions X-7)
  if (!canSeeField(ctx, fields.access, sharedOf(account))) return null
  const rows = await prisma.sharedAccountAccess.findMany({
    where: { accountId },
    include: { person: { select: { name: true } } },
    orderBy: { recordedAt: 'desc' },
  })
  // 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) — 명단이 숨김이면 위에서 `null` 이라 여기 오지 않는다
  const subs = await sameNameSubs(ctx, rows.map((r) => r.personId))
  return rows.map((r) => ({
    id: r.id, accountId: r.accountId, personId: r.personId,
    personName: r.person.name,
    ...(subs.has(r.personId) ? { personSub: subs.get(r.personId)! } : {}),
    recordedAt: r.recordedAt.toISOString(),
    recordedBy: r.recordedBy,
  }))
}

// ── 회수 대기 ─────────────────────────────────────────

/**
 * 퇴사자가 들고 있는 계정. **정지된 계정도 포함한다** — 정지는 원장 안의 표시일 뿐
 * SaaS 쪽 계정은 그대로 남아 있다. `RELEASED` 만 빠진다.
 */
const RECLAIM_WHERE = {
  status: { not: 'RELEASED' as const },
  OR: [
    { person: { status: 'LEFT' as const } }, { sharedAccountResponsible: { status: 'LEFT' as const } },
    // 업무 도구 자동 반영의 "연동에 없음"(03-flows 41, 13-349 ⑤) — 공급자 배정에 없고 자동 해제 대상이 아닌 할당
    { autoMissingAt: { not: null } },
  ],
}

/**
 * 계정 목록 필터 버튼의 건수(03-decisions 13-4). **목록과 같은 조건 · 같은 권한** — `listAccounts` 와 같은 `accountWhere` 를
 * 지나고 버튼 축(확인 필요 · 관리 전용)만 바꾼다. 계정 상태 고르기(기본 해제됨 제외)는 세 버튼에 똑같이 걸린다.
 */
export async function countAccountsByView(
  ctx: Ctx, f: Omit<AccountFilter, 'needsCheck' | 'adminOnly' | 'viewOp'> = {},
): Promise<AccountViewCounts> {
  requireRead(ctx)
  const sw = f.softwareId ? await prisma.software.findUnique({ where: { id: f.softwareId }, select: { managerId: true } }) : null
  const all = canReadAllAccounts(ctx) || (sw !== null && canManageAccountOf(ctx, sw))
  if (!all && !ctx.personId) return { check: 0, all: 0, admin: 0 }
  // 업무 도구 확인 필요 줄(사람 없음 · 이메일 중복)은 계정이 아니라 소프트웨어 · 사람으로 좁힐 수 없다 — 좁히지 않았을 때만 더한다(13-349 ⑤)
  const seatToo = canReadAllAccounts(ctx) && !f.softwareId && !f.softwareIds?.length && !f.personId
  const [check, total, admin, seat] = await Promise.all([
    prisma.softwareAccount.count({ where: accountWhere(ctx, { ...f, needsCheck: true }, all) }),
    prisma.softwareAccount.count({ where: accountWhere(ctx, f, all) }),
    prisma.softwareAccount.count({ where: accountWhere(ctx, { ...f, adminOnly: true }, all) }),
    seatToo ? countSeatChecks(ctx) : Promise.resolve(0),
  ])
  return { check: check + seat, all: total, admin }
}

/**
 * 정기 점검 "계정 검토" 완료 때 남길 건수(03-decisions 13-259 ②, 리뷰 R-197) — 계정(활성 · 정지, 해제 제외) · 관리 전용 · 확인 필요.
 * 확인 필요 · 관리 전용은 계정 화면 필터 버튼과 **같은 조건**(`RECLAIM_WHERE` · `ADMIN_ONLY_WHERE`)이다 — 두 벌 만들지 않는다.
 * 정기 점검(core)이 저장 트랜잭션 안에서 부른다(`checkCounts`). 권한은 부르는 쪽이 먼저 본다(최고 관리자 — 모든 계정).
 */
export async function countAccountReviewTx(tx: Prisma.TransactionClient): Promise<{ accounts: number; adminOnly: number; needsCheck: number }> {
  const live = { status: { not: 'RELEASED' as const } }
  const [accounts, adminOnly, needsCheck] = await Promise.all([
    tx.softwareAccount.count({ where: live }),
    tx.softwareAccount.count({ where: { AND: [live, ADMIN_ONLY_WHERE] } }),
    tx.softwareAccount.count({ where: RECLAIM_WHERE }),
  ])
  return { accounts, adminOnly, needsCheck }
}

/**
 * 회수 대기 건수. 목록이 상한에 걸려 잘려도 이 숫자는 맞는다 —
 * 만료 알림이 틀린 수를 말하지 않게 따로 센다.
 */
export async function countReclaimPending(ctx: Ctx): Promise<number> {
  requireManage(ctx)
  const [accounts, seat] = await Promise.all([prisma.softwareAccount.count({ where: RECLAIM_WHERE }), countSeatChecks(ctx)])
  return accounts + seat
}

/**
 * 퇴사자가 아직 들고 있는 활성 계정. **칸이 아니라 파생이다** — 02-data-model.
 *
 * 퇴사 처리는 자산과 달리 막지 않는다(03-flows "퇴사와 계정 회수"). 계정 해제는
 * SaaS 쪽에서 해야 하므로 원장만으로 끝나지 않기 때문이다. 대신 여기 쌓아 보여준다.
 * 비어야 정상인 목록이다.
 */
export async function listReclaimPending(ctx: Ctx): Promise<ReclaimRowDto[]> {
  // 퇴사자 이름과 그가 쓰던 소프트웨어가 담긴 목록이다. 담당자만 본다.
  requireManage(ctx)
  const rows = await prisma.softwareAccount.findMany({
    where: RECLAIM_WHERE,
    include: {
      software: { select: { name: true } },
      plan: PLAN_PICK,
      person: { select: { id: true, name: true, status: true } },
      sharedAccountResponsible: { select: { id: true, name: true, status: true } },
    },
    orderBy: [{ software: { name: 'asc' } }],
  })

  const out: ReclaimRowDto[] = []
  for (const r of rows) {
    // 사용자 퇴사와 책임자 퇴사는 이유가 다르다. 둘 다면 사용자 쪽을 먼저 보여준다.
    const hit =
      r.person?.status === 'LEFT'
        ? { who: r.person, reason: 'HOLDER_LEFT' as const }
        : r.sharedAccountResponsible?.status === 'LEFT'
          ? { who: r.sharedAccountResponsible, reason: 'RESPONSIBLE_LEFT' as const }
          : r.autoMissingAt && r.person
            ? { who: r.person, reason: 'SEAT_MISSING' as const }
            : null
    if (!hit) continue
    out.push({
      accountId: r.id,
      version: r.version,
      softwareName: r.software.name,
      planName: shownPlanName(r.plan),
      loginId: r.loginId,
      status: r.status as AccountStatus,
      personId: hit.who.id,
      personName: hit.who.name,
      reason: hit.reason,
    })
  }
  return out
}

// ── 관리 책임자 지정과 이관 확인 (03-flows 21, 03-decisions 8-3) ─────────────────

/** 지정 · 취소는 최고 관리자만 — 없는 화면처럼 404 로 답한다(권한 관리와 같다). */
function requireAssignManager(ctx: Ctx) {
  if (!canAssignManager(ctx)) throw new NotFound()
}

/**
 * 관리 책임자 지정 — **이관 대기 칸에 넣는다.** 받는 사람이 "이관 확인" 을 누르기 전까지 지금 관리 책임자가 그대로 맡는다.
 * `permission_change(MANAGER · 요청)` 를 같은 트랜잭션에 남기고, 커밋 뒤 받는 사람에게 `MANAGER_TRANSFER` 를 보낸다.
 */
export async function assignSoftwareManager(
  ctx: Ctx, input: { softwareId: string; personId: string; reason: string },
): Promise<void> {
  requireAssignManager(ctx)
  const reason = managerReasonOf(input.reason)
  const sw = await prisma.$transaction(async (tx) => {
    const before = await tx.software.findUnique({
      where: { id: input.softwareId }, select: { id: true, name: true, managerId: true, managerPendingId: true },
    })
    if (!before) throw new NotFound(input.softwareId)
    if (before.managerId === input.personId) throw new Invalid('이미 이 소프트웨어의 관리 책임자입니다.')
    if (before.managerPendingId === input.personId) throw new Invalid('이미 이관을 기다리고 있습니다.')
    await assertManagerCandidate(tx, input.personId)
    await tx.software.update({ where: { id: before.id }, data: { managerPendingId: input.personId, version: { increment: 1 } } })
    await recordManagerChange(tx, ctx, {
      object: 'software', id: before.id, label: before.name, step: 'REQUEST', reason,
      before: { managerId: before.managerId, pendingId: before.managerPendingId },
      after: { managerId: before.managerId, pendingId: input.personId },
    })
    return before
  })
  await notify({
    kind: 'MANAGER_TRANSFER',
    href: `/software/${sw.id}`,
    title: `관리 책임 이관 요청 — ${sw.name}`,
    body: `최고 관리자가 회원님을 ${sw.name} 의 관리 책임자로 지정했습니다. 사유: ${reason}\n` +
      '소프트웨어 상세의 "관리 책임 이관 요청" 상자에서 확인하면 할당 · 해제와 요청 처리를 맡습니다.',
    targetId: sw.id,
    toPersonIds: [input.personId],
  })
}

/** 대기 중인 지정을 거둔다 — 최고 관리자만. `permission_change(MANAGER · 취소)`. */
export async function cancelSoftwareManagerTransfer(
  ctx: Ctx, input: { softwareId: string; reason: string },
): Promise<void> {
  requireAssignManager(ctx)
  const reason = managerReasonOf(input.reason)
  await prisma.$transaction(async (tx) => {
    const before = await tx.software.findUnique({
      where: { id: input.softwareId }, select: { id: true, name: true, managerId: true, managerPendingId: true },
    })
    if (!before) throw new NotFound(input.softwareId)
    if (!before.managerPendingId) throw new Conflict('이관을 기다리는 지정이 없습니다.')
    await tx.software.update({ where: { id: before.id }, data: { managerPendingId: null, version: { increment: 1 } } })
    await recordManagerChange(tx, ctx, {
      object: 'software', id: before.id, label: before.name, step: 'CANCEL', reason,
      before: { managerId: before.managerId, pendingId: before.managerPendingId },
      after: { managerId: before.managerId, pendingId: null },
    })
  })
}

/** 이관 확인 · 거절의 대상 — 대기 칸이 자기 사람일 때만 있다(그 밖은 404). */
async function pendingFor(tx: Prisma.TransactionClient, ctx: Ctx, softwareId: string) {
  const sw = await tx.software.findUnique({
    where: { id: softwareId }, select: { id: true, name: true, managerId: true, managerPendingId: true },
  })
  if (!sw || !canAcceptManager(ctx, sw)) throw new NotFound(softwareId)
  return sw as typeof sw & { managerPendingId: string }
}

/**
 * 이관 확인 — 받는 사람만. 대기 칸을 관리 책임자 칸으로 옮기고 비운다. `permission_change(MANAGER · 확인)` 과 객체 이력
 * (`change_log` 의 `SOFTWARE_MANAGER_CHANGE`)을 한 트랜잭션에 남긴다(03-flows 21).
 */
export async function confirmSoftwareManager(ctx: Ctx, input: { softwareId: string }): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const sw = await pendingFor(tx, ctx, input.softwareId)
    // 대기 중에 퇴사했거나 계정이 끊겼으면 맡을 수 없다
    await assertManagerCandidate(tx, sw.managerPendingId)
    await tx.software.update({
      where: { id: sw.id }, data: { managerId: sw.managerPendingId, managerPendingId: null, version: { increment: 1 } },
    })
    await recordManagerChange(tx, ctx, {
      object: 'software', id: sw.id, label: sw.name, step: 'ACCEPT', reason: '이관 확인',
      before: { managerId: sw.managerId, pendingId: sw.managerPendingId },
      after: { managerId: sw.managerPendingId, pendingId: null },
    })
    await writeChangeLog(tx, ctx, {
      entity: 'software', entityId: sw.id, type: 'SOFTWARE_MANAGER_CHANGE', label: sw.name, action: 'UPDATE',
      before: { managerId: sw.managerId }, after: { managerId: sw.managerPendingId },
    })
  })
}

/** 이관 거절 — 받는 사람만. 대기 칸을 비우고 `permission_change(MANAGER · 거절)`, 커밋 뒤 최고 관리자 전원에게 알린다. */
export async function rejectSoftwareManager(ctx: Ctx, input: { softwareId: string; note?: string | null }): Promise<void> {
  const note = managerReasonOf(input.note, '이관 거절')
  const sw = await prisma.$transaction(async (tx) => {
    const sw = await pendingFor(tx, ctx, input.softwareId)
    await tx.software.update({ where: { id: sw.id }, data: { managerPendingId: null, version: { increment: 1 } } })
    await recordManagerChange(tx, ctx, {
      object: 'software', id: sw.id, label: sw.name, step: 'REJECT', reason: note,
      before: { managerId: sw.managerId, pendingId: sw.managerPendingId },
      after: { managerId: sw.managerId, pendingId: null },
    })
    return sw
  })
  await reportManagerReject(ctx, { id: sw.id, label: sw.name, href: `/software/${sw.id}` }, note)
}

// ── 공용계정 책임자의 지정과 이관 확인 (03-flows 21 · 11, 03-decisions 8-3, 단계 U-5b) ─────────────
// 소프트웨어 · 자산과 같은 흐름이다. 다른 점 하나 — 받는 사람이 **접근자 명단을 함께 적어야** 확인한다(05-questions U5-9 (ㄱ)).
// 공용 계정을 **만들 때**의 책임자는 운영자 결정 대기(캔버스 9-2)라 지금처럼 만든 사람이 정한다.

type SharedRow = {
  id: string; isShared: boolean; status: string; sharedAccountResponsibleId: string | null
  sharedAccountResponsiblePendingId: string | null; software: { name: string }
}
const SHARED_ROW = {
  id: true, isShared: true, status: true, sharedAccountResponsibleId: true, sharedAccountResponsiblePendingId: true,
  software: { select: { name: true } },
} as const

/**
 * 알림 · 맡은 객체 목록에 적는 이름 — 로그인 아이디는 공개 범위(`shared.loginId`)를 따르므로 넣지 않는다. 권한 변경 기록에는
 * 소프트웨어 이름만 넘긴다 — 기록 화면이 "공용 계정 · " 을 앞에 붙인다.
 */
const sharedLabel = (a: { software: { name: string } }) => `${a.software.name} 공용 계정`

async function sharedFor(tx: Prisma.TransactionClient, accountId: string): Promise<SharedRow> {
  const a = await tx.softwareAccount.findUnique({ where: { id: accountId }, select: SHARED_ROW })
  if (!a || !a.isShared) throw new NotFound(accountId)
  return a
}

/**
 * 공용계정 책임자 지정 — **이관 대기 칸에 넣는다**(최고 관리자만, 사유 필수). 받는 사람이 접근자 명단과 함께 확인하기 전까지
 * 지금 책임자가 그대로 맡는다. `permission_change(MANAGER · 요청)` 를 같은 트랜잭션에, 커밋 뒤 `MANAGER_TRANSFER`.
 */
export async function assignSharedResponsible(
  ctx: Ctx, input: { accountId: string; personId: string; reason: string },
): Promise<void> {
  requireAssignManager(ctx)
  const reason = managerReasonOf(input.reason)
  const a = await prisma.$transaction(async (tx) => {
    const before = await sharedFor(tx, input.accountId)
    assertOpen(before.status)
    if (before.sharedAccountResponsibleId === input.personId) throw new Invalid('이미 이 공용 계정의 관리 책임자입니다.')
    if (before.sharedAccountResponsiblePendingId === input.personId) throw new Invalid('이미 이관을 기다리고 있습니다.')
    await requestSharedTransferTx(tx, ctx, before, input.personId, reason)
    return before
  })
  await notifySharedTransfer(a, input.personId, reason, '최고 관리자가 회원님을')
}

/**
 * 공용 계정 책임자 이관 요청의 안쪽 — **대기 칸에 받는 사람을 넣고 `permission_change(MANAGER · 요청)` 를 남긴다**(같은 트랜잭션).
 * 바꿀 때(`assignSharedResponsible`)와 만들 때 다른 사람을 고른 경우(`assignAccount`, 03-flows 21 "공용 계정을 만들 때")가 함께 쓴다.
 * 받는 사람은 지정할 수 있는 사람이어야 한다(로그인 계정이 이어진 재직 · 휴직자, 05-questions U5-1 (다)).
 */
async function requestSharedTransferTx(
  tx: Prisma.TransactionClient, ctx: Ctx, before: SharedRow, personId: string, reason: string,
): Promise<void> {
  await assertManagerCandidate(tx, personId)
  await tx.softwareAccount.update({
    where: { id: before.id }, data: { sharedAccountResponsiblePendingId: personId, version: { increment: 1 } },
  })
  await recordManagerChange(tx, ctx, {
    object: 'shared', id: before.id, label: before.software.name, step: 'REQUEST', reason,
    before: { managerId: before.sharedAccountResponsibleId, pendingId: before.sharedAccountResponsiblePendingId },
    after: { managerId: before.sharedAccountResponsibleId, pendingId: personId },
  })
}

/** 받는 사람에게 `MANAGER_TRANSFER` — 커밋 뒤에 부른다. `who` 는 "최고 관리자가 회원님을" 처럼 누가 지정했는지. */
async function notifySharedTransfer(a: SharedRow, personId: string, reason: string, who: string): Promise<void> {
  await notify({
    kind: 'MANAGER_TRANSFER',
    href: '/accounts/shared',
    title: `관리 책임 이관 요청 — ${sharedLabel(a)}`,
    body: `${who} ${sharedLabel(a)} 의 관리 책임자로 지정했습니다. 사유: ${reason}\n` +
      '공용 계정 화면의 "관리 책임 이관 요청" 상자에서 지금 그 계정을 쓰는 사람(접근 가능자 명단)을 입력하고 확인하면 맡습니다.',
    targetId: a.id,
    toPersonIds: [personId],
  })
}

/**
 * 바로 책임자가 된 사람에게 알린다(임직원과 연결되지 않은 최고 관리자가 만든 공용 계정, 03-flows 21) — 확인할 것이 없으므로 처리 완료인
 * 채로 만든다. 커밋 뒤에 부른다.
 */
async function notifySharedAssigned(a: SharedRow, personId: string): Promise<void> {
  await notify({
    kind: 'MANAGER_TRANSFER',
    href: '/accounts/shared',
    title: `공용 계정 관리 책임자 지정 — ${sharedLabel(a)}`,
    body: `최고 관리자가 회원님을 ${sharedLabel(a)} 의 관리 책임자로 지정했습니다. 사유: ${REASON_SHARED_CREATE}\n` +
      '공용 계정 화면에서 접근 가능자 명단을 확인하십시오.',
    targetId: a.id,
    toPersonIds: [personId],
    resolved: true,
  })
}

/** 공용 계정을 만들 때 남기는 권한 변경 사유(03-flows 21 "공용 계정을 만들 때", 03-decisions 9-2) */
const REASON_SHARED_CREATE = '공용 계정 등록'
/** 2026-12-31 용어 통일 이전에 저장된 같은 사유 — 이미 대기 중인 이관을 판정할 때만 읽는다(새로 저장하지 않는다) */
const REASON_SHARED_CREATE_BEFORE = '공용 계정 만들기'

/**
 * 이관 대기 중인 공용 계정 가운데 그 지정이 **공용 계정을 만들며** 고른 것 — 대기 칸을 채운 `permission_change(MANAGER · 요청)`
 * 의 사유가 `REASON_SHARED_CREATE` 다(리뷰 R-76 나). 그 밖은 최고 관리자의 지정이다.
 */
async function pendingByCreator(accountIds: string[]): Promise<Set<string>> {
  const reasons = await latestRequestReasons('shared', accountIds)
  return new Set([...reasons].flatMap(([id, reason]) => (reason === REASON_SHARED_CREATE || reason === REASON_SHARED_CREATE_BEFORE ? [id] : [])))
}

/** 대기 중인 지정을 거둔다 — 최고 관리자만. `permission_change(MANAGER · 취소)`. */
export async function cancelSharedResponsibleTransfer(ctx: Ctx, input: { accountId: string; reason: string }): Promise<void> {
  requireAssignManager(ctx)
  const reason = managerReasonOf(input.reason)
  await prisma.$transaction(async (tx) => {
    const before = await sharedFor(tx, input.accountId)
    if (!before.sharedAccountResponsiblePendingId) throw new Conflict('이관을 기다리는 지정이 없습니다.')
    await tx.softwareAccount.update({
      where: { id: before.id }, data: { sharedAccountResponsiblePendingId: null, version: { increment: 1 } },
    })
    await recordManagerChange(tx, ctx, {
      object: 'shared', id: before.id, label: before.software.name, step: 'CANCEL', reason,
      before: { managerId: before.sharedAccountResponsibleId, pendingId: before.sharedAccountResponsiblePendingId },
      after: { managerId: before.sharedAccountResponsibleId, pendingId: null },
    })
  })
}

/** 이관 확인 · 거절의 대상 — 대기 칸이 자기 사람일 때만 있다(그 밖은 404). */
async function sharedPendingFor(tx: Prisma.TransactionClient, ctx: Ctx, accountId: string) {
  const a = await sharedFor(tx, accountId)
  if (!canAcceptManager(ctx, { managerPendingId: a.sharedAccountResponsiblePendingId })) throw new NotFound(accountId)
  return a as SharedRow & { sharedAccountResponsiblePendingId: string }
}

/**
 * 이관 확인 — 받는 사람만, **접근자 명단과 함께**(03-flows 11 "책임자 변경 — 명단 입력을 요구", 05-questions U5-9 (ㄱ)).
 * 대기 칸을 책임자 칸으로 옮기고 비운다. 명단 · `permission_change(MANAGER · 확인)` · 객체 이력(`SHARED_RESPONSIBLE_CHANGE`)이
 * 한 트랜잭션이다.
 */
export async function confirmSharedResponsible(ctx: Ctx, input: { accountId: string; access: string[] }): Promise<void> {
  if (input.access.length === 0) throw new Invalid('관리 책임자를 맡을 때는 접근 가능자 명단을 함께 입력해야 합니다.')
  await prisma.$transaction(async (tx) => {
    const a = await sharedPendingFor(tx, ctx, input.accountId)
    assertOpen(a.status)
    // 대기 중에 퇴사했거나 계정이 끊겼으면 맡을 수 없다
    await assertManagerCandidate(tx, a.sharedAccountResponsiblePendingId)
    await tx.softwareAccount.update({
      where: { id: a.id },
      data: { sharedAccountResponsibleId: a.sharedAccountResponsiblePendingId, sharedAccountResponsiblePendingId: null, version: { increment: 1 } },
    })
    await assertPeopleExist(tx, input.access)
    await tx.sharedAccountAccess.createMany({
      data: input.access.map((personId) => ({ accountId: a.id, personId, recordedBy: ctx.userId ?? 'system' })),
    })
    await recordManagerChange(tx, ctx, {
      object: 'shared', id: a.id, label: a.software.name, step: 'ACCEPT', reason: '이관 확인',
      before: { managerId: a.sharedAccountResponsibleId, pendingId: a.sharedAccountResponsiblePendingId },
      after: { managerId: a.sharedAccountResponsiblePendingId, pendingId: null },
    })
    await writeChangeLog(tx, ctx, {
      entity: 'software_account', entityId: a.id, type: 'SHARED_RESPONSIBLE_CHANGE',
      label: a.software.name, action: 'UPDATE',
      before: { sharedAccountResponsibleId: a.sharedAccountResponsibleId },
      after: { sharedAccountResponsibleId: a.sharedAccountResponsiblePendingId, access: input.access },
    })
  })
}

/** 이관 거절 — 받는 사람만. 대기 칸을 비우고 `permission_change(MANAGER · 거절)`, 커밋 뒤 최고 관리자 전원에게 알린다. */
export async function rejectSharedResponsible(ctx: Ctx, input: { accountId: string; note?: string | null }): Promise<void> {
  const note = managerReasonOf(input.note, '이관 거절')
  const a = await prisma.$transaction(async (tx) => {
    const a = await sharedPendingFor(tx, ctx, input.accountId)
    await tx.softwareAccount.update({
      where: { id: a.id }, data: { sharedAccountResponsiblePendingId: null, version: { increment: 1 } },
    })
    await recordManagerChange(tx, ctx, {
      object: 'shared', id: a.id, label: a.software.name, step: 'REJECT', reason: note,
      before: { managerId: a.sharedAccountResponsibleId, pendingId: a.sharedAccountResponsiblePendingId },
      after: { managerId: a.sharedAccountResponsibleId, pendingId: null },
    })
    return a
  })
  await reportManagerReject(ctx, { id: a.id, label: sharedLabel(a), href: '/accounts/shared' }, note)
}

/** 사람들이 책임자로 맡은 공용 계정(`managedBy`, 단계 U-5b). 해제된 계정은 뺀다. */
export async function listManagedShared(_ctx: Ctx, personIds: string[]): Promise<Map<string, { id: string; label: string }[]>> {
  const out = new Map<string, { id: string; label: string }[]>()
  if (personIds.length === 0) return out
  const rows = await prisma.softwareAccount.findMany({
    where: { isShared: true, status: { not: 'RELEASED' }, sharedAccountResponsibleId: { in: [...new Set(personIds)] } },
    select: { id: true, sharedAccountResponsibleId: true, software: { select: { name: true } } },
    orderBy: { software: { name: 'asc' } },
  })
  for (const r of rows) {
    const k = r.sharedAccountResponsibleId!
    out.set(k, [...(out.get(k) ?? []), { id: r.id, label: sharedLabel(r) }])
  }
  return out
}

/**
 * 사람들이 관리 책임자로 맡은 소프트웨어(`managedBy`, 04-architecture). 최고 관리자 설정의 "관리 책임자" 칸과 실제 권한
 * 내보내기의 근거가 쓴다.
 */
export async function listManagedSoftware(_ctx: Ctx, personIds: string[]): Promise<Map<string, { id: string; name: string }[]>> {
  const out = new Map<string, { id: string; name: string }[]>()
  if (personIds.length === 0) return out
  const rows = await prisma.software.findMany({
    where: { managerId: { in: [...new Set(personIds)] } }, select: { id: true, name: true, managerId: true }, orderBy: { name: 'asc' },
  })
  for (const r of rows) out.set(r.managerId!, [...(out.get(r.managerId!) ?? []), { id: r.id, name: r.name }])
  return out
}

// ── 할당 · 해제 요청 (03-flows 21, 단계 U-5) ─────────────────────────────

const REQUEST_REASON_MAX = 200

function noteOf(raw: string | null | undefined, max = REQUEST_REASON_MAX): string | null {
  const v = raw?.trim() ?? ''
  if (v.length > max) throw new Invalid(`사유는 ${max}자까지입니다.`)
  return v || null
}

export type RequestInput = {
  softwareId: string
  kind: AccountRequestKind
  /** 할당 요청 — 원하는 플랜(고르지 않아도 된다) */
  planId?: string | null
  /** 해제 요청 — 반납할 자기 계정(05-questions U5-5) */
  accountId?: string | null
  reason?: string | null
}

/**
 * 할당 · 해제 요청 — **자기 것만**(07-permissions). 같은 사람 · 소프트웨어 · 종류의 대기 요청이 있으면 만들지 않는다.
 * 요청과 이력(`ACCOUNT_REQUEST_CREATE`)은 한 트랜잭션, 커밋 뒤 그 소프트웨어의 관리 책임자에게 `ACCOUNT_REQUEST` 를 보낸다
 * (없으면 받는 계정 · 최고 관리자 — 05-questions U5-4).
 */
export async function createAccountRequest(ctx: Ctx, input: RequestInput): Promise<{ id: string }> {
  requireRead(ctx)
  // 요청은 늘 자기 것이다 — 임직원과 이어지지 않은 계정은 자기 것이 없어 보낼 수 없다(05-questions U5-8)
  const personId = ctx.personId
  if (!personId || !canRequestAccount(ctx, { personId })) throw new Conflict('임직원과 연결된 계정만 요청할 수 있습니다.')
  const reason = noteOf(input.reason)
  if ((await getPersonStatus(ctx, personId)) === 'LEFT') throw new Conflict('퇴사한 임직원은 요청할 수 없습니다.')

  let created: { id: string; swName: string; managerId: string | null }
  try {
    created = await prisma.$transaction(async (tx) => {
      const sw = await tx.software.findUnique({ where: { id: input.softwareId }, select: SW_BRIEF })
      if (!sw) throw new NotFound(input.softwareId)
      let accountId: string | null = null
      let planId: string | null = null
      if (input.kind === 'RELEASE') {
        const acc = input.accountId
          ? await tx.softwareAccount.findUnique({ where: { id: input.accountId }, select: { id: true, personId: true, softwareId: true, status: true, planId: true } })
          : null
        // 남의 계정 · 다른 소프트웨어의 계정은 없는 것과 같다
        if (!acc || acc.personId !== personId || acc.softwareId !== sw.id) throw new NotFound(input.accountId ?? undefined)
        if (acc.status === 'RELEASED') throw new Conflict('이미 해제된 계정입니다.')
        accountId = acc.id
        planId = acc.planId
      } else {
        planId = input.planId ?? null
        await assertPlanOf(tx, sw.id, planId)
      }
      const row = await tx.accountRequest.create({
        data: { softwareId: sw.id, planId, personId, accountId, kind: input.kind, reason, requestedBy: ctx.userId },
      })
      await writeChangeLog(tx, ctx, {
        entity: 'account_request', entityId: row.id, type: 'ACCOUNT_REQUEST_CREATE', label: sw.name, action: 'CREATE', after: row,
      })
      return { id: row.id, swName: sw.name, managerId: sw.managerId }
    })
  } catch (e) {
    if (isUnique(e)) throw new Conflict('같은 요청이 이미 대기 중입니다.')
    throw e
  }
  await notify({
    kind: 'ACCOUNT_REQUEST',
    href: `/software/${input.softwareId}`,
    title: `할당·해제 요청 — ${created.swName}`,
    body: `${input.kind === 'ASSIGN' ? '할당' : '해제'} 요청이 들어왔습니다.${reason ? ` 사유: ${reason}` : ''}\n` +
      `${PATH_REQUESTS} 에서 처리하십시오.`,
    targetId: input.softwareId,
    dedupeKey: `account-request:${created.id}`,
    toPersonIds: created.managerId ? [created.managerId] : [],
  })
  return { id: created.id }
}

/**
 * 그 소프트웨어에 **열린 요청이 0건이면** 할당·해제 요청 알림을 처리 완료로 바꾼다(03-decisions 13-28, 03-flows 17).
 * 알림의 대상은 요청이 아니라 소프트웨어다 — 한 건을 닫았다고 바꾸면 남은 요청이 숨는다. 요청을 닫는 같은 트랜잭션에서 부른다.
 */
async function resolveRequestNotices(tx: Prisma.TransactionClient, softwareId: string): Promise<void> {
  const open = await tx.accountRequest.count({ where: { softwareId, status: 'PENDING' } })
  if (open === 0) await resolveNotices(tx, 'ACCOUNT_REQUEST', softwareId)
}

/** 자기 대기 요청 취소(05-questions U5-6). 남의 요청 · 끝난 요청은 없는 것과 같다. 이력 `ACCOUNT_REQUEST_CANCEL`. */
export async function cancelAccountRequest(ctx: Ctx, input: { id: string }): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const req = await tx.accountRequest.findUnique({ where: { id: input.id }, include: { software: { select: { name: true } } } })
    // 자기 요청만 — 남의 것은 없는 것과 같다(05-questions U5-8)
    if (!req || !canRequestAccount(ctx, req) || req.status !== 'PENDING') throw new NotFound(input.id)
    const { count } = await tx.accountRequest.updateMany({
      where: { id: req.id, status: 'PENDING' },
      data: { status: 'CANCELLED', handledBy: ctx.userId, handledAt: new Date() },
    })
    if (count === 0) throw new Conflict('이미 처리된 요청입니다.')
    await resolveRequestNotices(tx, req.softwareId)
    await writeChangeLog(tx, ctx, {
      entity: 'account_request', entityId: req.id, type: 'ACCOUNT_REQUEST_CANCEL', label: req.software.name, action: 'UPDATE',
      before: { status: req.status }, after: { status: 'CANCELLED' },
    })
  })
}

export type HandleInput = {
  id: string
  /** 할당 · 해제(요청의 종류대로) 또는 거절 */
  action: 'APPROVE' | 'REJECT'
  /** 할당 처리의 입력 — 기본은 요청의 플랜, 좌석 소비 켬, 관리자 여부 끔, 로그인 아이디는 그 사람의 이메일(05-questions U5-5) */
  planId?: string | null
  loginId?: string | null
  consumesSeat?: boolean
  isAdmin?: boolean
  /** 처리 사유. 자기 요청이면 비울 수 없다(03-decisions 8-4) */
  note?: string | null
}

/**
 * 요청 처리 — 그 소프트웨어의 관리 책임자 또는 `software` 수정 권한자(맡지 않았으면 404). **요청 상태 · 계정 · 이력을 한
 * 트랜잭션에서** 바꾼다(절대 규칙 6) — 할당 · 해제는 기존 함수의 안쪽을 같은 트랜잭션에서 부른다(05-questions U5-5).
 * 관리 책임자 자격으로 처리했으면 커밋 뒤 최고 관리자 전원에게 `MANAGER_ACTION` 을 보낸다(03-flows 21 "보고").
 */
export async function handleAccountRequest(ctx: Ctx, input: HandleInput): Promise<AssignResultDto | null> {
  const req = await prisma.accountRequest.findUnique({
    where: { id: input.id },
    include: { software: { select: SW_BRIEF }, person: { select: { name: true } } },
  })
  if (!req || !canManageAccountOf(ctx, req.software)) throw new NotFound(input.id)
  if (req.status !== 'PENDING') throw new Conflict('이미 처리된 요청입니다.')
  const self = ctx.personId !== null && ctx.personId === req.personId
  const note = noteOf(input.note)
  if (self && !note) throw new Invalid('자기 요청을 처리할 때는 처리 사유를 입력해야 합니다.')
  const byManager = asManager(ctx, req.software)
  const mark: Mark = { byManager, requestId: req.id, path: PATH_REQUESTS }
  const sw = req.software
  const loginDefault = input.action === 'APPROVE' && req.kind === 'ASSIGN' && input.loginId === undefined
    ? await getPersonEmail(ctx, req.personId)
    : null

  const out = await withUniqueMessage(() => prisma.$transaction(async (tx) => {
    // 두 사람이 같은 요청을 동시에 처리하지 않게 — 대기일 때만 바꾼다
    const { count } = await tx.accountRequest.updateMany({
      where: { id: req.id, status: 'PENDING' },
      data: {
        status: input.action === 'REJECT' ? 'REJECTED' : 'DONE',
        handledBy: ctx.userId, handledAt: new Date(), handleNote: note,
      },
    })
    if (count === 0) throw new Conflict('이미 처리된 요청입니다.')
    await resolveRequestNotices(tx, sw.id)

    if (input.action === 'REJECT') {
      await writeChangeLog(tx, ctx, {
        entity: 'account_request', entityId: req.id, type: 'ACCOUNT_REQUEST_REJECT', label: sw.name, action: 'UPDATE',
        before: { status: 'PENDING' }, after: { status: 'REJECTED', note, ...markOf(mark) },
      })
      return null
    }
    if (req.kind === 'ASSIGN') {
      const assign: AssignInput = {
        softwareId: sw.id,
        planId: input.planId !== undefined ? input.planId : req.planId,
        personId: req.personId,
        isAdmin: input.isAdmin ?? false,
        consumesSeat: input.consumesSeat ?? true,
        isShared: false,
        sharedAccountResponsibleId: null,
        loginId: input.loginId !== undefined ? input.loginId : loginDefault,
      }
      assertShape(assign)
      if (assign.personId) await assertNotLeft(ctx, assign.personId, '사용자')
      return assignAccountTx(tx, ctx, assign, sw, mark)
    }
    const acc = await tx.softwareAccount.findUnique({ where: { id: req.accountId! }, select: { id: true, version: true } })
    if (!acc) throw new NotFound(req.accountId ?? undefined)
    await releaseAccountTx(tx, ctx, { id: acc.id, version: acc.version }, mark)
    return null
  }))

  if (byManager) {
    // 요청한 사람 — 같은 이름이면 "이름 (조직 · 직책)", 보낸 사람(처리한 관리 책임자)의 눈으로 센다(03-flows 17, 리뷰 R-57)
    const who = withPersonSub(req.person.name, (await sameNameSubs(ctx, [req.personId])).get(req.personId))
    const what = input.action === 'REJECT'
      ? `${who} 님의 ${req.kind === 'ASSIGN' ? '할당' : '해제'} 요청을 거절했습니다`
      : `${who} 님의 ${req.kind === 'ASSIGN' ? '할당' : '해제'} 요청을 처리했습니다`
    await reportOn(ctx, sw, what, PATH_REQUESTS, self ? { note: note! } : undefined)
  }
  return out
}

/**
 * 소프트웨어 상세의 요청 묶음 — 처리하는 사람에게는 **처리 대기 상자**(대기 요청 + 퇴사자의 활성 계정), 모두에게는 자기 요청의
 * 상태와 반납할 자기 계정(screens.md "소프트웨어 상세").
 */
export async function getRequestBox(ctx: Ctx, softwareId: string): Promise<RequestBoxDto> {
  requireRead(ctx)
  const sw = await prisma.software.findUnique({
    where: { id: softwareId }, select: { id: true, name: true, managerId: true, manager: { select: { name: true } } },
  })
  if (!sw) throw new NotFound(softwareId)
  const canManage = canManageAccountOf(ctx, sw)
  const seeName = canSeeField(ctx, fields.holder, sw)
  const seePlan = canSeeField(ctx, fields.plan, sw)

  const [pending, reclaims, mine, myAccounts] = await Promise.all([
    canManage
      ? prisma.accountRequest.findMany({
          where: { softwareId, status: 'PENDING' },
          include: {
            person: { select: { name: true } }, plan: PLAN_PICK,
            account: { select: { loginId: true, plan: PLAN_PICK } },
            // 직무 기본 요청을 만들 때의 직무(이름은 위 jobLabels 가 보일 때만 쓴다)
            jobRole: { select: { name: true } },
          },
          orderBy: { requestedAt: 'asc' },
          take: 200,
        })
      : Promise.resolve([]),
    canManage
      ? prisma.softwareAccount.findMany({
          where: { softwareId, status: { not: 'RELEASED' }, isShared: false, person: { status: 'LEFT' } },
          include: { plan: PLAN_PICK, person: { select: { id: true, name: true } } },
          orderBy: { person: { name: 'asc' } },
          take: 200,
        })
      : Promise.resolve([]),
    ctx.personId
      ? prisma.accountRequest.findMany({
          where: { softwareId, personId: ctx.personId },
          include: { plan: PLAN_PICK },
          orderBy: { requestedAt: 'desc' },
          take: 10,
        })
      : Promise.resolve([]),
    ctx.personId
      ? prisma.softwareAccount.findMany({
          where: { softwareId, personId: ctx.personId, status: { not: 'RELEASED' } },
          select: { id: true, loginId: true, plan: PLAN_PICK },
        })
      : Promise.resolve([]),
  ])

  // 직무 기본 요청의 직무 이름 · 직무 지정일 — 사람마다 `person.job` 이 보일 때만(directory 가 거른다, 05-questions U8-3)
  // 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) — 이름이 보이는 요청 · 회수 줄의 사람과 상자 아래 문장의 관리 책임자만 넘긴다
  const seeManager = sw.manager !== null && canSeeField(ctx, fields.manager, sw)
  const [jobLabels, subs] = await Promise.all([
    listPersonJobLabels(ctx, pending.filter((r) => r.source === 'JOB_DEFAULT').map((r) => r.personId)),
    sameNameSubs(ctx, [
      ...(seeName ? [...pending.map((r) => r.personId), ...reclaims.map((r) => r.person!.id)] : []),
      seeManager ? sw.managerId : null,
    ]),
  ])
  const subOf = (id: string) => (seeName && subs.has(id) ? { personSub: subs.get(id)! } : {})
  const managerSub = seeManager && sw.managerId ? subs.get(sw.managerId) : undefined

  return {
    canManage,
    pending: pending.map((r): PendingRequestDto => ({
      id: r.id,
      kind: r.kind as AccountRequestKind,
      personName: seeName ? r.person.name : '—',
      ...(seeName ? { personId: r.personId } : {}),
      ...subOf(r.personId),
      planId: r.planId,
      planName: seePlan ? shownPlanName(r.plan) : null,
      account: r.account ? { planName: seePlan ? shownPlanName(r.account.plan) : null, loginId: r.account.loginId } : null,
      reason: r.reason,
      requestedAt: r.requestedAt.toISOString(),
      self: ctx.personId !== null && r.personId === ctx.personId,
      source: r.source,
      ...(r.source === 'JOB_DEFAULT' && jobLabels.has(r.personId)
        ? { job: { name: r.jobRole?.name ?? null, assignedOn: jobLabels.get(r.personId)!.jobAssignedOn } }
        : {}),
    })),
    reclaims: reclaims.map((r): ReclaimRowDto => ({
      accountId: r.id, version: r.version, softwareName: sw.name, planName: shownPlanName(r.plan),
      loginId: r.loginId, status: r.status as AccountStatus,
      ...(seeName ? { personId: r.person!.id } : {}), personName: seeName ? r.person!.name : '—', ...subOf(r.person!.id), reason: 'HOLDER_LEFT',
    })),
    mine: mine.map((r): MyRequestDto => ({
      id: r.id, kind: r.kind as AccountRequestKind, status: r.status as AccountRequestStatus,
      planName: seePlan ? shownPlanName(r.plan) : null, reason: r.reason,
      requestedAt: r.requestedAt.toISOString(), handledAt: r.handledAt?.toISOString() ?? null, handleNote: r.handleNote,
    })),
    myAccounts: myAccounts.map((a) => ({ id: a.id, planName: seePlan ? shownPlanName(a.plan) : null, loginId: a.loginId })),
    managerName: seeManager ? sw.manager!.name : null,
    // 문장 안이라 링크 없이 글자로(리뷰 R-57)
    ...(managerSub ? { managerSubText: personSubText(managerSub) } : {}),
  }
}

// ── 직무 기본 라이선스 · 임직원 상세 · 자동 요청 (단계 U-8, 03-decisions 7-9, 03-flows 21) ──────────────────

/** 직무 · 기본 라이선스 편집은 `job_grade` 수정이다(07-permissions). */
function requireJobGrade(ctx: Ctx) {
  if (!canManageJobGrade(ctx)) throw new Forbidden()
}

async function jobNameOf(ctx: Ctx, jobRoleId: string): Promise<string> {
  const job = (await listJobRoleNames(ctx)).find((j) => j.id === jobRoleId)
  if (!job) throw new NotFound(jobRoleId)
  return job.name
}

/**
 * 기본 라이선스 고를 거리 — **등록된 소프트웨어 전부**(계약 · 비용과 상관없다, 03-decisions 13-59). 전사 공통도 들고 `companyWide` 로
 * 알린다 — 화면은 그 줄을 끈 채 보이고(13-92), 저장은 `updateJobDefaultsTx` 가 막는다. 직무 화면의 기본 라이선스 칸과 직무 추가 칸이 같은
 * 것을 받는다. 고칠 수 있는 사람(`job_grade` 수정)에게만 준다.
 */
export async function listJobDefaultChoices(ctx: Ctx): Promise<JobDefaultChoiceDto[]> {
  requireJobGrade(ctx)
  const rows = await prisma.software.findMany({
    select: {
      id: true, name: true, companyWide: true,
      plans: { select: { id: true, name: true, isDefault: true }, orderBy: PLAN_ORDER },
    },
    orderBy: { name: 'asc' },
    take: JOB_DEFAULT_MAX_ITEMS,
  })
  // 기본 플랜 하나뿐이면 고를 플랜을 보내지 않는다 — 플랜 고르기 없이 기본 플랜으로 붙는다(03-decisions 13-127, "비면 첫 플랜")
  return rows.map((s) => ({
    id: s.id, name: s.name, companyWide: s.companyWide,
    plans: s.plans.length === 1 && s.plans[0]!.isDefault ? [] : s.plans.map((p) => ({ id: p.id, name: p.name })),
  }))
}

/**
 * 직무 화면의 기본 라이선스 조각(screens.md "직무 및 보안 등급"). 누구나 본다 — 직무 화면이 전사 공개다. 플랜 이름은 `software.plan` 이
 * 보일 때만. 편집할 수 있으면(`job_grade` 수정) 고를 거리를 함께 준다(`listJobDefaultChoices` — 전사 공통은 꺼진 줄로).
 */
export async function getJobDefaults(ctx: Ctx, jobRoleId: string): Promise<JobDefaultsDto> {
  requireRead(ctx)
  const jobName = await jobNameOf(ctx, jobRoleId)
  const canEdit = canManageJobGrade(ctx)
  const seePlan = canSeeField(ctx, fields.plan)
  const [rows, choices] = await Promise.all([
    prisma.jobDefaultPlan.findMany({
      where: { jobRoleId },
      include: { software: { select: { name: true } }, plan: PLAN_PICK },
      orderBy: { software: { name: 'asc' } },
    }),
    canEdit ? listJobDefaultChoices(ctx) : Promise.resolve([]),
  ])
  return {
    jobRoleId, jobName, canEdit,
    lines: rows.map((r) => ({
      softwareId: r.softwareId, softwareName: r.software.name, planId: r.planId,
      ...(seePlan ? { planName: shownPlanName(r.plan) } : {}),
    })),
    choices,
  }
}

/**
 * 직무 기본 라이선스를 통째로 바꾼다(`job_grade` 수정). 소프트웨어마다 한 줄, 플랜은 그 소프트웨어의 것이어야 하고 비우면 요청을 만들 때
 * 첫 플랜을 쓴다(02-data-model). 전사 공통 소프트웨어는 넣지 않는다. 바꾼 것과 이력(`JOB_DEFAULT_UPDATE`)이 한 트랜잭션이다.
 * 규칙은 `updateJobDefaultsTx` 한 곳이다 — 직무 추가 칸의 갈고리(`hooks.ts`)도 그것을 지난다(03-decisions 13-93).
 */
export async function updateJobDefaults(
  ctx: Ctx,
  input: { jobRoleId: string; items: JobDefaultItem[] },
): Promise<{ changed: boolean }> {
  requireJobGrade(ctx)
  const jobName = await jobNameOf(ctx, input.jobRoleId)
  return prisma.$transaction((tx) => updateJobDefaultsTx(tx, ctx, { ...input, jobName }))
}

/**
 * 직무 기본 라이선스를 쓰는 **규칙 하나**(03-service "만든 뒤 같은 트랜잭션에서 잇는 일") — 부른 쪽의 트랜잭션에서 받은 `tx` 로만 쓴다.
 * `updateJobDefaults` 와 직무를 만들 때의 갈고리(`onJobRoleCreate`)가 함께 지난다. 권한(`job_grade` 수정) · 같은 소프트웨어 두 번 ·
 * 줄 수 상한(등록된 소프트웨어 수) · 없는 소프트웨어 · 전사 공통 · 다른 소프트웨어의 플랜을 막고, 바뀌었으면 이력을 남긴다.
 */
export async function updateJobDefaultsTx(
  tx: Prisma.TransactionClient,
  ctx: Ctx,
  input: { jobRoleId: string; jobName: string; items: JobDefaultItem[] },
): Promise<{ changed: boolean }> {
  requireJobGrade(ctx)
  const ids = input.items.map((i) => i.softwareId)
  if (new Set(ids).size !== ids.length) throw new Invalid('같은 소프트웨어를 두 번 선택할 수 없습니다.')
  if (ids.length > 0 && ids.length > (await tx.software.count())) throw new Invalid('등록된 소프트웨어보다 많이 선택할 수 없습니다.')
  const sws = await tx.software.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, companyWide: true } })
  if (sws.length !== ids.length) throw new NotFound()
  const wide = sws.find((s) => s.companyWide)
  if (wide) throw new Invalid(`전사 공통 소프트웨어(${wide.name})는 직무 기본 라이선스에 넣지 않습니다.`)
  for (const i of input.items) await assertPlanOf(tx, i.softwareId, i.planId)

  const before = await tx.jobDefaultPlan.findMany({
    where: { jobRoleId: input.jobRoleId }, select: { softwareId: true, planId: true }, orderBy: { softwareId: 'asc' },
  })
  const after = [...input.items].sort((a, b) => a.softwareId.localeCompare(b.softwareId))
  if (JSON.stringify(before) === JSON.stringify(after.map((i) => ({ softwareId: i.softwareId, planId: i.planId })))) {
    return { changed: false }
  }
  await tx.jobDefaultPlan.deleteMany({ where: { jobRoleId: input.jobRoleId } })
  if (after.length > 0) {
    await tx.jobDefaultPlan.createMany({
      data: after.map((i) => ({ jobRoleId: input.jobRoleId, softwareId: i.softwareId, planId: i.planId })),
    })
  }
  await writeChangeLog(tx, ctx, {
    entity: 'job_default_plan', entityId: input.jobRoleId, type: 'JOB_DEFAULT_UPDATE', label: input.jobName, action: 'UPDATE',
    before: { items: before }, after: { items: after },
  })
  return { changed: true }
}

/**
 * 직무 추가 칸의 기본 라이선스를 **직무를 만든 같은 트랜잭션에서** 쓴다(03-decisions 13-93) — 갈고리(`hooks.ts`)가 부른다.
 * 직무 이름은 같은 트랜잭션에서 읽는다(새 직무는 아직 커밋되지 않았다). 고른 것이 없으면 아무것도 쓰지 않는다.
 */
export async function createJobDefaultsTx(
  tx: Prisma.TransactionClient, ctx: Ctx, input: { jobRoleId: string; items: JobDefaultItem[] },
): Promise<void> {
  requireJobGrade(ctx)
  if (input.items.length === 0) return
  const jobName = await findJobRoleNameTx(tx, ctx, input.jobRoleId)
  if (jobName === null) throw new NotFound(input.jobRoleId)
  await updateJobDefaultsTx(tx, ctx, { ...input, jobName })
}

/**
 * 그 사람의 계정 · 직무 기본 대기 요청 가운데 내게 보이는 것 — 조각과 탭 건수가 **같은 판정**을 지나게 한 곳에 둔다(04-architecture
 * "조각을 탭으로"). 라이선스 사용자가 그 사람에 대해 보이면 다, 아니면 내가 관리 책임자인 소프트웨어의 것만. 보일 것이 없으면 `null`.
 * `accounts` 는 거르기 전 전부다 — 부여 묶음의 "이미 보유" 는 보이지 않는 계정도 막아야 한다(같은 플랜이면 service 가 막는다).
 */
async function visiblePersonLicenses(ctx: Ctx, personId: string) {
  requireRead(ctx)
  const seeAll = canSeeField(ctx, fields.holder, { holderId: personId })
  const [accounts, waitingRows] = await Promise.all([
    prisma.softwareAccount.findMany({
      where: { personId, isShared: false, status: { not: 'RELEASED' } },
      include: {
        software: { select: { id: true, name: true, managerId: true, companyWide: true } },
        plan: PLAN_PICK,
      },
      orderBy: { software: { name: 'asc' } },
    }),
    prisma.accountRequest.findMany({
      where: { personId, source: 'JOB_DEFAULT', status: 'PENDING' },
      include: { software: { select: { name: true, managerId: true } }, plan: PLAN_PICK },
      orderBy: { requestedAt: 'asc' },
    }),
  ])
  const visible = (sw: { managerId: string | null }) => seeAll || canSeeField(ctx, fields.holder, { holderId: personId, managerId: sw.managerId })
  const rows = accounts.filter((a) => visible(a.software))
  const waiting = waitingRows.filter((r) => visible(r.software))
  return !seeAll && rows.length === 0 && waiting.length === 0 ? null : { accounts, rows, waiting }
}

/**
 * 퇴사 정리 상자의 "해제할 계정 n" · "맡은 것 n"(조각 `person.leave`, screens "임직원 상세", 03-decisions 13-161 · 리뷰 R-68).
 * - 해제할 계정 — 라이선스 탭과 **같은 판정**(`visiblePersonLicenses` — 라이선스 사용자 이름 `software.holder`)으로 본 계정 가운데 해제 전(비활성 포함).
 *   해제는 계정 관리 · 라이선스 탭과 같은 api(`DELETE /api/account/accounts/{id}`)이고 그 판정(`canManageAccountOf`)을 싣는다.
 * - 맡은 것 — 관리 책임자인 소프트웨어(관리 책임자 이름 `software.manager` 가 보일 때 — 임직원 상세의 "관리하는 소프트웨어 n개" 와 같다) ·
 *   책임자인 공용 계정(모든 계정을 보는 사람(`software` 조회) · 본인 — 공용 계정 화면과 같다). "인수자 지정" 은 관리 책임자 지정 api 그대로
 *   (최고 관리자, 이관 대기에 넣는다 — 받는 사람이 확인해야 맡는다). 새 권한은 없다.
 * 보일 것이 하나도 없으면 `null`(조각째 없다).
 */
export async function getLeaveAccounts(ctx: Ctx, personId: string): Promise<LeaveAccountsDto | null> {
  const seePlan = canSeeField(ctx, fields.plan)
  const seeManager = canSeeField(ctx, fields.manager, { managerId: personId })
  const seeShared = canReadAllAccounts(ctx) || ctx.personId === personId
  const [seen, software, shared] = await Promise.all([
    visiblePersonLicenses(ctx, personId),
    seeManager
      ? prisma.software.findMany({
        where: { managerId: personId },
        select: { id: true, name: true, managerPending: { select: { name: true } } },
        orderBy: { name: 'asc' },
      })
      : Promise.resolve([]),
    seeShared
      ? prisma.softwareAccount.findMany({
        where: { isShared: true, sharedAccountResponsibleId: personId, status: { not: 'RELEASED' } },
        select: { id: true, isShared: true, status: true, software: { select: { name: true } }, sharedAccountResponsiblePending: { select: { name: true } } },
        orderBy: { software: { name: 'asc' } },
      })
      : Promise.resolve([]),
  ])
  const accounts = seen === null ? [] : leaveAccountsOf(seen.rows)
  const handovers: LeaveAccountsDto['handovers'] = [
    ...software.map((s) => ({ kind: 'software' as const, id: s.id, label: s.name, ...(s.managerPending ? { pendingName: s.managerPending.name } : {}) })),
    ...leaveSharedOf(shared).map((a) => ({
      kind: 'shared' as const, id: a.id, label: sharedLabel(a),
      ...(a.sharedAccountResponsiblePending ? { pendingName: a.sharedAccountResponsiblePending.name } : {}),
    })),
  ]
  if (accounts.length === 0 && handovers.length === 0) return null
  return {
    accounts: accounts.map((a) => ({
      id: a.id, version: a.version, softwareId: a.softwareId, softwareName: a.software.name, planId: a.planId,
      seatCounted: a.status === 'ACTIVE' && a.consumesSeat,
      ...(seePlan ? { planName: shownPlanName(a.plan) } : {}),
      suspended: a.status === 'SUSPENDED',
      canRelease: canManageAccountOf(ctx, a.software),
    })),
    handovers,
    handoverSkip: handovers.length > 0 && canAssignManager(ctx) ? personId : null,
  }
}

/** 임직원 상세 탭 "계정 · 라이선스 n" 의 건수 — 보유 계정 줄 수(03-decisions 13-22). 조각과 같은 판정, 조각이 없을 사람에게는 `null` */
export async function countPersonLicenses(ctx: Ctx, personId: string): Promise<number | null> {
  const seen = await visiblePersonLicenses(ctx, personId)
  return seen === null ? null : seen.rows.length
}

/**
 * 임직원 상세의 라이선스 조각(screens.md "임직원 상세", 05-questions U8-1 · U8-4). 지금 가진 계정과 **부여 근거**(계산 — 지금 직무의
 * 기본 → 전사 공통 → 개별 부여), 직무 기본으로 자동 생긴 대기 요청, 부여 묶음.
 * **사람으로 거른 계정 목록이라 라이선스 사용자(`software.holder`)를 드러낸다** — 그 사람에 대해 보이면 다 보이고(본인 · 관리 권한 ·
 * 공개), 아니면 내가 관리 책임자인 소프트웨어의 계정만 보인다. 보일 것이 없으면 `null` — 조각을 그리지 않는다.
 */
export async function getPersonLicenses(ctx: Ctx, personId: string): Promise<PersonLicensesDto | null> {
  const seePlan = canSeeField(ctx, fields.plan)
  const [seen, jobs, labels] = await Promise.all([
    visiblePersonLicenses(ctx, personId),
    listPersonJobs(ctx, [personId]),
    listPersonJobLabels(ctx, [personId]),
  ])
  const person = jobs.get(personId)
  if (!person) throw new NotFound(personId)
  if (seen === null) return null
  const { accounts, rows, waiting } = seen

  const jobRoleId = person.jobRoleId
  const defaults = jobRoleId
    ? await prisma.jobDefaultPlan.findMany({ where: { jobRoleId }, select: { softwareId: true, planId: true } })
    : []
  const defaultIds = new Set(defaults.map((d) => d.softwareId))
  const label = labels.get(personId)
  const names = await listPersonNames(ctx, [personId])
  const canGrant = canManageAccount(ctx) && person.status !== 'LEFT'

  return {
    personId,
    personName: names.get(personId) ?? '',
    rows: rows.map((a) => ({
      id: a.id, version: a.version, softwareId: a.softwareId, softwareName: a.software.name,
      ...(seePlan ? { planName: shownPlanName(a.plan) } : {}),
      assignedOn: kstToday(a.createdAt),
      basis: grantBasisOf({ inJobDefaults: defaultIds.has(a.softwareId), companyWide: a.software.companyWide }),
      canRelease: canManageAccountOf(ctx, a.software),
    })),
    waiting: waiting.map((r) => ({
      id: r.id, softwareId: r.softwareId, softwareName: r.software.name, ...(seePlan ? { planName: shownPlanName(r.plan) } : {}),
    })),
    job: jobRoleId ? { id: jobRoleId, ...(label?.jobRoleName ? { name: label.jobRoleName } : {}) } : null,
    jobHasDefaults: defaults.length > 0,
    canEditDefaults: canManageJobGrade(ctx),
    grant: canGrant ? await grantChoices(ctx, defaults, accounts.map((a) => a.softwareId)) : null,
  }
}

/** 부여 묶음의 고를 거리 — 소프트웨어 · 플랜과 빈 좌석(좌석이 보일 때, 상한이 없으면 null), 직무 기본으로 미리 고를 것 */
async function grantChoices(
  ctx: Ctx, defaults: { softwareId: string; planId: string | null }[], holds: string[],
): Promise<NonNullable<PersonLicensesDto['grant']>> {
  const software = await listSoftware(ctx, {})
  return {
    software: software.map((s) => ({
      id: s.id, name: s.name,
      plans: s.plans.map((p) => ({
        id: p.id, name: p.name ?? '—', isDefault: p.isDefault,
        free: p.seatTotal === undefined || p.seatTotal === null || p.used === undefined ? null : Math.max(0, p.seatTotal - p.used),
        // 시트 상한 줄(13-223)이 쓰는 수 — 좌석이 숨김이면 오지 않고, 서버가 같은 판정으로 거절한다
        ...(p.seatTotal !== undefined && p.used !== undefined ? { used: p.used, seatTotal: p.seatTotal } : {}),
      })),
    })),
    defaults: Object.fromEntries(defaults.map((d) => {
      const sw = software.find((s) => s.id === d.softwareId)
      return [d.softwareId, d.planId ?? sw?.plans[0]?.id ?? '']
    })),
    hasAccountIn: [...new Set(holds)],
  }
}

// ── 직무 기본 라이선스 자동 요청 — 켜기 · 스케줄 작업 (03-flows 21, 05-questions U8-2) ──────────────────

/** 관리자 설정 › 라이선스 — 켜졌나 · 켠 시각. `software` 수정 권한자만 본다 */
export async function getJobDefaultRequests(ctx: Ctx): Promise<JobDefaultRequestsDto> {
  requireManage(ctx)
  const from = await readJobDefaultRequestsFrom()
  return { on: from !== null, from: from?.toISOString() ?? null }
}

/**
 * 켜거나 끈다(`software` 수정). 켜면 그 시각 이후에 직무가 정해진 사람만 대상이다 — 운영 첫 입력 때 사람을 등록하고 기존 계정을 원장에
 * 적기 전에 요청이 쏟아지지 않게 기본은 꺼짐이다(05-questions U8-2 (나)). 저장과 `SETTING_UPDATE` 는 core 설정 저장소가 한 트랜잭션으로.
 */
export async function updateJobDefaultRequests(ctx: Ctx, on: boolean): Promise<JobDefaultRequestsDto> {
  requireManage(ctx)
  const { from } = await saveJobDefaultRequests(ctx, on)
  return { on: from !== null, from: from?.toISOString() ?? null }
}

/**
 * 스케줄 작업 `account-default-requests`(10분마다, 05-operations). **꺼져 있으면 아무것도 하지 않는다.**
 * 1) 정리 — 대기 중인 `JOB_DEFAULT` 가운데 그 사람이 퇴사했거나 직무가 바뀐 것을 `CANCELLED`(휴직은 그대로).
 * 2) 만들기 — 재직자 가운데 직무를 정한 시각이 최근 7일 안이고 켠 시각 이후인 사람에게, 그 직무의 기본 라이선스마다 할당 요청.
 *    그 소프트웨어의 활성 계정 · 같은 (사람 · 소프트웨어 · 직무)의 취소 아닌 직무 기본 요청 · 같은 소프트웨어의 대기 할당 요청이 있으면
 *    건너뛴다. 플랜이 비었으면 첫 플랜.
 * 정리가 먼저다 — 직무 A 와 B 가 같은 소프트웨어를 기본으로 가지면 A 의 대기 요청을 먼저 거둬야 B 의 것을 만들 수 있다(U8-2 (가)).
 * 요청 한 줄이 한 트랜잭션이다 — 중간에 실패해도 다음 실행이 빠진 것을 만든다(부분 유니크가 겹침을 막는다). 이력은 `source = system`.
 */
export async function runJobDefaultRequests(now: Date = new Date()): Promise<{ cancelled: number; created: number; on: boolean }> {
  const from = await readJobDefaultRequestsFrom()
  if (!from) return { cancelled: 0, created: 0, on: false }
  const ctx = SYSTEM_CTX

  // 1) 정리
  let cancelled = 0
  const pending = await prisma.accountRequest.findMany({
    where: { source: 'JOB_DEFAULT', status: 'PENDING' },
    select: { id: true, personId: true, jobRoleId: true, softwareId: true, software: { select: { name: true } } },
  })
  const states = await listPersonJobs(ctx, pending.map((r) => r.personId))
  for (const r of pending) {
    const st = states.get(r.personId)
    const reason = !st || st.status === 'LEFT' ? REASON_LEFT : st.jobRoleId !== r.jobRoleId ? REASON_JOB_CHANGED : null
    if (!reason) continue
    const done = await prisma.$transaction(async (tx) => {
      const { count } = await tx.accountRequest.updateMany({
        where: { id: r.id, status: 'PENDING' }, data: { status: 'CANCELLED', handledAt: now },
      })
      if (count === 0) return false
      await resolveRequestNotices(tx, r.softwareId)
      await writeSystemChangeLog(tx, {
        entity: 'account_request', entityId: r.id, type: 'ACCOUNT_REQUEST_CANCEL', label: r.software.name, action: 'UPDATE',
        before: { status: 'PENDING' }, after: { status: 'CANCELLED', reason, source: 'JOB_DEFAULT' },
      })
      return true
    })
    if (done) cancelled += 1
  }

  // 2) 만들기
  const people = await listJobAssignedSince(ctx, jobDefaultSince(now, from))
  if (people.length === 0) return { cancelled, created: 0, on: true }
  const personIds = people.map((p) => p.personId)
  const [defaults, active, jobReqs, pendingAssign] = await Promise.all([
    prisma.jobDefaultPlan.findMany({
      where: { jobRoleId: { in: [...new Set(people.map((p) => p.jobRoleId))] } },
      include: {
        software: {
          select: {
            id: true, name: true, managerId: true, companyWide: true,
            plans: { select: { id: true }, orderBy: PLAN_ORDER, take: 1 },
          },
        },
      },
    }),
    prisma.softwareAccount.findMany({
      where: { personId: { in: personIds }, status: { not: 'RELEASED' } }, select: { personId: true, softwareId: true },
    }),
    prisma.accountRequest.findMany({
      where: { personId: { in: personIds }, source: 'JOB_DEFAULT', status: { not: 'CANCELLED' } },
      select: { personId: true, softwareId: true, jobRoleId: true },
    }),
    prisma.accountRequest.findMany({
      where: { personId: { in: personIds }, kind: 'ASSIGN', status: 'PENDING' }, select: { personId: true, softwareId: true },
    }),
  ])
  const key = (...k: (string | null)[]) => k.join('|')
  const has = new Set([
    ...active.map((a) => key('acc', a.personId, a.softwareId)),
    ...jobReqs.map((r) => key('job', r.personId, r.softwareId, r.jobRoleId)),
    ...pendingAssign.map((r) => key('wait', r.personId, r.softwareId)),
  ])

  let created = 0
  for (const p of people) {
    for (const d of defaults.filter((x) => x.jobRoleId === p.jobRoleId)) {
      const sw = d.software
      if (sw.companyWide) continue
      if (has.has(key('acc', p.personId, sw.id)) || has.has(key('job', p.personId, sw.id, p.jobRoleId)) ||
        has.has(key('wait', p.personId, sw.id))) continue
      const planId = d.planId ?? sw.plans[0]?.id ?? null
      let id: string | null = null
      try {
        id = await prisma.$transaction(async (tx) => {
          const row = await tx.accountRequest.create({
            data: {
              softwareId: sw.id, planId, personId: p.personId, kind: 'ASSIGN', source: 'JOB_DEFAULT', jobRoleId: p.jobRoleId,
              requestedBy: null,
            },
          })
          await writeSystemChangeLog(tx, {
            entity: 'account_request', entityId: row.id, type: 'ACCOUNT_REQUEST_CREATE', label: sw.name, action: 'CREATE', after: row,
          })
          return row.id
        })
      } catch (e) {
        // 다른 실행이 먼저 만들었거나 그 사이 본인 요청이 생겼다 — 부분 유니크가 막은 것이니 건너뛴다
        if (isUnique(e)) continue
        throw e
      }
      has.add(key('wait', p.personId, sw.id))
      has.add(key('job', p.personId, sw.id, p.jobRoleId))
      created += 1
      await notify({
        kind: 'ACCOUNT_REQUEST',
        href: `/software/${sw.id}`,
        title: `할당·해제 요청 — ${sw.name}`,
        body: `직무 기본 라이선스 할당 요청이 자동으로 만들어졌습니다(입사 · 직무 변경).\n${PATH_REQUESTS} 에서 확인하고 할당하거나 거절하십시오.`,
        targetId: sw.id,
        dedupeKey: `account-request:${id}`,
        toPersonIds: sw.managerId ? [sw.managerId] : [],
      })
    }
  }
  return { cancelled, created, on: true }
}


// ── 받는 사람이 퇴사하면 관리 책임 이관 대기를 거둠 (03-flows 21, 리뷰 34 · 단계 U-8b) ──────────────────

/**
 * 스케줄 작업 `account-manager-pending`(10분마다, 05-operations). **받는 사람이 퇴사(`LEFT`)했으면** 소프트웨어의
 * `managerPendingId` · 공용 계정의 `sharedAccountResponsiblePendingId` 를 비우고 `permission_change(MANAGER · 취소)` 를 시스템으로
 * (`changedBy` 비움 · `source = SYSTEM`, 사유 "받는 사람 퇴사") 같은 트랜잭션에 남긴다. 커밋 뒤 최고 관리자 전원에게 알린다.
 * **지금 관리 책임자 · 책임자는 그대로**, 휴직은 거두지 않는다. 객체 하나가 한 트랜잭션이고, 그 사이 대기가 바뀌었으면 건드리지 않는다.
 * 자산의 대기 칸은 `lifecycle` 의 `asset-manager-pending` 이 거둔다 — 한 작업이 남의 표를 비우지 않는다.
 */
export async function runAccountManagerPendingCleanup(): Promise<{ cancelled: number; requests: number }> {
  const [software, shared] = await Promise.all([
    prisma.software.findMany({
      where: { managerPendingId: { not: null } }, select: { id: true, name: true, managerId: true, managerPendingId: true },
    }),
    prisma.softwareAccount.findMany({ where: { sharedAccountResponsiblePendingId: { not: null } }, select: SHARED_ROW }),
  ])
  const ids = [...software.map((s) => s.managerPendingId!), ...shared.map((a) => a.sharedAccountResponsiblePendingId!)]
  if (ids.length === 0) return { cancelled: 0, requests: await cancelLeftPersonRequests() }
  const states = await listPersonJobs(SYSTEM_CTX, ids)
  const left = (id: string | null) => id !== null && states.get(id)?.status === 'LEFT'
  let cancelled = 0

  for (const sw of software.filter((s) => left(s.managerPendingId))) {
    const done = await prisma.$transaction(async (tx) => {
      const { count } = await tx.software.updateMany({
        where: { id: sw.id, managerPendingId: sw.managerPendingId }, data: { managerPendingId: null, version: { increment: 1 } },
      })
      if (count === 0) return false
      await recordManagerChange(tx, SYSTEM_CTX, {
        object: 'software', id: sw.id, label: sw.name, step: 'CANCEL', reason: REASON_RECEIVER_LEFT, system: true,
        before: { managerId: sw.managerId, pendingId: sw.managerPendingId },
        after: { managerId: sw.managerId, pendingId: null },
      })
      return true
    })
    if (!done) continue
    cancelled += 1
    await reportManagerAutoCancel({ id: sw.id, label: sw.name, href: `/software/${sw.id}` })
  }

  for (const a of shared.filter((x) => left(x.sharedAccountResponsiblePendingId))) {
    const done = await prisma.$transaction(async (tx) => {
      const { count } = await tx.softwareAccount.updateMany({
        where: { id: a.id, sharedAccountResponsiblePendingId: a.sharedAccountResponsiblePendingId },
        data: { sharedAccountResponsiblePendingId: null, version: { increment: 1 } },
      })
      if (count === 0) return false
      await recordManagerChange(tx, SYSTEM_CTX, {
        object: 'shared', id: a.id, label: a.software.name, step: 'CANCEL', reason: REASON_RECEIVER_LEFT, system: true,
        before: { managerId: a.sharedAccountResponsibleId, pendingId: a.sharedAccountResponsiblePendingId },
        after: { managerId: a.sharedAccountResponsibleId, pendingId: null },
      })
      return true
    })
    if (!done) continue
    cancelled += 1
    await reportManagerAutoCancel({ id: a.id, label: sharedLabel(a), href: '/accounts/shared' })
  }
  const requests = await cancelLeftPersonRequests()
  return { cancelled, requests }
}

/**
 * **퇴사한 사람의 대기 할당 요청을 거둔다**(03-flows 21 "퇴사한 사람의 할당 요청", 03-decisions 13-428 ⑤ · 리뷰 R-386).
 * 본인 요청(`SELF`)과 직무 기본 요청(`JOB_DEFAULT`) 모두 — 직무 기본 자동 요청을 끈 설치처에서도 돈다(`runJobDefaultRequests` 는
 * 꺼져 있으면 정리도 하지 않는다). 해제 요청은 그대로 — 퇴사자의 계정 해제는 회수 대기가 맡는다. 요청 한 줄이 한 트랜잭션이고,
 * 거둔 뒤 그 소프트웨어에 열린 요청이 0건이면 알림도 처리 완료. 이력 `ACCOUNT_REQUEST_CANCEL`(`source = system`, 사유 "퇴사").
 */
async function cancelLeftPersonRequests(): Promise<number> {
  const pending = await prisma.accountRequest.findMany({
    where: { kind: 'ASSIGN', status: 'PENDING' },
    select: { id: true, personId: true, source: true, softwareId: true, software: { select: { name: true } } },
  })
  if (pending.length === 0) return 0
  const states = await listPersonJobs(SYSTEM_CTX, [...new Set(pending.map((r) => r.personId))])
  let n = 0
  for (const r of pending) {
    const st = states.get(r.personId)
    if (st && st.status !== 'LEFT') continue
    const done = await prisma.$transaction(async (tx) => {
      const { count } = await tx.accountRequest.updateMany({
        where: { id: r.id, status: 'PENDING' }, data: { status: 'CANCELLED', handledAt: new Date() },
      })
      if (count === 0) return false
      await resolveRequestNotices(tx, r.softwareId)
      await writeSystemChangeLog(tx, {
        entity: 'account_request', entityId: r.id, type: 'ACCOUNT_REQUEST_CANCEL', label: r.software.name, action: 'UPDATE',
        before: { status: 'PENDING' }, after: { status: 'CANCELLED', reason: REASON_LEFT, source: r.source },
      })
      return true
    })
    if (done) n += 1
  }
  return n
}

// ── 즉시 내보내기 (단계 U-12i) — evidence 가 reads 로 쓴다 ──

/** 즉시 내보내기의 계정 범위 — 계정 목록 "전체" 의 기본(해제됨 제외, 03-decisions 13-4)과 같다. */
const EXPORT_ACCOUNT_WHERE: Prisma.SoftwareAccountWhereInput = { status: { not: 'RELEASED' } }

function requireReadAll(ctx: Ctx) {
  // 계정 전체를 보는 권한(`software` 조회) — 회수 대기 묶음 · 계정 목록 전체와 같다
  if (!canReadAllAccounts(ctx)) throw new NotFound()
}

/**
 * 즉시 내보내기의 계정 목록(03-flows 15 "즉시 내보내기"). 소프트웨어 · 사람 이름 순, `limit` 건까지.
 * **정보 공개 범위로 거르지 않는다** — 내보내기는 공개 범위 밖이다(07-permissions). 계정 전체를 보는 권한은 본다.
 */
export async function listAccountsForExport(ctx: Ctx, limit: number): Promise<AccountExportRowDto[]> {
  requireReadAll(ctx)
  const rows = await prisma.softwareAccount.findMany({
    where: EXPORT_ACCOUNT_WHERE,
    orderBy: [{ software: { name: 'asc' } }, { person: { name: 'asc' } }, { createdAt: 'asc' }],
    take: limit,
    select: {
      personId: true, sharedAccountResponsibleId: true, isShared: true, loginId: true, isAdmin: true,
      consumesSeat: true, status: true, createdAt: true,
      software: { select: { name: true } }, plan: PLAN_PICK,
    },
  })
  return rows.map((r) => ({
    software: r.software.name, plan: shownPlanName(r.plan),
    personId: r.isShared ? r.sharedAccountResponsibleId : r.personId,
    isShared: r.isShared, loginId: r.loginId, isAdmin: r.isAdmin, consumesSeat: r.consumesSeat,
    status: r.status, createdOn: kstDayOf(r.createdAt) ?? '',
  }))
}

/** 즉시 내보내기의 "소프트웨어 n건" — 등록된 소프트웨어 수(03-decisions 13-109). 계정 전체를 보는 권한(`software` 조회)이 있을 때만 */
export async function countSoftwareForExport(ctx: Ctx): Promise<number> {
  requireReadAll(ctx)
  return prisma.software.count()
}

/** 즉시 내보내기 화면의 대상 줄 "계정 목록 n건". */
export async function countAccountsForExport(ctx: Ctx): Promise<number> {
  requireReadAll(ctx)
  return prisma.softwareAccount.count({ where: EXPORT_ACCOUNT_WHERE })
}

// ── 업무 도구 시트 자동 반영 (03-flows 41, 03-decisions 13-349 · 리뷰 R-293) ─────────────
//
// 바깥 조회 · 대조 규칙은 `seat-sync.ts`(순수 · 조회만). 여기는 연결 정보 저장 · 하루 수집의 반영 · 확인 필요 연결 · 플랜 연결이다.
// 연결 정보 평문은 이 파일 밖으로 나가지 않는다 — dto 에는 끝 4자리(`hint`)뿐이고, 변경 이력에는 `····AB12` 꼴만(절대 규칙 2 · 9).

const SEAT_FEATURE = 'seat-sync' as const
const SEAT_PROVIDERS: readonly SeatProvider[] = ['GOOGLE', 'MICROSOFT']
const SEAT_REASON_MAX = 200
const SEAT_LABEL = ko.seatProvider
const seatMasked = (hint: string): string => `····${hint}`

function seatReasonText(raw: unknown): string {
  const reason = typeof raw === 'string' ? raw.trim() : ''
  if (!reason) throw new Invalid('변경 사유를 입력해야 합니다.')
  if (reason.length > SEAT_REASON_MAX) throw new Invalid(`변경 사유는 ${SEAT_REASON_MAX}자까지 입력할 수 있습니다.`)
  return reason
}

/** 연결 정보 · 외부 연동 줄은 최고 관리자만, 기능이 켜졌을 때만 — 아니면 없는 것과 같다(404) */
function requireSeatAdmin(ctx: Ctx) {
  if (!isSuperadmin(ctx) || !isFeatureOn(ctx.features, SEAT_FEATURE)) throw new NotFound()
}

export const isSeatProvider = (v: unknown): v is SeatProvider => v === 'GOOGLE' || v === 'MICROSOFT'

const seatConnOf = openWorkspaceConn

/** 외부 연동 줄 하나(screens 외부 연동 "업무 도구 줄") — 최고 관리자 · 기능 켜짐일 때만 목록이 있다 */
export async function listSeatConnections(ctx: Ctx, now = new Date()): Promise<SeatConnectionDto[]> {
  if (!isSuperadmin(ctx) || !isFeatureOn(ctx.features, SEAT_FEATURE)) return []
  const [conns, runs] = await Promise.all([
    listWorkspaceConnMeta(),
    Promise.all(SEAT_PROVIDERS.map(async (p) => {
      const [last, lastOk] = await Promise.all([
        prisma.seatSyncRun.findFirst({ where: { provider: p }, orderBy: { startedAt: 'desc' } }),
        prisma.seatSyncRun.findFirst({ where: { provider: p, ok: true }, orderBy: { startedAt: 'desc' } }),
      ])
      return [p, { last, lastOk }] as const
    })),
  ])
  const byRun = new Map(runs)
  const [name, unlisted] = await Promise.all([
    actorNameLabeler(conns.map((c) => c.savedBy)),
    isFeatureOn(ctx.features, UNLISTED_FEATURE) ? unlistedRunStatus(now) : Promise.resolve(null),
  ])
  return SEAT_PROVIDERS.map((provider) => {
    const c = conns.find((x) => x.provider === provider)
    const { last, lastOk } = byRun.get(provider)!
    const failSince = last && !last.ok ? (lastOk ? lastOk.startedAt : last.startedAt) : null
    return {
      provider,
      label: SEAT_LABEL[provider],
      connection: c ? { hint: seatMasked(c.hint), savedAt: c.savedAt.toISOString(), savedByName: name(c.savedBy), missing: c.missing } : null,
      lastOk: lastOk ? { at: (lastOk.finishedAt ?? lastOk.startedAt).toISOString(), assigned: lastOk.assigned, released: lastOk.released } : null,
      failDays: failSince ? Math.max(1, Math.floor((now.getTime() - failSince.getTime()) / 86_400_000)) : 0,
      canSeal: canSeal(),
      unlisted: provider === 'MICROSOFT' ? unlisted : null,
    }
  })
}

/**
 * "Microsoft" 줄의 갈래 "등록되지 않은 앱"(screens 외부 연동 · 13-383 ③ · 리뷰 R-316) — 작업 `unlisted-apps` 의 실행 기록에서.
 * 실패 날수는 시트 줄과 같이 첫 실패부터(실패한 날은 1 부터)
 */
async function unlistedRunStatus(now: Date): Promise<IntegrationStatus> {
  const key = 'unlisted'
  const [last, lastOk] = await Promise.all([
    prisma.unlistedAppRun.findFirst({ where: { provider: 'MICROSOFT' }, orderBy: { at: 'desc' }, select: { ok: true, at: true } }),
    prisma.unlistedAppRun.findFirst({ where: { provider: 'MICROSOFT', ok: true }, orderBy: { at: 'desc' }, select: { at: true } }),
  ])
  if (!last) return { key, state: 'NO_HISTORY', lastOkAt: null, failDays: 0 }
  if (last.ok) return { key, state: 'CONNECTED', lastOkAt: last.at.toISOString(), failDays: 0 }
  const firstFail = await prisma.unlistedAppRun.findFirst({
    where: { provider: 'MICROSOFT', ok: false, ...(lastOk ? { at: { gt: lastOk.at } } : {}) }, orderBy: { at: 'asc' }, select: { at: true },
  })
  const since = firstFail?.at ?? last.at
  return { key, state: 'FAILING', lastOkAt: lastOk?.at.toISOString() ?? null, failDays: Math.max(1, Math.floor((now.getTime() - since.getTime()) / 86_400_000)) }
}

/** 넣기 · 바꾸기 — [저장]이 먼저 한 번 불러 본다(03-flows 41 "저장 전 확인"). 모두 실패면 저장하지 않는다 */
export async function upsertSeatConnection(
  ctx: Ctx, input: { provider: unknown; values: Record<string, unknown>; reason: unknown },
  f: SeatFetch = realSeatFetch, now = new Date(),
): Promise<{ hint: string; missing: string[] }> {
  requireSeatAdmin(ctx)
  if (!isSeatProvider(input.provider)) throw new NotFound()
  const provider = input.provider
  if (!canSeal()) throw new Invalid('암호화 키(DATA_ENCRYPTION_KEY)가 없어 연결 정보를 저장할 수 없습니다.')
  const reason = seatReasonText(input.reason)
  const parsed = parseSeatConn(provider, input.values ?? {})
  if (!parsed.ok) throw new Invalid(ko.seatConnBadField(parsed.field))
  const r = await verifySeatConn(f, parsed.conn, now)
  if (!r.ok) throw new Invalid('연결을 확인하지 못했습니다. 연결 정보와 권한을 확인하십시오.')
  let conn = parsed.conn
  if (conn.provider === 'MICROSOFT') {
    // Intune 다른 앱 등록은 그대로 둔다(13-383 ③ — 같은 암호문). 없고 Intune 이 이 값을 쓰면(.env 비었음) managedDevices 도 읽어 본다
    const prev = await seatConnOf('MICROSOFT')
    const intune = prev?.provider === 'MICROSOFT' ? prev.intune : undefined
    if (intune) conn = { ...conn, intune }
    else if (endpointProvider() === 'INTUNE' && !intuneEnvSet() && (await probeIntune(f, conn)) === 'denied') r.missing.push(INTUNE_PERMISSION)
  }
  const sealed = sealSecret(JSON.stringify(conn))
  const hint = seatHintOf(conn)

  await prisma.$transaction(async (tx) => {
    const before = await saveWorkspaceConn(tx, { provider, sealed, hint, savedAt: now, savedBy: ctx.userId, missing: r.missing })
    await writeChangeLog(tx, ctx, {
      entity: 'app_setting', entityId: `seatSync.${provider}`, type: 'SETTING_UPDATE', label: `${SEAT_LABEL[provider]} 연결 정보`,
      action: before ? 'UPDATE' : 'CREATE',
      before: before ? { key: seatMasked(before.hint) } : null,
      after: { key: seatMasked(hint), missing: r.missing, reason },
    })
  })
  return { hint: seatMasked(hint), missing: r.missing }
}

/** 지우기 — 그 공급자의 자동 반영이 멈춘다. 이미 들어온 할당은 그대로 둔다 */
export async function deleteSeatConnection(ctx: Ctx, input: { provider: unknown; reason: unknown }): Promise<void> {
  requireSeatAdmin(ctx)
  if (!isSeatProvider(input.provider)) throw new NotFound()
  const provider = input.provider
  const reason = seatReasonText(input.reason)
  await prisma.$transaction(async (tx) => {
    const before = await removeWorkspaceConn(tx, provider)
    if (!before) throw new NotFound()
    await tx.seatSyncUnmatched.deleteMany({ where: { provider } })
    await writeChangeLog(tx, ctx, {
      entity: 'app_setting', entityId: `seatSync.${provider}`, type: 'SETTING_UPDATE', label: `${SEAT_LABEL[provider]} 연결 정보`, action: 'DELETE',
      before: { key: seatMasked(before.hint) }, after: { key: null, reason },
    })
  })
}

/** Intune 다른 앱 등록을 넣을 수 있는가 — Intune 을 쓰고 `.env` 가 비었을 때만(13-383 ③). 아니면 없는 것과 같다 */
function requireIntuneSeparate(ctx: Ctx) {
  requireSeatAdmin(ctx)
  if (endpointProvider() !== 'INTUNE' || intuneEnvSet()) throw new NotFound()
}

const INTUNE_LABEL = 'Intune 다른 앱 등록'
const INTUNE_ENTITY = 'seatSync.MICROSOFT.intune'

/**
 * ⋯ [Intune 다른 앱 등록](screens 외부 연동 "Microsoft" 줄 · 13-383 ③ · 리뷰 R-316) — Intune 을 다른 앱 등록으로 쓰는 설치처가
 * 그 값 세 개만 넣는다. Microsoft 연결 정보가 먼저 있어야 한다. [저장]은 managedDevices 를 한 번 읽어 본 뒤에만(실패면 저장 안 함)
 */
export async function upsertIntuneConnection(
  ctx: Ctx, input: { values: Record<string, unknown>; reason: unknown }, f: SeatFetch = realSeatFetch,
): Promise<{ hint: string }> {
  requireIntuneSeparate(ctx)
  if (!canSeal()) throw new Invalid('암호화 키(DATA_ENCRYPTION_KEY)가 없어 연결 정보를 저장할 수 없습니다.')
  const reason = seatReasonText(input.reason)
  const parsed = parseSeatConn('MICROSOFT', input.values ?? {})
  if (!parsed.ok || parsed.conn.provider !== 'MICROSOFT') throw new Invalid(ko.seatConnBadField(parsed.ok ? 'tenantId' : parsed.field))
  const base = await seatConnOf('MICROSOFT')
  if (base?.provider !== 'MICROSOFT') throw new NotFound()
  const { tenantId, clientId, clientSecret } = parsed.conn
  const probe = await probeIntune(f, { tenantId, clientId, clientSecret })
  if (probe !== 'ok') {
    throw new Invalid(probe === 'denied'
      ? `연결을 확인하지 못했습니다. 그 앱 등록에 ${INTUNE_PERMISSION} 권한과 관리자 동의를 확인하십시오.`
      : '연결을 확인하지 못했습니다. 연결 정보와 권한을 확인하십시오.')
  }
  const before = base.intune ?? null
  const conn: MicrosoftConn = { ...base, intune: { tenantId, clientId, clientSecret } }
  const hint = clientId.slice(-4)
  await prisma.$transaction(async (tx) => {
    // Microsoft 연결 정보의 끝 4자리 · 저장 시각은 그대로 — 암호문만 바꾼다(바뀐 것은 Intune 값뿐)
    await resealWorkspaceConn(tx, 'MICROSOFT', sealSecret(JSON.stringify(conn)))
    await writeChangeLog(tx, ctx, {
      entity: 'app_setting', entityId: INTUNE_ENTITY, type: 'SETTING_UPDATE', label: INTUNE_LABEL,
      action: before ? 'UPDATE' : 'CREATE',
      before: before ? { key: seatMasked(before.clientId.slice(-4)) } : null,
      after: { key: seatMasked(hint), reason },
    })
  })
  return { hint: seatMasked(hint) }
}

/** ⋯ [Intune 다른 앱 등록 삭제] — 다음 수집부터 Intune 도 Microsoft 연결 정보를 쓴다 */
export async function deleteIntuneConnection(ctx: Ctx, input: { reason: unknown }): Promise<void> {
  requireIntuneSeparate(ctx)
  const reason = seatReasonText(input.reason)
  const base = await seatConnOf('MICROSOFT')
  if (base?.provider !== 'MICROSOFT' || !base.intune) throw new NotFound()
  const { intune, ...rest } = base
  await prisma.$transaction(async (tx) => {
    await resealWorkspaceConn(tx, 'MICROSOFT', sealSecret(JSON.stringify(rest)))
    await writeChangeLog(tx, ctx, {
      entity: 'app_setting', entityId: INTUNE_ENTITY, type: 'SETTING_UPDATE', label: INTUNE_LABEL, action: 'DELETE',
      before: { key: seatMasked(intune.clientId.slice(-4)) }, after: { key: null, reason },
    })
  })
}

/** 암호화 키를 바꾼 뒤 다시 잠근다(`npm run secret:reseal`). 값은 찍지 않고 건수만 */
export async function updateSeatConnectionSeals(): Promise<{ resealed: number }> {
  const rows = await listSealedWorkspaceConns()
  let resealed = 0
  for (const r of rows) {
    await prisma.$transaction(async (tx) => {
      await resealWorkspaceConn(tx, r.provider, sealSecret(openSecret(r.sealed)))
      await writeSystemChangeLog(tx, {
        entity: 'app_setting', entityId: `seatSync.${r.provider}`, type: 'SETTING_UPDATE', label: `${SEAT_LABEL[r.provider]} 연결 정보`,
        action: 'UPDATE', before: null, after: { resealed: true },
      })
    })
    resealed++
  }
  return { resealed }
}

async function defaultSeatAlert(text: string): Promise<void> {
  const { postMessenger } = await import('@/core/app/notify')
  await postMessenger(text)
}

/**
 * 매일 작업 `seat-sync`(05:50). 공급자마다 따로 — 한쪽이 실패해도 다른 쪽은 돈다. 연결 정보가 없으면 그 공급자는 아무것도 하지 않는다.
 * 기능이 꺼져 있으면 작업 등록(`slot.feature`)이 부르지 않는다.
 */
export async function runSeatSync(
  f: SeatFetch = realSeatFetch, alert: (text: string) => Promise<void> = defaultSeatAlert, now: Date = new Date(),
): Promise<Partial<Record<SeatProvider, SeatRunResult>>> {
  const out: Partial<Record<SeatProvider, SeatRunResult>> = {}
  for (const p of SEAT_PROVIDERS) {
    const r = await seatSyncOne(p, f, alert, now)
    if (r) out[p] = r
  }
  return out
}

export type SeatRunResult = { ok: boolean; failReason?: SeatFailReason } & Partial<Record<'users' | 'assigned' | 'released' | 'kept' | 'unmatched' | 'missing' | 'over', number>>

async function seatSyncOne(
  provider: SeatProvider, f: SeatFetch, alert: (text: string) => Promise<void>, now: Date,
): Promise<SeatRunResult | null> {
  if (!(await hasWorkspaceConn(provider))) return null
  const fail = async (reason: SeatFailReason): Promise<SeatRunResult> => {
    await prisma.$transaction(async (tx) => {
      await tx.seatSyncRun.create({ data: { provider, startedAt: now, finishedAt: new Date(), ok: false, failReason: reason } })
    })
    log.warn({ provider, reason }, '업무 도구 시트 자동 반영 실패')
    await alert(`[K-ITAM] 업무 도구 시트 자동 반영 실패 — ${SEAT_LABEL[provider]} · ${reason} · ${kstToday(now)}`).catch(() => {
      log.warn({ provider }, '시트 자동 반영 실패 경보를 보내지 못했다')
    })
    return { ok: false, failReason: reason }
  }
  const conn = await seatConnOf(provider)
  if (!conn) return fail('CONFIG')
  let snapshot: SeatSnapshot
  try {
    snapshot = await fetchSeats(f, conn, now)
  } catch (e) {
    return fail(seatReasonOf(e))
  }
  try {
    return await applySeatSnapshot(provider, snapshot, now)
  } catch (e) {
    log.error({ provider, ...errFields(e) }, '업무 도구 시트 반영 중 오류')
    return fail('PARSE')
  }
}

/** 받은 값을 한 트랜잭션에 반영한다 — 할당 · 해제 · 확인 필요 · 변경 이력 · 실행 기록(절대 규칙 6) */
async function applySeatSnapshot(provider: SeatProvider, snapshot: SeatSnapshot, now: Date): Promise<SeatRunResult> {
  return prisma.$transaction(async (tx) => {
    // 받은 SKU 를 적는다 — 연결(planId)은 사람이 정한 값이라 바꾸지 않는다
    for (const s of snapshot.skus) {
      await tx.seatSyncSku.upsert({
        where: { provider_skuKey: { provider, skuKey: s.skuKey } },
        create: { provider, skuKey: s.skuKey, name: s.name, assigned: s.assigned, purchased: s.purchased, lastSeenAt: now },
        update: { name: s.name, assigned: s.assigned, purchased: s.purchased, lastSeenAt: now },
      })
    }

    const skuRows = await tx.seatSyncSku.findMany({
      where: { provider, planId: { not: null } },
      select: { skuKey: true, planId: true, plan: { select: { softwareId: true, seatTotal: true, software: { select: { name: true } } } } },
    })
    const links = new Map(skuRows.map((r) => [r.skuKey, r.planId!]))
    const planOf = new Map(skuRows.map((r) => [r.planId!, r.plan!]))
    const planIds = [...planOf.keys()]
    const links0 = await tx.seatSyncEmailLink.findMany({ select: { email: true, personId: true } })
    const found = await listPeopleForSeats(SYSTEM_CTX, { emails: snapshot.assignments.map((a) => a.email), ids: links0.map((l) => l.personId) })
    // 파기한 사람의 연결 기억을 지운다(층 0 의 파기가 이 표를 쓰지 않는다 — 02-data-model)
    const disposed = found.filter((p) => p.disposed).map((p) => p.id)
    if (disposed.length) await tx.seatSyncEmailLink.deleteMany({ where: { personId: { in: disposed } } })
    const people = found.filter((p) => !p.disposed)
    const remembered = links0.filter((l) => !disposed.includes(l.personId))
    const [accounts] = await Promise.all([
      planIds.length === 0 ? [] : tx.softwareAccount.findMany({
        where: { planId: { in: planIds }, status: { not: 'RELEASED' }, isShared: false, personId: { not: null } },
        select: { id: true, personId: true, planId: true, autoProvider: true, autoOff: true, autoMissingAt: true },
      }),
    ])
    const plan = reconcileSeats({
      provider, snapshot, links,
      people,
      remembered: new Map(remembered.map((r) => [r.email, r.personId])),
      accounts: accounts.map((a) => ({ ...a, personId: a.personId!, planId: a.planId! })),
    })

    for (const a of plan.assign) await assignSeatTx(tx, provider, a, planOf.get(a.planId)!, now)
    for (const r of plan.release) await releaseSeatTx(tx, provider, r.accountId, now)
    const keepAuto = plan.keep.filter((k) => k.auto).map((k) => k.accountId)
    if (keepAuto.length) await tx.softwareAccount.updateMany({ where: { id: { in: keepAuto } }, data: { autoSyncedAt: now } })
    if (plan.found.length) await tx.softwareAccount.updateMany({ where: { id: { in: plan.found.map((x) => x.accountId) } }, data: { autoMissingAt: null } })
    if (plan.missing.length) await tx.softwareAccount.updateMany({ where: { id: { in: plan.missing.map((x) => x.accountId) } }, data: { autoMissingAt: now } })

    // 확인 필요 줄을 다시 쓴다 — 다시 보인 줄은 처음 보인 시각을 이어받는다
    const prev = new Map((await tx.seatSyncUnmatched.findMany({ where: { provider } })).map((u) => [`${u.email}|${u.skuKey}`, u.firstSeenAt]))
    await tx.seatSyncUnmatched.deleteMany({ where: { provider } })
    if (plan.unmatched.length) {
      await tx.seatSyncUnmatched.createMany({
        data: plan.unmatched.map((u) => ({ provider, email: u.email, skuKey: u.skuKey, reason: u.reason, firstSeenAt: prev.get(`${u.email}|${u.skuKey}`) ?? now })),
        skipDuplicates: true,
      })
    }

    const touched = [...new Set([...plan.assign.map((a) => a.planId), ...plan.release.map((r) => r.planId)])]
    if (touched.length) await recordPlanMonths(tx, touched)
    // 상한을 넘긴 플랜 — 막지 않고 센다(화면은 기존 "n시트 초과")
    const used = await tx.softwareAccount.groupBy({
      by: ['planId'], where: { planId: { in: planIds }, status: { not: 'RELEASED' }, consumesSeat: true }, _count: { _all: true },
    })
    const over = overPlans(new Map(used.map((u) => [u.planId!, { total: planOf.get(u.planId!)?.seatTotal ?? null, used: u._count._all }]))).length

    const result = {
      ok: true, users: snapshot.assignments.length, assigned: plan.assign.length, released: plan.release.length, kept: plan.keep.length,
      unmatched: plan.unmatched.length, missing: plan.missing.length, over,
    }
    await tx.seatSyncRun.create({ data: { provider, startedAt: now, finishedAt: new Date(), ...result } })
    return result
  }, { timeout: 120_000 })
}

/** 자동 할당 한 건 — 시트 소비 · 관리자 아님. 상한을 보지 않는다(13-349 ④). 변경 이력 수행자 "자동 수집" */
async function assignSeatTx(
  tx: Prisma.TransactionClient, provider: SeatProvider, a: { personId: string; planId: string },
  plan: { softwareId: string; software: { name: string } }, now: Date,
): Promise<void> {
  const row = await tx.softwareAccount.create({
    data: {
      softwareId: plan.softwareId, planId: a.planId, personId: a.personId, consumesSeat: true, isAdmin: false,
      autoProvider: provider, autoSyncedAt: now,
    },
  })
  await writeCollectChangeLog(tx, {
    entity: 'software_account', entityId: row.id, type: 'ACCOUNT_ASSIGN', label: plan.software.name, action: 'CREATE',
    after: { ...row, provider: SEAT_LABEL[provider] },
  })
}

/** 자동 해제 한 건 — 자동으로 들어오고 직접 수정하지 않은 할당만(대조 규칙이 고른다) */
async function releaseSeatTx(tx: Prisma.TransactionClient, provider: SeatProvider, accountId: string, now: Date): Promise<void> {
  const before = await tx.softwareAccount.findUnique({ where: { id: accountId }, include: { software: { select: { name: true } } } })
  if (!before || before.status === 'RELEASED') return
  await tx.softwareAccount.update({
    where: { id: accountId }, data: { status: 'RELEASED', autoSyncedAt: now, autoMissingAt: null, version: { increment: 1 } },
  })
  const { software, ...rest } = before
  await writeCollectChangeLog(tx, {
    entity: 'software_account', entityId: accountId, type: 'ACCOUNT_RELEASE', label: software.name, action: 'UPDATE',
    before: rest, after: { ...rest, status: 'RELEASED', provider: SEAT_LABEL[provider] },
  })
}

/**
 * `seat-sync-run-cleanup` — 1년 지난 실행 기록을 지운다. 건수 · 이유 코드뿐이라 지운 사실은 남기지 않는다.
 * 파기한 사람의 이메일 연결(`seat_sync_email_link`)도 지운다 — 연결 정보를 지웠거나 기능이 꺼져 수집이 돌지 않아도 남지 않는다
 * (docs/flows/account-sync 41 "보관", 13-438 · 리뷰 R-397). 파기는 층 0 의 트랜잭션이라 이 층 1 의 표를 쓰지 않는다.
 */
export async function runSeatSyncCleanup(now = new Date()): Promise<number> {
  const before = new Date(now.getTime() - 365 * 86_400_000)
  const links = await prisma.seatSyncEmailLink.findMany({ select: { personId: true } })
  const disposed = links.length
    ? (await listPeopleForSeats(SYSTEM_CTX, { emails: [], ids: [...new Set(links.map((l) => l.personId))] })).filter((p) => p.disposed).map((p) => p.id)
    : []
  return prisma.$transaction(async (tx) => {
    if (disposed.length) {
      const { count } = await tx.seatSyncEmailLink.deleteMany({ where: { personId: { in: disposed } } })
      // 건수만 — 이메일은 남기지 않는다(파기한 사람)
      if (count > 0) {
        await writeSystemChangeLog(tx, {
          entity: 'app_setting', entityId: 'seatSync.emailLink', type: 'SETTING_UPDATE', label: '업무 도구 이메일 연결 — 파기한 사람 정리',
          action: 'DELETE', before: { count }, after: null,
        })
      }
    }
    return (await tx.seatSyncRun.deleteMany({ where: { startedAt: { lt: before } } })).count
  })
}

/** 확인 필요의 업무 도구 줄(03-flows 41 "확인 필요") — 계정 관리(`account` 수정)만. 기능이 꺼졌으면 빈 값 */
export async function listSeatChecks(ctx: Ctx): Promise<SeatChecksDto> {
  if (!canManageAccount(ctx) || !isFeatureOn(ctx.features, SEAT_FEATURE)) return { rows: [], unlinked: [], lastSyncOn: null }
  const [rows, skus, unlinkedSkus, last] = await Promise.all([
    prisma.seatSyncUnmatched.findMany({ orderBy: [{ firstSeenAt: 'asc' }, { email: 'asc' }] }),
    prisma.seatSyncSku.findMany({ select: { provider: true, skuKey: true, name: true } }),
    prisma.seatSyncSku.findMany({ where: { planId: null, assigned: { gt: 0 } }, select: { provider: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.seatSyncRun.findFirst({ where: { ok: true }, orderBy: { startedAt: 'desc' }, select: { startedAt: true } }),
  ])
  const skuName = new Map(skus.map((s) => [`${s.provider}|${s.skuKey}`, s.name]))
  return {
    rows: rows.map((r) => ({
      provider: r.provider, providerLabel: SEAT_LABEL[r.provider], email: r.email, skuKey: r.skuKey,
      skuName: skuName.get(`${r.provider}|${r.skuKey}`) ?? r.skuKey, reason: r.reason, firstSeenOn: kstDayOf(r.firstSeenAt) ?? '',
    })),
    unlinked: unlinkedSkus.map((s) => `${SEAT_LABEL[s.provider]} · ${s.name}`),
    lastSyncOn: last ? kstDayOf(last.startedAt) : null,
  }
}

/**
 * 대시보드 오늘 할 일 "회수 대기 계정"(13-376 ④ · 리뷰 R-308) — 계정 목록 "확인 필요" 의 계정 줄(업무 도구 줄은 "시트 확인 필요" 로 따로 센다).
 * 사유는 있는 것만 정한 순서로. 계정 목록과 같은 권한
 */
export async function countReclaimToday(ctx: Ctx): Promise<{ count: number; reasons: ('LEFT_USER' | 'LEFT_OWNER' | 'MISSING')[] }> {
  requireManage(ctx)
  const left = { status: 'LEFT' as const }
  const base = { status: { not: 'RELEASED' as const } }
  const [count, user, owner, missing] = await Promise.all([
    prisma.softwareAccount.count({ where: RECLAIM_WHERE }),
    prisma.softwareAccount.count({ where: { ...base, person: left } }),
    prisma.softwareAccount.count({ where: { ...base, sharedAccountResponsible: left } }),
    prisma.softwareAccount.count({ where: { ...base, autoMissingAt: { not: null } } }),
  ])
  const reasons = ([['LEFT_USER', user], ['LEFT_OWNER', owner], ['MISSING', missing]] as const).filter(([, n]) => n > 0).map(([r]) => r)
  return { count, reasons }
}

/** 대시보드 오늘 할 일 "시트 확인 필요"(13-376 ④) — 업무 도구 확인 필요 줄 수와 사유(사람 없음 · 이메일 중복). 기능이 꺼졌거나 권한이 없으면 null */
export async function countSeatChecksToday(ctx: Ctx): Promise<{ count: number; reasons: ('NO_PERSON' | 'DUPLICATE')[] } | null> {
  if (!canManageAccount(ctx) || !isFeatureOn(ctx.features, SEAT_FEATURE)) return null
  const rows = await prisma.seatSyncUnmatched.groupBy({ by: ['reason'], _count: { _all: true } })
  const got = new Map(rows.map((r) => [r.reason, r._count._all]))
  const reasons = (['NO_PERSON', 'DUPLICATE'] as const).filter((r) => (got.get(r) ?? 0) > 0)
  return { count: [...got.values()].reduce((a, b) => a + b, 0), reasons }
}

/**
 * 외부 연동 상태 한 틀(03-decisions 13-383 ⑤ · 리뷰 R-314) — 업무 도구 시트 수집. 공급자 줄(`listSeatConnections`, 설정 화면과 같은 값)을
 * 하나로 모은다 — 실패하는 공급자가 있으면 FAILING(가장 오래된 실패의 날 수). 최고 관리자 · 기능 켜짐일 때만, 아니면 null
 */
export async function getSeatIntegration(ctx: Ctx, now = new Date()): Promise<IntegrationStatus | null> {
  if (!isSuperadmin(ctx) || !isFeatureOn(ctx.features, SEAT_FEATURE)) return null
  const lines = await listSeatConnections(ctx, now)
  const lastOkAt = lines.map((l) => l.lastOk?.at ?? null).filter((x): x is string => x !== null).sort().at(-1) ?? null
  const failDays = Math.max(0, ...lines.map((l) => l.failDays))
  if (failDays > 0) return { key: 'seat', state: 'FAILING', lastOkAt, failDays }
  if (lastOkAt) return { key: 'seat', state: 'CONNECTED', lastOkAt, failDays: 0 }
  return { key: 'seat', state: lines.some((l) => l.connection) ? 'NO_HISTORY' : 'NOT_SET', lastOkAt: null, failDays: 0 }
}

/** 확인 필요 건수에 더할 업무 도구 줄 수(대시보드 · 필터 버튼 — 새 원 없이 합친다, 13-349 ⑤) */
export async function countSeatChecks(ctx: Ctx): Promise<number> {
  if (!canManageAccount(ctx) || !isFeatureOn(ctx.features, SEAT_FEATURE)) return 0
  return prisma.seatSyncUnmatched.count()
}

/**
 * 확인 필요 줄에서 사람을 연결한다 — 그 이메일을 기억하고(다시 묻지 않음), 같은 트랜잭션에서 그 이메일의 배정을 할당한다.
 * 사람은 재직 · 휴직자만. 이미 열린 할당이 있으면 할당하지 않고 줄만 지운다
 */
export async function assignSeatEmail(ctx: Ctx, input: { email: unknown; personId: unknown }, now = new Date()): Promise<{ assigned: number }> {
  requireManage(ctx)
  if (!isFeatureOn(ctx.features, SEAT_FEATURE)) throw new NotFound()
  const email = seatEmailOf(input.email)
  if (!email || typeof input.personId !== 'string') throw new Invalid('이메일과 사람을 선택해야 합니다.')
  const personId = input.personId
  return prisma.$transaction(async (tx) => {
    const rows = await tx.seatSyncUnmatched.findMany({ where: { email } })
    if (rows.length === 0) throw new NotFound()
    const [person] = await listPeopleForSeats(ctx, { emails: [], ids: [personId] })
    if (!person || person.disposed) throw new NotFound(personId)
    if (person.status === 'LEFT') throw new Invalid('퇴사한 사람에게 연결할 수 없습니다.')
    await tx.seatSyncEmailLink.upsert({
      where: { email }, create: { email, personId, linkedBy: ctx.userId, linkedAt: now }, update: { personId, linkedBy: ctx.userId, linkedAt: now },
    })
    let assigned = 0
    const touched: string[] = []
    for (const r of rows) {
      const sku = await tx.seatSyncSku.findUnique({
        where: { provider_skuKey: { provider: r.provider, skuKey: r.skuKey } },
        select: { planId: true, plan: { select: { softwareId: true, software: { select: { name: true } } } } },
      })
      if (!sku?.planId || !sku.plan) continue
      const open = await tx.softwareAccount.count({ where: { personId, planId: sku.planId, status: { not: 'RELEASED' } } })
      if (open > 0) continue
      const row = await tx.softwareAccount.create({
        data: { softwareId: sku.plan.softwareId, planId: sku.planId, personId, consumesSeat: true, isAdmin: false, autoProvider: r.provider, autoSyncedAt: now },
      })
      await writeChangeLog(tx, ctx, {
        entity: 'software_account', entityId: row.id, type: 'ACCOUNT_ASSIGN', label: sku.plan.software.name, action: 'CREATE',
        after: { ...row, provider: SEAT_LABEL[r.provider], linked: true },
      })
      touched.push(sku.planId)
      assigned++
    }
    await tx.seatSyncUnmatched.deleteMany({ where: { email } })
    if (touched.length) await recordPlanMonths(tx, touched)
    if (assigned === 0) {
      // 할당할 것이 없어도 연결을 기억했다는 사실은 남긴다
      await writeChangeLog(tx, ctx, {
        entity: 'person', entityId: personId, type: 'ACCOUNT_UPDATE', label: '업무 도구 이메일 연결', action: 'UPDATE',
        after: { seatEmailLinked: true },
      })
    }
    return { assigned }
  })
}

/**
 * "연동 라이선스" 선택 칸 값(screens "업무 도구 연동 라이선스") — 플랜 수정, 기본 플랜만 있는 소프트웨어의 등록 · 수정 창(13-351).
 * 기능이 꺼졌거나 연결 정보가 없으면 null — 칸을 숨긴다. 등록이면 `planId` 가 null(아직 플랜이 없음)
 */
export async function listSeatSkuChoices(ctx: Ctx, planId: string | null): Promise<SeatSkuChoiceDto | null> {
  requireRead(ctx)
  if (!isFeatureOn(ctx.features, SEAT_FEATURE)) return null
  if (!(await hasWorkspaceConn())) return null
  const skus = await prisma.seatSyncSku.findMany({
    select: { provider: true, skuKey: true, name: true, assigned: true, planId: true, plan: { select: { name: true, software: { select: { name: true } } } } },
    orderBy: [{ provider: 'asc' }, { name: 'asc' }],
  })
  return {
    current: planId ? skus.find((s) => s.planId === planId)?.skuKey ?? null : null,
    options: skus.map((s) => ({
      provider: s.provider, skuKey: s.skuKey, label: ko.seatSkuOption(s.name, s.assigned), code: s.skuKey,
      takenBy: s.planId && s.planId !== planId && s.plan ? `${s.plan.software.name} · ${s.plan.name}` : null,
    })),
  }
}

/**
 * 소프트웨어 상세 머리 요약 줄 "자동" 태그(13-351 ②) — 이 소프트웨어의 플랜이 연동 라이선스에 연결돼 있으면 공급자와
 * 그 공급자의 마지막 수집 성공 시각. 기능이 꺼졌거나 연결이 없으면 null
 */
export async function findSoftwareSeatAuto(ctx: Ctx, softwareId: string): Promise<SoftwareSeatAutoDto | null> {
  requireRead(ctx)
  if (!isFeatureOn(ctx.features, SEAT_FEATURE)) return null
  const sku = await prisma.seatSyncSku.findFirst({
    where: { plan: { softwareId } }, orderBy: [{ provider: 'asc' }, { skuKey: 'asc' }], select: { provider: true },
  })
  if (!sku) return null
  const run = await prisma.seatSyncRun.findFirst({ where: { provider: sku.provider, ok: true }, orderBy: { startedAt: 'desc' }, select: { startedAt: true } })
  return { provider: sku.provider, syncedAt: run ? run.startedAt.toISOString() : null }
}

/** 플랜의 연동 라이선스를 정한다 — 한 SKU 는 한 플랜에만, 한 플랜도 한 SKU 에만. null 이면 연결을 푼다 */
export async function updatePlanSeatSku(ctx: Ctx, input: { planId: string; provider: unknown; skuKey: unknown }): Promise<void> {
  requireManage(ctx)
  if (!isFeatureOn(ctx.features, SEAT_FEATURE)) throw new NotFound()
  const skuKey = input.skuKey === null ? null : typeof input.skuKey === 'string' ? input.skuKey : undefined
  if (skuKey === undefined || (skuKey !== null && !isSeatProvider(input.provider))) throw new Invalid('연동 라이선스를 선택해야 합니다.')
  await prisma.$transaction(async (tx) => {
    const plan = await tx.licensePlan.findUnique({ where: { id: input.planId }, select: { name: true, software: { select: { name: true } } } })
    if (!plan) throw new NotFound(input.planId)
    const before = await tx.seatSyncSku.findUnique({ where: { planId: input.planId }, select: { provider: true, skuKey: true, name: true } })
    if (before && skuKey !== null && before.skuKey === skuKey && before.provider === input.provider) return
    if (before) await tx.seatSyncSku.update({ where: { provider_skuKey: { provider: before.provider, skuKey: before.skuKey } }, data: { planId: null } })
    let afterName: string | null = null
    if (skuKey !== null) {
      const sku = await tx.seatSyncSku.findUnique({ where: { provider_skuKey: { provider: input.provider as SeatProvider, skuKey } } })
      if (!sku) throw new NotFound(skuKey)
      if (sku.planId) throw new Conflict('이미 다른 플랜에 연결된 라이선스입니다.')
      await tx.seatSyncSku.update({ where: { provider_skuKey: { provider: sku.provider, skuKey } }, data: { planId: input.planId } })
      afterName = sku.name
    }
    await writeChangeLog(tx, ctx, {
      entity: 'license_plan', entityId: input.planId, type: 'PLAN_UPDATE', label: `${plan.software.name} · ${plan.name}`, action: 'UPDATE',
      before: { seatSku: before?.name ?? null }, after: { seatSku: afterName },
    })
  })
}

// ── 원장에 없는 업무 도구(03-flows 47 · 03-decisions 13-359 · 리뷰 R-301) ──────────────

const UNLISTED_FEATURE = 'unlisted-apps' as const
/** 원장에 없는 앱 구획 · 판정의 화면 글 */
const UW = ko.unlistedApps

/** 목록에 보일 줄 — 이어진 소프트웨어 없음 · 대상 아님 아님 · 사용자 있음 */
const UNLISTED_OPEN = { softwareId: null, excludedAt: null, OR: [{ userCount: { gt: 0 } }, { allUsers: true }] } satisfies Prisma.UnlistedAppWhereInput
/** 대상 아님 줄 — 사용자 0 은 뺀다(목록에서 내림) */
const UNLISTED_EXCLUDED = { softwareId: null, excludedAt: { not: null }, OR: [{ userCount: { gt: 0 } }, { allUsers: true }] } satisfies Prisma.UnlistedAppWhereInput

export type UnlistedRunResult = { ok: boolean; failReason?: SeatFailReason; apps?: number; linked?: number }

/**
 * 하루 수집(작업 `unlisted-apps`, 매일 05:55). Microsoft 연결 정보가 없으면 null. 끝까지 받지 못하면 그날은 아무것도 바꾸지 않고
 * 실행 기록에 이유 코드만 남긴다(13-359 ③). 끝까지 받았으면 한 트랜잭션에 줄 갱신 · 자동 연결 · 실행 기록(절대 규칙 6)
 */
export async function runUnlistedApps(f: SeatFetch = realSeatFetch, now: Date = new Date()): Promise<UnlistedRunResult | null> {
  const provider = 'MICROSOFT' as const
  if (!(await hasWorkspaceConn(provider))) return null
  const fail = async (reason: SeatFailReason): Promise<UnlistedRunResult> => {
    await prisma.$transaction(async (tx) => {
      await tx.unlistedAppRun.create({ data: { provider, at: now, ok: false, failReason: reason } })
    })
    log.warn({ provider, reason }, '등록되지 않은 업무 도구 찾기 실패')
    return { ok: false, failReason: reason }
  }
  const conn = await seatConnOf(provider)
  if (!conn || conn.provider !== 'MICROSOFT') return fail('CONFIG')
  let found: FoundApp[]
  try {
    found = await fetchUnlistedApps(f, conn)
  } catch (e) {
    return fail(seatReasonOf(e))
  }
  try {
    return await prisma.$transaction((tx) => applyUnlistedAppsTx(tx, found, now), BULK_TX) // 받은 앱 수만큼 저장한다(리뷰 R-380)
  } catch (e) {
    log.error({ provider, ...errFields(e) }, '등록되지 않은 업무 도구 반영 중 오류')
    return fail('PARSE')
  }
}

/** 끝까지 받은 날의 반영 — 받은 앱은 만들거나 새로 하고, 받지 못한 기존 줄은 사용자 0(판정은 그대로). 판정 안 한 줄만 이름으로 자동 연결 */
async function applyUnlistedAppsTx(tx: Prisma.TransactionClient, found: readonly FoundApp[], now: Date): Promise<UnlistedRunResult> {
  const provider = 'MICROSOFT' as const
  const [have, software] = await Promise.all([
    tx.unlistedApp.findMany({ where: { provider }, select: { appKey: true, softwareId: true, excludedAt: true } }),
    tx.software.findMany({ select: { id: true, name: true } }),
  ])
  const byKey = new Map(have.map((r) => [r.appKey, r]))
  const index = softwareIndex(software)
  let linked = 0
  for (const a of found) {
    const old = byKey.get(a.appKey)
    const auto = !old?.softwareId && !old?.excludedAt ? autoLinkOf(a.name, index) : null
    if (auto) linked++
    const data = {
      name: a.name, userCount: a.userCount, allUsers: a.allUsers, lastSeenAt: now,
      ...(auto ? { softwareId: auto, linkedAt: now, linkedBy: null } : {}),
    }
    await tx.unlistedApp.upsert({
      where: { provider_appKey: { provider, appKey: a.appKey } },
      create: { provider, appKey: a.appKey, firstSeenAt: now, ...data },
      update: data,
    })
  }
  const seen = new Set(found.map((a) => a.appKey))
  const gone = have.filter((r) => !seen.has(r.appKey)).map((r) => r.appKey)
  if (gone.length > 0) await tx.unlistedApp.updateMany({ where: { provider, appKey: { in: gone } }, data: { userCount: 0, allUsers: false } })
  await tx.unlistedAppRun.create({ data: { provider, at: now, ok: true, apps: found.length, linked } })
  return { ok: true, apps: found.length, linked }
}

/** 실행 기록 1년(작업 `unlisted-apps-run-cleanup`, 기능이 꺼져 있어도 돈다 — 13-345) */
export async function runUnlistedAppsCleanup(now = new Date()): Promise<number> {
  const before = new Date(now.getTime() - 365 * 86_400_000)
  return prisma.$transaction(async (tx) => (await tx.unlistedAppRun.deleteMany({ where: { at: { lt: before } } })).count)
}

const unlistedRow = (r: { provider: string; appKey: string; name: string; userCount: number; allUsers: boolean; firstSeenAt: Date }, similar: { id: string; name: string }[]): UnlistedAppRowDto => ({
  provider: 'MICROSOFT', appKey: r.appKey, name: r.name, users: r.allUsers ? null : r.userCount,
  firstSeenDay: kstDayOf(r.firstSeenAt) ?? '', firstSeenAt: r.firstSeenAt.toISOString(), similar,
})

/** 소프트웨어 목록 위 구획(screens "원장에 없는 앱") — 기능이 꺼졌거나 판정 안 한 줄 · 대상 아님 줄이 모두 없으면 null */
export async function listUnlistedApps(ctx: Ctx): Promise<UnlistedAppsDto | null> {
  if (!canReadSoftware(ctx) || !isFeatureOn(ctx.features, UNLISTED_FEATURE)) return null
  const select = { provider: true, appKey: true, name: true, userCount: true, allUsers: true, firstSeenAt: true } as const
  const order = [{ firstSeenAt: 'desc' }, { name: 'asc' }] satisfies Prisma.UnlistedAppOrderByWithRelationInput[]
  const [rows, excluded] = await Promise.all([
    prisma.unlistedApp.findMany({ where: UNLISTED_OPEN, select, orderBy: order }),
    prisma.unlistedApp.findMany({ where: UNLISTED_EXCLUDED, select, orderBy: order }),
  ])
  // 판정 안 한 줄도 대상 아님 줄도 없으면 null — 판정 안 한 줄만 0 이면 화면 머리 ⋯ "대상 아님 n개 보기" 로만 연다(13-359 ⑦)
  if (rows.length === 0 && excluded.length === 0) return null
  const canEdit = canManageAccount(ctx)
  const software = canEdit ? await prisma.software.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }) : []
  return {
    rows: rows.map((r) => unlistedRow(r, canEdit ? similarSoftware(r.name, software) : [])),
    excluded: excluded.map((r) => unlistedRow(r, canEdit ? similarSoftware(r.name, software) : [])),
    canEdit, software,
  }
}

/** 대시보드 오늘 할 일 "등록되지 않은 앱"(13-376 ④) — 판정 안 한 줄 수와 공급자 이름. 소프트웨어 목록 구획과 같은 판정, 기능이 꺼졌으면 null */
export async function countUnlistedToday(ctx: Ctx): Promise<{ count: number; providers: string[] } | null> {
  if (!canReadSoftware(ctx) || !isFeatureOn(ctx.features, UNLISTED_FEATURE)) return null
  const rows = await prisma.unlistedApp.groupBy({ by: ['provider'], where: UNLISTED_OPEN, _count: { _all: true }, orderBy: { provider: 'asc' } })
  return { count: rows.reduce((a, r) => a + r._count._all, 0), providers: rows.map((r) => ko.seatProvider[r.provider]) }
}

/** 정기 점검 재검토 줄 덧붙임 — 판정 안 한 줄 수(03-flows 47 · 04-architecture `checkNotes`). 0 이면 null */
export async function countUnlistedAppsNote(ctx: Ctx): Promise<{ unlistedApps: number } | null> {
  if (!isFeatureOn(ctx.features, UNLISTED_FEATURE)) return null
  const n = await prisma.unlistedApp.count({ where: UNLISTED_OPEN })
  return n > 0 ? { unlistedApps: n } : null
}

/** 완료 때 `counts` 에 더할 두 칸 — 기능이 꺼져 있으면 null(남기지 않는다) */
export async function countUnlistedAppsTx(tx: Prisma.TransactionClient): Promise<{ apps: number; undecided: number } | null> {
  // 켠 기능은 core 가 읽는다(app_setting 은 core 소유) — 완료 트랜잭션 밖에서 읽어도 같은 요청 안이다
  if (!isFeatureOn(await featuresNow(), UNLISTED_FEATURE)) return null
  const [undecided, excluded] = await Promise.all([tx.unlistedApp.count({ where: UNLISTED_OPEN }), tx.unlistedApp.count({ where: UNLISTED_EXCLUDED })])
  return { apps: undecided + excluded, undecided }
}

type UnlistedKey = { provider: unknown; appKey: unknown }

function unlistedKeyOf(input: UnlistedKey): { provider: 'MICROSOFT'; appKey: string } {
  if (input.provider !== 'MICROSOFT' || typeof input.appKey !== 'string' || input.appKey === '' || input.appKey.length > 64) throw new Invalid(UW.unknown)
  return { provider: 'MICROSOFT', appKey: input.appKey }
}

/** 판정 앞 — 수정 권한 · 기능 켜짐 · 줄 있음. 기능이 꺼졌으면 404 */
async function openUnlistedTx(tx: Prisma.TransactionClient, ctx: Ctx, input: UnlistedKey) {
  if (!isFeatureOn(ctx.features, UNLISTED_FEATURE)) throw new NotFound()
  requireManage(ctx)
  const key = unlistedKeyOf(input)
  const row = await tx.unlistedApp.findUnique({ where: { provider_appKey: key } })
  if (!row) throw new NotFound()
  return { key, row }
}

/**
 * 원장의 소프트웨어에 잇는다([소프트웨어로 등록] — 기존 소프트웨어 선택). 판정 안 한 줄만 — 이미 이어졌거나 대상 아님이면 409.
 * 그 소프트웨어 변경 이력 `UNLISTED_APP_LINK` 한 줄과 같은 트랜잭션
 */
export async function linkUnlistedApp(ctx: Ctx, input: UnlistedKey & { softwareId: unknown }, now = new Date()): Promise<{ done: number }> {
  return prisma.$transaction(async (tx) => {
    if (typeof input.softwareId !== 'string') throw new Invalid(UW.pickSoftware)
    const sw = await tx.software.findUnique({ where: { id: input.softwareId }, select: { id: true, name: true } }).catch(() => null)
    const { key, row } = await openUnlistedTx(tx, ctx, input)
    if (!sw) throw new Invalid(UW.pickSoftware)
    await linkUnlistedTx(tx, ctx, key, row, sw, now)
    return { done: 1 }
  })
}

async function linkUnlistedTx(
  tx: Prisma.TransactionClient, ctx: Ctx, key: { provider: 'MICROSOFT'; appKey: string },
  row: { name: string; softwareId: string | null; excludedAt: Date | null }, sw: { id: string; name: string }, now: Date,
): Promise<void> {
  if (row.softwareId || row.excludedAt) throw new Conflict(UW.alreadyDecided)
  await tx.unlistedApp.update({ where: { provider_appKey: key }, data: { softwareId: sw.id, linkedAt: now, linkedBy: ctx.userId } })
  await writeChangeLog(tx, ctx, {
    entity: 'software', entityId: sw.id, type: 'UNLISTED_APP_LINK', label: sw.name, action: 'UPDATE',
    before: { unlistedApp: null }, after: { unlistedApp: row.name },
  })
}

/**
 * [대상 아님](`excluded: true` — 확인 없이 숨긴다, 판정 안 한 줄만) · [복원](`false` — 대상 아님 줄만). 아니면 409.
 * 변경 이력 `UNLISTED_APP_EXCLUDE` · `UNLISTED_APP_RESTORE` 한 줄과 같은 트랜잭션
 */
export async function updateUnlistedApp(ctx: Ctx, input: UnlistedKey & { excluded: unknown }, now = new Date()): Promise<{ done: number }> {
  return prisma.$transaction(async (tx) => {
    const { key, row } = await openUnlistedTx(tx, ctx, input)
    if (typeof input.excluded !== 'boolean') throw new Invalid(UW.unknown)
    const exclude = input.excluded
    if (exclude ? row.softwareId || row.excludedAt : !row.excludedAt) throw new Conflict(exclude ? UW.alreadyDecided : UW.notExcluded)
    await tx.unlistedApp.update({
      where: { provider_appKey: key }, data: exclude ? { excludedAt: now, excludedBy: ctx.userId } : { excludedAt: null, excludedBy: null },
    })
    await writeChangeLog(tx, ctx, {
      entity: 'unlisted_app', entityId: `${key.provider}:${key.appKey}`, type: exclude ? 'UNLISTED_APP_EXCLUDE' : 'UNLISTED_APP_RESTORE',
      label: row.name, action: 'UPDATE', before: { excluded: !exclude }, after: { excluded: exclude },
    })
    return { done: 1 }
  })
}

/** 대시보드 시작 순서 "소프트웨어" 단계의 완료 여부(flows/core-common 49, 리뷰 R-342) — 소프트웨어가 **있는지만** 읽는다 */
export async function findStartStepState(): Promise<{ done: boolean }> {
  return { done: (await prisma.software.findFirst({ select: { id: true } })) !== null }
}
