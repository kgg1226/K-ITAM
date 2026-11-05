import { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canManageCost, canSeeCost } from '@/core/domain/auth/policy'
import { Conflict, Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import { writeChangeLog } from '@/core/app/record/change-log'
import { money } from '@/core/infra/money'
import { dayOf, dayToDate, daysBetween, kstToday } from '@/core/domain/day'
import { listAssetLabels } from '@/modules/lifecycle/reads'
import { listSoftwareNames } from '@/modules/account/reads'
import type {
  AccrualDto, ContractCycle, ContractRowDto, CostSummaryDto, MonthCostDto,
  PaymentDto, RenewalDto, TargetCostDto, TargetDto,
} from './dto'
import { applyTermination, monthOf, monthsBetween, splitByMonth, toKrw } from './rules'

/** 비용은 조회 자체가 ADMIN 이상이다 — 07-permissions. 없는 것과 구분해 응답하지 않는다. */
function requireRead(ctx: Ctx) {
  if (!canSeeCost(ctx)) throw new NotFound()
}

/**
 * 쓰기. **조회 권한이 없으면 404 로 답한다** — 조회를 숨겼는데 쓰기가 403 을 주면
 * USER 가 POST 를 찔러 "비용 기능이 있다" 를 확인할 수 있고, 숨긴 뜻이 없어진다.
 * 조회는 되는데 쓰기만 막힌 사람에게는 403 을 준다.
 */
function requireManage(ctx: Ctx) {
  if (!canSeeCost(ctx)) throw new NotFound()
  if (!canManageCost(ctx)) throw new Forbidden()
}

const MAX_MONEY = 10 ** 12
const CURRENCY = /^[A-Z]{3}$/

// ── 환율 ──────────────────────────────────────────────

/**
 * 그 날짜에 적용할 환율. 주말·공휴일에는 고시가 없으므로 **직전 영업일 행**을 찾는다.
 * 수집이 끊겨 아무 행도 없으면 null 을 돌려주고, 사람이 계약에 직접 적는다.
 */
export async function findFxRate(
  ctx: Ctx,
  currency: string,
  on: string,
): Promise<{ rate: string; source: string; on: string } | null> {
  requireRead(ctx)
  if (currency === 'KRW') return null
  const row = await prisma.fxRate.findFirst({
    where: { currency, date: { lte: dayToDate(on) } },
    orderBy: { date: 'desc' },
  })
  if (!row) return null
  return { rate: row.rate.toString(), source: row.source, on: dayOf(row.date)! }
}

// ── 계약 조회 ─────────────────────────────────────────

type ContractRow = Prisma.ContractGetPayload<{
  include: { targets: true; _count: { select: { payments: true } } }
}>

const CONTRACT_INCLUDE = {
  targets: true,
  _count: { select: { payments: true } },
} as const

/** 대상 이름은 그 모듈의 reads 로 읽는다. 두 테이블을 직접 조인하지 않는다 — 함정 7. */
async function targetNames(ctx: Ctx, rows: ContractRow[]) {
  const assetIds: string[] = []
  const swIds: string[] = []
  for (const c of rows) {
    for (const t of c.targets) {
      if (t.assetId) assetIds.push(t.assetId)
      if (t.softwareId) swIds.push(t.softwareId)
    }
  }
  const [assets, software] = await Promise.all([
    listAssetLabels(ctx, assetIds),
    listSoftwareNames(ctx, swIds),
  ])
  return { assets, software }
}

function toTargets(
  c: ContractRow,
  names: { assets: Map<string, string>; software: Map<string, string> },
): TargetDto[] {
  return c.targets.map((t) =>
    t.assetId
      ? {
          id: t.id, kind: 'ASSET' as const, targetId: t.assetId,
          // 지워진 대상은 외래키가 막으므로 빈 이름은 권한으로 못 읽은 경우다.
          name: names.assets.get(t.assetId) ?? '',
        }
      : {
          id: t.id, kind: 'SOFTWARE' as const, targetId: t.softwareId!,
          name: names.software.get(t.softwareId!) ?? '',
        },
  )
}

/** 갱신 기준일. 없으면 종료일을 쓴다 — 02-data-model. */
function renewOn(c: { renewDate: Date | null; endDate: Date }): string {
  return dayOf(c.renewDate) ?? dayOf(c.endDate)!
}

function toContractDto(
  c: ContractRow,
  names: { assets: Map<string, string>; software: Map<string, string> },
  today: string,
): ContractRowDto {
  const live = !c.terminatedAt && !c.archivedAt
  return {
    id: c.id, version: c.version, name: c.name, vendor: c.vendor,
    cycle: c.cycle as ContractCycle,
    amount: c.amount.toString(), currency: c.currency,
    fxRate: money(c.fxRate), fxSource: c.fxSource,
    startDate: dayOf(c.startDate)!, endDate: dayOf(c.endDate)!,
    renewDate: dayOf(c.renewDate),
    autoRenew: c.autoRenew,
    terminatedAt: dayOf(c.terminatedAt),
    archivedAt: c.archivedAt?.toISOString() ?? null,
    targets: toTargets(c, names),
    paymentCount: c._count.payments,
    // 끝난 계약의 남은 날은 뜻이 없다.
    renewDays: live ? daysBetween(today, renewOn(c)) : null,
  }
}

export type ContractFilter = {
  /** 기본은 보관된 계약을 숨긴다 — 03-flows 12. */
  includeArchived?: boolean
  cycle?: ContractCycle
  targetId?: string
  q?: string
}

export async function listContracts(
  ctx: Ctx,
  f: ContractFilter = {},
): Promise<ContractRowDto[]> {
  requireRead(ctx)
  const rows = await prisma.contract.findMany({
    where: {
      ...(f.includeArchived ? {} : { archivedAt: null }),
      ...(f.cycle ? { cycle: f.cycle } : {}),
      ...(f.targetId
        ? { targets: { some: { OR: [{ assetId: f.targetId }, { softwareId: f.targetId }] } } }
        : {}),
      ...(f.q
        ? {
            OR: [
              { name: { contains: f.q, mode: 'insensitive' } },
              { vendor: { contains: f.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    include: CONTRACT_INCLUDE,
    orderBy: [{ endDate: 'desc' }, { name: 'asc' }],
    take: 500,
  })
  const names = await targetNames(ctx, rows)
  const today = kstToday()
  return rows.map((c) => toContractDto(c, names, today))
}

export async function getContract(ctx: Ctx, id: string): Promise<ContractRowDto> {
  requireRead(ctx)
  const c = await prisma.contract.findUnique({ where: { id }, include: CONTRACT_INCLUDE })
  if (!c) throw new NotFound(id)
  return toContractDto(c, await targetNames(ctx, [c]), kstToday())
}

// ── 월 환산 ───────────────────────────────────────────

/**
 * 계약 기간 전체의 월 환산을 만든다. **결제가 붙은 행은 남긴다** —
 * 이미 회계와 맞춰 둔 숫자를 지우지 않는다(step-4 함정 5).
 *
 * 같은 트랜잭션 안에서 돈다. 금액만 저장되고 별표가 비는 상태를 만들지 않는다.
 */
async function rebuildAccruals(tx: Prisma.TransactionClient, contractId: string) {
  const c = await tx.contract.findUniqueOrThrow({ where: { id: contractId } })
  const months = monthsBetween(dayOf(c.startDate)!, dayOf(c.endDate)!)
  const krw = toKrw(c.amount.toString(), money(c.fxRate))
  const amounts = applyTermination(
    months,
    splitByMonth(c.cycle as ContractCycle, krw, months),
    dayOf(c.terminatedAt),
  )

  // 결제가 붙은 달은 건드리지 않는다.
  const kept = await tx.costAccrual.findMany({
    where: { contractId, paymentId: { not: null } },
    select: { period: true },
  })
  const keptPeriods = new Set(kept.map((k) => k.period))

  await tx.costAccrual.deleteMany({ where: { contractId, paymentId: null } })

  const rows = months
    .map((period, i) => ({ period, amountKrw: amounts[i] }))
    .filter((r) => !keptPeriods.has(r.period))
  if (rows.length === 0) return

  const cut = dayOf(c.terminatedAt)
  await tx.costAccrual.createMany({
    data: rows.map((r) => ({
      contractId,
      period: r.period,
      amountKrw: new Prisma.Decimal(r.amountKrw.toString()),
      // 0 인 달은 왜 0 인지 적어 둔다. 행을 지우지 않는 이유가 이것이다.
      note: cut && r.period > monthOf(cut) ? `중도 해지 (${cut})` : null,
    })),
  })
}

// ── 계약 쓰기 ─────────────────────────────────────────

export type ContractInput = {
  name: string
  vendor: string | null
  cycle: ContractCycle
  amount: string
  currency: string
  startDate: string
  endDate: string
  renewDate: string | null
  autoRenew: boolean
  /** 비우면 저장할 때 fx_rate 에서 찾아 채운다. 원화 계약이면 쓰지 않는다. */
  fxRate?: string | null
  fxSource?: string | null
  /** 자산 id 와 소프트웨어 id. 둘을 합쳐 하나 이상이어야 한다. */
  assetIds?: string[]
  softwareIds?: string[]
}

function assertContract(input: {
  amount: string; currency: string; startDate: string; endDate: string
  fxRate?: string | null
}) {
  if (!CURRENCY.test(input.currency)) {
    throw new Invalid('통화는 USD 처럼 세 자리 대문자로 적습니다.')
  }
  const n = Number(input.amount)
  if (!Number.isFinite(n) || n < 0) throw new Invalid('계약 금액은 0 이상이어야 합니다.')
  if (n >= MAX_MONEY) throw new Invalid('계약 금액이 너무 큽니다.')
  if (input.endDate < input.startDate) throw new Invalid('종료일이 시작일보다 이릅니다.')
  if (input.currency === 'KRW' && input.fxRate) {
    throw new Invalid('원화 계약에는 환율을 적지 않습니다.')
  }
  if (input.fxRate !== undefined && input.fxRate !== null) {
    const r = Number(input.fxRate)
    if (!Number.isFinite(r) || r <= 0) throw new Invalid('환율은 0 보다 커야 합니다.')
  }
}

function targetRows(input: Pick<ContractInput, 'assetIds' | 'softwareIds'>) {
  const assets = [...new Set(input.assetIds ?? [])]
  const software = [...new Set(input.softwareIds ?? [])]
  if (assets.length + software.length === 0) {
    throw new Invalid('계약 대상을 하나 이상 골라야 합니다.')
  }
  return [
    ...assets.map((assetId) => ({ assetId, softwareId: null })),
    ...software.map((softwareId) => ({ assetId: null, softwareId })),
  ]
}

export async function createContract(ctx: Ctx, input: ContractInput): Promise<{ id: string }> {
  requireManage(ctx)
  const name = input.name.trim()
  if (!name) throw new Invalid('계약 이름을 입력해야 합니다.')
  assertContract(input)
  const targets = targetRows(input)

  // 외화인데 환율을 적지 않았으면 기준일(갱신일 → 시작일) 고시를 찾아 채운다.
  let fxRate = input.fxRate ?? null
  let fxSource = input.fxSource ?? null
  if (input.currency !== 'KRW' && !fxRate) {
    const found = await findFxRate(ctx, input.currency, input.renewDate ?? input.startDate)
    if (found) {
      fxRate = found.rate
      fxSource = `${found.source} ${found.on}`
    }
  }
  if (input.currency !== 'KRW' && !fxRate) {
    throw new Invalid('외화 계약에는 환율이 필요합니다. 수집된 고시가 없으면 직접 적어 주세요.')
  }

  return prisma.$transaction(async (tx) => {
    const row = await tx.contract.create({
      data: {
        name, vendor: input.vendor, cycle: input.cycle,
        amount: new Prisma.Decimal(input.amount), currency: input.currency,
        startDate: dayToDate(input.startDate), endDate: dayToDate(input.endDate),
        renewDate: input.renewDate ? dayToDate(input.renewDate) : null,
        autoRenew: input.autoRenew,
        fxRate: fxRate ? new Prisma.Decimal(fxRate) : null,
        fxSource,
        targets: { create: targets },
      },
    })
    await rebuildAccruals(tx, row.id)
    await writeChangeLog(tx, ctx, {
      entity: 'contract', entityId: row.id, type: 'CONTRACT_CREATE',
      label: `${row.name} (${row.amount} ${row.currency})`, action: 'CREATE', after: row,
    })
    return { id: row.id }
  })
}

export async function updateContract(
  ctx: Ctx,
  input: Partial<ContractInput> & { id: string; version: number },
): Promise<void> {
  requireManage(ctx)
  const name = input.name?.trim()
  if (input.name !== undefined && !name) throw new Invalid('계약 이름을 입력해야 합니다.')

  await prisma.$transaction(async (tx) => {
    const before = await tx.contract.findUnique({
      where: { id: input.id },
      include: { targets: true },
    })
    if (!before) throw new NotFound(input.id)
    if (before.archivedAt) throw new Conflict('보관된 계약은 고칠 수 없습니다. 보관을 해제하세요.')

    const merged = {
      amount: input.amount ?? before.amount.toString(),
      currency: input.currency ?? before.currency,
      startDate: input.startDate ?? dayOf(before.startDate)!,
      endDate: input.endDate ?? dayOf(before.endDate)!,
      fxRate: input.fxRate !== undefined ? input.fxRate : money(before.fxRate),
    }
    assertContract(merged)

    const { count } = await tx.contract.updateMany({
      where: { id: input.id, version: input.version },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(input.vendor !== undefined ? { vendor: input.vendor } : {}),
        ...(input.cycle !== undefined ? { cycle: input.cycle } : {}),
        ...(input.amount !== undefined ? { amount: new Prisma.Decimal(input.amount) } : {}),
        ...(input.currency !== undefined ? { currency: input.currency } : {}),
        ...(input.startDate !== undefined ? { startDate: dayToDate(input.startDate) } : {}),
        ...(input.endDate !== undefined ? { endDate: dayToDate(input.endDate) } : {}),
        ...(input.renewDate !== undefined
          ? { renewDate: input.renewDate ? dayToDate(input.renewDate) : null }
          : {}),
        ...(input.autoRenew !== undefined ? { autoRenew: input.autoRenew } : {}),
        ...(input.fxRate !== undefined
          ? { fxRate: input.fxRate ? new Prisma.Decimal(input.fxRate) : null }
          : {}),
        ...(input.fxSource !== undefined ? { fxSource: input.fxSource } : {}),
        version: { increment: 1 },
      },
    })
    if (count === 0) throw new Conflict('다른 사람이 먼저 고쳤습니다. 새로 불러온 뒤 다시 저장하세요.')

    // 대상을 보냈으면 통째로 바꾼다. 보내지 않으면 그대로 둔다.
    if (input.assetIds !== undefined || input.softwareIds !== undefined) {
      const targets = targetRows(input)
      await tx.contractTarget.deleteMany({ where: { contractId: input.id } })
      await tx.contractTarget.createMany({
        data: targets.map((t) => ({ contractId: input.id, ...t })),
      })
    }

    // 금액·기간·주기·환율이 바뀌면 월 환산을 다시 만든다.
    await rebuildAccruals(tx, input.id)

    const after = await tx.contract.findUnique({ where: { id: input.id } })
    await writeChangeLog(tx, ctx, {
      entity: 'contract', entityId: input.id, type: 'CONTRACT_UPDATE',
      label: `${after!.name} (${after!.amount} ${after!.currency})`,
      action: 'UPDATE', before, after,
    })
  })
}

/**
 * 중도 해지. 지우는 것이 아니다 — 결제 기록과 해지 전 월 환산은 그대로 남고
 * 해지 **다음 달부터** 월 환산이 0 이 된다 (03-flows 12).
 */
export async function terminateContract(
  ctx: Ctx,
  input: { id: string; version: number; on: string },
): Promise<{ zeroed: number }> {
  requireManage(ctx)

  return prisma.$transaction(async (tx) => {
    const before = await tx.contract.findUnique({ where: { id: input.id } })
    if (!before) throw new NotFound(input.id)
    if (before.terminatedAt) throw new Conflict('이미 해지된 계약입니다.')
    if (input.on < dayOf(before.startDate)!) {
      throw new Invalid('해지일이 계약 시작일보다 이릅니다.')
    }

    const { count } = await tx.contract.updateMany({
      where: { id: input.id, version: input.version },
      data: { terminatedAt: dayToDate(input.on), version: { increment: 1 } },
    })
    if (count === 0) throw new Conflict('다른 사람이 먼저 고쳤습니다. 새로 불러온 뒤 다시 저장하세요.')

    await rebuildAccruals(tx, input.id)
    const zeroed = await tx.costAccrual.count({
      where: { contractId: input.id, period: { gt: monthOf(input.on) } },
    })

    await writeChangeLog(tx, ctx, {
      entity: 'contract', entityId: input.id, type: 'CONTRACT_TERMINATE',
      label: before.name, action: 'UPDATE',
      before: { terminatedAt: null }, after: { terminatedAt: input.on, zeroed },
    })
    return { zeroed }
  })
}

/** 보관·보관 해제. **비용 숫자는 건드리지 않는다** — 목록에서 치우기만 한다. */
export async function archiveContract(
  ctx: Ctx,
  input: { id: string; version: number; archived: boolean },
): Promise<void> {
  requireManage(ctx)
  await prisma.$transaction(async (tx) => {
    const before = await tx.contract.findUnique({ where: { id: input.id } })
    if (!before) throw new NotFound(input.id)
    if (Boolean(before.archivedAt) === input.archived) {
      throw new Conflict(input.archived ? '이미 보관된 계약입니다.' : '보관된 계약이 아닙니다.')
    }

    const { count } = await tx.contract.updateMany({
      where: { id: input.id, version: input.version },
      data: { archivedAt: input.archived ? new Date() : null, version: { increment: 1 } },
    })
    if (count === 0) throw new Conflict('다른 사람이 먼저 고쳤습니다. 새로 불러온 뒤 다시 저장하세요.')

    await writeChangeLog(tx, ctx, {
      entity: 'contract', entityId: input.id, type: 'CONTRACT_ARCHIVE',
      label: before.name, action: 'UPDATE',
      before: { archivedAt: before.archivedAt }, after: { archived: input.archived },
    })
  })
}

/**
 * 삭제. **결제가 하나도 없을 때만** 지운다 — 그때 월 환산은 결제가 안 붙은 행이므로
 * 함께 지워도 잃을 숫자가 없다 (03-flows 12). 결제가 있으면 해지를 쓴다.
 */
export async function deleteContract(ctx: Ctx, id: string): Promise<void> {
  requireManage(ctx)
  await prisma.$transaction(async (tx) => {
    const before = await tx.contract.findUnique({ where: { id } })
    if (!before) throw new NotFound(id)

    const payments = await tx.payment.count({ where: { contractId: id } })
    if (payments > 0) {
      throw new Conflict(`결제 기록이 ${payments}건 있어 지울 수 없습니다. 해지 처리를 쓰세요.`)
    }
    const attachments = await tx.attachment.count({ where: { contractId: id } })
    if (attachments > 0) throw new Conflict(`첨부가 ${attachments}건 있어 지울 수 없습니다.`)

    await tx.contract.delete({ where: { id } })
    await writeChangeLog(tx, ctx, {
      entity: 'contract', entityId: id, type: 'CONTRACT_DELETE',
      label: before.name, action: 'DELETE', before,
    })
  })
}

// ── 결제 ──────────────────────────────────────────────
// 실제로 나간 돈. 회계 전표와 맞추는 숫자다 — 03-flows 13.

export type PaymentInput = {
  contractId: string
  paidAt: string
  amountForeign: string | null
  currency: string | null
  fxRate: string | null
  fxSource: string | null
  /** 원화 확정 금액. **환불은 음수로 적는다** — 전표와 줄이 1:1 로 맞는다. */
  amountKrw: string
  note: string | null
  /** 이 결제와 묶을 월 환산의 달. 적으면 그 행에 결제를 매고 금액을 맞춘다. */
  period?: string | null
}

function assertPayment(input: PaymentInput) {
  const n = Number(input.amountKrw)
  if (!Number.isFinite(n)) throw new Invalid('원화 금액을 숫자로 적어야 합니다.')
  if (Math.abs(n) >= MAX_MONEY) throw new Invalid('금액이 너무 큽니다.')
  if (input.amountForeign !== null) {
    // 환율 API 를 붙이지 않는 대신 사람이 적기로 했으므로, 비면 근거를 소명할 길이 없다.
    if (!input.currency || !input.fxRate) {
      throw new Invalid('외화 금액을 적었으면 통화와 환율도 적어야 합니다.')
    }
    if (!CURRENCY.test(input.currency)) {
      throw new Invalid('통화는 USD 처럼 세 자리 대문자로 적습니다.')
    }
    const f = Number(input.amountForeign)
    if (!Number.isFinite(f) || Math.abs(f) >= MAX_MONEY) throw new Invalid('외화 금액이 올바르지 않습니다.')
    const r = Number(input.fxRate)
    if (!Number.isFinite(r) || r <= 0) throw new Invalid('환율은 0 보다 커야 합니다.')
  }
}

export async function listPayments(ctx: Ctx, contractId: string): Promise<PaymentDto[]> {
  requireRead(ctx)
  const rows = await prisma.payment.findMany({
    where: { contractId },
    orderBy: { paidAt: 'desc' },
    take: 500,
  })
  return rows.map((r) => ({
    id: r.id, contractId: r.contractId,
    paidAt: dayOf(r.paidAt)!,
    amountForeign: money(r.amountForeign), currency: r.currency,
    fxRate: money(r.fxRate), fxSource: r.fxSource,
    amountKrw: r.amountKrw.toString(), note: r.note,
  }))
}

export async function createPayment(ctx: Ctx, input: PaymentInput): Promise<{ id: string }> {
  requireManage(ctx)
  assertPayment(input)

  return prisma.$transaction(async (tx) => {
    const c = await tx.contract.findUnique({ where: { id: input.contractId } })
    if (!c) throw new NotFound(input.contractId)

    const row = await tx.payment.create({
      data: {
        contractId: input.contractId,
        paidAt: dayToDate(input.paidAt),
        amountForeign: input.amountForeign ? new Prisma.Decimal(input.amountForeign) : null,
        currency: input.currency,
        fxRate: input.fxRate ? new Prisma.Decimal(input.fxRate) : null,
        fxSource: input.fxSource,
        amountKrw: new Prisma.Decimal(input.amountKrw),
        note: input.note,
      },
    })

    // 달을 적었으면 그 월 환산 행에 결제를 맨다. 그 행은 다시 만들 때 남는다.
    if (input.period) {
      const hit = await tx.costAccrual.findUnique({
        where: { contractId_period: { contractId: input.contractId, period: input.period } },
      })
      if (!hit) throw new Invalid(`${input.period} 은 이 계약의 기간이 아닙니다.`)
      await tx.costAccrual.update({
        where: { id: hit.id },
        data: { paymentId: row.id },
      })
    }

    await writeChangeLog(tx, ctx, {
      entity: 'payment', entityId: row.id, type: 'PAYMENT_CREATE',
      label: `${c.name} ${dayOf(row.paidAt)} ${row.amountKrw}`,
      action: 'CREATE', after: row,
    })
    return { id: row.id }
  })
}

export async function updatePayment(
  ctx: Ctx,
  input: Partial<Omit<PaymentInput, 'contractId' | 'period'>> & { id: string },
): Promise<void> {
  requireManage(ctx)

  await prisma.$transaction(async (tx) => {
    const before = await tx.payment.findUnique({
      where: { id: input.id },
      include: { contract: { select: { name: true } } },
    })
    if (!before) throw new NotFound(input.id)

    assertPayment({
      contractId: before.contractId,
      paidAt: input.paidAt ?? dayOf(before.paidAt)!,
      amountForeign:
        input.amountForeign !== undefined ? input.amountForeign : money(before.amountForeign),
      currency: input.currency !== undefined ? input.currency : before.currency,
      fxRate: input.fxRate !== undefined ? input.fxRate : money(before.fxRate),
      fxSource: input.fxSource !== undefined ? input.fxSource : before.fxSource,
      amountKrw: input.amountKrw ?? before.amountKrw.toString(),
      note: input.note !== undefined ? input.note : before.note,
    })

    const after = await tx.payment.update({
      where: { id: input.id },
      data: {
        ...(input.paidAt !== undefined ? { paidAt: dayToDate(input.paidAt) } : {}),
        ...(input.amountForeign !== undefined
          ? {
              amountForeign: input.amountForeign
                ? new Prisma.Decimal(input.amountForeign)
                : null,
            }
          : {}),
        ...(input.currency !== undefined ? { currency: input.currency } : {}),
        ...(input.fxRate !== undefined
          ? { fxRate: input.fxRate ? new Prisma.Decimal(input.fxRate) : null }
          : {}),
        ...(input.fxSource !== undefined ? { fxSource: input.fxSource } : {}),
        ...(input.amountKrw !== undefined
          ? { amountKrw: new Prisma.Decimal(input.amountKrw) }
          : {}),
        ...(input.note !== undefined ? { note: input.note } : {}),
      },
    })

    await writeChangeLog(tx, ctx, {
      entity: 'payment', entityId: input.id, type: 'PAYMENT_UPDATE',
      label: `${before.contract.name} ${dayOf(after.paidAt)} ${after.amountKrw}`,
      action: 'UPDATE', before, after,
    })
  })
}

/** 삭제. 월 환산이 물고 있으면 DB 가 막는다 — 보존 표시가 조용히 풀리지 않게. */
export async function deletePayment(ctx: Ctx, id: string): Promise<void> {
  requireManage(ctx)
  await prisma.$transaction(async (tx) => {
    const before = await tx.payment.findUnique({
      where: { id },
      include: { contract: { select: { name: true } } },
    })
    if (!before) throw new NotFound(id)

    const held = await tx.costAccrual.count({ where: { paymentId: id } })
    if (held > 0) {
      throw new Conflict(`월 환산 ${held}건이 이 결제를 가리키고 있어 지울 수 없습니다.`)
    }

    await tx.payment.delete({ where: { id } })
    await writeChangeLog(tx, ctx, {
      entity: 'payment', entityId: id, type: 'PAYMENT_DELETE',
      label: `${before.contract.name} ${dayOf(before.paidAt)}`, action: 'DELETE', before,
    })
  })
}

// ── 월 환산 보정 ──────────────────────────────────────

export async function listAccruals(
  ctx: Ctx,
  f: { contractId?: string; from?: string; to?: string } = {},
): Promise<AccrualDto[]> {
  requireRead(ctx)
  const rows = await prisma.costAccrual.findMany({
    where: {
      ...(f.contractId ? { contractId: f.contractId } : {}),
      ...(f.from || f.to
        ? { period: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) } }
        : {}),
    },
    include: { contract: { select: { name: true, cycle: true } } },
    orderBy: [{ period: 'asc' }, { contractId: 'asc' }],
    take: 2000,
  })
  return rows.map((r) => ({
    id: r.id, contractId: r.contractId, contractName: r.contract.name,
    cycle: r.contract.cycle as ContractCycle,
    period: r.period, amountKrw: r.amountKrw.toString(),
    paymentId: r.paymentId, note: r.note,
  }))
}

/**
 * 한 달 금액을 손으로 고친다. 할인·중도 정산처럼 규칙으로 못 나누는 달에 쓴다.
 * **이유를 반드시 적는다** — 왜 다른 달과 다른지 나중에 알 수 없으면 쓸모가 없다.
 */
export async function adjustAccrual(
  ctx: Ctx,
  input: { id: string; amountKrw: string; note: string },
): Promise<void> {
  requireManage(ctx)
  const note = input.note.trim()
  if (!note) throw new Invalid('보정 이유를 적어야 합니다.')
  const n = Number(input.amountKrw)
  if (!Number.isFinite(n) || Math.abs(n) >= MAX_MONEY) throw new Invalid('금액이 올바르지 않습니다.')

  await prisma.$transaction(async (tx) => {
    const before = await tx.costAccrual.findUnique({
      where: { id: input.id },
      include: { contract: { select: { name: true } } },
    })
    if (!before) throw new NotFound(input.id)

    const after = await tx.costAccrual.update({
      where: { id: input.id },
      data: { amountKrw: new Prisma.Decimal(input.amountKrw), note },
    })
    await writeChangeLog(tx, ctx, {
      entity: 'cost_accrual', entityId: input.id, type: 'ACCRUAL_ADJUST',
      label: `${before.contract.name} ${before.period}`, action: 'UPDATE', before, after,
    })
  })
}

// ── 비용 요약 ─────────────────────────────────────────

function zero(): { paid: bigint; accrued: bigint; onetime: bigint } {
  return { paid: 0n, accrued: 0n, onetime: 0n }
}

/**
 * 달마다 두 숫자를 나란히 센다 — 03-flows 13.
 *
 * `paid` 는 그 달에 실제로 나간 돈(환불이 있으면 줄어든다),
 * `accrued` 는 그 달로 환산한 관리용 숫자다. **둘이 다른 것이 정상이다.**
 * 일회성 몫은 따로 세어 화면이 색과 필터로 갈라 보여줄 수 있게 한다.
 *
 * 보관 여부는 보지 않는다 — 보관은 목록에서 치우는 표시일 뿐이고
 * 치웠다고 나간 돈이 없어지지 않는다.
 */
export async function getCostSummary(
  ctx: Ctx,
  range: { from: string; to: string },
): Promise<CostSummaryDto> {
  requireRead(ctx)
  if (range.to < range.from) throw new Invalid('기간이 거꾸로입니다.')

  const [payments, accruals] = await Promise.all([
    prisma.payment.findMany({
      where: {
        paidAt: { gte: dayToDate(`${range.from}-01`), lt: dayToDate(nextMonthFirst(range.to)) },
      },
      select: { paidAt: true, amountKrw: true },
    }),
    prisma.costAccrual.findMany({
      where: { period: { gte: range.from, lte: range.to } },
      select: { period: true, amountKrw: true, contract: { select: { cycle: true } } },
    }),
  ])

  const byMonth = new Map<string, ReturnType<typeof zero>>()
  const bucket = (period: string) => {
    const got = byMonth.get(period) ?? zero()
    byMonth.set(period, got)
    return got
  }

  for (const p of payments) {
    const b = bucket(monthOf(dayOf(p.paidAt)!))
    b.paid += BigInt(p.amountKrw.toFixed(0))
  }
  for (const a of accruals) {
    const b = bucket(a.period)
    const v = BigInt(a.amountKrw.toFixed(0))
    b.accrued += v
    if (a.contract.cycle === 'ONETIME') b.onetime += v
  }

  const months: MonthCostDto[] = [...byMonth.keys()].sort().map((period) => {
    const b = byMonth.get(period)!
    return {
      period,
      paidKrw: b.paid.toString(),
      accruedKrw: b.accrued.toString(),
      onetimeKrw: b.onetime.toString(),
    }
  })

  const sum = (pick: (m: MonthCostDto) => string) =>
    months.reduce((acc, m) => acc + BigInt(pick(m)), 0n).toString()

  return {
    from: range.from, to: range.to, months,
    totalPaidKrw: sum((m) => m.paidKrw),
    totalAccruedKrw: sum((m) => m.accruedKrw),
    totalOnetimeKrw: sum((m) => m.onetimeKrw),
  }
}

/** 'YYYY-MM' 다음 달 1일. 결제일 범위를 달 단위로 자를 때 쓴다. */
function nextMonthFirst(period: string): string {
  const [y, m] = period.split('-').map(Number)
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`
}

// ── 갱신과 대상별 비용 ────────────────────────────────

/**
 * 갱신이 다가온 계약. 해지·보관된 계약은 넣지 않는다.
 *
 * `coalesce(renewDate, endDate)` 로 묶어 조회하면 **두 인덱스를 모두 못 쓴다.**
 * 조건을 쪼개 `OR` 로 둔다 — 4-A 리뷰에서 확인했다.
 */
export async function listRenewals(ctx: Ctx, withinDays = 60): Promise<RenewalDto[]> {
  requireRead(ctx)
  const today = kstToday()
  const until = addDays(today, withinDays)

  const rows = await prisma.contract.findMany({
    where: {
      terminatedAt: null,
      archivedAt: null,
      OR: [
        { renewDate: { not: null, gte: dayToDate(today), lte: dayToDate(until) } },
        { renewDate: null, endDate: { gte: dayToDate(today), lte: dayToDate(until) } },
      ],
    },
    include: CONTRACT_INCLUDE,
    take: 500,
  })
  const names = await targetNames(ctx, rows)

  return rows
    .map((c) => ({
      contractId: c.id, name: c.name, vendor: c.vendor,
      on: renewOn(c), days: daysBetween(today, renewOn(c)),
      autoRenew: c.autoRenew, targets: toTargets(c, names),
    }))
    .sort((a, b) => a.days - b.days)
}

/** 갱신 건수. 알림이 쓰는 숫자는 목록 상한과 무관해야 한다. */
export async function countRenewals(ctx: Ctx, withinDays = 60): Promise<number> {
  requireRead(ctx)
  const today = kstToday()
  const until = addDays(today, withinDays)
  return prisma.contract.count({
    where: {
      terminatedAt: null,
      archivedAt: null,
      OR: [
        { renewDate: { not: null, gte: dayToDate(today), lte: dayToDate(until) } },
        { renewDate: null, endDate: { gte: dayToDate(today), lte: dayToDate(until) } },
      ],
    },
  })
}

function addDays(day: string, n: number): string {
  const d = dayToDate(day)
  d.setUTCDate(d.getUTCDate() + n)
  return dayOf(d)!
}

/**
 * 대상별 이번 달 비용과 가장 이른 갱신일. 소프트웨어 현황의 열이 쓴다.
 * 일회성 몫은 따로 세어 "매달 나가는 돈" 과 섞이지 않게 한다.
 */
export async function getTargetCosts(
  ctx: Ctx,
  targetIds: string[],
  period = monthOf(kstToday()),
): Promise<Map<string, TargetCostDto>> {
  requireRead(ctx)
  const out = new Map<string, TargetCostDto>()
  if (targetIds.length === 0) return out

  const targets = await prisma.contractTarget.findMany({
    where: { OR: [{ assetId: { in: targetIds } }, { softwareId: { in: targetIds } }] },
    include: {
      contract: {
        select: {
          id: true, cycle: true, renewDate: true, endDate: true,
          terminatedAt: true, archivedAt: true,
          accruals: { where: { period }, select: { amountKrw: true } },
        },
      },
    },
  })

  const today = kstToday()
  for (const t of targets) {
    const key = t.assetId ?? t.softwareId!
    const got = out.get(key) ?? {
      targetId: key, monthlyKrw: '0', onetimeKrw: '0', renewOn: null, renewDays: null,
    }
    const amount = t.contract.accruals.reduce((a, r) => a + BigInt(r.amountKrw.toFixed(0)), 0n)
    if (t.contract.cycle === 'ONETIME') {
      got.onetimeKrw = (BigInt(got.onetimeKrw) + amount).toString()
    } else {
      got.monthlyKrw = (BigInt(got.monthlyKrw) + amount).toString()
    }
    // 끝난 계약의 갱신일은 뜻이 없다.
    if (!t.contract.terminatedAt && !t.contract.archivedAt) {
      const on = renewOn(t.contract)
      if (got.renewOn === null || on < got.renewOn) {
        got.renewOn = on
        got.renewDays = daysBetween(today, on)
      }
    }
    out.set(key, got)
  }
  return out
}
