import { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import {
  canDeleteContract, canManageCost, canSeeCost, canSeeField,
} from '@/core/domain/auth/policy'
import { Conflict, Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import { writeChangeLog } from '@/core/app/record/change-log'
import { money } from '@/core/infra/money'
import { dayOf, dayToDate, daysBetween, isRealDay, kstToday } from '@/core/domain/day'
import { listAssetLabels } from '@/modules/lifecycle/reads'
import { getSoftware, listPlanBriefs, listSoftwareNames } from '@/modules/account/reads'
import type {
  MonthlyCostDto,
  AccrualDto, ContractCycle, ContractRowDto, CostSummaryDto, MonthCostDto,
  PaymentDto, RenewalDto, TargetCostDto, TargetDto, TerminateResultDto, PlanRenewalDto,
} from './dto'
import {
  applyTermination, monthOf, monthsBetween, splitByMonth, splitRemaining, toKrw, pickPlanRenewals,
} from './rules'
import { fields } from './visibility'

/**
 * 계약 · 결제 · 월 환산 · 갱신 — "비용 · 계약" 메뉴와 계약 화면의 읽기. `cost` 조회 권한이다(05-questions X-1).
 * 없는 것과 구분해 응답하지 않는다.
 */
function requireRead(ctx: Ctx) {
  if (!canSeeCost(ctx)) throw new NotFound()
}

/**
 * 소프트웨어 현황 · 상세의 월 비용 칸 — **칸 단위로 판정한다**(05-questions X-1). `cost` 조회 권한이 없어도 최고 관리자가
 * `cost.amount` 를 공개하면 읽는다. 숨김이면 위와 같이 404 다.
 */
function requireAmount(ctx: Ctx) {
  if (!canSeeField(ctx, fields.amount)) throw new NotFound()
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

/** 계약 · 결제 지우기는 `cost` 삭제다(07-permissions, 05-questions X-2). 조회가 없으면 위와 같이 404. */
function requireDelete(ctx: Ctx) {
  if (!canSeeCost(ctx)) throw new NotFound()
  if (!canDeleteContract(ctx)) throw new Forbidden()
}

const MAX_MONEY = 10 ** 12
const CURRENCY = /^[A-Z]{3}$/

/**
 * 고시 환율을 며칠까지 거슬러 쓸지. 공시는 영업일에만 나오므로 주말·공휴일에는
 * 직전 영업일 행을 쓴다. 7일은 설·추석 연휴(최대 5일 + 주말)를 덮는 가장 짧은 길이다.
 * 이보다 오래된 고시만 남아 있으면 수집이 멈춘 것이므로 자동 적용을 포기하고 사람에게 넘긴다.
 */
const FX_MAX_AGE_DAYS = 7

// ── 환율 ──────────────────────────────────────────────

/**
 * 그 날짜에 적용할 환율. 주말·공휴일에는 고시가 없으므로 **직전 영업일 행**을 찾는다.
 *
 * 상한을 두지 않고 찾아 `ageDays` 를 함께 돌려준다 — 화면은 오래된 고시도
 * 날짜와 함께 보여줘야 사람이 판단할 수 있다. **저장 경로가 상한을 본다**
 * (`assertFxForSave`). 수집이 끊기면 1년 전 고시를 조용히 쓰던 길이었다 (4-C 리뷰 높음 6).
 */
export async function findFxRate(
  ctx: Ctx,
  currency: string,
  on: string,
): Promise<{ rate: string; source: string; on: string; ageDays: number } | null> {
  requireRead(ctx)
  if (currency === 'KRW') return null
  const row = await prisma.fxRate.findFirst({
    where: { currency, date: { lte: dayToDate(on) } },
    orderBy: { date: 'desc' },
  })
  if (!row) return null
  const quoted = dayOf(row.date)!
  return {
    rate: row.rate.toString(),
    source: row.source,
    on: quoted,
    ageDays: daysBetween(quoted, on),
  }
}

/**
 * 저장할 때 쓸 환율을 정한다 — 03-flows 13.
 *
 * `fxAuto` 가 켜져 있으면 고시를 가져온다. 7일 넘은 고시만 있으면 **막는다** —
 * 조용히 오래된 환율로 환산하면 금액이 틀린 채 장부에 남는다.
 * 끄면 사람이 적은 값을 쓰고, 비면 막는다.
 */
async function resolveFx(
  ctx: Ctx,
  input: { currency: string; fxAuto: boolean; fxRate?: string | null; fxSource?: string | null },
  baseDay: string,
): Promise<{ fxRate: string | null; fxSource: string | null }> {
  if (input.currency === 'KRW') return { fxRate: null, fxSource: null }

  if (!input.fxAuto) {
    const rate = input.fxRate ?? null
    if (!rate) {
      throw new Invalid('환율 자동 적용을 끄면 환율을 직접 적어야 합니다.')
    }
    return { fxRate: rate, fxSource: input.fxSource ?? null }
  }

  const found = await findFxRate(ctx, input.currency, baseDay)
  if (!found) {
    // 기준일이 시스템 도입 전이면 그 날짜 고시가 아예 없다. 과거 계약을 옮겨 적는
    // 초기 작업에서 늘 걸리므로, 수집기 문제처럼 읽히지 않게 날짜를 함께 적는다.
    throw new Invalid(
      `${baseDay} 이전의 ${input.currency} 고시 환율이 없습니다. ` +
        '자동 적용을 끄고 당시 적용 환율을 직접 적어 주세요.',
    )
  }
  if (found.ageDays > FX_MAX_AGE_DAYS) {
    throw new Invalid(
      `가장 최근 ${input.currency} 고시가 ${found.on} 자로 ${found.ageDays}일 지났습니다. ` +
        '자동 적용을 끄고 직접 적어 주세요.',
    )
  }
  return { fxRate: found.rate, fxSource: `${found.source} ${found.on}` }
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
  const planIds = rows.flatMap((c) => c.targets.map((t) => t.planId).filter((x): x is string => Boolean(x)))
  const [assets, software, plans] = await Promise.all([
    listAssetLabels(ctx, assetIds),
    listSoftwareNames(ctx, swIds),
    listPlanBriefs(ctx, planIds),
  ])
  return { assets, software, plans }
}

function toTargets(
  c: ContractRow,
  names: {
    assets: Map<string, string>
    software: Map<string, string>
    plans: Map<string, { softwareId: string; name: string }>
  },
): TargetDto[] {
  return c.targets.map((t) => {
    if (t.assetId) {
      // 지워진 대상은 외래키가 막으므로 빈 이름은 권한으로 못 읽은 경우다.
      const name = names.assets.get(t.assetId) ?? ''
      return { kind: 'ASSET' as const, targetId: t.assetId, name, planId: null, planName: null, label: name }
    }
    const name = names.software.get(t.softwareId!) ?? ''
    const planName = t.planId ? names.plans.get(t.planId)?.name ?? '' : null
    return {
      kind: 'SOFTWARE' as const, targetId: t.softwareId!, name, planId: t.planId, planName,
      // 플랜 계약은 어느 플랜인지 함께 적는다(screens.md 계약 목록·상세·등록)
      label: planName ? `${name} · ${planName}` : name,
    }
  })
}

/** 갱신 기준일. 없으면 종료일을 쓴다 — 02-data-model. */
function renewOn(c: { renewDate: Date | null; endDate: Date }): string {
  return dayOf(c.renewDate) ?? dayOf(c.endDate)!
}

function toContractDto(
  c: ContractRow,
  names: Awaited<ReturnType<typeof targetNames>>,
  today: string,
): ContractRowDto {
  const live = !c.terminatedAt && !c.archivedAt
  return {
    id: c.id, version: c.version, name: c.name, vendor: c.vendor,
    cycle: c.cycle as ContractCycle,
    amount: c.amount.toString(), currency: c.currency,
    fxAuto: c.fxAuto, fxRate: money(c.fxRate), fxSource: c.fxSource,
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
 * 남긴 행의 금액은 **총액에서 뺀 뒤** 나머지 달에 쪼갠다. 빼지 않으면 그만큼
 * 합계가 계약 금액을 넘는다 (4-C 리뷰 치명 1).
 *
 * 기간이 바뀌어 **새 기간 밖으로 나간** 결제 붙은 행은 지우지도 0 으로 만들지도 않고
 * 그대로 두되 `note` 에 그 사실을 적는다. 나간 돈을 장부에서 지우지 않고 화면이
 * 드러내게 한다 — 해지 때 남긴 달을 다루는 방식과 같다.
 *
 * 같은 트랜잭션 안에서 돈다. 금액만 저장되고 별표가 비는 상태를 만들지 않는다.
 */
async function rebuildAccruals(tx: Prisma.TransactionClient, contractId: string) {
  const c = await tx.contract.findUniqueOrThrow({ where: { id: contractId } })
  const months = monthsBetween(dayOf(c.startDate)!, dayOf(c.endDate)!)
  const krw = toKrw(c.amount.toString(), money(c.fxRate))
  const cut = dayOf(c.terminatedAt)

  // 결제가 붙은 달은 건드리지 않는다. 금액까지 읽어 잔액에서 빼야 한다.
  const kept = await tx.costAccrual.findMany({
    where: { contractId, paymentId: { not: null } },
    select: { id: true, period: true, amountKrw: true },
  })
  const inPeriod = new Set(months)
  const keptInside = kept.filter((k) => inPeriod.has(k.period))
  const keptOutside = kept.filter((k) => !inPeriod.has(k.period))

  const keptPeriods = new Set(keptInside.map((k) => k.period))
  const keptSum = keptInside.reduce((a, k) => a + BigInt(k.amountKrw.toFixed(0)), 0n)

  await tx.costAccrual.deleteMany({ where: { contractId, paymentId: null } })

  // 기간 밖으로 나간 결제 붙은 행에 이유를 적는다. 금액은 그대로 둔다.
  for (const k of keptOutside) {
    await tx.costAccrual.update({
      where: { id: k.id },
      data: { note: `계약 기간 밖 (${dayOf(c.startDate)} ~ ${dayOf(c.endDate)})` },
    })
  }

  const shares = splitRemaining(c.cycle as ContractCycle, krw, months, keptPeriods, keptSum)
  const zeroed = applyTermination(
    months,
    shares.map((v) => v ?? 0n),
    cut,
  )

  const rows = months
    .map((period, i) => ({ period, amountKrw: shares[i] === null ? null : zeroed[i]! }))
    .filter((r): r is { period: string; amountKrw: bigint } => r.amountKrw !== null)
  if (rows.length === 0) return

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
  /**
   * 고시 환율을 자동으로 가져올지. 켜면 `fxRate` 를 무시하고 기준일 고시를 쓴다.
   * 끄면 `fxRate` 를 사람이 적어야 하고, 그 값은 다시 저장해도 덮이지 않는다.
   * 원화 계약은 항상 꺼진 상태로 저장된다.
   */
  fxAuto?: boolean
  fxRate?: string | null
  fxSource?: string | null
  /** 자산 id 와 소프트웨어 id. 둘을 합쳐 하나 이상이어야 한다. */
  assetIds?: string[]
  softwareIds?: string[]
  /**
   * 소프트웨어 id → 그 소프트웨어의 한 플랜. 적은 소프트웨어는 그 플랜만 덮는 계약이 되고,
   * 적지 않은 소프트웨어는 전체를 덮는다(03-flows 13 "플랜별 갱신일"). `softwareIds` 에 없는 열쇠는 받지 않는다.
   */
  planBySoftware?: Record<string, string>
}

function assertContract(input: {
  amount: string; currency: string; startDate: string; endDate: string
  renewDate?: string | null
  fxAuto?: boolean
  fxRate?: string | null
}) {
  // 날짜 양식은 api 의 zod 가 이미 보지만 화면이 service 를 직접 부를 수 있다.
  // dayToDate('2026-02-30') 은 3월 1일로 조용히 굴러간다 (rulebook 07 #21).
  for (const [label, day] of [
    ['시작일', input.startDate],
    ['종료일', input.endDate],
    ['갱신일', input.renewDate ?? null],
  ] as const) {
    if (day !== null && !isRealDay(day)) throw new Invalid(`${label}이 올바른 날짜가 아닙니다.`)
  }

  if (!CURRENCY.test(input.currency)) {
    throw new Invalid('통화는 USD 처럼 세 자리 대문자로 적습니다.')
  }
  const n = Number(input.amount)
  if (!Number.isFinite(n) || n < 0) throw new Invalid('금액을 0 이상으로 적어야 합니다.')
  if (n >= MAX_MONEY) throw new Invalid('금액이 너무 큽니다.')
  if (input.endDate < input.startDate) throw new Invalid('종료일이 시작일보다 이릅니다.')

  /**
   * 자동 적용과 직접 적기는 배타다. 둘을 함께 받으면 어느 값이 쓰였는지
   * 저장한 사람이 알 수 없다. 화면에서도 체크를 끄면 환율 칸이 열린다.
   */
  if (input.fxAuto && input.fxRate) {
    throw new Invalid('환율 자동 적용을 켜 두면 환율을 직접 적을 수 없습니다. 체크를 끄고 적어 주세요.')
  }

  // 환율과 통화는 짝이다. 한쪽만 채워 저장하면 월 환산이 틀린 채 남는다 — 4-C 리뷰 치명 1.
  if (input.currency === 'KRW') {
    if (input.fxRate) throw new Invalid('원화 계약에는 환율을 적지 않습니다.')
    if (input.fxAuto) throw new Invalid('원화 계약에는 환율 자동 적용이 뜻이 없습니다.')
  }
  if (input.fxRate !== undefined && input.fxRate !== null) {
    const r = Number(input.fxRate)
    if (!Number.isFinite(r) || r <= 0) throw new Invalid('환율은 0 보다 커야 합니다.')
  }
}

/**
 * 계약 대상 줄. 플랜은 **그 소프트웨어의 것인지 미리 본다** — 복합 외래키가 DB 에서도 막지만
 * 거기서 막히면 사람이 읽을 문구가 없다(02-data-model contract_target).
 */
async function targetRows(
  ctx: Ctx,
  input: Pick<ContractInput, 'assetIds' | 'softwareIds' | 'planBySoftware'>,
) {
  const assets = [...new Set(input.assetIds ?? [])]
  const software = [...new Set(input.softwareIds ?? [])]
  if (assets.length + software.length === 0) {
    throw new Invalid('계약 대상을 하나 이상 골라야 합니다.')
  }
  const planOf = input.planBySoftware ?? {}
  for (const sw of Object.keys(planOf)) {
    if (!software.includes(sw)) throw new Invalid('플랜은 대상으로 고른 소프트웨어에만 적을 수 있습니다.')
  }
  const plans = await listPlanBriefs(ctx, Object.values(planOf))
  for (const [sw, planId] of Object.entries(planOf)) {
    if (plans.get(planId)?.softwareId !== sw) throw new Invalid('그 소프트웨어의 플랜이 아닙니다.')
  }
  return [
    ...assets.map((assetId) => ({ assetId, softwareId: null, planId: null })),
    ...software.map((softwareId) => ({ assetId: null, softwareId, planId: planOf[softwareId] ?? null })),
  ]
}

export async function createContract(ctx: Ctx, input: ContractInput): Promise<{ id: string }> {
  requireManage(ctx)
  const name = input.name.trim()
  if (!name) throw new Invalid('계약 이름을 입력해야 합니다.')
  assertContract(input)
  const targets = await targetRows(ctx, input)

  // 기준일(갱신일 → 시작일) 환율을 정한다. 원화면 둘 다 null 이다.
  // 환율을 적어 보냈으면 직접 적겠다는 뜻이므로 자동 적용을 끈 것으로 본다.
  const fxAuto = input.currency !== 'KRW' && (input.fxAuto ?? !input.fxRate)
  const { fxRate, fxSource } = await resolveFx(
    ctx,
    { currency: input.currency, fxAuto, fxRate: input.fxRate, fxSource: input.fxSource },
    input.renewDate ?? input.startDate,
  )

  return prisma.$transaction(async (tx) => {
    const row = await tx.contract.create({
      data: {
        name, vendor: input.vendor, cycle: input.cycle,
        amount: new Prisma.Decimal(input.amount), currency: input.currency,
        startDate: dayToDate(input.startDate), endDate: dayToDate(input.endDate),
        renewDate: input.renewDate ? dayToDate(input.renewDate) : null,
        autoRenew: input.autoRenew,
        fxAuto,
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
    // 이력에 넣는 before 에는 조인 결과를 섞지 않는다. 대상은 따로 읽는다.
    const before = await tx.contract.findUnique({ where: { id: input.id } })
    if (!before) throw new NotFound(input.id)
    if (before.archivedAt) throw new Conflict('보관된 계약은 고칠 수 없습니다. 보관을 해제하세요.')

    /**
     * 원화 계약은 `fxAuto` 가 늘 꺼져 있다(DB CHECK). 그래서 원화에서 외화로 바꿀 때
     * 그 값을 물려받으면 수동 모드가 되어 환율을 적지 않으면 막힌다.
     * 원화였으면 등록과 같은 기본을 쓴다 — 환율을 적어 보냈으면 수동, 아니면 자동.
     */
    const fxAutoNext = (input.currency ?? before.currency) !== 'KRW'
      && (input.fxAuto
        ?? (before.currency === 'KRW' ? !input.fxRate : before.fxAuto))
    const merged = {
      amount: input.amount ?? before.amount.toString(),
      currency: input.currency ?? before.currency,
      startDate: input.startDate ?? dayOf(before.startDate)!,
      endDate: input.endDate ?? dayOf(before.endDate)!,
      renewDate: input.renewDate !== undefined ? input.renewDate : dayOf(before.renewDate),
      fxAuto: fxAutoNext,
      fxRate: input.fxRate !== undefined ? input.fxRate : money(before.fxRate),
    }
    assertContract(merged)

    // 환율 기준일은 갱신일, 없으면 시작일이다.
    const baseDay = merged.renewDate ?? merged.startDate
    const beforeBaseDay = dayOf(before.renewDate) ?? dayOf(before.startDate)!

    /**
     * 환율을 다시 정하는 때만 고른다. 이름만 고쳐도 고시를 다시 가져오면
     * 저장할 때마다 환산액이 흔들린다.
     */
    const refetchFx = merged.currency !== before.currency
      || fxAutoNext !== before.fxAuto
      || (fxAutoNext && baseDay !== beforeBaseDay)
      || (!fxAutoNext && input.fxRate !== undefined)

    const fx = merged.currency === 'KRW'
      ? { fxRate: null, fxSource: null }
      : refetchFx
        ? await resolveFx(
            ctx,
            {
              currency: merged.currency,
              fxAuto: fxAutoNext,
              fxRate: merged.fxRate,
              fxSource: input.fxSource !== undefined ? input.fxSource : before.fxSource,
            },
            baseDay,
          )
        : { fxRate: money(before.fxRate), fxSource: before.fxSource }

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
        fxAuto: fxAutoNext,
        fxRate: fx.fxRate ? new Prisma.Decimal(fx.fxRate) : null,
        fxSource: fx.fxSource,
        version: { increment: 1 },
      },
    })
    if (count === 0) throw new Conflict('다른 사람이 먼저 고쳤습니다. 새로 불러온 뒤 다시 저장하세요.')

    // 대상을 보냈으면 통째로 바꾼다. 보내지 않으면 그대로 둔다.
    if (input.assetIds !== undefined || input.softwareIds !== undefined) {
      const targets = await targetRows(ctx, input)
      await tx.contractTarget.deleteMany({ where: { contractId: input.id } })
      await tx.contractTarget.createMany({
        data: targets.map((t) => ({ contractId: input.id, ...t })),
      })
    }

    /**
     * **금액·기간·주기·환율이 바뀐 때만** 월 환산을 다시 만든다.
     * 늘 다시 만들면 손으로 보정한 달이 이름만 고쳐도 규칙값으로 돌아간다 (4-C 리뷰 높음 7).
     */
    const needsRebuild = !before.amount.equals(new Prisma.Decimal(merged.amount))
      || (input.cycle !== undefined && input.cycle !== before.cycle)
      || merged.startDate !== dayOf(before.startDate)!
      || merged.endDate !== dayOf(before.endDate)!
      || fx.fxRate !== money(before.fxRate)
    if (needsRebuild) await rebuildAccruals(tx, input.id)

    const after = await tx.contract.findUnique({ where: { id: input.id } })
    await writeChangeLog(tx, ctx, {
      entity: 'contract', entityId: input.id, type: 'CONTRACT_UPDATE',
      label: `${after!.name} (${after!.amount} ${after!.currency})`,
      action: 'UPDATE', before, after,
    })
  })
}

/**
 * 중도 해지. 해지한 달까지는 받고 **다음 달부터 월 환산을 0 으로** 만든다 — 03-flows 12.
 *
 * 이미 결제가 붙은 달은 0 으로 만들지 않고 남긴다. 그 달에는 실제로 돈이 나갔고,
 * 장부에서 지우면 결제와 환산이 어긋난다. 몇 달이 남았는지 `keptPaid` 로 돌려줘
 * 화면이 "결제가 붙어 남긴 달" 로 드러낸다.
 */
export async function terminateContract(
  ctx: Ctx,
  input: { id: string; version: number; on: string },
): Promise<TerminateResultDto> {
  requireManage(ctx)
  if (!isRealDay(input.on)) throw new Invalid('해지일이 올바른 날짜가 아닙니다.')

  return prisma.$transaction(async (tx) => {
    const before = await tx.contract.findUnique({ where: { id: input.id } })
    if (!before) throw new NotFound(input.id)
    if (before.archivedAt) throw new Conflict('보관된 계약은 해지할 수 없습니다. 보관을 해제하세요.')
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

    /**
     * 실제로 0 이 된 행만 센다. 결제가 붙은 달은 남으므로(03-flows 12) 전부 세면
     * 화면에 틀린 건수가 나간다 — 4-C 리뷰 치명 3.
     */
    const after = await tx.costAccrual.findMany({
      where: { contractId: input.id, period: { gt: monthOf(input.on) } },
      select: { amountKrw: true, paymentId: true },
    })
    const zeroed = after.filter((r) => r.amountKrw.isZero()).length
    const keptPaid = after.filter((r) => !r.amountKrw.isZero() && r.paymentId !== null).length

    await writeChangeLog(tx, ctx, {
      entity: 'contract', entityId: input.id, type: 'CONTRACT_TERMINATE',
      label: before.name, action: 'UPDATE',
      before: { terminatedAt: null },
      after: { terminatedAt: input.on, zeroed, keptPaid },
    })
    return { zeroed, keptPaid }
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
      before: { archived: Boolean(before.archivedAt) }, after: { archived: input.archived },
    })
  })
}

/**
 * 삭제. **결제가 하나도 없을 때만** 지운다 — 그때 월 환산은 결제가 안 붙은 행이므로
 * 함께 지워도 잃을 숫자가 없다 (03-flows 12). 결제가 있으면 해지를 쓴다.
 */
export async function deleteContract(ctx: Ctx, id: string): Promise<void> {
  requireDelete(ctx)
  await prisma.$transaction(async (tx) => {
    const before = await tx.contract.findUnique({ where: { id } })
    if (!before) throw new NotFound(id)

    const payments = await tx.payment.count({ where: { contractId: id } })
    if (payments > 0) {
      throw new Conflict(`결제 기록이 ${payments}건 있어 지울 수 없습니다. 해지 처리를 쓰세요.`)
    }
    const attachments = await tx.attachment.count({ where: { contractId: id } })
    if (attachments > 0) throw new Conflict(`첨부자료가 ${attachments}건 있어 지울 수 없습니다.`)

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
  if (!isRealDay(input.paidAt)) throw new Invalid('결제일이 올바른 날짜가 아닙니다.')
  if (input.period !== undefined && input.period !== null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.period)) {
    throw new Invalid("달은 '2026-03' 처럼 적습니다.")
  }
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

    /**
     * 달을 적었으면 그 월 환산 행에 결제를 맨다. 금액은 건드리지 않는다 —
     * 환산은 관리용 숫자이고 결제는 실제 나간 돈이라 다를 수 있다(03-flows 13).
     *
     * 이미 다른 결제가 매여 있으면 막는다. 덮어쓰면 앞 결제의 "남긴다" 표시가
     * 조용히 풀려 다음 재생성에서 그 행이 사라진다 (4-C 리뷰 중간 19).
     */
    if (input.period) {
      const hit = await tx.costAccrual.findUnique({
        where: { contractId_period: { contractId: input.contractId, period: input.period } },
      })
      if (!hit) throw new Invalid(`${input.period} 은 이 계약의 기간이 아닙니다.`)
      if (hit.paymentId !== null) {
        throw new Conflict(`${input.period} 에는 이미 결제가 매여 있습니다. 그 결제를 고치세요.`)
      }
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
    // 이력에 넣는 before 에는 조인 결과를 섞지 않는다. 계약 이름은 따로 읽는다.
    const before = await tx.payment.findUnique({ where: { id: input.id } })
    if (!before) throw new NotFound(input.id)
    const c = await tx.contract.findUniqueOrThrow({
      where: { id: before.contractId },
      select: { name: true },
    })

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
      label: `${c.name} ${dayOf(after.paidAt)} ${after.amountKrw}`,
      action: 'UPDATE', before, after,
    })
  })
}

/** 삭제. 월 환산이 물고 있으면 DB 가 막는다 — 보존 표시가 조용히 풀리지 않게. */
export async function deletePayment(ctx: Ctx, id: string): Promise<void> {
  requireDelete(ctx)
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
    include: {
      contract: {
        select: {
          name: true, cycle: true, startDate: true, endDate: true, terminatedAt: true,
        },
      },
    },
    orderBy: [{ period: 'asc' }, { contractId: 'asc' }],
    take: 2000,
  })
  return rows.map((r) => ({
    id: r.id, contractId: r.contractId, contractName: r.contract.name,
    cycle: r.contract.cycle as ContractCycle,
    period: r.period, amountKrw: r.amountKrw.toString(),
    paymentId: r.paymentId, note: r.note,
    offRule: offRuleOf(r, r.contract),
  }))
}

/**
 * 규칙이 만든 금액이 아닌 이유. 둘 다 **결제가 붙어 남긴 행**이고, 지우면
 * 나간 돈이 장부에서 사라지므로 남기되 화면이 드러내게 한다.
 */
function offRuleOf(
  row: { period: string; amountKrw: Prisma.Decimal; paymentId: string | null },
  c: { startDate: Date; endDate: Date; terminatedAt: Date | null },
): AccrualDto['offRule'] {
  if (row.paymentId === null) return 'NONE'
  const months = monthsBetween(dayOf(c.startDate)!, dayOf(c.endDate)!)
  if (!months.includes(row.period)) return 'OUTSIDE_PERIOD'
  const cut = dayOf(c.terminatedAt)
  if (cut && row.period > monthOf(cut) && !row.amountKrw.isZero()) return 'AFTER_TERMINATION'
  return 'NONE'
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
    const before = await tx.costAccrual.findUnique({ where: { id: input.id } })
    if (!before) throw new NotFound(input.id)
    const c = await tx.contract.findUniqueOrThrow({
      where: { id: before.contractId },
      select: { name: true },
    })

    const after = await tx.costAccrual.update({
      where: { id: input.id },
      data: { amountKrw: new Prisma.Decimal(input.amountKrw), note },
    })
    await writeChangeLog(tx, ctx, {
      entity: 'cost_accrual', entityId: input.id, type: 'ACCRUAL_ADJUST',
      label: `${c.name} ${before.period}`, action: 'UPDATE', before, after,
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
/**
 * 갱신 창. **지난 갱신일에 하한을 두지 않는다** — 놓친 계약이 알림에서 조용히
 * 사라지면 만료 관리 증적이 비고, 그것이 가장 위험하다 (4-C 리뷰 중간 14).
 * 처리하거나 해지·보관하면 목록에서 빠지므로 무한히 쌓이지 않는다.
 */
function renewalWindow(until: string) {
  return {
    OR: [
      { renewDate: { not: null, lte: dayToDate(until) } },
      { renewDate: null, endDate: { lte: dayToDate(until) } },
    ],
  }
}

export async function listRenewals(ctx: Ctx, withinDays = 60): Promise<RenewalDto[]> {
  requireRead(ctx)
  const today = kstToday()
  const until = addDays(today, withinDays)

  const rows = await prisma.contract.findMany({
    where: { terminatedAt: null, archivedAt: null, ...renewalWindow(until) },
    include: CONTRACT_INCLUDE,
    take: 500,
  })
  const names = await targetNames(ctx, rows)

  return rows
    .map((c) => {
      const on = renewOn(c)
      const days = daysBetween(today, on)
      return {
        contractId: c.id, name: c.name, vendor: c.vendor,
        on, days, overdue: days < 0,
        autoRenew: c.autoRenew, targets: toTargets(c, names),
      }
    })
    .sort((a, b) => a.days - b.days)
}

export async function countRenewals(ctx: Ctx, withinDays = 60): Promise<number> {
  requireRead(ctx)
  const until = addDays(kstToday(), withinDays)
  return prisma.contract.count({
    where: { terminatedAt: null, archivedAt: null, ...renewalWindow(until) },
  })
}

function addDays(day: string, n: number): string {
  const d = dayToDate(day)
  d.setUTCDate(d.getUTCDate() + n)
  return dayOf(d)!
}

/**
 * 소프트웨어 상세의 플랜별 갱신일(03-flows 13 "플랜별 갱신일"). 플랜은 account 의 읽기 창구로 받는다 —
 * license_plan 은 갱신일을 모른다. 계산은 `rules.ts` 의 `pickPlanRenewals` 한 곳.
 */
export async function listPlanRenewals(ctx: Ctx, softwareId: string): Promise<PlanRenewalDto[]> {
  requireRead(ctx)
  const [software, targets] = await Promise.all([
    getSoftware(ctx, softwareId),
    prisma.contractTarget.findMany({
      where: { softwareId },
      select: {
        planId: true,
        contract: { select: { renewDate: true, endDate: true, terminatedAt: true, archivedAt: true } },
      },
    }),
  ])
  const today = kstToday()
  return pickPlanRenewals(
    software.plans.map((p) => ({ id: p.id, name: p.name ?? '—' })),
    targets.map((t) => ({
      planId: t.planId,
      renewOn: renewOn(t.contract),
      // 끝난 계약의 갱신일은 뜻이 없다 — 갱신 목록과 같은 기준.
      live: !t.contract.terminatedAt && !t.contract.archivedAt,
    })),
    (day) => daysBetween(today, day),
  )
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
  requireAmount(ctx)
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
      targetId: key, monthlyKrw: '0', onetimeKrw: '0',
      renewOn: null, renewDays: null, terminatedOn: null,
    }
    const amount = t.contract.accruals.reduce((a, r) => a + BigInt(r.amountKrw.toFixed(0)), 0n)
    if (t.contract.cycle === 'ONETIME') {
      got.onetimeKrw = (BigInt(got.onetimeKrw) + amount).toString()
    } else {
      got.monthlyKrw = (BigInt(got.monthlyKrw) + amount).toString()
    }
    /**
     * 해지일을 가장 최근 것으로 들고 간다. 월 비용이 0 인데 이유가 보이지 않으면
     * 화면에서 "왜 0 인가" 를 알 수 없다 — screens.md 는 `해지 2026-06-30` 을 적게 한다.
     */
    const cut = dayOf(t.contract.terminatedAt)
    if (cut && (got.terminatedOn === null || cut > got.terminatedOn)) {
      got.terminatedOn = cut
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

// ── 월간 내보내기 (단계 8) — evidence 가 reads 로 쓴다 ──

/**
 * 한 달의 계약·비용 — 그달 월 환산이 있거나 그달 결제가 있는 계약(03-flows 15 "계약·비용.csv").
 * 보관한 계약도 넣는다. 보관은 목록에서 치우는 것이지 비용 숫자를 지우는 것이 아니다(03-flows 12).
 */
export async function listMonthlyCosts(ctx: Ctx, period: string): Promise<MonthlyCostDto[]> {
  requireRead(ctx)
  const [accruals, payments] = await Promise.all([
    prisma.costAccrual.findMany({ where: { period } }),
    prisma.payment.findMany({
      where: { paidAt: { gte: dayToDate(`${period}-01`), lt: dayToDate(nextMonthFirst(period)) } },
      select: { contractId: true, amountKrw: true },
    }),
  ])
  const ids = [...new Set([...accruals.map((a) => a.contractId), ...payments.map((p) => p.contractId)])]
  if (ids.length === 0) return []
  const contracts = await prisma.contract.findMany({ where: { id: { in: ids } }, include: CONTRACT_INCLUDE, orderBy: { name: 'asc' } })
  const names = await targetNames(ctx, contracts)
  const today = kstToday()
  const byContract = new Map(accruals.map((a) => [a.contractId, a]))
  const paid = new Map<string, bigint>()
  for (const p of payments) paid.set(p.contractId, (paid.get(p.contractId) ?? 0n) + BigInt(p.amountKrw.toFixed(0)))
  return contracts.map((c) => {
    const a = byContract.get(c.id)
    return {
      contract: toContractDto(c, names, today),
      accrualKrw: a ? a.amountKrw.toFixed(0) : null,
      accrualNote: a?.note ?? null,
      paidKrw: (paid.get(c.id) ?? 0n).toString(),
    }
  })
}
