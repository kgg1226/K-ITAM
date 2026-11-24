import { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import {
  canDeleteSoftware, canManageAccount, canReadAllAccounts, canReadSoftware, canSeeField,
} from '@/core/domain/auth/policy'
import { Conflict, Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import { writeChangeLog } from '@/core/app/record/change-log'
import { money } from '@/core/infra/money'
import { getPersonStatus, listAssignablePeople } from '@/modules/directory/reads'
import { assignChoicesOf } from './rules'
import type {
  AccessRecordDto, AccountDto, AccountStatus, AssignChoicesDto, AssignResultDto,
  PlanDto, ReclaimRowDto, SeatHolderDto, SoftwareDto, SoftwareType,
} from './dto'
import { fields } from './visibility'

function requireRead(ctx: Ctx) {
  // 없는 것과 권한 없는 것을 구분해 응답하지 않는다 — 04-architecture.
  if (!canReadSoftware(ctx)) throw new NotFound()
}

function requireManage(ctx: Ctx) {
  if (!canManageAccount(ctx)) throw new Forbidden()
}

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
    ...(canSeeField(ctx, fields.planPrice) ? { unitPrice: money(p.unitPrice) } : {}),
    currency: p.currency,
    order: p.order,
  }
}

/** 소프트웨어의 계정 수 — 좌석 정보(`software.seats`)와 같이 간다. */
const countOf = (ctx: Ctx, n: number) => (canSeeField(ctx, fields.seats) ? { accountCount: n } : {})

const NO_SEATS = { used: 0, members: 0 }

// ── 소프트웨어 조회 ───────────────────────────────────

export type SoftwareFilter = { type?: SoftwareType; q?: string }

export async function listSoftware(ctx: Ctx, f: SoftwareFilter = {}): Promise<SoftwareDto[]> {
  requireRead(ctx)
  const rows = await prisma.software.findMany({
    where: {
      ...(f.type ? { type: f.type } : {}),
      ...(f.q
        ? {
            OR: [
              { name: { contains: f.q, mode: 'insensitive' } },
              { vendor: { contains: f.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    include: {
      plans: { orderBy: [{ order: 'asc' }, { name: 'asc' }] },
      // 해제된 계정은 세지 않는다. 그래야 listAccounts 의 기본 조회와 숫자가 맞는다.
      _count: { select: { accounts: { where: { status: { not: 'RELEASED' } } } } },
    },
    orderBy: { name: 'asc' },
    take: 500,
  })

  const used = await planCounts(rows.map((r) => r.id))
  return rows.map((r) => ({
    id: r.id, version: r.version, name: r.name, vendor: r.vendor,
    type: r.type as SoftwareType, note: r.note,
    plans: r.plans.map((p) => toPlanDto(ctx, p, used.get(p.id) ?? NO_SEATS)),
    ...countOf(ctx, r._count.accounts),
  }))
}

export async function getSoftware(ctx: Ctx, id: string): Promise<SoftwareDto> {
  requireRead(ctx)
  const r = await prisma.software.findUnique({
    where: { id },
    include: {
      plans: { orderBy: [{ order: 'asc' }, { name: 'asc' }] },
      _count: { select: { accounts: { where: { status: { not: 'RELEASED' } } } } },
    },
  })
  if (!r) throw new NotFound(id)
  const used = await planCounts([r.id])
  return {
    id: r.id, version: r.version, name: r.name, vendor: r.vendor,
    type: r.type as SoftwareType, note: r.note,
    plans: r.plans.map((p) => toPlanDto(ctx, p, used.get(p.id) ?? NO_SEATS)),
    ...countOf(ctx, r._count.accounts),
  }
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
}

function isUnique(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002'
}

export async function createSoftware(ctx: Ctx, input: SoftwareInput): Promise<{ id: string }> {
  requireManage(ctx)
  const name = input.name.trim()
  if (!name) throw new Invalid('이름을 입력해야 합니다.')

  try {
    return await prisma.$transaction(async (tx) => {
      const row = await tx.software.create({
        data: { name, vendor: input.vendor, type: input.type, note: input.note },
      })
      await writeChangeLog(tx, ctx, {
        entity: 'software', entityId: row.id, type: 'SW_CREATE',
        label: row.name, action: 'CREATE', after: row,
      })
      return { id: row.id }
    })
  } catch (e) {
    if (isUnique(e)) throw new Conflict(`${name} 은 이미 등록된 소프트웨어입니다.`)
    throw e
  }
}

export async function updateSoftware(
  ctx: Ctx,
  input: Partial<SoftwareInput> & { id: string; version: number },
): Promise<void> {
  requireManage(ctx)
  const name = input.name?.trim()
  if (input.name !== undefined && !name) throw new Invalid('이름을 입력해야 합니다.')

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
          version: { increment: 1 },
        },
      })
      if (count === 0) throw new Conflict('다른 사람이 먼저 고쳤습니다. 새로 불러온 뒤 다시 저장하세요.')

      const after = await tx.software.findUnique({ where: { id: input.id } })
      await writeChangeLog(tx, ctx, {
        entity: 'software', entityId: input.id, type: 'SW_UPDATE',
        label: after!.name, action: 'UPDATE', before, after,
      })
    })
  } catch (e) {
    if (isUnique(e)) throw new Conflict(`${name} 은 이미 등록된 소프트웨어입니다.`)
    throw e
  }
}

export async function deleteSoftware(ctx: Ctx, id: string): Promise<void> {
  requireDelete(ctx)
  await prisma.$transaction(async (tx) => {
    const before = await tx.software.findUnique({ where: { id } })
    if (!before) throw new NotFound(id)

    // 딸린 것이 있으면 막는다. DB 도 막지만 메시지가 없다.
    const plans = await tx.licensePlan.count({ where: { softwareId: id } })
    if (plans > 0) throw new Conflict(`플랜이 ${plans}개 있어 지울 수 없습니다.`)
    const accounts = await tx.softwareAccount.count({ where: { softwareId: id } })
    if (accounts > 0) throw new Conflict(`계정이 ${accounts}개 있어 지울 수 없습니다.`)
    const targets = await tx.contractTarget.count({ where: { softwareId: id } })
    if (targets > 0) throw new Conflict(`계약 대상으로 걸려 있어 지울 수 없습니다.`)

    await tx.software.delete({ where: { id } })
    await writeChangeLog(tx, ctx, {
      entity: 'software', entityId: id, type: 'SW_DELETE',
      label: before.name, action: 'DELETE', before,
    })
  })
}

// ── 플랜 ──────────────────────────────────────────────

export type PlanInput = {
  softwareId: string
  name: string
  /** null 이면 좌석 상한이 없다. 0 과 뜻이 다르다. */
  seatTotal: number | null
  unitPrice: string | null
  currency: string | null
  order?: number
}

function assertPlan(input: Pick<PlanInput, 'seatTotal' | 'unitPrice' | 'currency'>) {
  if (input.seatTotal !== null && (!Number.isInteger(input.seatTotal) || input.seatTotal < 0)) {
    throw new Invalid('좌석 수는 0 이상의 정수이거나 비어 있어야 합니다.')
  }
  if (input.currency !== null && !CURRENCY.test(input.currency)) {
    throw new Invalid('통화는 USD 처럼 세 자리 대문자로 적습니다.')
  }
  if (input.unitPrice !== null) {
    const n = Number(input.unitPrice)
    if (!Number.isFinite(n) || n < 0) throw new Invalid('단가는 0 이상의 숫자여야 합니다.')
    // 상한을 보지 않으면 Decimal 자리를 넘겨 400 이 날 자리에서 500 이 나간다.
    if (n >= MAX_MONEY) throw new Invalid('단가가 너무 큽니다.')
  }
}

export async function createPlan(ctx: Ctx, input: PlanInput): Promise<{ id: string }> {
  requireManage(ctx)
  const name = input.name.trim()
  if (!name) throw new Invalid('플랜 이름을 입력해야 합니다.')
  assertPlan(input)

  try {
    return await prisma.$transaction(async (tx) => {
      const sw = await tx.software.findUnique({ where: { id: input.softwareId } })
      if (!sw) throw new NotFound(input.softwareId)

      const row = await tx.licensePlan.create({
        data: {
          softwareId: input.softwareId, name,
          seatTotal: input.seatTotal,
          unitPrice: input.unitPrice,
          currency: input.currency,
          order: input.order ?? 0,
        },
      })
      await writeChangeLog(tx, ctx, {
        entity: 'license_plan', entityId: row.id, type: 'PLAN_CREATE',
        label: `${sw.name} · ${row.name}`, action: 'CREATE', after: row,
      })
      return { id: row.id }
    })
  } catch (e) {
    if (isUnique(e)) throw new Conflict(`${name} 은 이미 있는 플랜입니다.`)
    throw e
  }
}

export async function updatePlan(
  ctx: Ctx,
  input: Omit<Partial<PlanInput>, 'softwareId'> & { id: string; version: number },
): Promise<void> {
  requireManage(ctx)
  const name = input.name?.trim()
  if (input.name !== undefined && !name) throw new Invalid('플랜 이름을 입력해야 합니다.')

  try {
    await prisma.$transaction(async (tx) => {
      const before = await tx.licensePlan.findUnique({
        where: { id: input.id },
        include: { software: { select: { name: true } } },
      })
      if (!before) throw new NotFound(input.id)

      assertPlan({
        seatTotal: input.seatTotal !== undefined ? input.seatTotal : before.seatTotal,
        unitPrice: input.unitPrice !== undefined ? input.unitPrice : money(before.unitPrice),
        currency: input.currency !== undefined ? input.currency : before.currency,
      })

      const { count } = await tx.licensePlan.updateMany({
        where: { id: input.id, version: input.version },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(input.seatTotal !== undefined ? { seatTotal: input.seatTotal } : {}),
          ...(input.unitPrice !== undefined ? { unitPrice: input.unitPrice } : {}),
          ...(input.currency !== undefined ? { currency: input.currency } : {}),
          ...(input.order !== undefined ? { order: input.order } : {}),
          version: { increment: 1 },
        },
      })
      if (count === 0) throw new Conflict('다른 사람이 먼저 고쳤습니다. 새로 불러온 뒤 다시 저장하세요.')

      const after = await tx.licensePlan.findUnique({ where: { id: input.id } })
      await writeChangeLog(tx, ctx, {
        entity: 'license_plan', entityId: input.id, type: 'PLAN_UPDATE',
        label: `${before.software.name} · ${after!.name}`, action: 'UPDATE', before, after,
      })
    })
  } catch (e) {
    if (isUnique(e)) throw new Conflict(`${name} 은 이미 있는 플랜입니다.`)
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
    if (accounts > 0) throw new Conflict(`이 플랜을 쓰는 계정이 ${accounts}개 있어 지울 수 없습니다.`)

    // 이 플랜만 덮는 계약이 있으면 외래키(Restrict)가 막는다. 계약은 cost(층 2)의 표라 여기서 세지 않는다 —
    // 거절을 문구로만 바꾼다(02-data-model contract_target).
    try {
      await tx.licensePlan.delete({ where: { id } })
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2003') {
        throw new Conflict('이 플랜만 덮는 계약이 있어 지울 수 없습니다. 계약에서 플랜을 먼저 빼세요.')
      }
      throw e
    }
    await writeChangeLog(tx, ctx, {
      entity: 'license_plan', entityId: id, type: 'PLAN_DELETE',
      label: `${before.software.name} · ${before.name}`, action: 'DELETE', before,
    })
  })
}

// ── 계정 ──────────────────────────────────────────────
// isAdmin 과 consumesSeat 는 별개 축이다. 좌석 집계는 consumesSeat 만 센다 — 03-flows 10.

type AccountRow = Prisma.SoftwareAccountGetPayload<{
  include: {
    software: { select: { name: true } }
    plan: { select: { name: true } }
    person: { select: { name: true } }
    sharedAccountResponsible: { select: { name: true } }
  }
}>

const ACCOUNT_INCLUDE = {
  software: { select: { name: true } },
  plan: { select: { name: true } },
  person: { select: { name: true } },
  sharedAccountResponsible: { select: { name: true } },
} as const

/**
 * `seeAll` 이 아니면 계정 식별자를 보내지 않는다.
 * 자기 계정의 식별자는 본인이 이미 아는 값이므로 그때는 보낸다.
 * 공용 계정의 식별자는 `shared.loginId` 를 따른다 — 책임자를 넘긴다(05-questions X-7, 판정은 U-5 에서 넓어진다).
 */
function toAccountDto(ctx: Ctx, r: AccountRow, seeAll: boolean): AccountDto {
  const loginId = r.isShared
    ? canSeeField(ctx, fields.loginId, { managerId: r.sharedAccountResponsibleId })
    : seeAll || r.personId !== null
  return {
    id: r.id, version: r.version,
    softwareId: r.softwareId, softwareName: r.software.name,
    planId: r.planId,
    ...(canSeeField(ctx, fields.plan) ? { planName: r.plan?.name ?? null } : {}),
    personId: r.personId, personName: r.person?.name ?? null,
    isAdmin: r.isAdmin, consumesSeat: r.consumesSeat, isShared: r.isShared,
    sharedAccountResponsibleId: r.sharedAccountResponsibleId, sharedAccountResponsibleName: r.sharedAccountResponsible?.name ?? null,
    ...(loginId ? { loginId: r.loginId } : {}),
    status: r.status as AccountStatus,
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
}

/**
 * 계정 목록. **USER 는 자기 계정만 본다** — 07-permissions.
 *
 * 좌석 숫자는 전사 공개지만 계정 식별자와 관리자 여부는 아니다. 화면이 거르는 것에
 * 맡기지 않고 질의에서 좁힌다 — 함정 27: 화면의 필터는 인가가 아니다.
 */
export async function listAccounts(ctx: Ctx, f: AccountFilter = {}): Promise<AccountDto[]> {
  requireRead(ctx)
  const all = canReadAllAccounts(ctx)
  // 자기 계정도 볼 수 없는 상태(임직원 연결이 없는 계정)면 빈 목록이다.
  if (!all && !ctx.personId) return []

  const rows = await prisma.softwareAccount.findMany({
    where: {
      ...(f.softwareId ? { softwareId: f.softwareId } : {}),
      ...(f.planId ? { planId: f.planId } : {}),
      ...(f.isShared !== undefined ? { isShared: f.isShared } : {}),
      ...(f.status ? { status: f.status } : {}),
      ...(f.includeReleased || f.status ? {} : { status: { not: 'RELEASED' } }),
      // USER 는 자기 계정만. 질의로 남의 id 를 넣어도 자기 것으로 덮는다.
      ...(all ? (f.personId ? { personId: f.personId } : {}) : { personId: ctx.personId }),
    },
    include: ACCOUNT_INCLUDE,
    orderBy: [{ software: { name: 'asc' } }, { person: { name: 'asc' } }],
    take: 1000,
  })
  return rows.map((r) => toAccountDto(ctx, r, all))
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
    select: { planId: true, plan: { select: { name: true, order: true } }, person: { select: { name: true } } },
    orderBy: [{ plan: { order: 'asc' } }, { person: { name: 'asc' } }],
    take: 1000,
  })
  const seePlan = canSeeField(ctx, fields.plan)
  return rows.map((r) => ({
    planId: r.planId,
    ...(seePlan ? { planName: r.plan?.name ?? null } : {}),
    personName: r.person!.name,
  }))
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
async function assertNotLeft(ctx: Ctx, personId: string, role: '사용자' | '책임자') {
  if ((await getPersonStatus(ctx, personId)) === 'LEFT') {
    throw new Conflict(`퇴사한 임직원을 ${role}로 지정할 수 없습니다.`)
  }
}

/** 끝난 계정은 더 고치지 않는다. 세 곳이 같은 검사를 쓴다. */
function assertOpen(status: string) {
  if (status === 'RELEASED') throw new Conflict('해제된 계정은 고칠 수 없습니다.')
}

/** 공용계정과 개인 계정의 칸을 가린다. DB CHECK 도 막지만 메시지를 준다. */
function assertShape(input: {
  isShared: boolean; personId: string | null; sharedAccountResponsibleId: string | null
  consumesSeat: boolean; planId: string | null; access?: string[]
}) {
  if (input.isShared) {
    if (input.personId) throw new Invalid('공용계정에는 사용자를 지정하지 않습니다.')
    if (!input.sharedAccountResponsibleId) throw new Invalid('공용계정에는 책임자가 있어야 합니다.')
  } else {
    if (!input.personId) throw new Invalid('사용자를 골라야 합니다.')
    if (input.sharedAccountResponsibleId) throw new Invalid('개인 계정에는 책임자를 지정하지 않습니다.')
    // 접근자 명단은 공용계정 전용 표다. 개인 계정 행이 섞이면 증적에 주인 없는 줄이 생긴다.
    if ((input.access ?? []).length > 0) {
      throw new Invalid('개인 계정에는 접근 가능자 명단을 적지 않습니다.')
    }
  }
  // 플랜 없이 좌석을 쓴다고 적으면 어느 좌석 바에도 나타나지 않는 계정이 된다.
  if (input.consumesSeat && !input.planId) {
    throw new Invalid('좌석을 소비하는 계정은 플랜을 골라야 합니다.')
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
    throw new Invalid('다른 소프트웨어의 플랜을 고를 수 없습니다.')
  }
}

/** 저장 뒤 그 플랜의 좌석이 상한을 넘겼는지. 막지 않고 알려준다 — 03-flows 10. */
async function overAfter(
  tx: Prisma.TransactionClient,
  planId: string | null,
): Promise<number> {
  if (!planId) return 0
  const plan = await tx.licensePlan.findUnique({ where: { id: planId } })
  if (!plan || plan.seatTotal === null) return 0
  const used = await tx.softwareAccount.count({
    where: { planId, consumesSeat: true, status: 'ACTIVE' },
  })
  return overOf(plan.seatTotal, used)
}

export async function assignAccount(ctx: Ctx, input: AssignInput): Promise<AssignResultDto> {
  requireManage(ctx)
  assertShape(input)
  if (input.isShared && (input.access ?? []).length === 0) {
    throw new Invalid('공용계정은 접근 가능자 명단을 함께 적어야 합니다.')
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const sw = await tx.software.findUnique({ where: { id: input.softwareId } })
      if (!sw) throw new NotFound(input.softwareId)
      await assertPlanOf(tx, input.softwareId, input.planId)
      if (input.personId) await assertNotLeft(ctx, input.personId, '사용자')
      if (input.sharedAccountResponsibleId) await assertNotLeft(ctx, input.sharedAccountResponsibleId, '책임자')

      const row = await tx.softwareAccount.create({
        data: {
          softwareId: input.softwareId, planId: input.planId, personId: input.personId,
          isAdmin: input.isAdmin, consumesSeat: input.consumesSeat, isShared: input.isShared,
          sharedAccountResponsibleId: input.sharedAccountResponsibleId, loginId: input.loginId,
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
        label: sw.name, action: 'CREATE', after: row,
      })
      return { id: row.id, over: await overAfter(tx, input.planId) }
    })
  } catch (e) {
    if (isUnique(e)) {
      throw new Conflict('이 사람은 이미 같은 플랜의 계정을 갖고 있습니다.')
    }
    throw e
  }
}

/**
 * 할당 묶음이 고를 수 있는 사람과 직무(03-flows 10 "여러 건을 한 번에"). **직무를 그룹으로 쓴다** —
 * 새 표 없이 `directory` 의 읽기 창구로 사람을 받아 직무별 재직자로 묶는다.
 * 소프트웨어 현황·상세(`cost`)와 계정 관리가 모두 이것 하나를 부른다 — 화면마다 따로 묶지 않는다.
 */
export async function getAssignChoices(ctx: Ctx): Promise<AssignChoicesDto> {
  requireManage(ctx)
  return assignChoicesOf(await listAssignablePeople(ctx))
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
  requireManage(ctx)
  const keys = ['planId', 'isAdmin', 'consumesSeat', 'loginId', 'status'] as const
  if (keys.every((k) => input[k] === undefined)) throw new Invalid('고칠 내용이 없습니다.')

  try {
    return await prisma.$transaction(async (tx) => {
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
        throw new Invalid('좌석을 소비하는 계정은 플랜을 골라야 합니다.')
      }

      const { count } = await tx.softwareAccount.updateMany({
        where: { id: input.id, version: input.version },
        data: {
          ...(input.planId !== undefined ? { planId: input.planId } : {}),
          ...(input.isAdmin !== undefined ? { isAdmin: input.isAdmin } : {}),
          ...(input.consumesSeat !== undefined ? { consumesSeat: input.consumesSeat } : {}),
          ...(input.loginId !== undefined ? { loginId: input.loginId } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          version: { increment: 1 },
        },
      })
      if (count === 0) throw new Conflict('다른 사람이 먼저 고쳤습니다. 새로 불러온 뒤 다시 저장하세요.')

      const after = await tx.softwareAccount.findUnique({ where: { id: input.id } })
      await writeChangeLog(tx, ctx, {
        entity: 'software_account', entityId: input.id, type: 'ACCOUNT_UPDATE',
        label: before.software.name, action: 'UPDATE', before, after,
      })
      return { id: input.id, over: await overAfter(tx, planId) }
    })
  } catch (e) {
    if (isUnique(e)) {
      throw new Conflict('이 사람은 이미 같은 플랜의 계정을 갖고 있습니다.')
    }
    throw e
  }
}

/**
 * 해제. 행을 지우지 않고 `RELEASED` 로 둔다 — 누가 언제 썼는지가 남아야 한다.
 * 부분 유니크가 `RELEASED` 를 비껴가므로 같은 사람에게 다시 할당할 수 있다.
 */
export async function releaseAccount(
  ctx: Ctx,
  input: { id: string; version: number },
): Promise<void> {
  requireManage(ctx)
  await prisma.$transaction(async (tx) => {
    const before = await tx.softwareAccount.findUnique({
      where: { id: input.id },
      include: { software: { select: { name: true } } },
    })
    if (!before) throw new NotFound(input.id)
    if (before.status === 'RELEASED') throw new Conflict('이미 해제된 계정입니다.')

    const { count } = await tx.softwareAccount.updateMany({
      where: { id: input.id, version: input.version },
      data: { status: 'RELEASED', version: { increment: 1 } },
    })
    if (count === 0) throw new Conflict('다른 사람이 먼저 고쳤습니다. 새로 불러온 뒤 다시 저장하세요.')

    await writeChangeLog(tx, ctx, {
      entity: 'software_account', entityId: input.id, type: 'ACCOUNT_RELEASE',
      label: before.software.name, action: 'UPDATE',
      before, after: { ...before, status: 'RELEASED' },
    })
  })
}

// ── 공용계정 ──────────────────────────────────────────

/**
 * 책임자 변경. **명단 입력을 함께 요구한다** — 03-flows 11.
 * 상시 관리는 금방 실제와 어긋나므로 시점에만 기록한다.
 */
export async function updateSharedAccountResponsible(
  ctx: Ctx,
  input: { id: string; version: number; sharedAccountResponsibleId: string; access: string[] },
): Promise<void> {
  requireManage(ctx)
  if (input.access.length === 0) {
    throw new Invalid('책임자를 바꿀 때는 접근 가능자 명단을 함께 적어야 합니다.')
  }

  await prisma.$transaction(async (tx) => {
    const before = await tx.softwareAccount.findUnique({
      where: { id: input.id },
      include: { software: { select: { name: true } } },
    })
    if (!before) throw new NotFound(input.id)
    if (!before.isShared) throw new Invalid('공용계정이 아닙니다.')
    assertOpen(before.status)
    await assertNotLeft(ctx, input.sharedAccountResponsibleId, '책임자')

    const { count } = await tx.softwareAccount.updateMany({
      where: { id: input.id, version: input.version },
      data: { sharedAccountResponsibleId: input.sharedAccountResponsibleId, version: { increment: 1 } },
    })
    if (count === 0) throw new Conflict('다른 사람이 먼저 고쳤습니다. 새로 불러온 뒤 다시 저장하세요.')

    await assertPeopleExist(tx, input.access)
    await tx.sharedAccountAccess.createMany({
      data: input.access.map((personId) => ({
        accountId: input.id, personId, recordedBy: ctx.userId ?? 'system',
      })),
    })

    await writeChangeLog(tx, ctx, {
      entity: 'software_account', entityId: input.id, type: 'SHARED_RESPONSIBLE_CHANGE',
      label: before.software.name, action: 'UPDATE',
      before: { sharedAccountResponsibleId: before.sharedAccountResponsibleId },
      after: { sharedAccountResponsibleId: input.sharedAccountResponsibleId, access: input.access },
    })
  })
}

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

/** 명단만 기록한다. 연 1회 실사에서 부른다 — 03-flows 11. */
export async function recordAccess(
  ctx: Ctx,
  input: { accountId: string; personIds: string[] },
): Promise<{ recorded: number }> {
  requireManage(ctx)
  if (input.personIds.length === 0) throw new Invalid('명단이 비어 있습니다.')

  return prisma.$transaction(async (tx) => {
    const account = await tx.softwareAccount.findUnique({
      where: { id: input.accountId },
      include: { software: { select: { name: true } } },
    })
    if (!account) throw new NotFound(input.accountId)
    if (!account.isShared) throw new Invalid('공용계정이 아닙니다.')
    assertOpen(account.status)

    await assertPeopleExist(tx, input.personIds)
    await tx.sharedAccountAccess.createMany({
      data: input.personIds.map((personId) => ({
        accountId: input.accountId, personId, recordedBy: ctx.userId ?? 'system',
      })),
    })
    await writeChangeLog(tx, ctx, {
      entity: 'software_account', entityId: input.accountId, type: 'SHARED_ACCESS_RECORD',
      label: account.software.name, action: 'UPDATE',
      after: { access: input.personIds },
    })
    return { recorded: input.personIds.length }
  })
}

/** 시점별 기록을 최신 순으로. 현재 명단을 덮어쓰지 않으므로 같은 사람이 여러 번 나온다. */
export async function listAccessRecords(
  ctx: Ctx,
  accountId: string,
): Promise<AccessRecordDto[]> {
  // 누가 공용계정에 접근할 수 있는지가 담긴 목록이다. 담당자만 본다 — 07-permissions.
  requireManage(ctx)
  // 접근자 명단은 `shared.access` 를 따른다 — 책임자를 넘긴다(05-questions X-7). 지금 이 함수를 부르는 `software` 수정
  // 권한자에게는 늘 보인다. 관리 책임자가 이 화면을 여는 U-5 에서 이 판정이 일한다.
  const account = await prisma.softwareAccount.findUnique({ where: { id: accountId }, select: { sharedAccountResponsibleId: true } })
  if (!account || !canSeeField(ctx, fields.access, { managerId: account.sharedAccountResponsibleId })) return []
  const rows = await prisma.sharedAccountAccess.findMany({
    where: { accountId },
    include: { person: { select: { name: true } } },
    orderBy: { recordedAt: 'desc' },
    take: 500,
  })
  return rows.map((r) => ({
    id: r.id, accountId: r.accountId, personId: r.personId,
    personName: r.person.name,
    recordedAt: r.recordedAt.toISOString(),
    recordedBy: r.recordedBy,
  }))
}

// ── 회수 대기 ─────────────────────────────────────────

/** 목록 상한. 알림이 쓰는 건수는 countReclaimPending 으로 따로 센다. */
const RECLAIM_TAKE = 500

/**
 * 퇴사자가 들고 있는 계정. **정지된 계정도 포함한다** — 정지는 원장 안의 표시일 뿐
 * SaaS 쪽 계정은 그대로 남아 있다. `RELEASED` 만 빠진다.
 */
const RECLAIM_WHERE = {
  status: { not: 'RELEASED' as const },
  OR: [{ person: { status: 'LEFT' as const } }, { sharedAccountResponsible: { status: 'LEFT' as const } }],
}

/**
 * 회수 대기 건수. 목록이 상한에 걸려 잘려도 이 숫자는 맞는다 —
 * 만료 알림이 틀린 수를 말하지 않게 따로 센다.
 */
export async function countReclaimPending(ctx: Ctx): Promise<number> {
  requireManage(ctx)
  return prisma.softwareAccount.count({ where: RECLAIM_WHERE })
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
      plan: { select: { name: true } },
      person: { select: { id: true, name: true, status: true } },
      sharedAccountResponsible: { select: { id: true, name: true, status: true } },
    },
    orderBy: [{ software: { name: 'asc' } }],
    take: RECLAIM_TAKE,
  })

  const out: ReclaimRowDto[] = []
  for (const r of rows) {
    // 사용자 퇴사와 책임자 퇴사는 이유가 다르다. 둘 다면 사용자 쪽을 먼저 보여준다.
    const hit =
      r.person?.status === 'LEFT'
        ? { who: r.person, reason: 'HOLDER_LEFT' as const }
        : r.sharedAccountResponsible?.status === 'LEFT'
          ? { who: r.sharedAccountResponsible, reason: 'RESPONSIBLE_LEFT' as const }
          : null
    if (!hit) continue
    out.push({
      accountId: r.id,
      version: r.version,
      softwareName: r.software.name,
      planName: r.plan?.name ?? null,
      loginId: r.loginId,
      status: r.status as AccountStatus,
      personId: hit.who.id,
      personName: hit.who.name,
      reason: hit.reason,
    })
  }
  return out
}
