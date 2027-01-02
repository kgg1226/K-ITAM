import type { UnknownColumn } from '@/core/domain/csv/header'
import { createHash } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { cleanFileName } from '@/core/domain/text-normalize'
import { decodeCsv } from '@/core/domain/csv/decode'
import { CsvError, parseCsv } from '@/core/domain/csv/parse'
import { toCsv } from '@/core/domain/csv/write'
import { prisma } from '@/core/infra/db'
import { fileStore } from '@/core/infra/file-store'
import { ATTACHMENT_REJECTED, attachmentKind } from '@/core/domain/attachment-kind'
import { isFeatureOn } from '@/core/domain/features'
import type { Ctx } from '@/core/domain/auth/ctx'
import {
  canDeleteContract, canManageAccount, canManageCost, canReadSoftware, canSeeCost, canSeeField,
  isHiddenFromReaders,
} from '@/core/domain/auth/policy'
import { Conflict, Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import { writeChangeLog, writeCollectChangeLog, writeSystemChangeLog } from '@/core/app/record/change-log'
import { billFailedFor, cloudAccounts, cloudBillState, cloudEstimateOf, cloudEstimatesOf, cloudBillsOf, collectCloudBills } from '@/core/app/cloud/bill'
import { cloudProvider } from '@/core/app/cloud'
import { accountTail, isAwsAccountId, planBillApply } from '@/core/domain/cloud/bill'
import { money } from '@/core/infra/money'
import { PERIOD_MAX_MONTHS, RENEW_SOON_DAYS, dayOf, dayToDate, daysBetween, isRealDay, kstPeriod, kstToday, periodProblem } from '@/core/domain/day'
import { common } from '@/core/locales/ko'
import { termOf } from '@/core/domain/contract-term'
import { amount, won } from '@/core/domain/money-view'
import { showDate } from '@/core/ui/date'
import { changePurchase, changePurchaseIn } from '@/core/app/asset/purchase'
import { reposIn, unitOfWork } from '@/core/infra/prisma/asset-repo'
import { getAssetPurchase, listAssetChoices, listAssetLabels, listCostAssets, listDepreciationAssets, listPurchaseBlankAssets, listPurchaseImportAssets } from '@/modules/lifecycle/reads'
import { getLeaveAccounts, getSoftware, listPlanBriefs, listPlanCostBasis, listSeatFacts, listSoftwareNames, listSoftwareRaises, type PlanCostBasisDto } from '@/modules/account/reads'
import { chainRaise, companyRaise, expectedRaise, pairRaises, parseRaise, raisedAmount, type ChainContract } from '@/core/domain/raise'
import { changeSoftwareRaiseIn, findSoftwareRaiseRow } from '@/core/app/software/raise'
import { reportManagerAction } from '@/core/app/access/manager'
import { log } from '@/core/infra/log'
import { fromMinor, planMonthlyCost } from '@/core/domain/plan-cost'
import { listCostPeople, type CostPeopleDto } from '@/modules/directory/reads'
import { getClassPath, listClassLives, type ClassLifeDto } from '@/modules/classification/reads'
import type {
  IdlePlanSeatsDto, MonthlyCostDto,
  AccrualDto, ContractCycle, ContractRowDto, CostSummaryDto, MonthCostDto,
  PaymentDto, RenewalDto, TargetCostDto, TargetDto, TerminateResultDto, PlanRenewalDto,
  AssetPurchaseInfoDto, CostExportDto, CostExportRowDto, CostLineDto, CostTabDto, HardwareCardDto, OrgCostDto, SoftwareCardDto, SoftwareFiguresDto, LastContractTermDto,
  SoftwareRenewalsDto, MonthShareDto, MonthCostTrendDto, HardwareFinanceDto, ReplacementCellDto, ContractYearDto, PreviousChoiceDto, ContractAssetChoiceDto, RenewDraftDto, LeaveAccountCostsDto,
  RenewalsFinanceDto, IdleSeatsFinanceDto, TeamCostFinanceDto, ForecastFinanceDto, SoftwareRaiseDto, SoftwareSummaryCostDto,
  PurchaseImportApplyDto, PurchaseImportPreviewDto,
  ContractCloudDto,
  CloudAccountOptionsDto,
  ContractSecurityDto, FxPreviewDto, PlanCompareDto,
} from './dto'
import {
  applyTermination, contractTermKey, monthOf, splitByMonth, splitRemaining, toKrw, pickPlanRenewals,
  accrualMonths, accrualsOffMonths, autoContractMonths, maxContractMonths, validContractMonths, OUTSIDE_NOTE,
  addMonths, allocateSoftware, baseMonthly, byAmountDesc, coversMonth, leasedAssets, minorToText, monthShareRows, monthsBetween, nextSoftwareStart, nextTwelve, percentOf, perHead, purchaseOf,
  sharesAt, softwareOver, splitAcrossTargets, splitPeople, subtreeOf, summarizeHardware, textToMinor, topAndRest, windowLabel,
  coveredAt, extensionMonths, fullMonthlyAt, lastDayOf, partlyCoveredAt, renews, softwarePart, targetCoveredAt, uncoveredPart, type Allocation, type ContractFacts,
  chainOf, makesLoop, renewable, renewDateOf, renewTerm, sharesTarget, yearChange, type ChainLink,
  FX_MAX_AGE_DAYS, fxAged, fxBlockReason, fxLookupDay, type FxQuote, leaveAccountCosts,
  idleSeatCover, idleSeatKrw, idleSeats, monthTrend, byPayPart, planPayPart, teamPayParts, type IdleCoverTarget, type PayPart,
  bookTotals, depreciationAt, disposalLossIn, hardwareBook, replacementEstimate, type BookTotals, type HardwareBookItem, type ReplacementCell,
  byIdleNow, changePct, idleStreak, needsCleanup, periodsBetween, idleMonthKind, recordStart, recordedMonths, renewalMonths,
  cpiRates,
  PURCHASE_IMPORT_COLUMNS, PURCHASE_TEMPLATE_COLUMNS, countPurchaseJudged, judgePurchaseRows, purchaseTemplateFilename, readPurchaseHeader,
  type JudgedPurchaseRow, type PurchaseImportColumn,
  SECURITY_FILE_MAX_BYTES, countVendorSecurity, inheritedSecurity, securityInputError, securityTarget, type SecurityResult, type VendorSecurityCounts,
  excludedPageOf,
  acquiredDayProblem,
} from './rules'
import { ECOS_MONTHS, fetchCpiIndex, type EcosFetch } from './ecos'
import { ko } from './locales/ko'
import { canSeeFinanceHardware, canSeeFinanceSoftware, canSeeForecast, canSeeRaise, canSeeSoftwareAmount, canWritePurchase, fields, raiseWriteOf } from './visibility'
import { partText } from '@/core/infra/text-match'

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

// ── 환율 ──────────────────────────────────────────────

/**
 * 그 날짜에 적용할 환율. 주말·공휴일에는 고시가 없으므로 **직전 영업일 행**을 찾는다.
 * 그 날짜가 오늘보다 뒤면 **오늘까지**의 가장 최근 고시를 찾고 `ageDays` 도 오늘부터 잰다(`fxLookupDay` · `fxAged`,
 * 03-decisions 13-174 ①) — 만들기 · 고치기(`resolveFx`) · 비용 화면 환산(`planCosts`)이 이 한 곳을 쓴다.
 *
 * 상한을 두지 않고 찾아 `ageDays` 를 함께 돌려준다 — 화면은 오래된 고시도
 * 날짜와 함께 보여줘야 사람이 판단할 수 있다. **저장 경로가 상한을 본다**
 * (`fxBlockReason`). 수집이 끊기면 1년 전 고시를 조용히 쓰던 길이었다 (4-C 리뷰 높음 6).
 */
export async function findFxRate(
  ctx: Ctx,
  currency: string,
  on: string,
  today = kstToday(),
): Promise<(FxQuote & { ageDays: number }) | null> {
  requireRead(ctx)
  return lookupFxRate(currency, on, today)
}

/**
 * `findFxRate` 의 찾기만 — 권한은 부르는 쪽이 이미 봤다. 플랜 단가의 원화 환산(`planCosts`)이 쓴다: 그 금액은 `cost.amount` 공개로 보는
 * 사람(비용 조회 권한 없이)에게도 나가므로, 환율 찾기에서 `cost` 조회를 다시 요구하면 외화 플랜 하나에 조각 · 카드가 통째로 실패한다(리뷰 R-94).
 * 환율 자체는 화면으로 나가지 않는다 — 원화로 바꾼 값만 각자의 공개 범위로 나간다.
 */
async function lookupFxRate(currency: string, on: string, today = kstToday()): Promise<(FxQuote & { ageDays: number }) | null> {
  if (currency === 'KRW') return null
  const row = await prisma.fxRate.findFirst({
    where: { currency, date: { lte: dayToDate(fxLookupDay(on, today)) } },
    orderBy: { date: 'desc' },
  })
  if (!row) return null
  return fxAged({ rate: row.rate.toString(), source: row.source, on: dayOf(row.date)! }, on, today)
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
      throw new Invalid('환율 자동 적용을 끄면 환율을 직접 입력해야 합니다.')
    }
    return { fxRate: rate, fxSource: input.fxSource ?? null }
  }

  // 기준일이 앞날이면 오늘까지의 최근 고시 · 상한은 오늘부터(13-174 ①). 기준일이 와도 저절로 다시 가져오지 않는다 — 재저장 규칙 그대로
  const today = kstToday()
  const found = await findFxRate(ctx, input.currency, baseDay, today)
  const blocked = fxBlockReason(input.currency, baseDay, today, found)
  if (blocked !== null || found === null) throw new Invalid(blocked ?? '')
  // 고시일은 실제로 쓴 고시의 날이다(기준일이 아니다)
  return { fxRate: found.rate, fxSource: `${found.source} ${found.on}` }
}

/**
 * 계약 등록 · 수정 화면의 환율 태그 "기준일 · 값"(리뷰 R-305, screens 계약 13-374 ③) — 저장할 때 `resolveFx` 가 쓸 고시를 미리 보인다.
 * 같은 찾기(`findFxRate`) · 같은 막힘 문장(`fxBlockReason`)을 쓴다. 계약을 쓸 수 있는 사람만(그 화면과 같다).
 */
export async function getFxPreview(ctx: Ctx, currency: string, baseDay: string): Promise<FxPreviewDto> {
  requireManage(ctx)
  if (!CURRENCY.test(currency) || currency === 'KRW') throw new Invalid('외화 통화를 세 자리 대문자로 입력하십시오.')
  const today = kstToday()
  const found = await findFxRate(ctx, currency, baseDay, today)
  return {
    baseDay,
    on: found?.on ?? null,
    rate: found?.rate ?? null,
    blocked: fxBlockReason(currency, baseDay, today, found),
  }
}

// ── 계약 조회 ─────────────────────────────────────────

type ContractRow = Prisma.ContractGetPayload<{
  include: { targets: true; _count: { select: { payments: true; renewals: true } } }
}>

const CONTRACT_INCLUDE = {
  targets: true,
  // renewals — 이 계약을 이어 받은 뒤 계약 수(갱신을 처리했는가, 03-decisions 13-169 ②)
  _count: { select: { payments: true, renewals: true } },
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
  security: ContractRowDto['security'] = null,
): ContractRowDto {
  return {
    id: c.id, version: c.version, name: c.name, vendor: c.vendor,
    cycle: c.cycle as ContractCycle,
    amount: c.amount.toString(), currency: c.currency,
    fxAuto: c.fxAuto, fxRate: money(c.fxRate), fxSource: c.fxSource,
    startDate: dayOf(c.startDate)!, endDate: dayOf(c.endDate)!,
    months: c.months,
    renewDate: dayOf(c.renewDate),
    autoRenew: c.autoRenew,
    terminatedAt: dayOf(c.terminatedAt),
    archivedAt: c.archivedAt?.toISOString() ?? null,
    targets: toTargets(c, names),
    paymentCount: c._count.payments,
    // 끝난 계약 · 일회성(13-151) · 갱신한 계약(뒤 계약이 있음, 13-170)의 남은 날은 뜻이 없다 — 갱신 창과 같은 기준(`awaitsRenewal`)
    renewDays: awaitsRenewal(c) ? daysBetween(today, renewOn(c)) : null,
    previousId: c.previousId,
    cloudAccountId: c.cloudAccountId,
    renewed: c._count.renewals > 0,
    security,
  }
}

export type ContractFilter = {
  /** 기본은 보관된 계약을 숨긴다 — 03-flows 12. */
  includeArchived?: boolean
  cycle?: ContractCycle
  /** 여러 개 고른 주기(R-36) — 값이 하나뿐인 줄이라 늘 OR. `cycle` 과 함께 오면 둘 다 걸린다 */
  cycles?: ContractCycle[]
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
      ...(f.cycle ? { cycle: f.cycle } : f.cycles?.length ? { cycle: { in: f.cycles } } : {}),
      ...(f.targetId
        ? { targets: { some: { OR: [{ assetId: f.targetId }, { softwareId: f.targetId }] } } }
        : {}),
      ...(f.q
        ? {
            OR: [
              { name: partText(f.q) },
              { vendor: partText(f.q) },
            ],
          }
        : {}),
    },
    include: CONTRACT_INCLUDE,
    orderBy: [{ endDate: 'desc' }, { name: 'asc' }],
  })
  const names = await targetNames(ctx, rows)
  const today = kstToday()
  const sec = await securityViews(ctx, rows)
  return rows.map((c) => toContractDto(c, names, today, sec.get(c.id) ?? null))
}

export async function getContract(ctx: Ctx, id: string): Promise<ContractRowDto> {
  requireRead(ctx)
  const c = await prisma.contract.findUnique({ where: { id }, include: CONTRACT_INCLUDE })
  if (!c) throw new NotFound(id)
  const sec = await securityViews(ctx, [c])
  return toContractDto(c, await targetNames(ctx, [c]), kstToday(), sec.get(c.id) ?? null)
}

// ── 외부 계약 보안 조항(03-flows 44 · 26, 03-decisions 13-323 · 리뷰 R-275) ─────────────────

const SECURITY_FEATURE = 'vendor-security'
export const securityFeatureOn = (ctx: Ctx) => isFeatureOn(ctx.features, SECURITY_FEATURE)

/** 가장 늦은 기록의 순서 — 확인일이 늦은 것, 같은 날이면 늦게 기록한 것 */
const SECURITY_ORDER = [{ checkedOn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }] satisfies Prisma.ContractSecurityOrderByWithRelationInput[]

type SecurityRow = { id: string; contractId: string; checkedOn: Date; result: SecurityResult; memo: string | null; filename: string | null }
const SECURITY_SELECT = { id: true, contractId: true, checkedOn: true, result: true, memo: true, filename: true } as const

/**
 * 계약마다 가장 늦은 기록 · 갱신 사슬 — 계약 수백 건 · 기록 수백 줄이라 한 번에 읽는다(이어받기는 사슬을 거슬러 가야 해서
 * 보이는 계약만으로는 모자란다). 받은 db 로만 읽는다
 */
async function securityChain(db: Pick<Prisma.TransactionClient, 'contract' | 'contractSecurity'>) {
  const [chain, latest] = await Promise.all([
    db.contract.findMany({ select: { id: true, previousId: true } }),
    db.contractSecurity.findMany({ orderBy: [{ contractId: 'asc' }, ...SECURITY_ORDER], distinct: ['contractId'], select: SECURITY_SELECT }),
  ])
  return {
    prevOf: new Map(chain.map((c) => [c.id, c.previousId])),
    latest: new Map<string, SecurityRow>(latest.map((r) => [r.contractId, r as SecurityRow])),
  }
}

function securityDto(self: string, hit: { record: SecurityRow; from: string } | null): ContractSecurityDto | null {
  if (!hit) return null
  const r = hit.record
  return { id: r.id, contractId: r.contractId, checkedOn: dayOf(r.checkedOn)!, result: r.result, memo: r.memo, filename: r.filename, inherited: hit.from !== self }
}

/** 화면에 보일 보안 조항 — 기능이 꺼졌거나 일회 구매면 싣지 않는다(44 "기능" · "대상") */
async function securityViews(ctx: Ctx, rows: readonly { id: string; cycle: string }[]): Promise<Map<string, ContractRowDto['security']>> {
  const out = new Map<string, ContractRowDto['security']>()
  const targets = rows.filter((c) => securityTarget(c.cycle))
  if (!securityFeatureOn(ctx) || targets.length === 0) return out
  const { prevOf, latest } = await securityChain(prisma)
  for (const c of targets) out.set(c.id, { record: securityDto(c.id, inheritedSecurity(c.id, prevOf, latest)) })
  return out
}

export type ContractSecurityInput = {
  contractId: string
  /** 한국 날짜 `YYYY-MM-DD` */
  checkedOn: string
  result: SecurityResult
  memo?: string | null
  file?: { name: string; bytes: Uint8Array }
}

const SECURITY_ERRORS = {
  day: ko.securityDayShape, future: ko.securityFuture, result: ko.securityResultBad, reason: ko.securityReasonNeeded, memoLong: ko.securityMemoLong,
} as const

/**
 * 보안 조항 기록(44 "기록") — `cost` 수정. 다시 기록하면 새 줄을 더하고 지난 줄은 남긴다. 협약서는 FileStore `contract-security/<id>` 에
 * 먼저 두고, 트랜잭션이 실패하면 지운다(도입 보안 검토와 같은 순서). 일회 구매는 받지 않는다(400)
 */
export async function recordContractSecurity(ctx: Ctx, input: ContractSecurityInput, now: Date = new Date()): Promise<{ id: string }> {
  requireRead(ctx)
  if (!securityFeatureOn(ctx)) throw new NotFound()
  requireManage(ctx)
  const bad = securityInputError(input, kstToday(now))
  if (bad) throw new Invalid(SECURITY_ERRORS[bad])
  const file = input.file
  if (file && file.bytes.byteLength === 0) throw new Invalid(ko.securityEmptyFile)
  if (file && file.bytes.byteLength > SECURITY_FILE_MAX_BYTES) throw new Invalid(ko.securityTooBig)
  const filename = file ? cleanFileName(file.name) : null
  // 업무 문서 형식만 — 확장자와 파일 앞부분이 함께 맞아야 한다(03-flows 16, 13-310). 사유는 나누지 않는다(우회 단서)
  if (file && filename && !attachmentKind(filename, file.bytes)) throw new Invalid(`${ATTACHMENT_REJECTED} · ${filename}`)
  const c = await prisma.contract.findUnique({ where: { id: input.contractId }, select: { id: true, name: true, cycle: true } })
  if (!c) throw new NotFound(input.contractId)
  if (!securityTarget(c.cycle)) throw new Invalid(ko.securityOnetime)
  const memo = input.memo?.trim() || null
  const id = crypto.randomUUID()
  const fileKey = file ? `contract-security/${id}` : null
  if (file && fileKey) await fileStore().put(fileKey, file.bytes, 'application/octet-stream')
  try {
    await prisma.$transaction(async (tx) => {
      await tx.contractSecurity.create({
        data: {
          id, contractId: c.id, checkedOn: dayToDate(input.checkedOn), result: input.result, memo, fileKey, filename,
          size: file?.bytes.byteLength ?? null, createdBy: ctx.userId, createdAt: now,
        },
      })
      await writeChangeLog(tx, ctx, {
        entity: 'contract', entityId: c.id, type: 'CONTRACT_SECURITY', label: c.name, action: 'CREATE',
        after: { checkedOn: input.checkedOn, result: input.result, memo, filename },
      })
    })
  } catch (e) {
    if (fileKey) await fileStore().delete(fileKey).catch(() => {})
    throw e
  }
  return { id }
}

/**
 * 협약서 다운로드 — 절대 규칙 7 의 "첨부 다운로드" 지점(07-permissions "내려받기 지점"). 정책 · 기능을 먼저 묻고, 기록이 주소의 계약
 * 또는 그 계약의 갱신 사슬 앞 계약 것인지 확인한 뒤에 파일을 읽는다(이어받아 보인 협약서). 아니면 없는 것과 같다.
 */
export async function getContractSecurityFile(ctx: Ctx, contractId: string, recordId: string): Promise<{ filename: string; bytes: Uint8Array }> {
  if (!canSeeCost(ctx) || !securityFeatureOn(ctx)) throw new NotFound()
  const row = await prisma.contractSecurity.findUnique({ where: { id: recordId }, select: { contractId: true, fileKey: true, filename: true } })
  if (!row || !row.fileKey) throw new NotFound()
  if (row.contractId !== contractId) {
    // 이어받은 기록만 — 주소의 계약에서 앞으로 거슬러 가 그 기록의 계약을 만나야 한다
    const chain = await prisma.contract.findMany({ select: { id: true, previousId: true } })
    const prevOf = new Map(chain.map((c) => [c.id, c.previousId]))
    const seen = new Set<string>()
    let cur = prevOf.get(contractId) ?? null
    let found = false
    while (cur && !seen.has(cur)) {
      if (cur === row.contractId) { found = true; break }
      seen.add(cur)
      cur = prevOf.get(cur) ?? null
    }
    if (!found) throw new NotFound()
  }
  const bytes = await fileStore().get(row.fileKey)
  if (!bytes) throw new NotFound()
  return { filename: row.filename ?? 'file', bytes }
}

/**
 * 정기 점검 "외부자 보안 이행 점검" 건수(04-architecture `checkCounts`, 03-flows 26) — 받은 `tx` 로만. 해지 · 보관 · 갱신 여부와
 * 이어받은 결과 · 확인일로 나눈다
 */
export async function countVendorSecurityTx(tx: Prisma.TransactionClient, today: string = kstToday()): Promise<VendorSecurityCounts> {
  const [rows, { prevOf, latest }] = await Promise.all([
    tx.contract.findMany({ select: { id: true, cycle: true, terminatedAt: true, archivedAt: true, _count: { select: { renewals: true } } } }),
    securityChain(tx),
  ])
  return countVendorSecurity(rows.map((c) => {
    const hit = inheritedSecurity(c.id, prevOf, latest)
    return {
      cycle: c.cycle, terminatedAt: c.terminatedAt, archivedAt: c.archivedAt, renewed: c._count.renewals > 0,
      status: hit ? hit.record.result : 'UNRECORDED', checkedOn: hit ? dayOf(hit.record.checkedOn)! : null,
    }
  }), today)
}

/** 정기 점검 대상이 있는가(04-architecture `checkTargets`) — 유효 계약이 하나라도 있으면 */
export async function countLiveSecurityContracts(): Promise<number> {
  return prisma.contract.count({ where: { cycle: { not: 'ONETIME' }, terminatedAt: null, archivedAt: null, renewals: { none: {} } } })
}

/**
 * 업체 이름 제안(04-architecture `vendorNames`, 03-flows 45 · 리뷰 R-276) — 계약에 등록된 업체 이름(중복 없이, 가나다순). 계약을 볼 수 없는 사람
 * (`cost` 조회 없음)에게는 빈 목록 — 업체 이름은 계약 화면에서만 보이는 값이다
 */
export async function listVendorNames(ctx: Ctx): Promise<string[]> {
  if (!canSeeCost(ctx)) return []
  const rows = await prisma.contract.findMany({ where: { vendor: { not: '' } }, distinct: ['vendor'], select: { vendor: true }, take: 500 })
  return [...new Set(rows.map((r) => (r.vendor ?? '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'))
}

// ── 갱신 사슬(03-decisions 13-166, 리뷰 R-72) ─────────────────────

const TARGET_REF = { select: { assetId: true, softwareId: true, planId: true } } as const

/**
 * 갱신 등록 화면에 채울 값(`/contracts/new?renewFrom=<id>`, screens 계약 "갱신 · 연도별 비용"). **계약을 만들 수 있는 사람만**(비용 수정) —
 * 조회만 있으면 403, 조회도 없으면 404. 없는 계약 · 갱신이 없는 계약(일회성 · 해지)은 404 — 빈 등록 화면으로 열지 않는다.
 * 채우는 칸은 화면 문서가 적은 것만(대상 · 이름 · 거래처 · 주기 · 금액 · 통화 · 자동 갱신 · 기간 · 개월 수). 앞 계약은 읽기만 한다.
 */
export async function getRenewDraft(ctx: Ctx, id: string): Promise<RenewDraftDto> {
  requireManage(ctx)
  const c = await prisma.contract.findUnique({ where: { id }, include: CONTRACT_INCLUDE })
  if (!c) throw new NotFound(id)
  const prev = {
    id: c.id, name: c.name, startDate: dayOf(c.startDate)!, endDate: dayOf(c.endDate)!,
    amount: c.amount.toString(), currency: c.currency,
  }
  if (!renewable({ cycle: c.cycle, terminatedAt: dayOf(c.terminatedAt), renewed: c._count.renewals > 0 })) throw new NotFound(id)
  const targets = toTargets(c, await targetNames(ctx, [c]))
  const term = renewTerm({ startDate: prev.startDate, endDate: prev.endDate, months: c.months })
  return {
    previous: prev,
    name: c.name, vendor: c.vendor, cycle: c.cycle as ContractCycle,
    amount: prev.amount, currency: c.currency, autoRenew: c.autoRenew,
    ...term,
    // 갱신일은 앞 계약의 간격을 잇는다. 환율은 잇지 않는다 — 화면이 자동 적용으로 연다(13-174 ②)
    renewDate: renewDateOf({ endDate: prev.endDate, renewDate: dayOf(c.renewDate) }, term.endDate),
    softwareIds: targets.filter((t) => t.kind === 'SOFTWARE').map((t) => t.targetId),
    planBySoftware: Object.fromEntries(targets.filter((t) => t.kind === 'SOFTWARE' && t.planId).map((t) => [t.targetId, t.planId!])),
    assets: targets.filter((t) => t.kind === 'ASSET').map((t) => ({ id: t.targetId, name: t.name })),
  }
}

/**
 * 수정 화면 "이전 계약" 고르기 칸의 선택지(screens 계약 "갱신 · 연도별 비용") — **같은 대상의 계약만**, 자기 자신과 자기 뒤 계약(고르면
 * 고리가 되는 것)은 뺀다. 시작일이 늦은 것이 위. 계약을 고칠 수 있는 사람만. 저장할 때 service 가 다시 본다(`assertPrevious`).
 */
export async function listPreviousChoices(ctx: Ctx, id: string): Promise<PreviousChoiceDto[]> {
  requireManage(ctx)
  const self = await prisma.contract.findUnique({ where: { id }, select: { targets: TARGET_REF } })
  if (!self) throw new NotFound(id)
  const assetIds = self.targets.flatMap((t) => (t.assetId ? [t.assetId] : []))
  const softwareIds = self.targets.flatMap((t) => (t.softwareId ? [t.softwareId] : []))
  const [rows, links] = await Promise.all([
    prisma.contract.findMany({
      where: {
        id: { not: id },
        targets: { some: { OR: [{ assetId: { in: assetIds } }, { softwareId: { in: softwareIds } }] } },
      },
      select: { id: true, name: true, startDate: true, endDate: true, targets: TARGET_REF },
      orderBy: [{ startDate: 'desc' }, { name: 'asc' }],
      take: 200,
    }),
    prisma.contract.findMany({ select: { id: true, previousId: true } }),
  ])
  const lookup = new Map(links.map((l) => [l.id, l.previousId]))
  return rows
    .filter((r) => sharesTarget(self.targets, r.targets) && !makesLoop(id, r.id, lookup))
    .map((r) => ({ id: r.id, name: r.name, startDate: dayOf(r.startDate)!, endDate: dayOf(r.endDate)! }))
}

/**
 * 계약 상세 "연도별 비용"(screens 계약 "갱신 · 연도별 비용", 03-decisions 13-166 ③) — `id` 가 든 갱신 사슬 전체(앞 · 뒤 모두)를 오래된 순으로.
 * 금액은 원화(외화는 그 계약의 `fxRate` — 월 환산과 같은 `toKrw`), 전년 대비 % 는 바로 앞 줄과 견준다(앞 줄 없으면 null).
 * 사슬은 앞 계약 칸을 따라 거슬러 가고, 맨 앞에서 뒤 계약들을 차례로 읽는다 — 사슬 길이만큼만 읽는다. 비용 조회 권한.
 * `cost/reads.ts` 로 연다 — 재무 숫자 "마"(내년 예상 금액)를 고르면 같은 함수를 쓴다.
 */
export async function listContractYears(ctx: Ctx, id: string): Promise<ContractYearDto[]> {
  requireRead(ctx)
  const select = {
    id: true, name: true, previousId: true, startDate: true, endDate: true, createdAt: true,
    amount: true, fxRate: true, cycle: true,
  } as const
  type Row = Prisma.ContractGetPayload<{ select: typeof select }>
  const got = new Map<string, Row>()
  const first = await prisma.contract.findUnique({ where: { id }, select })
  if (!first) throw new NotFound(id)
  got.set(first.id, first)
  // 맨 앞까지 거슬러 간다
  let head = first
  while (head.previousId && !got.has(head.previousId)) {
    const p = await prisma.contract.findUnique({ where: { id: head.previousId }, select })
    if (!p) break
    got.set(p.id, p)
    head = p
  }
  // 맨 앞에서 뒤 계약들을 읽는다(갈래 포함). 거슬러 오며 이미 읽은 계약도 그 뒤를 다시 펼친다 — 펼친 것만 건너뛴다
  const expanded = new Set<string>()
  let frontier = [head.id]
  while (frontier.length) {
    for (const f of frontier) expanded.add(f)
    const next = await prisma.contract.findMany({ where: { previousId: { in: frontier } }, select })
    for (const r of next) got.set(r.id, r)
    frontier = next.map((r) => r.id).filter((x) => !expanded.has(x))
  }
  const links: ChainLink[] = [...got.values()].map((r) => ({
    id: r.id, previousId: r.previousId, startDate: dayOf(r.startDate)!, createdAt: r.createdAt.getTime(),
  }))
  // 전년 대비는 주기가 같은 바로 앞 줄과만(13-174 ⑤)
  let before: { cycle: ContractCycle; krw: bigint } | null = null
  return chainOf(links, id).map((l) => {
    const r = got.get(l.id)!
    const krw = BigInt(toKrw(r.amount.toString(), money(r.fxRate)))
    const cur = { cycle: r.cycle as ContractCycle, krw }
    const row: ContractYearDto = {
      id: r.id, name: r.name, year: Number(l.startDate.slice(0, 4)), startDate: l.startDate, endDate: dayOf(r.endDate)!,
      amountKrw: krw.toString(), cycle: cur.cycle, changePct: yearChange(before, cur),
    }
    before = cur
    return row
  })
}

// ── 월 환산 ───────────────────────────────────────────

/**
 * 계약 기간 전체의 월 환산을 만든다. **결제가 붙은 행은 남긴다** —
 * 이미 회계와 맞춰 둔 숫자를 지우지 않는다(step-4 함정 5).
 *
 * 남긴 행의 금액은 **총액에서 뺀 뒤** 나머지 달에 쪼갠다. 빼지 않으면 그만큼
 * 합계가 계약 금액을 넘는다 (4-C 리뷰 치명 1).
 *
 * 기간 · 계약 개월 수가 바뀌어 **새 기간 밖으로 나간** 결제 붙은 행은 지우지도 0 으로 만들지도 않고
 * 그대로 두되 `note` 에 그 사실을 적는다. 나간 돈을 장부에서 지우지 않고 화면이
 * 드러내게 한다 — 해지 때 남긴 달을 다루는 방식과 같다.
 *
 * 같은 트랜잭션 안에서 돈다. 금액만 저장되고 별표가 비는 상태를 만들지 않는다.
 */
async function rebuildAccruals(tx: Prisma.TransactionClient, contractId: string) {
  const c = await tx.contract.findUniqueOrThrow({ where: { id: contractId } })
  // 시작 달부터 계약 개월 수만큼(03-decisions 13-1, R-34) — 종료일이 속한 달까지 세지 않는다
  const months = accrualMonths(dayOf(c.startDate)!, c.months)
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
      data: { note: `${OUTSIDE_NOTE} (${dayOf(c.startDate)} ~ ${dayOf(c.endDate)})` },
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
  /**
   * 계약 개월 수 — 월 환산을 나누는 수(03-decisions 13-1). 비우면 날짜로 센 자동값(`autoContractMonths`)이다.
   * 고칠 때 비우면 날짜를 바꾼 경우에만 자동값으로 다시 채우고, 아니면 그대로 둔다.
   */
  months?: number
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
  /**
   * 이 계약이 이어 받은 앞 계약 — 갱신 사슬(03-decisions 13-166, 리뷰 R-72). 등록은 "갱신" 단추로 연 화면이 보내고, 수정은 "이전 계약"
   * 고르기 칸이 보낸다(null 이면 사슬에서 뺀다). 고칠 때 보내지 않으면 그대로 둔다. 같은 대상 · 자기 자신 아님 · 고리 없음을 본다(409).
   */
  previousId?: string | null
  /**
   * 연동 계정 — AWS 계정 ID 12자리(03-flows 38 · 03-decisions 13-344 · 리뷰 R-288). 월 단위 계약만, 한 계정은 한 계약에만(409).
   * 고칠 때 보내지 않으면 그대로, null 이면 끊는다. 끊어도 이미 들어간 금액은 그대로 둔다
   */
  cloudAccountId?: string | null
}

/** 연동 계정 확인 — 꼴(12자리) · 월 단위 계약만. 겹침은 DB 유일 제약이 막고 `cloudAccountTaken` 으로 바꾼다 */
function assertCloudAccount(cloudAccountId: string | null | undefined, cycle: ContractCycle): void {
  if (!cloudAccountId) return
  if (!isAwsAccountId(cloudAccountId)) throw new Invalid(ko.cloudAccountForm)
  if (cycle !== 'MONTHLY') throw new Invalid(ko.cloudAccountMonthly)
}

/** 같은 계정을 다른 계약이 이미 쓴다 — `contract.cloud_account_id` 유일 제약 위반만 409 로 */
function cloudAccountTaken(e: unknown): never {
  // 드라이버 어댑터를 쓰면 제약 이름이 `meta.target` 이 아니라 안쪽 원인에 실린다 — meta 전체에서 칸 이름을 찾는다
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002' && /cloud_?account_?id/i.test(JSON.stringify(e.meta ?? {}))) {
    throw new Conflict(ko.cloudAccountTaken)
  }
  throw e
}

function assertContract(input: {
  amount: string; currency: string; startDate: string; endDate: string
  months: number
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
    throw new Invalid('통화는 USD 처럼 세 자리 대문자로 입력하십시오.')
  }
  const n = Number(input.amount)
  if (!Number.isFinite(n) || n < 0) throw new Invalid('금액을 0 이상으로 입력해야 합니다.')
  if (n >= MAX_MONEY) throw new Invalid('금액이 너무 큽니다.')
  if (input.endDate < input.startDate) throw new Invalid('종료일이 시작일보다 이릅니다.')
  // 1,200개월(100년) 상한 — 전달된 값과 날짜로 계산한 값 둘 다(13-425 ③ · 리뷰 R-382). 날짜가 걸친 달 수를 세기 전에 본다 —
  // 상한이 없으면 9999/12/31 같은 종료일에서 월간 비용 행을 수만 개 만들다가 트랜잭션 시간 초과로 실패한다
  if (input.months > PERIOD_MAX_MONTHS || autoContractMonths(input.startDate, input.endDate) > PERIOD_MAX_MONTHS) {
    throw new Invalid(ko.contractTooLong)
  }
  // 1 이상, 날짜가 걸친 달 수 이하(03-decisions 13-1). DB CHECK 는 1 이상만 본다 — 상한은 날짜에 달려 여기서 본다
  if (!validContractMonths(input.months, input.startDate, input.endDate)) {
    throw new Invalid(ko.monthsRange(maxContractMonths(input.startDate, input.endDate)))
  }

  /**
   * 자동 적용과 직접 적기는 배타다. 둘을 함께 받으면 어느 값이 쓰였는지
   * 저장한 사람이 알 수 없다. 화면에서도 체크를 끄면 환율 칸이 열린다.
   */
  if (input.fxAuto && input.fxRate) {
    throw new Invalid('환율 자동 적용을 켜 두면 환율을 직접 입력할 수 없습니다. 체크를 끄고 입력하십시오.')
  }

  // 환율과 통화는 짝이다. 한쪽만 채워 저장하면 월 환산이 틀린 채 남는다 — 4-C 리뷰 치명 1.
  if (input.currency === 'KRW') {
    if (input.fxRate) throw new Invalid('원화 계약에는 환율을 입력하지 않습니다.')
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
    throw new Invalid('계약 대상을 하나 이상 선택해야 합니다.')
  }
  const planOf = input.planBySoftware ?? {}
  for (const sw of Object.keys(planOf)) {
    if (!software.includes(sw)) throw new Invalid('플랜은 대상으로 선택한 소프트웨어에만 입력할 수 있습니다.')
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

/** 계약 등록 · 수정의 "자산 연결" 후보(03-decisions 13-415 · 리뷰 R-370) — 최대 20건. 비용 수정 권한이 있어야 한다 */
export async function listContractAssetChoices(ctx: Ctx, q: string): Promise<ContractAssetChoiceDto[]> {
  requireManage(ctx)
  const rows = await listAssetChoices(ctx, q, 20, { forContract: true })
  return rows.map((r) => ({ id: r.id, name: r.name, code: r.assetNo, orgName: r.sub, status: 'ACTIVE' as const }))
}

type TargetRef = { assetId: string | null; softwareId: string | null; planId: string | null }

/**
 * 갱신 사슬의 앞 계약을 확인한다(02-data-model `contract.previousId`, 03-decisions 13-166, 리뷰 R-72) — 있고, 자기 자신이 아니고,
 * **같은 대상**(대상 줄이 하나 이상 같다 — `sharesTarget`)이고, 이으면 **고리**가 생기지 않는다. 어긋나면 409 와 화면 문구.
 * `self` 는 고치는 계약의 id(등록이면 null — 새 계약을 가리키는 계약이 없으니 고리가 생기지 않는다). 저장과 같은 트랜잭션에서 읽는다.
 */
async function assertPrevious(tx: Prisma.TransactionClient, self: string | null, previousId: string, targets: readonly TargetRef[]) {
  if (self === previousId) throw new Conflict(ko.previousSelf)
  const prev = await tx.contract.findUnique({
    where: { id: previousId },
    select: { targets: { select: { assetId: true, softwareId: true, planId: true } } },
  })
  if (!prev) throw new Conflict(ko.previousGone)
  if (!sharesTarget(targets, prev.targets)) throw new Conflict(ko.previousOtherTarget)
  if (self) {
    // 계약 수는 수백 건이다 — 앞 계약 칸만 한 번에 읽어 거슬러 간다
    const links = await tx.contract.findMany({ select: { id: true, previousId: true } })
    if (makesLoop(self, previousId, new Map(links.map((l) => [l.id, l.previousId])))) throw new Conflict(ko.previousLoop)
  }
}

export async function createContract(ctx: Ctx, input: ContractInput): Promise<{ id: string }> {
  requireManage(ctx)
  const name = input.name.trim()
  if (!name) throw new Invalid('계약 이름을 입력해야 합니다.')
  const months = input.months ?? autoContractMonths(input.startDate, input.endDate)
  assertContract({ ...input, months })
  assertCloudAccount(input.cloudAccountId, input.cycle)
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
    // 갱신 — 앞 계약을 같은 트랜잭션에서 확인한다. 앞 계약은 바꾸지 않는다(13-166 ①)
    if (input.previousId) await assertPrevious(tx, null, input.previousId, targets)
    const row = await tx.contract.create({
      data: {
        previousId: input.previousId ?? null,
        cloudAccountId: input.cloudAccountId ?? null,
        name, vendor: input.vendor, cycle: input.cycle,
        amount: new Prisma.Decimal(input.amount), currency: input.currency,
        startDate: dayToDate(input.startDate), endDate: dayToDate(input.endDate),
        months,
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
      label: `${row.name} (${amount(row.amount.toString(), row.currency)})`, action: 'CREATE', after: row,
    })
    return { id: row.id }
  }).catch(cloudAccountTaken)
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
    if (before.archivedAt) throw new Conflict('보관된 계약은 수정할 수 없습니다. 보관을 해제하십시오.')

    /**
     * 원화 계약은 `fxAuto` 가 늘 꺼져 있다(DB CHECK). 그래서 원화에서 외화로 바꿀 때
     * 그 값을 물려받으면 수동 모드가 되어 환율을 적지 않으면 막힌다.
     * 원화였으면 등록과 같은 기본을 쓴다 — 환율을 적어 보냈으면 수동, 아니면 자동.
     */
    const fxAutoNext = (input.currency ?? before.currency) !== 'KRW'
      && (input.fxAuto
        ?? (before.currency === 'KRW' ? !input.fxRate : before.fxAuto))
    const startDate = input.startDate ?? dayOf(before.startDate)!
    const endDate = input.endDate ?? dayOf(before.endDate)!
    const datesMoved = startDate !== dayOf(before.startDate) || endDate !== dayOf(before.endDate)
    const merged = {
      amount: input.amount ?? before.amount.toString(),
      currency: input.currency ?? before.currency,
      startDate,
      endDate,
      // 보내지 않았으면 — 날짜가 바뀌었을 때만 자동값으로 다시 채운다(화면과 같은 규칙, 02-data-model `contract.months`)
      months: input.months ?? (datesMoved ? autoContractMonths(startDate, endDate) : before.months),
      renewDate: input.renewDate !== undefined ? input.renewDate : dayOf(before.renewDate),
      fxAuto: fxAutoNext,
      // 자동 적용이면 저장된 환율은 고시에서 온 값이라 "직접 적은 값" 으로 넘기지 않는다 — 넘기면 자동 적용 · 직접 적기 배타 검사에
      // 걸려 화면(자동 적용이면 환율 칸을 보내지 않는다)에서 고칠 수 없다(03-flows 13 "재저장하면"). 환율을 다시 정하지 않으면 아래에서 그대로 둔다
      fxRate: input.fxRate !== undefined ? input.fxRate : fxAutoNext ? null : money(before.fxRate),
    }
    assertContract(merged)
    const cloudAccountId = input.cloudAccountId !== undefined ? input.cloudAccountId : before.cloudAccountId
    if (input.cloudAccountId !== undefined || input.cycle !== undefined) {
      assertCloudAccount(cloudAccountId, (input.cycle ?? before.cycle) as ContractCycle)
    }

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

    // 갱신 사슬(리뷰 R-72) — 앞 계약을 바꾸거나 대상을 바꾸면 앞 · 뒤 계약이 여전히 같은 대상인지 본다
    const targetsSent = input.assetIds !== undefined || input.softwareIds !== undefined
    const nextTargets = targetsSent
      ? await targetRows(ctx, input)
      : await tx.contractTarget.findMany({ where: { contractId: input.id }, select: { assetId: true, softwareId: true, planId: true } })
    const previousId = input.previousId !== undefined ? input.previousId : before.previousId
    if (previousId && (input.previousId !== undefined || targetsSent)) {
      await assertPrevious(tx, input.id, previousId, nextTargets)
    }
    if (targetsSent) {
      const renewals = await tx.contract.findMany({
        where: { previousId: input.id },
        select: { targets: { select: { assetId: true, softwareId: true, planId: true } } },
      })
      if (renewals.some((r) => !sharesTarget(nextTargets, r.targets))) throw new Conflict(ko.renewalOtherTarget)
    }

    const { count } = await tx.contract.updateMany({
      where: { id: input.id, version: input.version },
      data: {
        ...(input.previousId !== undefined ? { previousId: input.previousId } : {}),
        ...(input.cloudAccountId !== undefined ? { cloudAccountId: input.cloudAccountId } : {}),
        ...(name !== undefined ? { name } : {}),
        ...(input.vendor !== undefined ? { vendor: input.vendor } : {}),
        ...(input.cycle !== undefined ? { cycle: input.cycle } : {}),
        ...(input.amount !== undefined ? { amount: new Prisma.Decimal(input.amount) } : {}),
        ...(input.currency !== undefined ? { currency: input.currency } : {}),
        ...(input.startDate !== undefined ? { startDate: dayToDate(input.startDate) } : {}),
        ...(input.endDate !== undefined ? { endDate: dayToDate(input.endDate) } : {}),
        months: merged.months,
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
    if (count === 0) throw new Conflict(ko.stale)

    // 대상을 보냈으면 통째로 바꾼다. 보내지 않으면 그대로 둔다.
    if (targetsSent) {
      await tx.contractTarget.deleteMany({ where: { contractId: input.id } })
      await tx.contractTarget.createMany({
        data: nextTargets.map((t) => ({ contractId: input.id, ...t })),
      })
    }

    /**
     * **금액·기간·계약 개월 수·주기·환율이 바뀐 때만** 월 환산을 다시 만든다(03-flows 12).
     * 늘 다시 만들면 손으로 보정한 달이 이름만 고쳐도 규칙값으로 돌아간다 (4-C 리뷰 높음 7).
     */
    const needsRebuild = !before.amount.equals(new Prisma.Decimal(merged.amount))
      || (input.cycle !== undefined && input.cycle !== before.cycle)
      || datesMoved
      || merged.months !== before.months
      || fx.fxRate !== money(before.fxRate)
    if (needsRebuild) await rebuildAccruals(tx, input.id)

    const after = await tx.contract.findUnique({ where: { id: input.id } })
    await writeChangeLog(tx, ctx, {
      entity: 'contract', entityId: input.id, type: 'CONTRACT_UPDATE',
      label: `${after!.name} (${amount(after!.amount.toString(), after!.currency)})`,
      action: 'UPDATE', before, after,
    })
  }).catch(cloudAccountTaken)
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
    if (before.archivedAt) throw new Conflict('보관된 계약은 해지할 수 없습니다. 보관을 해제하십시오.')
    if (before.terminatedAt) throw new Conflict('이미 해지된 계약입니다.')
    if (input.on < dayOf(before.startDate)!) {
      throw new Invalid('해지일이 계약 시작일보다 이릅니다.')
    }

    const { count } = await tx.contract.updateMany({
      where: { id: input.id, version: input.version },
      data: { terminatedAt: dayToDate(input.on), version: { increment: 1 } },
    })
    if (count === 0) throw new Conflict(ko.stale)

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
    if (count === 0) throw new Conflict(ko.stale)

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
  let secFiles: string[] = []
  await prisma.$transaction(async (tx) => {
    const before = await tx.contract.findUnique({ where: { id } })
    if (!before) throw new NotFound(id)

    const payments = await tx.payment.count({ where: { contractId: id } })
    if (payments > 0) {
      throw new Conflict(`결제 기록이 ${payments}건 있어 삭제할 수 없습니다. 해지 처리를 쓰십시오.`)
    }
    const attachments = await tx.attachment.count({ where: { contractId: id } })
    if (attachments > 0) throw new Conflict(`첨부자료가 ${attachments}건 있어 삭제할 수 없습니다.`)

    // 보안 조항 기록은 계약과 함께 지운다(03-flows 44 "지움") — 파일은 커밋 뒤에 지운다
    const secs = await tx.contractSecurity.findMany({ where: { contractId: id }, select: { fileKey: true } })
    secFiles = secs.flatMap((r) => (r.fileKey ? [r.fileKey] : []))
    await tx.contractSecurity.deleteMany({ where: { contractId: id } })
    await tx.contract.delete({ where: { id } })
    await writeChangeLog(tx, ctx, {
      entity: 'contract', entityId: id, type: 'CONTRACT_DELETE',
      label: before.name, action: 'DELETE', before,
    })
  })
  for (const k of secFiles) await fileStore().delete(k).catch((e) => { log.warn({ err: e }, 'contract security file delete failed') })
}

// ── 계약 개월 수로 다시 만들기 (리뷰 R-34, 한 번 돌림) ─────────────────
// 마이그레이션 `20261127040000_contract_months` 가 이미 있는 계약의 `months` 를 자동값으로 채웠다. 월 환산은 예전 규칙
// (시작 달 ~ 종료일이 속한 달)으로 만든 채 남아 있으므로, 달이 어긋나는 계약만 골라 03-flows 12 와 같은 함수로 다시 만든다.
// `scripts/contract-months-rebuild.ts` 가 부른다 — DB 에 SQL 을 직접 치지 않는다(절대 규칙 10).

export type StaleMonthsDto = { id: string; name: string; from: number; to: number }

/** 월 환산의 달이 계약 개월 수와 어긋나는 계약. `from` 은 지금 있는 월 환산의 달 수, `to` 는 계약 개월 수다. */
export async function listStaleMonthContracts(ctx: Ctx): Promise<StaleMonthsDto[]> {
  requireManage(ctx)
  const rows = await prisma.contract.findMany({
    select: {
      id: true, name: true, startDate: true, months: true,
      accruals: { select: { period: true, paymentId: true, note: true } },
    },
    orderBy: { name: 'asc' },
  })
  return rows
    .filter((c) => accrualsOffMonths(
      accrualMonths(dayOf(c.startDate)!, c.months),
      c.accruals.map((a) => ({ period: a.period, paid: a.paymentId !== null, note: a.note })),
    ))
    .map((c) => ({ id: c.id, name: c.name, from: new Set(c.accruals.map((a) => a.period)).size, to: c.months }))
}

/**
 * 한 계약의 월 환산을 계약 개월 수로 다시 만든다 — **결제가 붙은 달은 남긴다**(03-flows 12 와 같은 `rebuildAccruals`).
 * 이미 맞으면 아무것도 하지 않고 `false` 다. 사람이 누른 것이 아니라 이력은 `source = system` 으로 남긴다.
 */
export async function rebuildStaleMonths(ctx: Ctx, id: string): Promise<boolean> {
  requireManage(ctx)
  return prisma.$transaction(async (tx) => {
    const c = await tx.contract.findUnique({
      where: { id },
      select: { name: true, startDate: true, months: true, accruals: { select: { period: true, paymentId: true, note: true } } },
    })
    if (!c) throw new NotFound(id)
    const rows = c.accruals.map((a) => ({ period: a.period, paid: a.paymentId !== null, note: a.note }))
    if (!accrualsOffMonths(accrualMonths(dayOf(c.startDate)!, c.months), rows)) return false

    await rebuildAccruals(tx, id)
    await writeSystemChangeLog(tx, {
      entity: 'contract', entityId: id, type: 'CONTRACT_UPDATE', label: c.name, action: 'UPDATE',
      before: { accrualMonths: new Set(rows.map((r) => r.period)).size },
      after: { accrualMonths: c.months, reason: '계약 개월 수로 월간 비용을 다시 만듦' },
    })
    return true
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
    throw new Invalid("월은 '2026/03' 처럼 입력하십시오.")
  }
  const n = Number(input.amountKrw)
  if (!Number.isFinite(n)) throw new Invalid('원화 금액을 숫자로 입력해야 합니다.')
  if (Math.abs(n) >= MAX_MONEY) throw new Invalid('금액이 너무 큽니다.')
  if (input.amountForeign !== null) {
    // 환율 API 를 붙이지 않는 대신 사람이 적기로 했으므로, 비면 근거를 소명할 길이 없다.
    if (!input.currency || !input.fxRate) {
      throw new Invalid('외화 금액을 입력했으면 통화와 환율도 입력해야 합니다.')
    }
    if (!CURRENCY.test(input.currency)) {
      throw new Invalid('통화는 USD 처럼 세 자리 대문자로 입력하십시오.')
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
    include: { accruals: { select: { period: true }, orderBy: { period: 'asc' } } },
  })
  return rows.map((r) => ({
    id: r.id, contractId: r.contractId,
    paidAt: dayOf(r.paidAt)!,
    amountForeign: money(r.amountForeign), currency: r.currency,
    fxRate: money(r.fxRate), fxSource: r.fxSource,
    amountKrw: r.amountKrw.toString(), note: r.note,
    period: r.accruals[0]?.period ?? null,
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
      // 조사는 고정된 말 "묶을 달"(화면 칸 이름)에 붙인다 — 날짜 끝자리에 따라 은/는이 갈리지 않게(리뷰 R-82 나)
      if (!hit) throw new Invalid(`대상 월(${showDate(input.period)})은 이 계약의 기간이 아닙니다.`)
      if (hit.paymentId !== null) {
        throw new Conflict(ko.paymentPeriodTaken(showDate(input.period)))
      }
      await tx.costAccrual.update({
        where: { id: hit.id },
        data: { paymentId: row.id },
      })
    }

    await writeChangeLog(tx, ctx, {
      entity: 'payment', entityId: row.id, type: 'PAYMENT_CREATE',
      label: `${c.name} ${dayOf(row.paidAt)} ${won(row.amountKrw.toString())}`,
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
      label: `${c.name} ${dayOf(after.paidAt)} ${won(after.amountKrw.toString())}`,
      action: 'UPDATE', before, after,
    })
  })
}

/**
 * 결제 삭제(03-flows cost "결제 삭제", 13-429 · 리뷰 R-387). 대상 월이 있으면 **같은 트랜잭션에서** 월간 비용과의
 * 연결을 해제한 뒤 삭제한다. 월간 비용 전체를 다시 만들지 않는다 — 다른 달의 보정 금액 · 자동 수집 금액이 초기화된다.
 *
 * | 해제한 달 | 처리 |
 * |---|---|
 * | 계약 기간 안 | 금액 유지, 연결만 해제 |
 * | 계약 기간 밖 | 행 삭제(결제가 있어 남겨 두던 달) |
 * | 해지한 뒤의 달 | 0 · note "중도 해지 (해지일)" |
 */
export async function deletePayment(ctx: Ctx, id: string): Promise<void> {
  requireDelete(ctx)
  await prisma.$transaction(async (tx) => {
    const found = await tx.payment.findUnique({
      where: { id },
      include: {
        contract: { select: { name: true, startDate: true, months: true, terminatedAt: true } },
        accruals: { select: { id: true, period: true }, orderBy: { period: 'asc' } },
      },
    })
    if (!found) throw new NotFound(id)
    const { contract: c, accruals, ...payment } = found

    const months = accrualMonths(dayOf(c.startDate)!, c.months)
    const cut = dayOf(c.terminatedAt)
    for (const a of accruals) {
      if (!months.includes(a.period)) {
        await tx.costAccrual.delete({ where: { id: a.id } })
      } else if (cut && a.period > monthOf(cut)) {
        await tx.costAccrual.update({
          where: { id: a.id },
          data: { paymentId: null, amountKrw: new Prisma.Decimal(0), note: `중도 해지 (${cut})` },
        })
      } else {
        await tx.costAccrual.update({ where: { id: a.id }, data: { paymentId: null } })
      }
    }

    await tx.payment.delete({ where: { id } })
    await writeChangeLog(tx, ctx, {
      entity: 'payment', entityId: id, type: 'PAYMENT_DELETE',
      label: `${c.name} ${dayOf(payment.paidAt)}`, action: 'DELETE',
      // 해제한 달을 변경 전 값에 남긴다(03-flows cost "결제 삭제")
      before: { ...payment, period: accruals[0]?.period ?? null },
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
          name: true, cycle: true, startDate: true, endDate: true, months: true, terminatedAt: true,
          // 나머지를 받는 첫 대상이 `contract_target.id` 오름차순의 첫째다 — 덮인 몫을 뺄 때 같은 나누기(13-128)
          targets: { orderBy: { id: 'asc' }, select: { softwareId: true, planId: true } },
        },
      },
    },
    orderBy: [{ period: 'asc' }, { contractId: 'asc' }],
  })
  // 단가 플랜에 덮인 몫(13-122 · 13-128) — 행은 그대로 두고, 모두 덮였으면 `covered`, 일부면 남은 몫 `countedKrw` 로 알린다.
  // 화면 · 합계는 그 달 금액 대신 남은 몫을 센다
  const periods = rows.map((r) => r.period).sort()
  const pcs = periods.length > 0 ? await planCosts(ctx, f.from ?? periods[0]!, f.to ?? periods[periods.length - 1]!) : []
  const look = coverageLook(pcs)
  const out: AccrualDto[] = rows.map((r) => {
    const ts = coverTargets(r.contract.targets, look)
    const covered = coveredAt({ targets: ts }, r.period)
    const part = partlyCoveredAt({ targets: ts }, r.period)
    return {
      id: r.id, contractId: r.contractId, contractName: r.contract.name,
      cycle: r.contract.cycle as ContractCycle,
      period: r.period, amountKrw: r.amountKrw.toString(),
      paymentId: r.paymentId, note: r.note,
      offRule: offRuleOf(r, r.contract),
      ...(r.autoAt ? { autoAt: r.autoAt.toISOString() } : {}),
      ...(covered ? { covered: true } : {}),
      ...(part ? { countedKrw: uncoveredPart(BigInt(r.amountKrw.toFixed(0)), ts, r.period).toString() } : {}),
    }
  })
  // 기간으로 읽을 때(비용 화면)는 자동 갱신 연장분을 덧붙인다(13-433 ④) — 대시보드 · 비용 파일과 같은 규칙. 저장된 행이 아니라 고칠 수 없다(`extended`)
  if (!f.contractId && f.from && f.to) {
    const ext = await renewalExtensions(f.from, f.to)
    const extLook = pcs.length > 0 ? look : coverageLook(await planCosts(ctx, f.from, f.to))
    for (const [contractId, e] of ext) {
      const ts = coverTargets(e.targets, extLook)
      for (const m of e.months) {
        const covered = coveredAt({ targets: ts }, m.period)
        const part = partlyCoveredAt({ targets: ts }, m.period)
        out.push({
          id: `renew:${contractId}:${m.period}`, contractId, contractName: e.name, cycle: e.cycle,
          period: m.period, amountKrw: m.amountKrw.toString(), paymentId: null, note: null, offRule: 'NONE', extended: true,
          ...(covered ? { covered: true } : {}),
          ...(part ? { countedKrw: uncoveredPart(m.amountKrw, ts, m.period).toString() } : {}),
        })
      }
    }
  }
  // 기간으로 읽을 때(비용 화면)는 플랜 단가 줄을 덧붙인다(13-124) — 계약 화면(계약 하나)에는 붙이지 않는다
  if (!f.contractId && (f.from || f.to)) {
    for (const x of pcs) {
      for (const [period, v] of x.byMonth) {
        if (v.krw === null) continue
        out.push({
          id: `plan:${x.plan.planId}:${period}`, contractId: `plan:${x.plan.planId}`,
          contractName: `${planLabel(x.plan)} (${ko.planBasisLabel})`,
          cycle: 'MONTHLY', period, amountKrw: v.krw.toString(), paymentId: null, note: planNote(v, x.plan.show), offRule: 'NONE', plan: true, softwareId: x.plan.softwareId,
        })
      }
    }
  }
  return out
}

/**
 * 규칙이 만든 금액이 아닌 이유. 둘 다 **결제가 붙어 남긴 행**이고, 지우면
 * 나간 돈이 장부에서 사라지므로 남기되 화면이 드러내게 한다.
 */
function offRuleOf(
  row: { period: string; amountKrw: Prisma.Decimal; paymentId: string | null },
  c: { startDate: Date; months: number; terminatedAt: Date | null },
): AccrualDto['offRule'] {
  if (row.paymentId === null) return 'NONE'
  const months = accrualMonths(dayOf(c.startDate)!, c.months)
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
  if (!note) throw new Invalid('보정 사유를 입력해야 합니다.')
  const n = Number(input.amountKrw)
  if (!Number.isFinite(n) || Math.abs(n) >= MAX_MONEY) throw new Invalid('금액이 올바르지 않습니다.')

  await prisma.$transaction(async (tx) => {
    const before = await tx.costAccrual.findUnique({ where: { id: input.id } })
    if (!before) throw new NotFound(input.id)
    const c = await tx.contract.findUniqueOrThrow({
      where: { id: before.contractId },
      select: { name: true },
    })

    // 자동 수집이 넣은 달을 사람이 고치면 "자동" 표시를 떼고 다음 수집이 덮지 않게 한다(03-flows 38 "직접 수정", 13-342 ②)
    const after = await tx.costAccrual.update({
      where: { id: input.id },
      data: {
        amountKrw: new Prisma.Decimal(input.amountKrw), note,
        ...(before.autoAt ? { autoAt: null, autoOff: true } : {}),
      },
    })
    await writeChangeLog(tx, ctx, {
      entity: 'cost_accrual', entityId: input.id, type: before.autoAt ? 'ACCRUAL_AUTO_OVERRIDE' : 'ACCRUAL_ADJUST',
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
  range: { from: string; to: string; cycles?: ContractCycle[] },
): Promise<CostSummaryDto> {
  requireRead(ctx)
  // 역순 · 1,200개월 초과는 400 — 화면(월별 비용)과 같은 판정 · 같은 문구(13-425 · 리뷰 R-382). 상한이 없으면 모든 달을 순회하다 응답이 늦어진다
  const problem = periodProblem(range, { maxMonths: PERIOD_MAX_MONTHS })
  if (problem === 'reversed' || problem === 'tooLong') throw new Invalid(common.periodProblemText(problem, true))
  // 주기 버튼(03-decisions 13-9, R-36) — 고른 주기의 계약만 센다. 실제 지출도 결제가 묶인 계약의 주기로 가른다. 없으면 모두
  const byCycle = range.cycles?.length ? { contract: { cycle: { in: range.cycles } } } : {}

  const [payments, accruals, extensions] = await Promise.all([
    prisma.payment.findMany({
      where: {
        paidAt: { gte: dayToDate(`${range.from}-01`), lt: dayToDate(nextMonthFirst(range.to)) },
        ...byCycle,
      },
      select: { paidAt: true, amountKrw: true },
    }),
    prisma.costAccrual.findMany({
      where: { period: { gte: range.from, lte: range.to }, ...byCycle },
      select: {
        period: true, amountKrw: true,
        contract: { select: { cycle: true, targets: { orderBy: { id: 'asc' }, select: { softwareId: true, planId: true } } } },
      },
    }),
    // 자동 갱신 연장분(13-433 ④) — 대시보드와 같은 규칙으로 저장된 행이 없는 달에 더한다
    renewalExtensions(range.from, range.to, range.cycles?.length ? { cycle: { in: range.cycles } } : {}),
  ])
  // 플랜 단가로 세는 비용(03-flows 13, 리뷰 R-38) — 단가 플랜에 덮인 달의 계약 금액은 빼고(13-122), 단가 플랜의 비용을 더한다.
  // 플랜 단가 줄은 달마다 나가는 돈이라 주기 "월 결제"(`MONTHLY`)로 본다 — 주기를 골랐는데 월 결제가 없으면 넣지 않는다
  const pcs = await planCosts(ctx, range.from, range.to)
  const look = coverageLook(pcs)
  const withPlans = !range.cycles?.length || range.cycles.includes('MONTHLY')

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
    // 덮인 대상 몫만 뺀다(13-128) — 자산 몫 · 덮이지 않은 소프트웨어 몫은 남는다
    const ts = coverTargets(a.contract.targets, look)
    if (coveredAt({ targets: ts }, a.period)) continue
    const v = uncoveredPart(BigInt(a.amountKrw.toFixed(0)), ts, a.period)
    const b = bucket(a.period)
    b.accrued += v
    if (a.contract.cycle === 'ONETIME') b.onetime += v
  }
  for (const e of extensions.values()) {
    const ts = coverTargets(e.targets, look)
    for (const m of e.months) {
      if (coveredAt({ targets: ts }, m.period)) continue
      bucket(m.period).accrued += uncoveredPart(m.amountKrw, ts, m.period)
    }
  }

  if (withPlans) {
    for (const x of pcs) for (const [period, v] of x.byMonth) if (v.krw !== null) bucket(period).accrued += v.krw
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
 *
 * 창에 드는 계약은 `awaitsRenewal` 과 같다 — 이것은 DB 조건(갱신 목록 · 건수), 그것은 읽은 줄의 조건(소프트웨어 갱신일 · 갱신 임박 ·
 * 플랜별 갱신일). 하나를 바꾸면 다른 하나도 바꾼다.
 */
function renewalWindow(until: string) {
  return {
    terminatedAt: null,
    archivedAt: null,
    // 일회성은 갱신이 없다(03-decisions 13-151) — 종료일이 지난 구매 계약이 "갱신 n일 지남" 으로 영영 남지 않게
    cycle: { not: 'ONETIME' as const },
    // 뒤 계약이 있으면 갱신을 처리한 것이다(13-169 ②). 뒤 계약을 지우면(SET NULL) 다시 든다 — 놓친 계약이 조용히 사라지지 않게
    renewals: { none: {} },
    OR: [
      { renewDate: { not: null, lte: dayToDate(until) } },
      { renewDate: null, endDate: { lte: dayToDate(until) } },
    ],
  }
}

/** `awaitsRenewal` 이 보는 계약 칸 — 대상 줄에서 계약을 읽을 때 `select` 로 쓴다 */
const RENEW_FACTS = {
  renewDate: true, endDate: true, terminatedAt: true, archivedAt: true, cycle: true,
  _count: { select: { renewals: true } },
} as const

/**
 * 갱신을 기다리는 계약인가 — `renewalWindow` 의 날짜 밖 조건과 같다(해지 · 보관 아님, 일회성 아님, 뒤 계약 없음 — 13-151 · 13-169 ②).
 * 끝난 계약 · 일회성 · 갱신한 계약의 갱신일은 뜻이 없다.
 */
function awaitsRenewal(c: { terminatedAt: Date | null; archivedAt: Date | null; cycle: string; _count: { renewals: number } }): boolean {
  return !c.terminatedAt && !c.archivedAt && renews(c.cycle) && c._count.renewals === 0
}

export async function listRenewals(ctx: Ctx, withinDays = RENEW_SOON_DAYS): Promise<RenewalDto[]> {
  requireRead(ctx)
  const today = kstToday()
  const until = addDays(today, withinDays)

  const rows = await prisma.contract.findMany({
    where: renewalWindow(until),
    include: CONTRACT_INCLUDE,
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

export async function countRenewals(ctx: Ctx, withinDays = RENEW_SOON_DAYS): Promise<number> {
  requireRead(ctx)
  const until = addDays(kstToday(), withinDays)
  return prisma.contract.count({
    where: renewalWindow(until),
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
        contract: { select: RENEW_FACTS },
      },
    }),
  ])
  const today = kstToday()
  return pickPlanRenewals(
    software.plans.map((p) => ({ id: p.id, name: p.name ?? '—' })),
    targets.map((t) => ({
      planId: t.planId,
      renewOn: renewOn(t.contract),
      // 갱신 목록과 같은 기준(끝난 계약 · 일회성 · 갱신한 계약은 뺌)
      live: awaitsRenewal(t.contract),
    })),
    (day) => daysBetween(today, day),
  )
}

/**
 * 새 계약 폼의 기간 기본값 — 대상(소프트웨어 · 플랜)마다 **지난 계약**의 기간(03-flows 12 "계약 기간과 종료일", 03-decisions 13-56,
 * 리뷰 R-39 — 갱신은 새 계약 추가다). 지난 계약 = 그 대상을 덮는 계약 가운데 **시작일이 가장 늦은 것**(해지 · 보관 포함 — 쓰던 기간이
 * 남아 있다). **시작일이 같으면 늦게 만든 것, 그것도 같으면 id 가 큰 것**(리뷰 80) — DB 가 돌려준 순서에 기본 기간이 달려 있지 않게.
 * 기간은 저장하지 않으므로 날짜 · 계약 개월 수로 되짚는다(`termOf`, 02-data-model `contract`). 계약을 만들 수 있는 사람에게만.
 */
export async function listLastContractTerms(ctx: Ctx): Promise<LastContractTermDto[]> {
  requireManage(ctx)
  const rows = await prisma.contractTarget.findMany({
    where: { softwareId: { not: null } },
    select: {
      softwareId: true, planId: true,
      contract: { select: { id: true, startDate: true, endDate: true, months: true, createdAt: true } },
    },
  })
  type Last = { start: string; end: string; months: number; created: number; id: string }
  // 시작일 → 만든 때 → id 순으로 늦은 것이 이긴다
  const later = (a: Last, b: Last) =>
    a.start !== b.start ? a.start > b.start : a.created !== b.created ? a.created > b.created : a.id > b.id
  const last = new Map<string, Last>()
  for (const r of rows) {
    const key = contractTermKey(r.softwareId!, r.planId)
    const c: Last = {
      start: dayOf(r.contract.startDate)!, end: dayOf(r.contract.endDate)!, months: r.contract.months,
      created: r.contract.createdAt.getTime(), id: r.contract.id,
    }
    const cur = last.get(key)
    if (!cur || later(c, cur)) last.set(key, c)
  }
  return [...last].map(([key, c]) => ({ key, term: termOf(c.start, c.end, c.months) }))
}

/**
 * 대상별 이번 달 비용과 가장 이른 갱신일. 소프트웨어 현황의 열이 쓴다.
 * 일회성 몫은 따로 세어 "매달 나가는 돈" 과 섞이지 않게 한다.
 */
export async function getTargetCosts(
  ctx: Ctx,
  targetIds: string[],
  period = monthOf(kstToday()),
  /** 오늘(한국 날짜) — 그 달이 지난 달인지(달별 줄) 이번 달인지(지금 값) 가른다. 테스트가 날을 고정한다 */
  today = kstToday(),
): Promise<Map<string, TargetCostDto>> {
  requireAmount(ctx)
  return targetCostsOf(ctx, targetIds, period, today)
}

/**
 * 소프트웨어 상세 요약 줄의 "월간 비용" · "가장 이른 갱신"(screens 소프트웨어 상세 "요약 줄", 03-decisions 13-227 · 리뷰 R-128).
 * 판정은 `canSeeSoftwareAmount` 하나다 — 관리 책임자는 맡은 소프트웨어의 공개 범위로.
 * 금액이 보이지 않으면 null 이라 화면이 두 칸을 뺀다. 화면에 그리는 세 값만 싣는다(절대 규칙 2).
 */
export async function findSoftwareSummaryCost(
  ctx: Ctx, softwareId: string, today = kstToday(),
): Promise<SoftwareSummaryCostDto | null> {
  // 소프트웨어 상세를 열 수 있는 사람만(account `getSoftware` 와 같은 판정) — 금액이 숨김인 것은 그다음, 없는 것이 정상이라 null
  if (!canReadSoftware(ctx)) throw new NotFound()
  const sw = await findSoftwareRaiseRow(prisma, softwareId)
  if (!sw || !canSeeSoftwareAmount(ctx, sw.managerId)) return null
  const c = (await targetCostsOf(ctx, [softwareId], monthOf(today), today)).get(softwareId)
  return c ? { monthlyKrw: c.monthlyKrw, renewOn: c.renewOn, renewDays: c.renewDays } : { monthlyKrw: null, renewOn: null, renewDays: null }
}

/** `getTargetCosts` 의 셈 — 판정은 부르는 쪽이 한다(목록은 `cost.amount` 조회, 상세 요약 줄은 소프트웨어마다) */
async function targetCostsOf(
  ctx: Ctx, targetIds: string[], period: string, today: string,
): Promise<Map<string, TargetCostDto>> {
  const out = new Map<string, TargetCostDto>()
  if (targetIds.length === 0) return out

  const targets = await prisma.contractTarget.findMany({
    where: { OR: [{ assetId: { in: targetIds } }, { softwareId: { in: targetIds } }] },
    include: {
      contract: {
        select: {
          id: true, ...RENEW_FACTS,
          accruals: { where: { period }, select: { amountKrw: true } },
          // 대상 수로 나눈다 — 나머지를 받는 첫 대상은 `contract_target.id` 오름차순의 첫째(05-questions U7-3 (가)).
          // 소프트웨어 · 플랜은 단가 플랜에 덮였는지 보려고 함께 읽는다(13-122)
          targets: { orderBy: { id: 'asc' }, select: { id: true, softwareId: true, planId: true } },
        },
      },
    },
  })

  // 플랜 단가로 세는 비용(03-flows 13, 리뷰 R-38) — 이 소프트웨어들의 단가 플랜. 덮인 계약은 그 달 금액을 세지 않는다(13-122)
  const pcs = await planCosts(ctx, period, period, targetIds, today)
  const look = coverageLook(pcs, today)
  // 자동 갱신 연장분(13-433 ④) — 그 달 저장된 행이 없는 계약은 대시보드와 같은 규칙의 연장 금액을 센다
  const ext = await renewalExtensions(period, period, { id: { in: [...new Set(targets.map((t) => t.contract.id))] } })
  const blank = (key: string): TargetCostDto => ({ targetId: key, monthlyKrw: '0', onetimeKrw: '0', renewOn: null, renewDays: null, terminatedOn: null })
  for (const x of pcs) {
    const krw = x.byMonth.get(period)?.krw
    if (krw == null) continue
    const got = out.get(x.plan.softwareId) ?? blank(x.plan.softwareId)
    got.monthlyKrw = (BigInt(got.monthlyKrw) + krw).toString()
    out.set(x.plan.softwareId, got)
  }
  for (const t of targets) {
    const key = t.assetId ?? t.softwareId!
    const got = out.get(key) ?? blank(key)
    // 계약의 그달 월 환산을 대상 수로 나눈 몫이다. 전에는 대상마다 전액을 더해 대상이 둘이면 두 번 셌다(U7-3).
    // 단가 플랜에 덮인 몫은 그 대상만 0(13-122 · 13-128) — 같은 계약의 자산 · 다른 소프트웨어 몫은 그대로
    const ts = coverTargets(t.contract.targets, look)
    const whole = t.contract.accruals.reduce((a, r) => a + BigInt(r.amountKrw.toFixed(0)), 0n)
      + (ext.get(t.contract.id)?.months.reduce((a, m) => a + m.amountKrw, 0n) ?? 0n)
    const i = t.contract.targets.findIndex((x) => x.id === t.id)
    const amount = i >= 0 && targetCoveredAt(ts[i]!, period) ? 0n : splitAcrossTargets(whole, t.contract.targets)[i]?.amount ?? 0n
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

    // 갱신 목록과 같은 기준(끝난 계약 · 일회성 · 갱신한 계약은 뺌)
    if (awaitsRenewal(t.contract)) {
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

/** 비교 줄을 둘 계약인지(13-432 ①) — 이번 달 월간 비용이 있고(자동 갱신 연장 포함) 일회성 · 해지한 계약이 아님 */
function comparableAt(c: CostFact, period: string): boolean {
  return c.cycle !== 'ONETIME' && !c.terminatedDay && coversMonth(c, period)
}

/** 덮는 플랜이 겹치는 계약끼리 묶는다(13-432 ③) — 묶음 안의 차례는 받은 차례 그대로 */
function groupByPlans<T extends { plans: string[] }>(xs: readonly T[]): T[][] {
  const groups: { plans: Set<string>; items: T[] }[] = []
  for (const x of xs) {
    const hit = groups.filter((g) => x.plans.some((p) => g.plans.has(p)))
    const merged = { plans: new Set([...x.plans, ...hit.flatMap((g) => [...g.plans])]), items: [...hit.flatMap((g) => g.items), x] }
    for (const h of hit) groups.splice(groups.indexOf(h), 1)
    groups.push(merged)
  }
  return groups.map((g) => [...g.items].sort((a, b) => xs.indexOf(a) - xs.indexOf(b)))
}

/**
 * 소프트웨어 상세의 플랜 단가 비용(03-flows 13 "플랜 단가로 세는 비용", screens "소프트웨어 상세", 리뷰 R-38) — 이번 달.
 * - `plans` — 단가 플랜마다 "좌석 n석 × 월 x" 와 그 곱(원화 · 환율 없으면 `null`). 단가 없는 플랜은 없다(화면 "계약으로 셈").
 * - `contracts` — 단가 플랜에 덮인 **이번 달에 유효한** 계약의 비교 줄 "계약 ₩a · 단가로 계산한 값 ₩b · 차이 ₩c"(13-122 · 13-432). 같은 플랜을 덮는 계약은
 *   한 줄로 합한다(`contractIds` 둘 이상). a 는 그 계약들의 이번 달 월간 비용(월간 비용과 같은 함수 — 자동 갱신 연장 포함) 가운데 **이 소프트웨어의 몫**
 *   (자산 · 다른 소프트웨어를 함께 덮으면 대상 배분대로 나눈 몫 — 13-128), b 는 덮인 단가 플랜의 합.
 * - `unpricedCovered` — 단가 플랜과 함께 소프트웨어 전체 계약에 덮인 **단가 없는 플랜**의 이름(경고 "단가 없는 플랜(이름)의 비용이 빠집니다").
 * - `plans[].idle` — 빈 좌석이 있는 단가 플랜의 좌석 칸 아래 한 줄(03-decisions 13-182 · 13-184, 리뷰 R-97). 빈 좌석은 `idleSeats`(대시보드 미사용
 *   좌석과 같은 함수), 금액은 1석 월 단가의 원화(`seatKrw`) × 빈 좌석, 결제 주기는 그 플랜을 덮는 계약의 `cycle`(`idleSeatCover`) — 월 결제 ·
 *   계약 없음은 한 달 몫, 연 결제는 1년 몫과 그 계약의 갱신일. 일회성만 덮거나 상한이 없거나 빈 좌석이 0 이면 없다. 좌석 칸이 보일 때만(`software.seats`).
 * `cost.amount` 가 있어야 한다(금액이다) — 없으면 이 함수를 부르지 않고, 화면에 이 줄들이 없다(절대 규칙 2).
 */
export async function getSoftwarePlanCosts(
  ctx: Ctx,
  softwareId: string,
  plans: readonly { id: string; name: string | null }[],
  today = kstToday(),
): Promise<{
  plans: Record<string, { seats?: number; unitMonthly?: string; currency: string; krw: string | null; idle?: IdlePlanSeatsDto }>
  contracts: PlanCompareDto[]
  unpricedCovered: string[]
}> {
  requireAmount(ctx)
  const period = monthOf(today)
  const pcs = await planCosts(ctx, period, period, [softwareId], today)
  const out: Awaited<ReturnType<typeof getSoftwarePlanCosts>> = { plans: {}, contracts: [], unpricedCovered: [] }
  const priced = new Map<string, bigint | null>()
  /** 빈 좌석이 있는 단가 플랜 — 결제 주기는 아래 계약 대상을 읽은 뒤에 고른다 */
  const idle: { planId: string; seats: number; seatKrw: bigint | null }[] = []
  for (const x of pcs) {
    const v = x.byMonth.get(period)
    if (!v) continue
    priced.set(x.plan.planId, v.krw)
    // "좌석 n석 × 월 x" 는 셀 좌석 · 단가가 둘 다 보일 때만(07-permissions) — 곱(원화)은 `cost.amount` 로 이미 판정했다
    const parts = x.plan.show.seats && x.plan.show.price ? { seats: v.seats, unitMonthly: v.unitMonthly } : {}
    out.plans[x.plan.planId] = { ...parts, currency: v.currency, krw: v.krw === null ? null : v.krw.toString() }
    const empty = idleSeats(x.plan.live.seatCap, x.plan.live.seatsUsed)
    if (empty > 0 && x.plan.show.seats) idle.push({ planId: x.plan.planId, seats: empty, seatKrw: v.seatKrw })
  }
  if (priced.size === 0) return out
  const targets = await prisma.contractTarget.findMany({
    where: { softwareId },
    select: {
      contractId: true, planId: true,
      contract: {
        select: {
          // 해지 · 보관 · 결제 주기 · 갱신일 · 뒤 계약 — 플랜별 갱신일과 같은 사실(빈 좌석 줄의 결제 주기, 13-182)
          ...RENEW_FACTS,
          accruals: { where: { period }, select: { amountKrw: true } },
          // 계약 금액을 대상끼리 나누는 순서(`contract_target.id` 오름차순) — 비교 줄의 "계약 ₩a" 는 이 소프트웨어의 몫이다(13-128)
          targets: { orderBy: { id: 'asc' }, select: { softwareId: true } },
        },
      },
    },
  })
  let wholeCovered = false
  // 비교 줄(13-432) — 이번 달에 유효한 계약만(끝남 · 시작 전 · 해지 · 일회성 제외), 금액은 월간 비용과 같은 함수(`fullMonthlyAt`, 자동 갱신 연장 포함)
  const facts = new Map((await contractFacts(period, period, { id: { in: [...new Set(targets.map((t) => t.contractId))] } })).map((c) => [c.id, c]))
  const members: { contractId: string; name: string; plans: string[]; krw: bigint }[] = []
  for (const t of targets) {
    const covers = t.planId ? (priced.has(t.planId) ? [t.planId] : []) : [...priced.keys()]
    if (covers.length === 0) continue
    if (!t.planId) wholeCovered = true
    const c = facts.get(t.contractId)
    if (!c || !comparableAt(c, period)) continue
    const krw = softwarePart(fullMonthlyAt(c, period), c.targets, softwareId)
    const seen = members.find((m) => m.contractId === t.contractId)
    if (seen) seen.plans.push(...covers)
    else members.push({ contractId: t.contractId, name: c.name, plans: [...covers], krw })
  }
  // 같은 플랜을 덮는 계약은 한 줄로 합한다(13-432 ③) — 플랜이 겹치는 계약끼리 묶는다(소프트웨어 전체 계약은 모든 단가 플랜과 겹친다)
  for (const g of groupByPlans(members)) {
    const plansOf = new Set(g.flatMap((m) => m.plans))
    const contractKrw = g.reduce((a, m) => a + m.krw, 0n)
    const planKrw = [...plansOf].reduce((a, id) => a + (priced.get(id) ?? 0n), 0n)
    out.contracts.push({
      contractIds: g.map((m) => m.contractId), names: g.map((m) => m.name),
      contractKrw: contractKrw.toString(), planKrw: planKrw.toString(), diffKrw: (contractKrw - planKrw).toString(),
    })
  }
  if (wholeCovered) out.unpricedCovered = plans.filter((p) => !priced.has(p.id)).map((p) => p.name ?? '—')
  // 빈 좌석 줄(13-182 · 13-184) — 결제 주기는 플랜별 갱신일과 같은 차례로 고른 계약의 `cycle`
  const covers = targets.map((t) => ({
    planId: t.planId, renewOn: renewOn(t.contract), live: awaitsRenewal(t.contract), cycle: t.contract.cycle,
    current: !t.contract.terminatedAt && !t.contract.archivedAt && t.contract._count.renewals === 0,
  }))
  for (const x of idle) {
    const cover = idleSeatCover(x.planId, covers)
    if (cover === null) continue
    const krw = idleSeatKrw(x.seatKrw, x.seats, cover.cycle)
    out.plans[x.planId]!.idle = { seats: x.seats, cycle: cover.cycle, renewOn: cover.renewOn, krw: krw === null ? null : krw.toString() }
  }
  return out
}

/**
 * 퇴사 정리 상자의 "해제할 계정"(조각 `person.leave` order 15, screens "임직원 상세", 03-decisions 13-161 · 13-179, 리뷰 R-94).
 * 줄 · 해제 판정은 account 의 `getLeaveAccounts` 그대로(라이선스 탭과 같은 판정) — 이 모듈은 **월 비용만** 붙인다. `cost.amount` 가 보이면
 * 줄마다 그 플랜의 **이번 달 1석 월 단가(원화)**(`planCosts` 의 `seatKrw` — 대시보드 · 소프트웨어 상세와 같은 셈 · 같은 환율)와
 * 합계 두 줄(해제하면 줄어드는 비용 · 해제해도 나가는 비용 — 03-flows 3 "퇴사 정리 합계 나누기", 03-decisions 13-216, 리뷰 R-118), 셈에 드는 좌석(활성 · `consumesSeat`)이 아닌 줄은 금액 없이(03-decisions 13-196 · 리뷰 137),
 * 보이지 않으면 금액 칸 자체를 싣지 않는다(절대 규칙 2). 해제할 계정이 없으면 `null`(묶음째 없다).
 */
export async function getLeaveAccountCosts(ctx: Ctx, personId: string, today = kstToday()): Promise<LeaveAccountCostsDto | null> {
  const d = await getLeaveAccounts(ctx, personId)
  if (d === null || d.accounts.length === 0) return null
  // 플랜 열쇠 · 셈에 드는지는 금액을 찾을 때만 쓰고 화면으로 내보내지 않는다(절대 규칙 2)
  const strip = <T extends { planId: string | null; seatCounted: boolean }>(a: T): Omit<T, 'planId' | 'seatCounted'> => {
    const { planId, seatCounted, ...rest } = a
    void planId
    void seatCounted
    return rest
  }
  if (!canSeeField(ctx, fields.amount)) return { accounts: d.accounts.map(strip) }
  const period = monthOf(today)
  const softwareIds = [...new Set(d.accounts.filter((a) => a.planId !== null && a.seatCounted).map((a) => a.softwareId))]
  const pcs = softwareIds.length === 0 ? [] : await planCosts(ctx, period, period, softwareIds, today)
  const seatKrw = new Map(pcs.map((x) => [x.plan.planId, x.byMonth.get(period)?.seatKrw ?? null]))
  // 합계 나누기(13-216) — 그 플랜의 지금 상한 · 쓰는 시트(셀 시트와 같은 재료, `planCosts` 가 이미 읽은 값)
  const seats = new Map(pcs.map((x) => [x.plan.planId, { seatCap: x.plan.live.seatCap, seatsUsed: x.plan.live.seatsUsed }]))
  const priced = leaveAccountCosts(d.accounts, seatKrw, seats)
  return {
    accounts: priced.rows.map(({ monthlyKrw, ...a }) => ({ ...strip(a), ...(monthlyKrw === null ? {} : { monthlyKrw }) })),
    ...(priced.reduceKrw === null ? {} : { reduceKrw: priced.reduceKrw }),
    ...(priced.keepKrw === null ? {} : { keepKrw: priced.keepKrw }),
  }
}

// ── 월간 내보내기 (단계 8) — evidence 가 reads 로 쓴다 ──

/** 저장된 행(Decimal) · 연장분(bigint)의 원 단위 금액 */
function krwOf(v: Prisma.Decimal | bigint): bigint {
  return typeof v === 'bigint' ? v : BigInt(v.toFixed(0))
}

/**
 * 한 달의 계약·비용 — 그달 월 환산이 있거나(자동 갱신 연장분 포함, 13-433 ④) 그달 결제가 있는 계약(03-flows 15 "계약·비용.csv").
 * 보관한 계약도 넣는다. 보관은 목록에서 치우는 것이지 비용 숫자를 지우는 것이 아니다(03-flows 12).
 */
export async function listMonthlyCosts(ctx: Ctx, period: string): Promise<MonthlyCostDto[]> {
  requireRead(ctx)
  const [accruals, payments, ext] = await Promise.all([
    prisma.costAccrual.findMany({ where: { period } }),
    prisma.payment.findMany({
      where: { paidAt: { gte: dayToDate(`${period}-01`), lt: dayToDate(nextMonthFirst(period)) } },
      select: { contractId: true, amountKrw: true },
    }),
    // 자동 갱신 연장분(13-433 ④) — 그달 저장된 행이 없어도 연장하는 계약은 대시보드와 같은 금액으로 한 줄
    renewalExtensions(period, period),
  ])
  const ids = [...new Set([...accruals.map((a) => a.contractId), ...payments.map((p) => p.contractId), ...ext.keys()])]
  // 플랜 단가 줄 · 덮인 달(03-flows 13, 13-124) — 그달 단가 플랜의 비용을 줄로 더하고, 덮인 계약의 그달 월 환산은 비운다
  const pcs = await planCosts(ctx, period, period)
  const planRows: MonthlyCostDto[] = pcs.flatMap((x) => {
    const v = x.byMonth.get(period)
    return v ? [{ kind: 'PLAN' as const, label: planLabel(x.plan), accrualKrw: v.krw === null ? null : v.krw.toString(), accrualNote: planNote(v, x.plan.show) }] : []
  })
  if (ids.length === 0) return planRows
  const contracts = await prisma.contract.findMany({ where: { id: { in: ids } }, include: CONTRACT_INCLUDE, orderBy: { name: 'asc' } })
  const names = await targetNames(ctx, contracts)
  const today = kstToday()
  const byContract = new Map<string, { amountKrw: Prisma.Decimal | bigint; note: string | null }>(accruals.map((a) => [a.contractId, a]))
  for (const [id, e] of ext) if (!byContract.has(id)) byContract.set(id, { amountKrw: e.months[0]!.amountKrw, note: null })
  const paid = new Map<string, bigint>()
  for (const p of payments) paid.set(p.contractId, (paid.get(p.contractId) ?? 0n) + BigInt(p.amountKrw.toFixed(0)))
  const look = coverageLook(pcs)
  const rows = contracts.map((c): MonthlyCostDto => {
    const a = byContract.get(c.id)
    // 덮인 대상 몫은 빼고 남은 몫을 적는다(13-128) — 모두 덮였으면 비우고 "단가로 셈", 일부면 "일부 단가로 셈"
    const ts = coverTargets([...c.targets].sort((x, y) => x.id.localeCompare(y.id)), look)
    const covered = coveredAt({ targets: ts }, period)
    const part = partlyCoveredAt({ targets: ts }, period)
    return {
      kind: 'CONTRACT',
      contract: toContractDto(c, names, today),
      accrualKrw: a && !covered ? uncoveredPart(krwOf(a.amountKrw), ts, period).toString() : null,
      accrualNote: a && covered ? ko.byPlanPrice : a && part ? ko.byPlanPricePart : a?.note ?? null,
      paidKrw: (paid.get(c.id) ?? 0n).toString(),
    }
  })
  return [...rows, ...planRows]
}

// ══ 대시보드 비용 · 구매 정보 · 조직 비용 (03-flows 13 "대시보드의 비용", 단계 U-7) ══════════════════
//
// 계산은 rules.ts 의 순수 함수가 하고, 여기서는 읽어 모으고 dto 로 바꾼다. 카드마다 그 카드의 공개 범위로 판정한다 —
// `cost` 조회 권한이 있거나 최고 관리자가 그 줄을 공개했을 때만 읽는다(05-questions X-1). 숨김이면 없는 것처럼 404 다.

/** 범주색 여섯(design-system "차트") — 그 밖은 회색 "그 외". */
const TONES = 6

/** 갱신 계약들 가운데 가장 이른 시작 월(13-433 ①) — 없으면 null */
function renewalFromOf(renewals: readonly { startDate: Date }[]): string | null {
  return renewals.reduce<string | null>((min, r) => {
    const m = monthOf(dayOf(r.startDate)!)
    return min === null || m < min ? m : min
  }, null)
}

/**
 * 자동 갱신 연장분(docs/flows/cost.md "자동 갱신 계약의 연장", 13-433 ④ · ⑤) — 기간 안에서 저장된 행이 없고 연장을 적용하는 달의 금액.
 * 저장된 행만 읽는 화면 · 파일(월별 비용 · 월간 내보내기 · 소프트웨어와 자산의 월간 비용)이 이 값을 더해 대시보드(`contractFacts` →
 * `fullMonthlyAt`)와 같은 합계를 낸다. 조회할 때만 계산하고 월간 비용 행으로 저장하지 않는다.
 */
type RenewalExtension = {
  name: string
  cycle: ContractCycle
  /** `contract_target.id` 오름차순 — 나머지를 받는 첫 대상(U7-3 (가)) */
  targets: { id: string; softwareId: string | null; planId: string | null; assetId: string | null }[]
  months: { period: string; amountKrw: bigint }[]
}

async function renewalExtensions(from: string, to: string, where: Prisma.ContractWhereInput = {}): Promise<Map<string, RenewalExtension>> {
  const rows = await prisma.contract.findMany({
    where: { AND: [where, { autoRenew: true, cycle: { not: 'ONETIME' } }] },
    select: {
      id: true, name: true, cycle: true, amount: true, fxRate: true, startDate: true, months: true, autoRenew: true, terminatedAt: true,
      accruals: { where: { period: { gte: from, lte: to } }, select: { period: true } },
      renewals: { select: { startDate: true } },
      targets: { orderBy: { id: 'asc' }, select: { id: true, softwareId: true, planId: true, assetId: true } },
    },
  })
  const months: string[] = []
  for (let p = from; p <= to; p = addMonths(p, 1)) months.push(p)
  const out = new Map<string, RenewalExtension>()
  for (const c of rows) {
    const ext = extensionMonths({
      cycle: c.cycle as ContractCycle, autoRenew: c.autoRenew, startDay: dayOf(c.startDate)!, months: c.months,
      terminatedDay: dayOf(c.terminatedAt), renewalFrom: renewalFromOf(c.renewals),
      amountKrw: BigInt(toKrw(c.amount.toString(), money(c.fxRate))),
      accruals: new Set(c.accruals.map((a) => a.period)),
    }, months)
    if (ext.length > 0) out.set(c.id, { name: c.name, cycle: c.cycle as ContractCycle, targets: c.targets, months: ext })
  }
  return out
}

/** 계약 · 대상(`contract_target.id` 오름차순 — 나머지를 받는 첫 대상) · 기간 안의 월 환산을 계산 재료로 읽는다. */
async function contractFacts(
  from: string, to: string, where: Prisma.ContractWhereInput = {},
  plans?: { ctx: Ctx; softwareIds?: readonly string[]; today?: string; payParts?: boolean },
): Promise<CostFact[]> {
  const rows = await prisma.contract.findMany({
    where,
    include: {
      targets: { orderBy: { id: 'asc' }, select: { assetId: true, softwareId: true, planId: true } },
      accruals: { where: { period: { gte: from, lte: to } }, select: { period: true, amountKrw: true } },
      // 갱신 계약의 시작 월 — 자동 갱신 연장을 그 전달까지만 적용한다(13-433 ①)
      renewals: { select: { startDate: true } },
    },
    orderBy: { name: 'asc' },
  })
  const contracts: CostFact[] = rows.map((c) => ({
    id: c.id, name: c.name, cycle: c.cycle as ContractCycle, currency: c.currency,
    amountKrw: BigInt(toKrw(c.amount.toString(), money(c.fxRate))),
    amountMinor: textToMinor(c.amount.toString()),
    startDay: dayOf(c.startDate)!, endDay: dayOf(c.endDate)!, months: c.months, autoRenew: c.autoRenew,
    terminatedDay: dayOf(c.terminatedAt), archived: c.archivedAt !== null,
    renewalFrom: renewalFromOf(c.renewals),
    accruals: new Map(c.accruals.map((a) => [a.period, BigInt(a.amountKrw.toFixed(0))])),
    targets: c.targets,
  }))
  // 플랜 단가로 세는 비용(03-flows 13, 리뷰 R-38) — 단가 플랜에 덮인 달을 계약에 적고, 단가 플랜마다 줄 하나를 더한다
  if (!plans) return contracts
  const pcs = await planCosts(plans.ctx, from, to, plans.softwareIds, plans.today)
  // 월간 비용 나눠 보기(13-211)에서만 플랜 단가 줄의 결제 주기를 읽는다 — 그 밖에는 쓰지 않는 읽기다
  const parts = plans.payParts ? await planPayParts(pcs) : null
  return [...withCoverage(contracts, pcs, plans.today), ...planFacts(pcs, from, to, parts)]
}

/**
 * 플랜 단가 줄의 비고 — "좌석 n석 × 월 x"(그 플랜의 통화), 환율이 없으면 " · 환율 없음"(13-125). 화면은 `show`(account 가 판정)를 넘긴다 —
 * 셀 좌석(`software.seats`) · 단가(`software.planPrice`) 가운데 하나라도 숨김이면 그 문구를 빼고 환율 없음만 남긴다(07-permissions).
 * 내보내기는 공개 범위 밖이라(evidence) `show` 없이 부른다.
 */
function planNote(v: PlanMonthCost, show?: PlanCostBasisDto['show']): string | null {
  const fx = v.krw === null ? ko.noFx : null
  if (show && !(show.seats && show.price)) return fx
  return ko.planSeatsNote(v.seats, amount(v.unitMonthly, v.currency)) + (fx ? ` · ${fx}` : '')
}

/** 화면의 플랜 단가 줄 이름 — "소프트웨어 · 플랜", 플랜 이름(`software.plan`)이 숨김이면 소프트웨어만(07-permissions) */
function planLabel(p: PlanCostBasisDto): string {
  return p.show.name ? `${p.softwareName} · ${p.planName}` : p.softwareName
}

/** 계약 하나 또는 플랜 단가 줄 하나(13-124) — 계약 이름 · 플랜 단가 줄이면 그 재료 */
type CostFact = ContractFacts & { name: string; plan?: PlanCosts }

/**
 * 플랜 한 달의 비용 — 원화(환율이 없으면 `null` — "환율 없음") · 원래 통화 금액 · 셀 좌석 · 월 단가 · **1석 월 단가의 원화**(`seatKrw` — 같은 달
 * 같은 환율로 바꾼 월 단가, 03-flows 13 "팀 · 직무 · 사용자로 나누기" 의 1석 비용. 퇴사 정리 상자의 줄 금액이 쓴다 — 03-decisions 13-179)
 */
export type PlanMonthCost = { krw: bigint | null; minor: bigint; currency: string; seats: number; unitMonthly: string; seatKrw: bigint | null }
type PlanCosts = { plan: PlanCostBasisDto; byMonth: Map<string, PlanMonthCost>; pricedNow: boolean }

/**
 * 단가 플랜의 달별 비용(03-flows 13 "플랜 단가로 세는 비용", 03-decisions 13-121 · 13-125). **지난 달**은 그 달에 남긴 줄,
 * **이번 달 · 앞으로의 달**은 지금 값(셈은 `planMonthlyCost` 하나). 원화는 **그 달 1일 기준 환율**(계약과 같은 `findFxRate` · `toKrw`) —
 * 앞으로의 달은 이번 달 환율, 7일 넘은 고시만 있으면 `krw` 가 비고(환율 없음) 합계에는 들지 않는다. 줄이 없는 지난 달 · 단가 없는 달은 없다.
 */
async function planCosts(ctx: Ctx, from: string, to: string, softwareIds?: readonly string[], today = kstToday()): Promise<PlanCosts[]> {
  const thisMonth = monthOf(today)
  const bases = await listPlanCostBasis(ctx, { from, to, softwareIds })
  const rates = new Map<string, string | null>()
  const rateOf = async (currency: string, period: string) => {
    const on = `${period > thisMonth ? thisMonth : period}-01`
    const key = `${currency}|${on}`
    if (!rates.has(key)) {
      const found = await lookupFxRate(currency, on)
      rates.set(key, found && found.ageDays <= FX_MAX_AGE_DAYS ? found.rate : null)
    }
    return rates.get(key)!
  }
  const out: PlanCosts[] = []
  for (const plan of bases) {
    const byMonth = new Map<string, PlanMonthCost>()
    for (const period of monthsBetween(`${from}-01`, `${to}-01`)) {
      const basis = period < thisMonth ? plan.months.get(period) : plan.live
      const cost = basis ? planMonthlyCost(basis) : null
      if (!basis || !cost) continue
      const currency = basis.currency ?? 'KRW'
      const text = fromMinor(cost.minor)
      const rate = currency === 'KRW' ? null : await rateOf(currency, period)
      const inKrw = (v: string) => (currency === 'KRW' ? BigInt(toKrw(v, null)) : rate ? BigInt(toKrw(v, rate)) : null)
      byMonth.set(period, { krw: inKrw(text), minor: cost.minor, currency, seats: cost.seats, unitMonthly: cost.unitMonthly, seatKrw: inKrw(cost.unitMonthly) })
    }
    out.push({ plan, byMonth, pricedNow: planMonthlyCost(plan.live) !== null })
  }
  return out
}

/**
 * 단가 플랜에 덮인 달을 **대상마다** 적는다(13-122 · 13-128). 플랜 계약은 그 플랜이 그 달 단가 플랜이면, 소프트웨어 전체 계약은 그 소프트웨어의
 * 플랜 가운데 **하나라도** 그 달 단가 플랜이면 그 대상 몫이 덮인다. 자산 대상 · 단가 플랜이 없는 다른 소프트웨어의 몫은 덮이지 않는다.
 * 지금 단가가 있으면 이번 달부터 앞으로의 달이 모두 덮인다(`coveredFrom`).
 */
function withCoverage<T extends ContractFacts>(contracts: T[], pcs: readonly PlanCosts[], today = kstToday()): T[] {
  if (pcs.length === 0) return contracts
  const look = coverageLook(pcs, today)
  return contracts.map((c) => {
    const targets = coverTargets(c.targets, look)
    return targets.every((t, i) => t === c.targets[i]) ? c : { ...c, targets }
  })
}

type CoverLook = ReturnType<typeof coverageLook>

/** 대상 하나가 덮인 달을 찾는 함수를 만든다(13-122 · 13-128) — 플랜 계약은 그 플랜, 소프트웨어 전체 계약은 그 소프트웨어의 플랜 하나라도 */
function coverageLook(pcs: readonly PlanCosts[], today = kstToday()) {
  const thisMonth = monthOf(today)
  const byPlan = new Map(pcs.map((x) => [x.plan.planId, x]))
  const bySw = new Map<string, PlanCosts[]>()
  for (const x of pcs) bySw.set(x.plan.softwareId, [...(bySw.get(x.plan.softwareId) ?? []), x])
  return (t: { softwareId: string | null; planId: string | null }): { covered: Set<string>; from: string | null } => {
    const covered = new Set<string>()
    let from: string | null = null
    if (!t.softwareId) return { covered, from }
    const list = t.planId ? [byPlan.get(t.planId)].filter((x): x is PlanCosts => !!x) : (bySw.get(t.softwareId) ?? [])
    for (const x of list) {
      for (const m of x.byMonth.keys()) covered.add(m)
      if (x.pricedNow) from = thisMonth
    }
    return { covered, from }
  }
}

/** 대상마다 덮인 달을 붙인다(13-128) — 덮인 달이 없는 대상은 그대로 돌려준다. 순서는 받은 그대로(나머지를 받는 첫 대상) */
function coverTargets<T extends { softwareId: string | null; planId: string | null }>(
  targets: readonly T[], look: CoverLook,
): (T & { covered?: ReadonlySet<string>; coveredFrom?: string | null })[] {
  return targets.map((t) => {
    const { covered, from } = look(t)
    return covered.size === 0 && !from ? t : { ...t, covered, coveredFrom: from }
  })
}

/** 단가 플랜마다 계약 모양의 줄 하나(13-124 "플랜 단가" 줄) — 달마다 원화 · 원래 통화 금액. 환율이 없는 달은 0 으로 센다 */
function planFacts(
  pcs: readonly PlanCosts[], from: string, to: string, parts: ReadonlyMap<string, PayPart> | null = null,
): (ContractFacts & { name: string; plan: PlanCosts })[] {
  return pcs.filter((x) => x.byMonth.size > 0).map((x) => {
    const accruals = new Map<string, bigint>()
    const foreign = new Map<string, bigint>()
    let currency = 'KRW'
    for (const [m, v] of x.byMonth) {
      accruals.set(m, v.krw ?? 0n)
      currency = v.currency
      if (v.currency !== 'KRW') foreign.set(m, v.minor)
    }
    return {
      id: `plan:${x.plan.planId}`, name: `${x.plan.softwareName} · ${x.plan.planName}`, kind: 'PLAN' as const, plan: x,
      cycle: 'MONTHLY' as ContractCycle, currency, amountKrw: 0n, amountMinor: 0n,
      startDay: `${from}-01`, endDay: lastDayOf(to), months: 1, autoRenew: false, terminatedDay: null, archived: false,
      accruals, ...(currency !== 'KRW' ? { foreignByMonth: foreign } : {}),
      ...(parts?.has(x.plan.planId) ? { payPart: parts.get(x.plan.planId)! } : {}),
      targets: [{ assetId: null, softwareId: x.plan.softwareId, planId: x.plan.planId }],
    }
  })
}

/** 줄 하나 — 금액 · 비율 · 색. */
function line(label: string, amount: bigint, total: bigint, o: { note?: string | null; warn?: boolean; tone?: number | null; href?: string | null } = {}): CostLineDto {
  return {
    label, note: o.note ?? null, warn: o.warn ?? false, amountKrw: amount.toString(), percent: percentOf(amount, total),
    tone: o.tone ?? null, href: o.href ?? null,
  }
}

/** 금액 순으로 앞 여섯에 범주색, 나머지는 회색 "그 외" 한 줄. */
function ranked<T extends { label: string; amount: bigint; note: string | null; warn?: boolean; softwareId?: string; seat?: CostLineDto['seat']; after?: CostLineDto[] }>(
  rows: T[],
  total: bigint,
  rest: (n: number, amount: bigint, items: T[]) => CostLineDto,
): CostLineDto[] {
  const sorted = byAmountDesc(rows)
  const { top } = topAndRest(sorted, TONES)
  // `after` — 그 줄 바로 아래 들여 쓴 줄(팀별 하드웨어의 공용 몫, R-273). "그 외" 로 접히면 접힌 줄 금액에만 든다
  const out = top.flatMap((r, i) => [{
    ...line(r.label, r.amount, total, { note: r.note, warn: r.warn, tone: i + 1 }),
    ...(r.softwareId ? { softwareId: r.softwareId } : {}),
    ...(r.seat ? { seat: r.seat } : {}),
  }, ...(r.after ?? [])])
  if (sorted.length > TONES) {
    const others = sorted.slice(TONES)
    out.push(rest(others.length, others.reduce((s, r) => s + r.amount, 0n), others))
  }
  return out
}

const nonZero = (l: CostLineDto) => l.amountKrw !== '0'

/** 이번 달 좌석 나누기를 소프트웨어마다 돌린 결과(카드 · 조직 조각이 함께 쓴다). */
async function allocateMonth(ctx: Ctx, thisMonth: string) {
  const window = nextTwelve(thisMonth)
  const lastMonth = addMonths(thisMonth, -1)
  const [contracts, seats, people] = await Promise.all([
    contractFacts(lastMonth, window[window.length - 1]!, {}, { ctx, today: `${thisMonth}-01` }),
    listSeatFacts(ctx),
    listCostPeople(ctx),
  ])
  const now = sharesAt(contracts, thisMonth)
  const byPerson = new Map<string, bigint>()
  const seatsOf = new Map<string, number>()
  const perSoftware: { id: string; name: string; a: Allocation }[] = []
  for (const sw of seats.software) {
    for (const s of sw.seats) if (s.personId && !s.shared) seatsOf.set(s.personId, (seatsOf.get(s.personId) ?? 0) + 1)
    const shares = now.bySoftware.get(sw.id)
    if (!shares) continue
    const a = allocateSoftware(sw.plans, sw.seats, shares)
    perSoftware.push({ id: sw.id, name: sw.name, a })
    for (const [p, v] of a.byPerson) byPerson.set(p, (byPerson.get(p) ?? 0n) + v)
  }
  return { contracts, seats, people, now, window, lastMonth, byPerson, seatsOf, perSoftware }
}

/** 재직 인원(퇴사 제외) — 팀 · 직무의 1인당 평균 분모(05-questions U7-1). */
function headcount(people: CostPeopleDto['people'], key: (p: CostPeopleDto['people'][number]) => string | null) {
  const out = new Map<string | null, number>()
  for (const p of people) if (!p.left) out.set(key(p), (out.get(key(p)) ?? 0) + 1)
  return out
}

/**
 * 팀 · 직무 탭 — 그룹 줄(금액 순) + 없음 · 퇴사자 · 미사용 · 공통 계약. 합이 카드 합계와 같다. 팀별은 표라서(13-204) 모든 팀을 `teams` 로,
 * `lines` 에는 끝의 회색 줄만 담는다.
 */
function groupTab(
  key: 'team' | 'job',
  m: Awaited<ReturnType<typeof allocateMonth>>,
  total: bigint, unused: bigint, unusedSeats: number, common: bigint, commonTop: string | null,
): CostTabDto {
  const d = ko.dash
  const keyOf = key === 'team' ? (p: { orgId: string | null }) => p.orgId : (p: { jobRoleId: string | null }) => p.jobRoleId
  const names = new Map((key === 'team' ? m.people.orgs : m.people.jobs).map((x) => [x.id, x.name]))
  const facts = new Map(m.people.people.map((p) => [p.id, p]))
  const split = splitPeople(m.byPerson, facts, keyOf)
  const heads = headcount(m.people.people, keyOf)
  const note = (k: string | null) => {
    const n = heads.get(k) ?? 0
    const g = split.groups.get(k)
    const avg = g ? perHead(g.amount, n) : null
    return avg === null ? d.people(n) : `${d.people(n)} · ${d.perHead(won(avg))}`
  }
  const named = [...split.groups].filter(([k]) => k !== null).map(([k, g]) => ({ label: names.get(k!) ?? '', amount: g.amount, note: note(k), key: k }))
  const none = split.groups.get(null)
  const gray = [
    line(d.left, split.left.amount, total, { note: d.people(split.left.people) }),
    line(d.unused, unused, total, { note: d.seatCount(unusedSeats) }),
    line(d.common, common, total, { note: d.commonNote(commonTop) }),
  ]
  const center = { label: d.center[key], count: named.length, unit: `${d.unit.group} ${d.plusCommon}` }
  if (key === 'team') {
    // 팀별은 표다(13-204, 리뷰 R-114) — 정렬 · 앞 여섯 · 그 외는 화면이 정하므로 모든 팀을 보낸다. 인원 · 1인당은 팀별 1인당 화면과 같은 셈
    const teams = byAmountDesc(named).map((r) => {
      const n = heads.get(r.key) ?? 0
      const per = perHead(r.amount, n)
      return { orgId: r.key!, label: r.label, people: n, perHeadKrw: per === null ? null : per.toString(), amountKrw: r.amount.toString() }
    })
    const noneLine = (): CostLineDto[] => {
      if (!none) return []
      const n = heads.get(null) ?? 0
      const per = perHead(none.amount, n)
      return [{ ...line(d.noOrg, none.amount, total), people: n, perHeadKrw: per === null ? null : per.toString() }]
    }
    return { key, center, teams, lines: [...noneLine(), ...gray].filter(nonZero) }
  }
  const lines = ranked(named, total, (_n, amount, items) => {
    const people = items.reduce((s, r) => s + (heads.get(r.key) ?? 0), 0)
    const avg = perHead(amount, people)
    return line(d.restJob, amount, total, { note: avg === null ? d.people(people) : `${d.people(people)} · ${d.perHead(won(avg))}` })
  })
  const tail = [
    ...(none ? [line(d.noJob, none.amount, total, { note: note(null) })] : []),
    ...gray,
  ].filter(nonZero)
  return { key, center, lines: [...lines, ...tail] }
}

/**
 * 소프트웨어 비용 카드(screens.md "대시보드", 03-flows 13). `cost.dashSoftware` 가 보일 때만 — 숨김이면 404 다.
 * 사용자별 탭은 `software.holder`, 직무별 탭은 `person.job` 도 보일 때만 담는다(07-permissions).
 */
export async function getSoftwareCard(ctx: Ctx, today = kstToday()): Promise<SoftwareCardDto> {
  if (!canSeeField(ctx, fields.dashSoftware)) throw new NotFound()
  const d = ko.dash
  const thisMonth = monthOf(today)
  const m = await allocateMonth(ctx, thisMonth)
  const total = m.now.software
  const prev = sharesAt(m.contracts, m.lastMonth).software

  let unused = 0n
  let unusedSeats = 0
  let common = 0n
  let commonTop: { name: string; amount: bigint } | null = null
  const swRows: { label: string; amount: bigint; note: string | null; warn: boolean; softwareId: string; seat?: CostLineDto['seat'] }[] = []
  for (const { id, name, a } of m.perSoftware) {
    unused += a.unused
    unusedSeats += a.unusedSeats
    common += a.common
    if (a.common > 0n && (!commonTop || a.common > commonTop.amount)) commonTop = { name, amount: a.common }
    if (a.total === 0n) continue
    const notes: string[] = []
    if (a.usageBased) notes.push(d.usage)
    for (const [cur, minor] of m.now.foreign.get(id) ?? []) notes.push(amount(minorToText(minor), cur))
    // 시트는 글자로 잇지 않고 따로 싣는다 — 화면이 "사용 n시트" 와 막대 · 넘거나 남을 때만 꼬리표로 그린다(13-193 ①). 상한 숫자는 화면에 없다.
    // 남은 시트 = 보유 − 사용 + 넘긴 시트(플랜마다 센 합 — `allocate` 의 seatOver 와 같은 기준)
    const seat = !a.usageBased && m.seats.show.seats
      ? { used: a.seatUsed, total: a.seatCap, over: a.seatOver, idle: a.seatCap - a.seatUsed + a.seatOver }
      : undefined
    swRows.push({ label: name, amount: a.total, note: notes.join(' · ') || null, warn: false, softwareId: id, ...(seat ? { seat } : {}) })
  }

  const tabs: CostTabDto[] = [{
    key: 'software',
    center: { label: d.center.software, count: swRows.length, unit: d.unit.item },
    lines: ranked(swRows, total, (n, amt) => line(d.restItems(n), amt, total, { href: '/software' })),
  }]
  tabs.push(groupTab('team', m, total, unused, unusedSeats, common, commonTop?.name ?? null))
  if (m.people.show.job) tabs.push(groupTab('job', m, total, unused, unusedSeats, common, commonTop?.name ?? null))

  let users: SoftwareCardDto['users'] = null
  if (m.seats.show.holder) {
    const facts = new Map(m.people.people.map((p) => [p.id, p]))
    const orgName = new Map(m.people.orgs.map((o) => [o.id, o.name]))
    const sum = [...m.byPerson.values()].reduce((s, v) => s + v, 0n)
    const avg = perHead(sum, m.byPerson.size)
    const rows = byAmountDesc([...m.byPerson].map(([id, amt]) => ({ id, amount: amt, label: facts.get(id)?.name ?? '' })))
    users = {
      averageKrw: avg === null ? null : avg.toString(),
      people: rows.map((r, i) => {
        const p = facts.get(r.id)
        const org = p?.orgId ? orgName.get(p.orgId) ?? null : null
        return {
          rank: i + 1,
          name: p?.left ? d.leftName(r.label) : r.label,
          note: [org ?? d.noOrg, d.accounts(m.seatsOf.get(r.id) ?? 0)].join(' · '),
          amountKrw: r.amount.toString(),
          ratio: avg && avg > 0n ? d.ratio((Number((r.amount * 10n) / avg) / 10).toFixed(1)) : null,
        }
      }),
    }
    tabs.push({ key: 'user', center: { label: d.center.user, count: rows.length, unit: d.unit.person }, lines: [] })
  }

  // 외화 문구 — 이번 달 소프트웨어 몫이 있는 외화 계약의 통화마다 그 통화의 가장 최근 고시(U7-4 (가))
  const currencies = [...new Set([...m.now.foreign.values()].flatMap((x) => [...x.keys()]))].sort()
  const fx = (await Promise.all(currencies.map((cur) => prisma.fxRate.findFirst({ where: { currency: cur }, orderBy: { date: 'desc' } }))))
    .filter((r): r is NonNullable<typeof r> => r !== null)
    .map((r) => ({ currency: r.currency, date: dayOf(r.date)!, rate: r.rate.toString() }))

  // 이번 달에 셀 비용 표(03-decisions 13-105) — 계약 금액을 보이므로 `cost.amount` 도 보일 때만(07-permissions 대시보드 줄)
  let thisMonthTable: SoftwareCardDto['thisMonth'] = null
  if (canSeeField(ctx, fields.amount)) {
    const names = new Map(m.seats.software.map((s) => [s.id, s.name]))
    const rows = monthShareRows(m.contracts, thisMonth)
    const factOf = new Map(m.contracts.map((c) => [c.id, c]))
    thisMonthTable = {
      rows: rows.slice(0, MONTH_SHARE_ROWS).map((r): MonthShareDto => {
        // 플랜 단가 줄(13-124) — 계약 칸 "단가 기준", 금액 대신 "좌석 n석 × 월 x", 환율이 없으면 이달 분을 비운다
        const pc = r.kind === 'PLAN' ? factOf.get(r.contractId)?.plan : undefined
        const plan = pc?.byMonth.get(thisMonth)
        if (r.kind === 'PLAN') {
          return {
            contractId: null, label: pc ? planLabel(pc.plan) : r.name, startDay: null, endDay: null, amountKrw: null, months: null,
            shareKrw: plan?.krw == null ? null : r.share.toString(), kind: 'PLAN', note: plan && pc ? planNote(plan, pc.plan.show) : null,
          }
        }
        const sw = r.softwareIds.map((id) => names.get(id)).filter((n): n is string => !!n)
        return {
          contractId: r.contractId, label: sw.length > 0 ? sw.join(' · ') : r.name,
          startDay: r.startDay, endDay: r.endDay, amountKrw: r.amountKrw.toString(), months: r.months,
          // 단가 플랜에 덮인 계약(13-122) — 줄은 남기되 이달 분을 비우고 비고 "단가로 셈"(13-124)
          shareKrw: r.covered ? null : r.share.toString(), kind: 'CONTRACT', note: r.covered ? ko.byPlanPrice : r.partCovered ? ko.byPlanPricePart : null,
        }
      }),
      more: Math.max(rows.length - MONTH_SHARE_ROWS, 0),
      sumKrw: rows.reduce((s, r) => s + r.share, 0n).toString(),
    }
  }

  return {
    period: thisMonth,
    totalKrw: total.toString(),
    diffKrw: (total - prev).toString(),
    yearLabel: windowLabel(m.window),
    yearKrw: softwareOver(m.contracts, m.window).toString(),
    unusedKrw: unused.toString(),
    unusedSeats,
    oneTimeKrw: m.now.softwareOneTime.toString(),
    oneTimeCount: m.now.softwareOneTimeCount,
    tabs,
    users,
    fx,
    // 이번 달 몫이 0 일 때만 — 까닭이 "다음 달 이후에 시작하는 계약뿐" 이면 그 시작일(13-77)
    nextStartDay: total === 0n ? nextSoftwareStart(m.contracts, m.window) : null,
    thisMonth: thisMonthTable,
  }
}

/**
 * 즉시 내보내기 "비용"(03-decisions 13-108, 03-flows 15 "즉시 내보내기" 비용). 기간(한국 날짜)이 걸친 달 가운데 어느 달에든 **걸친**
 * 계약(13-78 `coversMonth`) — 소프트웨어 · 자산 계약 모두, 계약 이름 순, `limit` 줄까지. 기간 합은 대시보드 · 비용 화면과 같은 읽기
 * (`sharesAt` 의 소프트웨어 몫 + 자산 몫, 손 보정 포함)라 기간이 이번 달 하나면 합계가 소프트웨어 월 환산 + 월 임대 · 유지보수와 같다.
 * 일회성 계약은 월 환산 · 기간 합이 없다(월 환산에 들지 않는다). `cost` 조회가 없으면 404 다.
 */
export async function listCostsForExport(ctx: Ctx, f: { from: string; to: string; limit: number }): Promise<CostExportDto> {
  requireRead(ctx)
  const months = monthsBetween(f.from, f.to)
  if (months.length === 0) return { months, rows: [] }
  // 플랜 단가 줄 · 덮인 달을 함께(13-124) — 기간 합 = 대시보드 · 이달 분 표와 같은 읽기
  const facts = (await contractFacts(months[0]!, months[months.length - 1]!, {}, { ctx }))
    .filter((c) => months.some((m) => coversMonth(c, m)))
    .slice(0, f.limit)
  const ids = facts.filter((c) => c.kind !== 'PLAN').map((c) => c.id)
  const rows = await prisma.contract.findMany({ where: { id: { in: ids } }, include: CONTRACT_INCLUDE })
  const names = await targetNames(ctx, rows)
  const rowOf = new Map(rows.map((r) => [r.id, r]))
  const last = months[months.length - 1]!
  // 달 칸(13-165 · 13-242) — 기간 합계와 같은 `sharesAt` 읽기. 계약이 걸치지 않은 달은 빈 칸이라 달 칸의 합 = 기간 합계
  const monthOfShare = (c: ContractFacts, m: string) => {
    const x = sharesAt([c], m)
    return x.software + x.assetLease
  }
  const periodOf = (c: ContractFacts) => months.reduce((s, m) => s + monthOfShare(c, m), 0n)
  const out = facts.map((c): CostExportRowDto => {
    // 플랜 단가 줄(13-124) — 계약 "단가 기준", 대상 "소프트웨어 · 플랜", 월 환산 = 기간 마지막 달의 월 단가 × 셀 좌석
    if (c.kind === 'PLAN' && c.plan) {
      const at = c.plan.byMonth.get(last) ?? [...c.plan.byMonth.values()].pop()
      return {
        kind: 'PLAN', contractId: null, name: ko.planBasisLabel, targets: c.name, startDay: null, endDay: null, amountKrw: null, months: null,
        monthlyKrw: at?.krw == null ? null : at.krw.toString(), periodKrw: periodOf(c).toString(), oneTime: false,
        note: at ? planNote(at) : null,
        currency: c.currency, amountOriginal: null,
        byMonth: months.map((m) => (c.plan!.byMonth.has(m) ? monthOfShare(c, m).toString() : null)),
      }
    }
    const oneTime = c.cycle === 'ONETIME'
    // 단가 플랜에 덮인 계약 — 줄은 남긴다(13-124). 모든 대상 몫이 덮였으면 월 환산 · 기간 합을 비우고 비고 "단가로 셈",
    // 일부 대상 몫(자산 · 다른 소프트웨어)이 남거나 기간 일부만 덮였으면 남은 몫을 적고 비고 "일부 단가로 셈"(13-128)
    const coveredAll = months.every((m) => !coversMonth(c, m) || coveredAt(c, m))
    const touched = months.some((m) => coversMonth(c, m) && c.targets.some((t) => targetCoveredAt(t, m)))
    const row = rowOf.get(c.id)
    return {
      kind: 'CONTRACT', contractId: c.id, name: c.name,
      targets: row ? toTargets(row, names).map((t) => t.label).join(', ') : '',
      startDay: c.startDay, endDay: c.endDay, amountKrw: c.amountKrw.toString(), months: c.months,
      monthlyKrw: oneTime || coveredAll ? null : uncoveredPart(baseMonthly(c), c.targets, last).toString(),
      periodKrw: oneTime || coveredAll ? null : periodOf(c).toString(),
      oneTime,
      note: touched ? (coveredAll ? ko.byPlanPrice : ko.byPlanPricePart) : null,
      currency: c.currency, amountOriginal: minorToText(c.amountMinor),
      byMonth: months.map((m) => (oneTime || coveredAll || !coversMonth(c, m) ? null : monthOfShare(c, m).toString())),
    }
  })
  return { months, rows: out }
}

/**
 * 소프트웨어마다 플랜별 갱신일(03-flows 13 "플랜별 갱신일") — 소프트웨어 상세의 `listPlanRenewals` 를 한 번에. 플랜은 부르는 쪽이
 * account 의 읽기 창구로 받아 넘긴다(license_plan 은 갱신일을 모른다). 계산은 `pickPlanRenewals` 한 곳. `cost` 조회가 없으면 404 다.
 */
export async function listSoftwareRenewals(
  ctx: Ctx,
  software: readonly { id: string; plans: readonly { id: string; name: string }[] }[],
): Promise<SoftwareRenewalsDto> {
  requireRead(ctx)
  const targets = await prisma.contractTarget.findMany({
    where: { softwareId: { in: software.map((s) => s.id) } },
    select: {
      softwareId: true, planId: true,
      contract: { select: RENEW_FACTS },
    },
  })
  const today = kstToday()
  const byPlan = new Map<string, string | null>()
  const bySoftware = new Map<string, string | null>()
  for (const s of software) {
    const mine = targets.filter((t) => t.softwareId === s.id).map((t) => ({
      // 갱신 목록과 같은 기준(끝난 계약 · 일회성 · 갱신한 계약은 뺌)
      planId: t.planId, renewOn: renewOn(t.contract), live: awaitsRenewal(t.contract),
    }))
    for (const r of pickPlanRenewals([...s.plans], mine, (day) => daysBetween(today, day))) byPlan.set(r.planId, r.renewOn)
    bySoftware.set(s.id, mine.filter((t) => t.live).map((t) => t.renewOn).sort()[0] ?? null)
  }
  return { byPlan, bySoftware }
}

/** "이번 달에 셀 비용" 표에 그리는 줄 수 — 넘으면 "외 n건 — 비용 화면에서"(03-decisions 13-105) */
const MONTH_SHARE_ROWS = 10

/**
 * 대시보드 카드 줄의 "소프트웨어 월 환산" · "소프트웨어 연 비용"(03-decisions 13-102, screens.md "대시보드" 카드 줄).
 * 소프트웨어 비용 카드(`getSoftwareCard`)와 같은 읽기(`contractFacts` → `sharesAt` · `softwareOver`)라 월 환산은 그 카드 · "이번 달에 셀 비용"
 * 표의 합과 같다. 좌석 · 사람은 읽지 않는다. `cost.dashSoftware` 가 보일 때만 — 숨김이면 404 다.
 */
export async function getSoftwareFigures(ctx: Ctx, today = kstToday()): Promise<SoftwareFiguresDto> {
  if (!canSeeField(ctx, fields.dashSoftware)) throw new NotFound()
  const thisMonth = monthOf(today)
  const window = nextTwelve(thisMonth)
  const contracts = await contractFacts(addMonths(thisMonth, -1), window[window.length - 1]!, {}, { ctx, today })
  // 계약 건수 — 플랜 단가 줄은 계약이 아니라 세지 않는다
  const software = contracts.filter((c) => c.kind !== 'PLAN' && c.cycle !== 'ONETIME' && c.targets.some((t) => t.softwareId))
  return {
    period: thisMonth,
    monthKrw: sharesAt(contracts, thisMonth).software.toString(),
    yearLabel: windowLabel(window),
    yearKrw: softwareOver(contracts, window).toString(),
    yearContracts: software.filter((c) => softwareOver([c], window) > 0n).length,
  }
}

/** `day` 부터 12개월 안의 마지막 날 — 같은 날짜의 한 해 뒤 바로 앞 날(2026-12-07 → 2027-12-06). 2/29 의 한 해 뒤는 3/1 로 본다 */
function yearAheadLast(day: string): string {
  const [y, md] = [Number(day.slice(0, 4)), day.slice(5)]
  return addDays(md === '02-29' ? `${y + 1}-03-01` : `${y + 1}-${md}`, -1)
}

/**
 * 갱신 예정 줄(03-flows 13 표 "갱신 예정 금액") — 갱신일이 오늘부터 `until` 까지인 소프트웨어 계약(갱신 목록과 같은 창 — 일회성 · 해지 · 보관 ·
 * 갱신한 계약 제외, 지난 갱신일은 빼고). 한 주기 금액 = 계약 금액의 소프트웨어 몫, 외화는 그 통화의 **가장 최근 고시**(없으면 계약의 환율).
 * `/finance/renewals` 와 대시보드 갱신 일정 카드가 함께 쓴다 — 두 곳의 숫자가 같다.
 */
async function renewalRows(ctx: Ctx, today: string, until: string) {
  const rows = (await prisma.contract.findMany({
    where: { ...renewalWindow(until), targets: { some: { softwareId: { not: null } } } },
    include: { targets: { orderBy: { id: 'asc' } } },
  })).filter((c) => renewOn(c) >= today)
  const swIds = [...new Set(rows.flatMap((c) => c.targets.map((t) => t.softwareId).filter((x): x is string => !!x)))]
  const swNames = await listSoftwareNames(ctx, swIds)
  const currencies = [...new Set(rows.map((c) => c.currency).filter((c) => c !== 'KRW'))]
  const latest = new Map((await Promise.all(currencies.map((cur) => prisma.fxRate.findFirst({ where: { currency: cur }, orderBy: { date: 'desc' } }))))
    .filter((r): r is NonNullable<typeof r> => r !== null).map((r) => [r.currency, r.rate.toString()]))
  const bySw = new Map<string, bigint>()
  const out = rows.map((c) => {
    const rate = c.currency === 'KRW' ? null : latest.get(c.currency) ?? money(c.fxRate)
    const whole = BigInt(toKrw(c.amount.toString(), rate))
    let krw = 0n
    for (const { target, amount: part } of splitAcrossTargets(whole, c.targets)) {
      if (!target.softwareId) continue
      krw += part
      bySw.set(target.softwareId, (bySw.get(target.softwareId) ?? 0n) + part)
    }
    const names = c.targets.map((t) => (t.softwareId ? swNames.get(t.softwareId) : undefined)).filter((n): n is string => !!n)
    return {
      contractId: c.id, on: renewOn(c), name: names.length > 0 ? [...new Set(names)].join(' · ') : c.name, krw, currency: c.currency,
      targets: c.targets.filter((t) => t.softwareId).map((t) => ({ softwareId: t.softwareId!, planId: t.planId })),
    }
  }).sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : a.name.localeCompare(b.name, 'ko')))
  return { rows: out, bySw, swNames }
}

/**
 * 소프트웨어마다 그 소프트웨어를 덮는 계약 대상(13-182 판정의 재료 — `idleSeatCover`). 미사용 시트 화면 축소 권고의 결제 주기와 월간 비용 나눠
 * 보기(13-211)의 플랜 단가 몫 주기가 같은 재료 · 같은 판정을 쓴다.
 */
async function softwareCoverTargets(softwareIds: readonly string[]): Promise<(softwareId: string) => IdleCoverTarget[]> {
  const rows = softwareIds.length === 0 ? [] : await prisma.contractTarget.findMany({
    where: { softwareId: { in: [...new Set(softwareIds)] } },
    select: { softwareId: true, planId: true, contract: { select: RENEW_FACTS } },
  })
  return (softwareId) => rows.filter((t) => t.softwareId === softwareId).map((t) => ({
    planId: t.planId, renewOn: renewOn(t.contract), live: awaitsRenewal(t.contract), cycle: t.contract.cycle,
    current: !t.contract.terminatedAt && !t.contract.archivedAt && t.contract._count.renewals === 0,
  }))
}

/** 단가 플랜마다 그 몫이 따르는 결제 주기 — 그 플랜을 덮는 계약의 주기(13-182 판정 그대로, 03-flows 13 "월간 비용 나눠 보기") */
async function planPayParts(pcs: readonly PlanCosts[]): Promise<Map<string, PayPart>> {
  const targets = await softwareCoverTargets(pcs.map((x) => x.plan.softwareId))
  return new Map(pcs.map((x) => [x.plan.planId, planPayPart(idleSeatCover(x.plan.planId, targets(x.plan.softwareId)))]))
}

/**
 * 대시보드 월간 비용 카드의 최근 12개월 누적 막대(screens "대시보드" 카드 배치, 03-flows 13, 03-decisions 13-211 · 13-393 ①, 리뷰 R-337).
 * `cost` 조회 권한이 없으면 404 — 카드는 막대 없이 그린다. 금액(`cost.amount`)이 숨김이거나 소프트웨어 · 하드웨어 공개 설정이 모두 숨김이면 null.
 *
 * 지난 12개월(이번 달 포함)의 소프트웨어 월간 비용을 월 결제 · 연 결제 월분으로 가른 몫(`byPayPart`)과 하드웨어 감가상각(`cost.dashHardware` 가 보일 때만).
 * 카드 줄 "소프트웨어 월 환산"(`getSoftwareFigures`)과 같은 읽기(`contractFacts` → `sharesAt`, 플랜 단가는 지난 달 기록 · 이번 달 지금 값)라 달마다 그달 카드의 수와 같다.
 * 점마다 보이는 칸의 합 = `krw` — 카드의 큰 금액과 범례 세 금액이 이 값이다.
 */
export async function getMonthCostTrend(ctx: Ctx, today = kstToday()): Promise<MonthCostTrendDto | null> {
  requireRead(ctx)
  const showSoftware = canSeeField(ctx, fields.dashSoftware)
  const showHardware = canSeeField(ctx, fields.dashHardware)
  if ((!showSoftware && !showHardware) || !canSeeField(ctx, fields.amount)) return null
  const thisMonth = monthOf(today)
  const months = Array.from({ length: 12 }, (_, i) => addMonths(thisMonth, i - 11))
  const book = showHardware ? await hardwareBookOf(ctx) : null
  const contracts = showSoftware ? await contractFacts(months[0]!, thisMonth, {}, { ctx, today, payParts: true }) : []
  // 월간 비용 나눠 보기(13-211) — 계약을 월 결제 · 연 결제 월분으로 가른 묶음마다 같은 `sharesAt`. 두 몫의 합이 그달 소프트웨어 월간 비용이다
  const pay = byPayPart(contracts)
  const part = (p: PayPart, period: string) => sharesAt(pay[p], period).software
  const sw = (period: string) => (showSoftware ? part('MONTHLY', period) + part('ANNUAL', period) : 0n)
  const hw = (period: string) => (book ? depreciationAt(book.items, period) : 0n)
  const t = monthTrend(months.map((period) => ({ period, krw: sw(period) + hw(period) })))
  return {
    points: t.points.map((p) => ({
      period: p.period, krw: p.krw.toString(), pct: p.pct,
      monthly: showSoftware ? part('MONTHLY', p.period).toString() : null,
      annual: showSoftware ? part('ANNUAL', p.period).toString() : null,
      hardware: book ? hw(p.period).toString() : null,
    })),
    monthPct: t.monthPct,
  }
}

// ── 하드웨어 감가상각 · 교체 예상가 (03-flows 13 "하드웨어 감가상각", 03-decisions 13-187 · 13-188, 리뷰 R-99) ─────────

/**
 * 감가상각 장부 — 모든 자산(폐기 · 분실 확정 포함)의 구매가(7-3, 연동한 일회성 계약 → 개별 입력) · 취득일 · 내용연수(자산 `eolUntil` →
 * 분류 연수, 물려받은 값). 자산은 `lifecycle.reads`, 분류는 `classification.reads` 로만 읽는다(층 규칙).
 */
async function hardwareBookOf(ctx: Ctx): Promise<{ items: HardwareBookItem[]; lives: Map<string, ClassLifeDto>; names: Map<string, string> }> {
  const [assets, lives, purchases, rentals] = await Promise.all([
    listDepreciationAssets(ctx),
    listClassLives(ctx),
    contractFacts('0000-00', '0000-00', { cycle: 'ONETIME', targets: { some: { assetId: { not: null } } } }),
    contractFacts('0000-00', '0000-00', { cycle: { not: 'ONETIME' }, targets: { some: { assetId: { not: null } } } }),
  ])
  const byId = new Map(lives.map((l) => [l.id, l]))
  const prices = purchaseOf(
    assets.map((a) => ({ id: a.id, purchasePrice: a.purchasePrice === null ? null : BigInt(a.purchasePrice), purchasedAt: a.purchasedAt })),
    purchases,
  )
  const items = hardwareBook(assets, prices, leasedAssets(rentals), (id) => (id ? byId.get(id)?.years ?? null : null))
  return { items, lives: byId, names: new Map(assets.map((a) => [a.id, a.name])) }
}

/** 대분류 — 분류가 없거나 끊긴 자산은 "분류 없음" 한 묶음 */
const NO_CLASS = '-'
function topOf(lives: ReadonlyMap<string, ClassLifeDto>) {
  return (b: { classId: string | null }) => (b.classId ? lives.get(b.classId)?.topId ?? NO_CLASS : NO_CLASS)
}

function sumTotals(groups: Iterable<BookTotals>): BookTotals {
  const t: BookTotals = { count: 0, cost: 0n, accumulatedDepreciation: 0n, residualValue: 0n }
  for (const g of groups) {
    t.count += g.count
    t.cost += g.cost
    t.accumulatedDepreciation += g.accumulatedDepreciation
    t.residualValue += g.residualValue
  }
  return t
}

/** 교체 예상가 한 칸을 dto 로 — 금액은 `cost.amount` 가 보일 때만 */
function cellDto(c: ReplacementCell | undefined, showAmount: boolean): ReplacementCellDto {
  const v = c ?? { krw: 0n, count: 0, averaged: 0 }
  return { count: v.count, averaged: v.averaged, ...(showAmount ? { krw: v.krw.toString() } : {}) }
}

/** 말단 분류 연수가 줄 안에서 다르면 "3 ~ 5" */
function yearsText(ys: readonly (number | null)[]): string | null {
  const v = [...new Set(ys.filter((y): y is number => y !== null))].sort((a, b) => a - b)
  if (v.length === 0) return null
  return v.length === 1 ? String(v[0]) : `${v[0]} ~ ${v[v.length - 1]}`
}

/**
 * 하드웨어 자산 감가액 · 잔존가와 교체 예상가 상세(`/finance/hardware`, screens "재무 상세", 03-flows 13 "하드웨어 감가상각", 리뷰 R-99).
 * `cost` 조회 권한과 `cost.dashHardware` 가 있어야 한다 — 없으면 404(주소로 직접 와도 같다). `category` 는 대분류 id(없거나 모르는 값이면 전체).
 * 줄 — 전체면 대분류마다, 대분류를 고르면 그 아래 말단 분류마다. 처분 손실은 올해(한국 날짜) 폐기 · 분실 확정한 자산.
 */
export async function getHardwareFinance(
  ctx: Ctx, category: string | null, today = kstToday(), excludedPage: number | null = null,
): Promise<HardwareFinanceDto> {
  // 감가상각 탭의 `can` 과 같은 판정(리뷰 R-336)
  if (!canSeeFinanceHardware(ctx)) throw new NotFound()
  const showAmount = canSeeField(ctx, fields.amount)
  const showReplacement = canSeeField(ctx, fields.replacement)
  const thisMonth = monthOf(today)
  const thisYear = today.slice(0, 4)
  const book = await hardwareBookOf(ctx)
  const top = topOf(book.lives)

  // 거르기의 대분류 — 자산이 하나라도 있는 것만, 분류 화면 차례로
  const usedTops = new Set(book.items.map(top))
  const tops = [...book.lives.values()].filter((l) => l.level === 1 && usedTops.has(l.id)).sort((a, b) => a.topOrder - b.topOrder)
  const picked = category && tops.some((t) => t.id === category) ? category : null

  // 줄 열쇠 — 전체면 대분류, 고르면 말단 분류(그 대분류 밖 자산은 뺀다)
  const keyOf = (b: { classId: string | null }): string | null => {
    if (!picked) return top(b)
    return top(b) === picked ? (b.classId ?? NO_CLASS) : null
  }
  const label = (key: string) => {
    if (key === NO_CLASS) return ko.dash.noClass
    const l = book.lives.get(key)
    if (!l) return ''
    return picked ? l.path.slice(1).join(' › ') || l.path[0]! : l.path[0]!
  }
  const { groups, excludedItems } = bookTotals(book.items, thisMonth, keyOf)
  const repl = replacementEstimate(book.items, thisYear, keyOf)
  const keys = new Set<string>([...groups.keys(), ...repl.keys()])
  // 줄 안의 말단 분류 — 자산 목록 거르기 · 내용연수
  const leaves = new Map<string, Set<string>>()
  for (const b of book.items) {
    const k = keyOf(b)
    if (k === null || !b.classId) continue
    leaves.set(k, (leaves.get(k) ?? new Set()).add(b.classId))
  }
  const money = (v: bigint) => (showAmount ? v.toString() : undefined)
  // 잔존가 큰 순, 같으면 이름 순
  const residualOf = (key: string) => groups.get(key)?.residualValue ?? 0n
  const order = [...keys].sort((a, b) => {
    const x = residualOf(a)
    const y = residualOf(b)
    return x === y ? label(a).localeCompare(label(b), 'ko') : x > y ? -1 : 1
  })
  const rows = order.map((key) => {
    const g = groups.get(key) ?? { count: 0, cost: 0n, accumulatedDepreciation: 0n, residualValue: 0n }
    const r = repl.get(key)
    const ids = [...(leaves.get(key) ?? [])]
    return {
      key, label: label(key), years: yearsText(ids.map((id) => book.lives.get(id)?.years ?? null)), count: g.count,
      ...(showAmount ? { costKrw: money(g.cost), accumulatedKrw: money(g.accumulatedDepreciation), residualKrw: money(g.residualValue) } : {}),
      ...(showReplacement ? { thisYear: cellDto(r?.thisYear, showAmount), nextYear: cellDto(r?.nextYear, showAmount) } : {}),
      classIds: ids,
    }
  })

  const t = sumTotals(groups.values())
  const replAll = [...repl.values()]
  const sumCell = (k: 'thisYear' | 'nextYear') => replAll.reduce((s, c) => ({ krw: s.krw + c[k].krw, count: s.count + c[k].count }), { krw: 0n, count: 0 })
  const ty = sumCell('thisYear')
  const ny = sumCell('nextYear')
  // 처분 손실은 고른 대분류 안에서만
  const loss = disposalLossIn(book.items.filter((b) => keyOf(b) !== null), thisYear)
  return {
    period: thisMonth, thisYear, nextYear: String(Number(thisYear) + 1),
    categories: tops.map((l) => ({ id: l.id, name: l.path[0]! })),
    category: picked,
    rows,
    totals: {
      count: t.count,
      ...(showAmount ? { costKrw: money(t.cost), accumulatedKrw: money(t.accumulatedDepreciation), residualKrw: money(t.residualValue) } : {}),
    },
    replacement: showReplacement
      ? { thisYearCount: ty.count, nextYearCount: ny.count, ...(showAmount ? { thisYearKrw: money(ty.krw), nextYearKrw: money(ny.krw) } : {}) }
      : null,
    loss: { count: loss.count, ...(showAmount ? { krw: money(loss.krw) } : {}) },
    // 펼침 줄은 숫자를 센 같은 함수의 결과다 — 줄 수 = 숫자(13-199 ②). 펼쳤을 때만 그 쪽 50건을 싣는다(13-363 ② · ③)
    excluded: excludedItems.length,
    ...excludedPageOf(excludedItems.map((b) => ({ id: b.id, name: book.names.get(b.id) ?? '', missing: b.missing })), excludedPage),
  }
}

/**
 * 하드웨어 비용 카드(screens.md "대시보드", 03-flows 13). `cost.dashHardware` 가 보일 때만. 교체 예정 줄은
 * `cost.replacement` 도 보여야 담는다. 팀 · 직무 · 사용자별은 자산의 사용자로 묶고, 사용자가 없으면 "재고" 다.
 */
export async function getHardwareCard(ctx: Ctx, today = kstToday()): Promise<HardwareCardDto> {
  if (!canSeeField(ctx, fields.dashHardware)) throw new NotFound()
  const d = ko.dash
  const thisMonth = monthOf(today)
  const window = nextTwelve(thisMonth)
  const [contracts, held, people] = await Promise.all([
    contractFacts(thisMonth, window[window.length - 1]!),
    listCostAssets(ctx),
    listCostPeople(ctx),
  ])
  const prices = purchaseOf(
    held.assets.map((a) => ({ id: a.id, purchasePrice: a.purchasePrice === null ? null : BigInt(a.purchasePrice), purchasedAt: a.purchasedAt })),
    contracts,
  )
  const sum = summarizeHardware(held.assets, prices, leasedAssets(contracts), window)
  const total = sum.heldPrice
  const priceOf = (id: string) => prices.get(id)?.amount ?? 0n

  // 분류별 — 말단 분류의 경로("노트북 › 개발용")
  const byClass = new Map<string | null, { amount: bigint; count: number; priced: number }>()
  for (const a of held.assets) {
    const g = byClass.get(a.classId) ?? { amount: 0n, count: 0, priced: 0 }
    g.amount += priceOf(a.id)
    g.count += 1
    if (prices.has(a.id)) g.priced += 1
    byClass.set(a.classId, g)
  }
  const paths = new Map<string, string>()
  for (const id of byClass.keys()) {
    if (!id) continue
    // 시안처럼 끝 두 단계만 적는다("노트북 › 개발용") — 대분류는 카드 이름이 이미 말한다
    paths.set(id, await getClassPath(ctx, id).then((p) => p.names.slice(-2).join(' › ')).catch(() => ''))
  }
  const classNote = (g: { count: number; priced: number; amount: bigint }) => {
    const avg = perHead(g.amount, g.priced)
    return avg === null ? d.assetCount(g.count) : `${d.assetCount(g.count)} · ${d.average(won(avg))}`
  }
  const classRows = [...byClass].map(([id, g]) => ({ label: id ? paths.get(id) ?? '' : d.noClass, amount: g.amount, note: classNote(g), g }))
  const tabs: CostTabDto[] = [{
    key: 'class',
    center: { label: d.center.class, count: sum.heldCount, unit: d.unit.asset },
    lines: ranked(classRows, total, (_n, amt, items) => {
      const count = items.reduce((s, r) => s + r.g.count, 0)
      return line(d.restClass, amt, total, { note: `${d.assetCount(count)} · ${items.slice(0, 2).map((r) => r.label.split(' › ').pop()).join('·')} 등` })
    }),
  }]

  // 팀 · 직무 · 사용자별 — 자산의 사용자로
  const facts = new Map(people.people.map((p) => [p.id, p]))
  const hwGroup = (key: 'team' | 'job' | 'user'): CostTabDto => {
    const groups = new Map<string, { label: string; amount: bigint; count: number; shared: { amount: bigint; count: number } }>()
    let stock = { amount: 0n, count: 0 }
    // 공용(03-flows 13 · R-273) — 직무별은 직무가 없어 끝의 회색 줄 하나
    let sharedJob = { amount: 0n, count: 0 }
    let left = { amount: 0n, count: 0 }
    const orgName = new Map(people.orgs.map((o) => [o.id, o.name]))
    const jobName = new Map(people.jobs.map((j) => [j.id, j.name]))
    for (const a of held.assets) {
      const v = priceOf(a.id)
      const p = a.holderId ? facts.get(a.holderId) : undefined
      if (a.sharedOrgId) {
        if (key === 'job') { sharedJob = { amount: sharedJob.amount + v, count: sharedJob.count + 1 }; continue }
        // 팀별은 사용 조직에 넣고 그 몫을 따로 센다, 사용자별은 조직마다 "공용 · 조직" 한 줄
        const k = key === 'team' ? a.sharedOrgId : `shared:${a.sharedOrgId}`
        const org = orgName.get(a.sharedOrgId) ?? ''
        const g = groups.get(k) ?? { label: key === 'team' ? org : d.sharedOf(org), amount: 0n, count: 0, shared: { amount: 0n, count: 0 } }
        g.amount += v
        g.count += 1
        if (key === 'team') g.shared = { amount: g.shared.amount + v, count: g.shared.count + 1 }
        groups.set(k, g)
        continue
      }
      if (!a.holderId) { stock = { amount: stock.amount + v, count: stock.count + 1 }; continue }
      if (p?.left) { left = { amount: left.amount + v, count: left.count + 1 }; continue }
      const k = key === 'team' ? p?.orgId ?? '' : key === 'job' ? p?.jobRoleId ?? '' : a.holderId
      const label = key === 'team' ? (k ? orgName.get(k) ?? '' : d.noOrg) : key === 'job' ? (k ? jobName.get(k) ?? '' : d.noJob) : p?.name ?? ''
      const g = groups.get(k) ?? { label, amount: 0n, count: 0, shared: { amount: 0n, count: 0 } }
      g.amount += v
      g.count += 1
      groups.set(k, g)
    }
    const rows = [...groups.values()].map((g) => ({
      label: g.label, amount: g.amount, note: d.assetCount(g.count), count: g.count,
      ...(g.shared.count > 0 ? { after: [{ ...line(d.shared, g.shared.amount, total, { note: d.assetCount(g.shared.count) }), sub: true as const }] } : {}),
    }))
    const lines = ranked(rows, total, (n, amt, items) => line(
      key === 'team' ? d.restTeam : key === 'job' ? d.restJob : d.restItems(n), amt, total,
      { note: d.assetCount(items.reduce((s, r) => s + r.count, 0)) },
    ))
    return {
      key,
      center: { label: d.center[key], count: groups.size, unit: key === 'user' ? d.unit.person : d.unit.group },
      lines: [
        ...lines,
        ...(sharedJob.count ? [line(d.shared, sharedJob.amount, total, { note: d.assetCount(sharedJob.count) })] : []),
        ...(stock.count ? [line(d.stock, stock.amount, total, { note: d.assetCount(stock.count) })] : []),
        ...(left.count ? [line(d.left, left.amount, total, { note: d.assetCount(left.count) })] : []),
      ],
    }
  }
  tabs.push(hwGroup('team'))
  if (people.show.job) tabs.push(hwGroup('job'))
  if (held.show.holder) tabs.push(hwGroup('user'))

  return {
    period: thisMonth,
    heldCount: sum.heldCount,
    heldKrw: sum.heldPrice.toString(),
    noPriceCount: sum.noPriceCount,
    pricedCount: sum.pricedCount,
    leaseKrw: sharesAt(contracts, thisMonth).assetLease.toString(),
    replacement: canSeeField(ctx, fields.replacement)
      ? { label: windowLabel(window), count: sum.replacementCount, amountKrw: sum.replacementPrice.toString(), overdue: sum.replacementOverdue }
      : null,
    tabs,
  }
}

/**
 * 조직 화면의 조직별 소프트웨어 월 환산 — 하위 조직을 포함한 재직 인원의 사람 몫(05-questions U7-1 (ㄱ)). 퇴사자 · 미사용 ·
 * 공통 계약은 넣지 않는다. `cost.dashSoftware` 를 따른다(07-permissions "조직 화면의 비용 조각도 따른다").
 */
export async function listOrgCosts(ctx: Ctx, today = kstToday()): Promise<OrgCostDto[]> {
  if (!canSeeField(ctx, fields.dashSoftware)) throw new NotFound()
  const m = await allocateMonth(ctx, monthOf(today))
  const kids = new Map<string | null, string[]>()
  for (const o of m.people.orgs) kids.set(o.parentId, [...(kids.get(o.parentId) ?? []), o.id])
  const byId = new Map(m.people.orgs.map((o) => [o.id, o]))
  const out: OrgCostDto[] = []
  const walk = (parent: string | null, depth: number) => {
    for (const id of kids.get(parent) ?? []) {
      const tree = subtreeOf(id, m.people.orgs)
      let amt = 0n
      let n = 0
      for (const p of m.people.people) {
        if (p.left || !p.orgId || !tree.has(p.orgId)) continue
        n += 1
        amt += m.byPerson.get(p.id) ?? 0n
      }
      out.push({ id, name: byId.get(id)!.name, depth, people: n, amountKrw: amt.toString() })
      walk(id, depth + 1)
    }
  }
  walk(null, 0)
  return out
}

// ── 구매 정보 (자산 상세 조각, 03-decisions 7-3) ─────────────────────

/** 그 자산을 가리키는 일회성 계약 — 대상 전부를 읽어야 나눈 몫이 나온다. */
async function oneTimeFor(assetId: string) {
  return contractFacts('0000-00', '0000-00', { cycle: 'ONETIME', targets: { some: { assetId } } })
}

/**
 * 자산 상세의 "구매 정보"(screens.md "자산 상세"). `cost.purchase` 가 숨김이면 null — 조각이 아무것도 그리지 않는다.
 * 그 자산의 관리 책임자는 "관리 책임자" 열을 따른다(07-permissions). 계약 연동이면 개별 값은 보내지 않는다.
 */
export async function getAssetPurchaseInfo(ctx: Ctx, assetId: string): Promise<AssetPurchaseInfoDto | null> {
  const a = await getAssetPurchase(ctx, assetId)
  if (!canSeeField(ctx, fields.purchase, { managerId: a.managerId })) return null
  const contracts = await oneTimeFor(a.id)
  const p = purchaseOf([{ id: a.id, purchasePrice: a.purchasePrice === null ? null : BigInt(a.purchasePrice), purchasedAt: a.purchasedAt }], contracts).get(a.id)
  const names = new Map(contracts.map((c) => [c.id, c.name]))
  return {
    assetId: a.id,
    version: a.version,
    source: p?.source ?? 'NONE',
    amountKrw: p ? p.amount.toString() : null,
    day: p?.day ?? null,
    contracts: p?.source === 'CONTRACT' ? p.contracts.map((c) => ({ id: c.id, name: names.get(c.id) ?? '', assets: c.assets })) : [],
    manual: p?.source === 'CONTRACT' ? null : { price: a.purchasePrice, day: a.purchasedAt },
    canEdit: canWritePurchase(ctx, a.managerId) && p?.source !== 'CONTRACT',
  }
}

/**
 * 자산 등록 칸의 "취득일" · "구매가(원)" 를 그 자산의 개별 구매 정보로 쓴다(03-decisions 13-198 · 13-407 · 리뷰 R-112 · R-360, 04-architecture
 * `onCreate.asset`). **자산을 만든 같은 트랜잭션**에서 부른다 — 쓰기는 core 창구(`changePurchaseIn`)라 구매 정보 변경 이력도 같은 경계다.
 * 하나라도 막히면 자산도 만들어지지 않는다.
 *
 * `extra` 는 등록 칸이 열어 보지 않고 넘긴 `extra.cost` 값 — `{ purchasedAt: 'YYYY-MM-DD' | '', purchasePrice: '<정수>' | '' }`. 칸이 없는 사람
 * (구매 정보와 같은 판정이 아님)이 값을 보내면 403 이다 — 칸을 숨긴 것만으로 막지 않는다(절대 규칙 7). 판정은 자산 상세의 저장과 같은
 * 함수(`purchasePriceOf` · `purchaseDayOf`)다. 둘 다 비우면 아무것도 쓰지 않는다(변경 이력은 생성 1건).
 */
export async function recordNewAssetPurchaseTx(tx: Prisma.TransactionClient, ctx: Ctx, assetId: string, extra: unknown): Promise<void> {
  if (extra === undefined) return
  if (!canWritePurchase(ctx, null)) throw new Forbidden()
  if (typeof extra !== 'object' || extra === null || Array.isArray(extra)) throw new Invalid('구매 정보의 모양이 맞지 않습니다.')
  const v = extra as { purchasedAt?: unknown; purchasePrice?: unknown }
  const day = purchaseDayOf(v.purchasedAt)
  const price = purchasePriceOf(v.purchasePrice)
  if (day === null && price === null) return
  const repos = reposIn(tx)
  const a = await repos.asset.findById(assetId)
  if (!a) throw new NotFound(assetId)
  await changePurchaseIn(repos, { assetId, version: a.version, actorId: ctx.userId, purchasePrice: price, purchasedAt: day })
}

/**
 * 개별 구매가 — 0 이상의 원 단위 정수, 비우면 null. 자산 등록과 자산 상세 저장이 같은 판정을 쓴다(13-407 ③). 쉼표 · 기호는 받지 않는다 —
 * 화면이 `readMoneyInput` 으로 해석해 보낸다(13-440). 오류에 칸 키 `purchasePrice` 를 실어 화면이 그 칸에 오류 문구를 잇고 초점을 옮긴다(R-401)
 */
function purchasePriceOf(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null
  if (typeof raw !== 'string') throw new Invalid('구매가는 0 이상의 원 단위 정수로 입력하십시오.', 'purchasePrice')
  const price = raw.trim()
  if (price === '') return null
  if (!/^\d+$/.test(price) || Number(price) > MAX_MONEY) throw new Invalid('구매가는 0 이상의 원 단위 정수로 입력하십시오.', 'purchasePrice')
  return BigInt(price).toString()
}

/**
 * 개별 취득일 — 있는 날의 YYYY-MM-DD, 비우면 null. 오늘(KST)보다 뒤이면 일괄 등록과 같은 판정 · 문구로 거절한다(`acquiredDayProblem`,
 * 03-decisions 13-427 · 리뷰 R-384). 오류에 칸 키 `purchasedAt` 을 실어 화면이 그 칸에 초점을 옮긴다
 */
function purchaseDayOf(raw: unknown, today: string = kstToday()): string | null {
  if (raw === undefined || raw === null) return null
  if (typeof raw !== 'string') throw new Invalid('취득일은 YYYY-MM-DD 로 입력하십시오.', 'purchasedAt')
  const day = raw.trim()
  if (day === '') return null
  const problem = acquiredDayProblem(day, today)
  if (problem === 'day') throw new Invalid('취득일은 YYYY-MM-DD 로 입력하십시오.', 'purchasedAt')
  if (problem === 'future') throw new Invalid(ko.purchaseImport.future, 'purchasedAt')
  return day
}

export type PurchaseWrite = { assetId: string; version: number; purchasePrice: string | null; purchasedAt: string | null }

/**
 * 개별 구매가 · 취득일 쓰기 — `cost` 수정 권한(02-data-model `asset.purchasePrice`). 자산 표는 core 창구
 * (`changePurchase`)로 쓰고 `asset_event` 가 같은 트랜잭션에 남는다. 계약을 연동한 자산은 막는다 — 계약 값이 이긴다.
 */
export async function updateAssetPurchase(ctx: Ctx, input: PurchaseWrite): Promise<void> {
  const a = await getAssetPurchase(ctx, input.assetId)
  if (!canSeeField(ctx, fields.purchase, { managerId: a.managerId })) throw new NotFound()
  if (!canWritePurchase(ctx, a.managerId)) throw new Forbidden()
  const price = purchasePriceOf(input.purchasePrice)
  const day = purchaseDayOf(input.purchasedAt)
  if ((await oneTimeFor(a.id)).length > 0) {
    throw new Conflict('구매 계약이 연결된 자산입니다. 구매가는 계약에서 수정하십시오.')
  }
  await changePurchase(unitOfWork, {
    assetId: a.id, version: input.version, actorId: ctx.userId,
    purchasePrice: price, purchasedAt: day,
  })
}

// ── 구매 정보 가져오기(03-flows 14-2, 03-decisions 13-254, 리뷰 R-192) ──────────────
// 자산 CSV(14)의 묶음 표 · 이력 · 되돌리기를 쓰지 않는다. 미리보기는 저장하지 않고, 적용 때 같은 파일로 다시 판정한다(14-1 과 같다).

/** 파일 크기와 행 수 상한 — 자산 · 임직원 가져오기와 같다. api 도 크기를 먼저 본다 */
export const PURCHASE_IMPORT_MAX_BYTES = 1_000_000
export const PURCHASE_IMPORT_MAX_ROWS = 2_000

/** 가져오기는 `cost` 수정. 권한이 없으면 화면 · api 모두 없는 것과 같다(404). 자산마다의 쓰기는 판정이 관리 책임자로 다시 본다 */
function requireImportPurchase(ctx: Ctx) {
  if (!canManageCost(ctx)) throw new NotFound()
}

type PurchaseFile = { at: Record<PurchaseImportColumn, number>; rows: string[][]; unknown: UnknownColumn[] }

function readPurchaseCsv(bytes: Uint8Array): PurchaseFile {
  const m = ko.purchaseImport
  if (bytes.byteLength > PURCHASE_IMPORT_MAX_BYTES) throw new Invalid(m.tooBig)
  let table: string[][]
  try {
    // UTF-8 · CP949 해석은 가져오기 다섯 종류가 같은 함수다(리뷰 R-415)
    table = parseCsv(decodeCsv(bytes))
  } catch (e) {
    if (e instanceof CsvError) throw new Invalid(e.message)
    throw e
  }
  if (table.length < 2) throw new Invalid(m.needRows)
  if (table.length - 1 > PURCHASE_IMPORT_MAX_ROWS) throw new Invalid(m.tooManyRows)
  const head = readPurchaseHeader(table[0]!, table.slice(1))
  if ('missing' in head) throw new Invalid(m.missingCols(head.missing.join(', ')))
  return { at: head.at, rows: table.slice(1), unknown: head.unknown }
}

/** 일회성 구매 계약이 대상으로 가리키는 자산 — 계약 연동(계약이 이긴다, 03-decisions 7-3). 자산 상세 `oneTimeFor` 와 같은 조건 */
async function contractLinkedAssets(tx: Prisma.TransactionClient, assetIds: readonly string[]): Promise<Set<string>> {
  if (assetIds.length === 0) return new Set()
  const rows = await tx.contractTarget.findMany({
    where: { assetId: { in: [...assetIds] }, contract: { cycle: 'ONETIME' } },
    select: { assetId: true },
  })
  return new Set(rows.flatMap((r) => (r.assetId ? [r.assetId] : [])))
}

/** 지금 원장으로 줄마다 판정한다. 자산은 lifecycle 창구로 읽고, 자산마다 쓰기 판정(`canWritePurchase`)을 관리 책임자로 한다 */
async function judgePurchaseFile(ctx: Ctx, file: PurchaseFile): Promise<JudgedPurchaseRow[]> {
  const col = file.at['자산번호']
  const nos = file.rows.map((r) => (r[col] ?? '').trim()).filter(Boolean)
  const found = await listPurchaseImportAssets(ctx, nos)
  const assets = found.map((a) => ({ ...a, writable: canWritePurchase(ctx, a.managerId) }))
  const contractLinked = await contractLinkedAssets(prisma, assets.filter((a) => a.writable).map((a) => a.id))
  return judgePurchaseRows(file.at, file.rows, { assets, contractLinked, today: kstToday() })
}

/** 판정의 지문 — 미리보기와 적용의 지문이 다르면 그 사이 원장이 바뀐 것이다(14-1 과 같다) */
function purchaseFingerprint(rows: readonly JudgedPurchaseRow[]): string {
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex')
}

function purchasePreviewOf(rows: readonly JudgedPurchaseRow[], unknown: UnknownColumn[]): PurchaseImportPreviewDto {
  return {
    counts: countPurchaseJudged(rows),
    errors: rows.flatMap((r) => (r.kind === 'ERROR' ? [{ rowNo: r.rowNo, reasons: r.reasons }] : [])),
    unknown,
    fingerprint: purchaseFingerprint(rows),
  }
}

/** 미리보기 — 저장하지 않는다. 파일 원문도 남기지 않는다 */
export async function getPurchaseImportPreview(ctx: Ctx, bytes: Uint8Array): Promise<PurchaseImportPreviewDto> {
  requireImportPurchase(ctx)
  const file = readPurchaseCsv(bytes)
  return purchasePreviewOf(await judgePurchaseFile(ctx, file), file.unknown)
}

/**
 * 적용 — 트랜잭션 하나(03-flows 14-2 "기록"). 같은 파일을 다시 판정해 지문이 미리보기와 다르면 아무것도 바꾸지 않고 새 미리보기를
 * 돌려준다. 오류 · 계약 연동 · 그대로 줄은 건너뛴다. 바뀐 자산마다 core 창구(`changePurchaseIn`)로 써서 `asset_event` `FIELD_CHANGE`
 * (source `csv`, `after.via = "import"`)가 같은 경계에 남는다. 판정 뒤 다른 사람이 자산을 고쳤으면 version 이 어긋나(`Conflict`) 전부 되돌린다.
 */
export async function applyPurchaseImport(ctx: Ctx, input: { bytes: Uint8Array; fingerprint: string }): Promise<PurchaseImportApplyDto> {
  requireImportPurchase(ctx)
  const file = readPurchaseCsv(input.bytes)
  const rows = await judgePurchaseFile(ctx, file)
  if (purchaseFingerprint(rows) !== input.fingerprint) return { applied: false, preview: purchasePreviewOf(rows, file.unknown) }
  await prisma.$transaction(async (tx) => {
    // 계약 연동은 쓰는 트랜잭션 안에서 한 번 더 본다 — 판정 뒤 계약이 걸렸으면 아무것도 쓰지 않는다(다시 미리보기)
    const linked = await contractLinkedAssets(tx, rows.flatMap((r) => (r.kind === 'UPDATE' ? [r.assetId] : [])))
    if (linked.size > 0) throw new Conflict(ko.purchaseImport.stale)
    const repos = reposIn(tx)
    for (const r of rows) {
      if (r.kind !== 'UPDATE') continue
      await changePurchaseIn(repos, {
        assetId: r.assetId, version: r.version, actorId: ctx.userId,
        purchasePrice: r.set.purchasePrice, purchasedAt: r.set.purchasedAt, via: 'import',
      })
    }
  }, { timeout: 120_000, maxWait: 10_000 })
  return { applied: true, counts: countPurchaseJudged(rows) }
}

/**
 * 예시 CSV(07-permissions "내려받기 지점") — 구매가와 취득일이 둘 다 빈 자산의 자산번호 · 이름을 미리 채운다(03-flows 14-2). 계약 연동 자산과
 * 이 사람이 구매 정보를 쓸 수 없는 자산은 뺀다 — 넣어도 적용되지 않는 줄이다.
 */
export async function getPurchaseImportTemplate(ctx: Ctx): Promise<{ filename: string; body: string }> {
  if (!canManageCost(ctx)) throw new NotFound()
  const rows = await purchaseBlankRows(ctx)
  return {
    filename: purchaseTemplateFilename(kstToday()),
    body: toCsv([...PURCHASE_TEMPLATE_COLUMNS], rows.map((a) => [a.assetNo, a.name, '', ''])),
  }
}

/** 예시 파일에 들어갈 자산 수 — 화면의 "구매 정보가 빈 자산 n대" */
export async function countPurchaseBlank(ctx: Ctx): Promise<number> {
  requireImportPurchase(ctx)
  return (await purchaseBlankRows(ctx)).length
}

async function purchaseBlankRows(ctx: Ctx) {
  const blank = (await listPurchaseBlankAssets(ctx)).filter((a) => canWritePurchase(ctx, a.managerId))
  const linked = await contractLinkedAssets(prisma, blank.map((a) => a.id))
  return blank.filter((a) => !linked.has(a.id))
}

// ══ 재무 상세 — 갱신 예정 · 미사용 좌석 · 팀별 1인당 (screens "재무 상세", 03-flows 13 "재무 상세", 03-decisions 13-185 · 13-182, 리뷰 R-100) ══

/** 재무 상세의 소프트웨어 화면은 비용·계약 탭의 `can` 과 같은 판정 — `cost` 조회와 `cost.dashSoftware`(리뷰 R-336). 없으면 404(주소로 직접 와도) */
function requireFinanceSoftware(ctx: Ctx) {
  if (!canSeeFinanceSoftware(ctx)) throw new NotFound()
}

/** 사용 팀 글 — 둘까지는 이름, 셋부터 "n개 팀". 없으면 null */
function teamsText(names: readonly string[]): string | null {
  const v = [...new Set(names)].sort((a, b) => a.localeCompare(b, 'ko'))
  if (v.length === 0) return null
  return v.length <= 2 ? v.join(' · ') : ko.finx.teamsMany(v.length)
}

/** 좌석(소프트웨어 · 플랜)마다 쓰는 사람의 직속 조직 이름과 좌석 수를 찾는 함수 — 갱신 예정 · 미사용 좌석 표의 "사용 팀" */
async function seatTeams(ctx: Ctx) {
  const [seats, people] = await Promise.all([listSeatFacts(ctx), listCostPeople(ctx)])
  const orgOf = new Map(people.people.map((p) => [p.id, p.orgId]))
  const orgName = new Map(people.orgs.map((o) => [o.id, o.name]))
  const bySw = new Map(seats.software.map((s) => [s.id, s]))
  const of = (softwareId: string, planIds: readonly string[] | null) => {
    const list = (bySw.get(softwareId)?.seats ?? []).filter((s) => planIds === null || planIds.includes(s.planId))
    const names = list.map((s) => (s.personId ? orgOf.get(s.personId) : null)).map((o) => (o ? orgName.get(o) : undefined))
      .filter((n): n is string => !!n)
    return { teams: names, seats: list.length }
  }
  return { of, showSeats: seats.show.seats }
}

/**
 * 소프트웨어 라이선스 갱신 예정 금액 상세(`/finance/renewals`). 줄은 `renewalRows` 로 읽는다 — 기간 12개월이면
 * 머리 합계가 개요 줄의 금액과 같다. 6개월은 오늘부터 6개월 뒤 전날까지. 구분은 계약 통화(원화 · 외화).
 */
export async function getRenewalsFinance(
  ctx: Ctx, q: { range: 12 | 6; currency: 'all' | 'krw' | 'fx' }, today = kstToday(),
): Promise<RenewalsFinanceDto> {
  requireFinanceSoftware(ctx)
  const showAmount = canSeeField(ctx, fields.amount)
  const until = q.range === 12 ? yearAheadLast(today) : monthsAheadLast(today, 6)
  const { rows: all } = await renewalRows(ctx, today, until)
  const rows = all.filter((r) => (q.currency === 'all' ? true : q.currency === 'krw' ? r.currency === 'KRW' : r.currency !== 'KRW'))
  const months = periodsBetween(monthOf(today), monthOf(until))
  const byMonth = renewalMonths(rows, months)
  const planIds = [...new Set(rows.flatMap((r) => r.targets.map((t) => t.planId).filter((x): x is string => !!x)))]
  const [plans, teams] = await Promise.all([listPlanBriefs(ctx, planIds), seatTeams(ctx)])

  // 가장 큰 달 — 그달 금액이 가장 크고(같으면 이른 달), 이름은 그달 가장 큰 소프트웨어
  const peakMonth = byMonth.reduce<(typeof byMonth)[number] | null>((m, x) => (x.krw > 0n && (!m || x.krw > m.krw) ? x : m), null)
  const peakRow = peakMonth ? byAmountDesc(rows.filter((r) => r.on.slice(0, 7) === peakMonth.period).map((r) => ({ label: r.name, amount: r.krw })))[0] : undefined

  return {
    range: q.range, currency: q.currency,
    ...(showAmount ? { totalKrw: rows.reduce((s, r) => s + r.krw, 0n).toString() } : {}),
    peak: peakMonth && peakRow ? { period: peakMonth.period, name: peakRow.label, ...(showAmount ? { krw: peakMonth.krw.toString() } : {}) } : null,
    months: byMonth.map((m) => ({
      period: m.period, names: m.names, ...(showAmount ? { krw: m.krw.toString(), cumulative: m.cumulative.toString() } : {}),
    })),
    rows: rows.map((r) => {
      const sw = r.targets[0]?.softwareId ?? null
      const planNames = r.targets.map((t) => (t.planId ? plans.get(t.planId)?.name : undefined)).filter((n): n is string => !!n)
      // 대상 소프트웨어마다 그 플랜(플랜 계약) 또는 모든 좌석(소프트웨어 전체 계약)
      const used = r.targets.map((t) => teams.of(t.softwareId, t.planId ? [t.planId] : null))
      return {
        contractId: r.contractId, on: r.on, softwareId: sw, name: r.name,
        plan: planNames.length > 0 ? [...new Set(planNames)].join(' · ') : null,
        teams: teamsText(used.flatMap((u) => u.teams)),
        ...(teams.showSeats ? { seats: used.reduce((s, u) => s + u.seats, 0) } : {}),
        ...(showAmount ? { krw: r.krw.toString() } : {}),
        currency: r.currency === 'KRW' ? null : r.currency,
      }
    }),
  }
}

/** `day` 부터 n 개월 뒤 같은 날의 전날(그 날이 없는 달이면 그달 말일) — 갱신 예정 "앞으로 6개월" 의 끝 */
function monthsAheadLast(day: string, n: number): string {
  const target = addMonths(monthOf(day), n)
  const last = lastDayOf(target)
  return day.slice(8) > last.slice(8) ? last : addDays(`${target}-${day.slice(8)}`, -1)
}

/** 미사용 좌석 기록을 거슬러 볼 첫 달 — "이어진 달" 은 고른 기간보다 길 수 있다 */
const IDLE_HISTORY_FROM = '2000-01'

/**
 * 소프트웨어 미사용 좌석 비용 상세(`/finance/idle-seats`). 셈 — 단가 플랜의 달마다 빈 좌석(지난 달은 `plan_seat_month`,
 * 이번 달은 지금 값) × 그달 1석 월 단가(`planCosts` 의 `seatKrw`)를 고른 기간(12 · 6 · 3개월, 이번 달 포함)만큼 더한다. 
 * 줄은 기간 안에 빈 좌석이 있었던 플랜. 셀 좌석이 숨김인 플랜은 넣지 않는다.
 * `cuts` 는 "이번 달 미사용 비용" 카드의 축소 권고(13-182 · 13-393 ①) — 지금 빈 좌석이 있는 플랜을 덮는 계약의 결제 주기로 가른다.
 */
export async function getIdleSeatsFinance(ctx: Ctx, q: { months: 12 | 6 | 3 }, today = kstToday()): Promise<IdleSeatsFinanceDto> {
  requireFinanceSoftware(ctx)
  const showAmount = canSeeField(ctx, fields.amount)
  const thisMonth = monthOf(today)
  const months = periodsBetween(addMonths(thisMonth, 1 - q.months), thisMonth)
  const [pcs, history, teams] = await Promise.all([
    planCosts(ctx, months[0]!, thisMonth, undefined, today),
    listPlanCostBasis(ctx, { from: IDLE_HISTORY_FROM, to: thisMonth }),
    seatTeams(ctx),
  ])
  const shown = pcs.filter((x) => x.plan.show.seats)
  const hist = new Map(history.map((h) => [h.planId, h]))
  const byMonth = new Map(months.map((m) => [m, 0n]))
  // 월간 비용 쌓인 막대(13-211) — 플랜마다 그 플랜을 덮는 계약의 결제 주기로 월 결제 · 연 결제 월분을 가른다. 두 칸의 합 = 그달 금액
  const parts = showAmount ? await planPayParts(shown) : new Map<string, PayPart>()
  const monthlyBy = new Map(months.map((m) => [m, 0n]))
  let firstRecord: string | null = null
  const plans: IdleSeatsFinanceDto['plans'] = []
  for (const x of shown) {
    const basisAt = (period: string) => (period < thisMonth ? x.plan.months.get(period) : x.plan.live)
    let krw = 0n
    let any = false
    for (const period of months) {
      const b = basisAt(period)
      if (b && period < thisMonth && (firstRecord === null || period < firstRecord)) firstRecord = period
      const empty = b ? idleSeats(b.seatCap, b.seatsUsed) : 0
      if (empty === 0) continue
      any = true
      const seatKrw = x.byMonth.get(period)?.seatKrw ?? null
      if (seatKrw !== null) {
        krw += seatKrw * BigInt(empty)
        byMonth.set(period, byMonth.get(period)! + seatKrw * BigInt(empty))
        if (parts.get(x.plan.planId) === 'MONTHLY') monthlyBy.set(period, monthlyBy.get(period)! + seatKrw * BigInt(empty))
      }
    }
    if (!any) continue
    const h = hist.get(x.plan.planId)
    for (const p of h?.months.keys() ?? []) if (firstRecord === null || p < firstRecord) firstRecord = p
    const streak = idleStreak((p) => {
      const b = p < thisMonth ? h?.months.get(p) : x.plan.live
      return b ? idleSeats(b.seatCap, b.seatsUsed) : null
    }, thisMonth)
    const live = x.plan.live
    plans.push({
      softwareId: x.plan.softwareId, planId: x.plan.planId, label: planLabel(x.plan),
      teams: teamsText(teams.of(x.plan.softwareId, [x.plan.planId]).teams),
      used: Math.max(0, live.seatsUsed), idle: idleSeats(live.seatCap, live.seatsUsed), cap: live.seatCap, streak,
      ...(showAmount ? { seatKrw: x.byMonth.get(thisMonth)?.seatKrw?.toString() ?? null, krw: krw.toString() } : {}),
    })
  }
  // 누계 큰 순(금액이 숨김이면 미사용 좌석 많은 순), 같으면 이름 순
  plans.sort((a, b) => {
    const d = showAmount ? Number(BigInt(b.krw ?? '0') - BigInt(a.krw ?? '0')) : b.idle - a.idle
    return d !== 0 ? Math.sign(d) : a.label.localeCompare(b.label, 'ko')
  })
  const total = [...byMonth.values()].reduce((s, v) => s + v, 0n)
  // 그래프 아래 목록(13-207) — 지금 미사용 좌석이 있는 플랜 전부, 이번 달 금액은 위 달별 셈의 이번 달 몫과 같다
  const nowRows = byIdleNow(plans.filter((p) => p.idle > 0).map((p) => ({
    softwareId: p.softwareId, planId: p.planId, label: p.label, idle: p.idle, cleanup: needsCleanup(p.streak),
    nowKrw: p.seatKrw ? BigInt(p.seatKrw) * BigInt(p.idle) : null,
  })))
  const start = recordStart(firstRecord, months)
  // 축소 권고(13-182) — 지금 빈 좌석이 있는 플랜마다 덮는 계약의 결제 주기 · 다음 갱신일, 금액은 결제 주기 한 번분(`idleSeatKrw`)
  const idleNow = shown.filter((x) => idleSeats(x.plan.live.seatCap, x.plan.live.seatsUsed) > 0)
  const coverTargets = await softwareCoverTargets(idleNow.map((x) => x.plan.softwareId))
  const cuts: IdleSeatsFinanceDto['cuts'] = []
  for (const x of idleNow) {
    const cover = idleSeatCover(x.plan.planId, coverTargets(x.plan.softwareId))
    if (cover === null) continue
    const seats = idleSeats(x.plan.live.seatCap, x.plan.live.seatsUsed)
    const krw = idleSeatKrw(x.byMonth.get(thisMonth)?.seatKrw ?? null, seats, cover.cycle)
    cuts.push({
      label: planLabel(x.plan), seats, cycle: cover.cycle, renewOn: cover.renewOn,
      ...(showAmount ? { krw: krw === null ? null : krw.toString() } : {}),
    })
  }
  cuts.sort((a, b) => b.seats - a.seats || a.label.localeCompare(b.label, 'ko'))
  return {
    months: q.months,
    cuts,
    recorded: recordedMonths(firstRecord, months),
    idleSeats: plans.reduce((s, p) => s + p.idle, 0),
    ...(showAmount ? {
      totalKrw: total.toString(),
      now: {
        krw: byMonth.get(thisMonth)!.toString(),
        rows: nowRows.map(({ nowKrw, ...r }) => ({ ...r, krw: nowKrw === null ? null : nowKrw.toString() })),
      },
    } : {}),
    trend: showAmount ? months.map((period) => {
      const all = byMonth.get(period)!
      const monthly = monthlyBy.get(period)!
      return { period, krw: all.toString(), monthly: monthly.toString(), annual: (all - monthly).toString(), recorded: idleMonthKind(period, start, all.toString()) !== 'none' }
    }) : null,
    plans,
  }
}

/**
 * 팀별 1인당 소프트웨어 월 비용 상세(`/finance/team-cost`). 03-flows 13 표 — 그달 팀의 사람 몫 합(나누기 규칙 1 ~ 5, 비교 탭 팀별과 같은
 * `allocateSoftware` · `splitPeople`) ÷ 그 팀의 **지금** 재직 인원(퇴사 제외, 원 단위 내림). 지난달도 지금 소속 · 지금 좌석으로 센다 —
 * 소속 · 좌석 기록을 두지 않는다(화면에 적는다). 달마다 바뀌는 것은 계약 · 플랜 단가의 그달 몫(`sharesAt`)이다. 공통 계약 · 미사용 · 퇴사자 몫은
 * 넣지 않는다. 팀은 직속 조직(U7-1 (ㄱ)) — 조직 없음은 줄이 없다.
 */
export async function getTeamCostFinance(
  ctx: Ctx, q: { team: string | null; months: 3 | 6 | 12 }, today = kstToday(),
): Promise<TeamCostFinanceDto> {
  requireFinanceSoftware(ctx)
  const showAmount = canSeeField(ctx, fields.amount)
  const thisMonth = monthOf(today)
  const periods = periodsBetween(addMonths(thisMonth, 1 - q.months), thisMonth)
  const [contracts, seats, people] = await Promise.all([
    contractFacts(periods[0]!, thisMonth, {}, { ctx, today, payParts: true }),
    listSeatFacts(ctx),
    listCostPeople(ctx),
  ])
  const facts = new Map(people.people.map((p) => [p.id, p]))
  const heads = headcount(people.people, (p) => p.orgId)
  const perMonth = periods.map((period) => {
    const shares = sharesAt(contracts, period)
    const byPerson = new Map<string, bigint>()
    for (const sw of seats.software) {
      const s = shares.bySoftware.get(sw.id)
      if (!s) continue
      for (const [p, v] of allocateSoftware(sw.plans, sw.seats, s).byPerson) byPerson.set(p, (byPerson.get(p) ?? 0n) + v)
    }
    return splitPeople(byPerson, facts, (p) => p.orgId).groups
  })
  // 이번 달 팀 막대의 두 색(13-211) — 월 결제 계약 · 플랜 몫만 같은 나누기로 돌린 팀 몫이 "월 결제", 나머지가 "연 결제 월분"(합 = 팀 몫)
  const monthlyNow = showAmount ? (() => {
    const shares = sharesAt(byPayPart(contracts).MONTHLY, thisMonth)
    const byPerson = new Map<string, bigint>()
    for (const sw of seats.software) {
      const s = shares.bySoftware.get(sw.id)
      if (!s) continue
      for (const [p, v] of allocateSoftware(sw.plans, sw.seats, s).byPerson) byPerson.set(p, (byPerson.get(p) ?? 0n) + v)
    }
    return splitPeople(byPerson, facts, (p) => p.orgId).groups
  })() : null
  // 팀 — 어느 달이든 몫이 있거나 지금 재직 인원이 있는 직속 조직, 조직 화면 차례
  const used = new Set<string>([...heads.keys(), ...perMonth.flatMap((g) => [...g.keys()])].filter((k): k is string => k !== null))
  const teams = people.orgs.filter((o) => used.has(o.id)).map((o) => ({ id: o.id, name: o.name }))
  const picked = q.team && teams.some((t) => t.id === q.team) ? q.team : null
  const rows = teams.filter((t) => picked === null || t.id === picked).map((t) => {
    const n = heads.get(t.id) ?? 0
    const amounts = perMonth.map((g) => g.get(t.id)?.amount ?? 0n)
    const per = amounts.map((a) => perHead(a, n))
    const last = per[per.length - 1] ?? null
    const prev = per.length > 1 ? per[per.length - 2] ?? null : null
    return {
      orgId: t.id, name: t.name, people: n,
      ...(showAmount ? {
        perHead: per.map((v) => (v === null ? null : v.toString())),
        totalKrw: amounts[amounts.length - 1]!.toString(),
        ...teamPayParts(amounts[amounts.length - 1]!, monthlyNow?.get(t.id)?.amount ?? 0n),
        pct: last === null || prev === null ? null : changePct(prev, last),
      } : {}),
    }
  })
  return { months: q.months, team: picked, teams, periods, rows }
}

// ══ 내년 소프트웨어 라이선스 예상 비용 (screens "재무 상세" `/finance/forecast`, 03-flows 13 표 "내년 예상 비용", 03-decisions 13-189, 리뷰 R-101) ══

/**
 * 예상 인상률의 재료 — 소프트웨어마다 그 소프트웨어를 대상으로 한 계약(갱신 사슬의 고리, 원화는 그 계약의 환율 — 연도별 비용과 같은 `toKrw`),
 * 회사 평균(모든 소프트웨어 계약의 갱신 기록), 가장 최근 소비자물가, 관리자 값. 계약은 보관 · 해지한 것도 넣는다 — 지난 갱신의 기록이다.
 * 여러 소프트웨어를 덮는 계약은 소프트웨어마다 넣는다.
 */
async function raiseInputs(ctx: Ctx) {
  const [basis, admin] = await Promise.all([raiseBasis(prisma), listSoftwareRaises(ctx)])
  const { bySw, autoOf, cpi } = basis
  /** 그 소프트웨어의 예상 인상률 — `useAdmin` 이 거짓이면 관리자 값을 비웠을 때의 값(수정 칸의 "자동") */
  const raiseOf = (softwareId: string, useAdmin = true) => {
    const a = useAdmin ? admin.get(softwareId) ?? null : null
    return a === null ? autoOf(softwareId) : expectedRaise({ admin: a, chain: null, company: null, cpi: null })
  }
  /** 가장 최근 계약 — 표의 줄을 누르면 그 계약의 연도별 비용으로 간다 */
  const latestOf = (softwareId: string): string | null => {
    let best: ChainContract | null = null
    for (const c of bySw.get(softwareId) ?? []) {
      if (!best || c.startDate > best.startDate || (c.startDate === best.startDate && c.createdAt > best.createdAt)) best = c
    }
    return best?.id ?? null
  }
  return { raiseOf, latestOf, admin, cpi }
}

/**
 * 관리자 값을 뺀 재료 — 계약의 갱신 사슬 · 회사 평균 · 가장 최근 소비자물가. `autoOf` 는 관리자 값을 비웠을 때의 인상률과 근거(수정 칸의 "자동").
 * 관리 책임자의 입력을 받을 때(13-221)는 쓰기와 같은 트랜잭션에서 읽는다 — 그래서 트랜잭션 클라이언트를 받는다(목록 · 상세는 `prisma`).
 */
async function raiseBasis(tx: Prisma.TransactionClient) {
  const [rows, cpi] = await Promise.all([
    tx.contract.findMany({
      where: { targets: { some: { softwareId: { not: null } } } },
      select: {
        id: true, previousId: true, cycle: true, amount: true, fxRate: true, startDate: true, createdAt: true,
        targets: { select: { softwareId: true } },
      },
    }),
    tx.cpiRate.findFirst({ orderBy: { period: 'desc' }, select: { period: true, rate: true } }),
  ])
  const bySw = new Map<string, ChainContract[]>()
  const all: ChainContract[] = []
  for (const r of rows) {
    const c: ChainContract = {
      id: r.id, previousId: r.previousId, cycle: r.cycle, krw: BigInt(toKrw(r.amount.toString(), money(r.fxRate))),
      startDate: dayOf(r.startDate)!, createdAt: r.createdAt.getTime(),
    }
    all.push(c)
    for (const sw of new Set(r.targets.map((t) => t.softwareId).filter((x): x is string => !!x))) {
      bySw.set(sw, [...(bySw.get(sw) ?? []), c])
    }
  }
  const company = companyRaise(pairRaises(all))
  const cpiRow = cpi ? { period: cpi.period, rate: Number(cpi.rate.toString()) } : null
  const autoOf = (softwareId: string) => expectedRaise({
    admin: null, chain: chainRaise(bySw.get(softwareId) ?? []), company, cpi: cpiRow?.rate ?? null,
  })
  return { bySw, autoOf, cpi: cpiRow }
}

/**
 * 내년 예상 줄 — 이번 달 월간 비용이 있는 소프트웨어마다 올해 금액(월간 비용 × 12, 지금 좌석) × (1 + 예상 인상률). 좌석 변화 · 환율은 넣지 않는다.
 * 이번 달 월간 비용은 대시보드 카드 줄 "소프트웨어 월간 비용" · 비교 탭 소프트웨어별과 같은 읽기(`allocateMonth`)다. 내년 예상이 큰 순, 같으면 이름 순.
 */
async function forecastRows(ctx: Ctx, today: string) {
  const thisMonth = monthOf(today)
  const [m, inputs] = await Promise.all([allocateMonth(ctx, thisMonth), raiseInputs(ctx)])
  // 이번 달 몫이 있는 계약 · 단가 플랜이 덮는 플랜 — 표의 "소프트웨어 · 플랜"
  const planIdsOf = new Map<string, Set<string>>()
  for (const c of m.contracts) {
    const got = sharesAt([c], thisMonth).bySoftware
    for (const t of c.targets) {
      if (!t.softwareId || !t.planId || !got.has(t.softwareId)) continue
      planIdsOf.set(t.softwareId, (planIdsOf.get(t.softwareId) ?? new Set()).add(t.planId))
    }
  }
  const plans = await listPlanBriefs(ctx, [...planIdsOf.values()].flatMap((x) => [...x]))
  const rows = m.perSoftware.filter((x) => x.a.total > 0n).map(({ id, name, a }) => {
    const { pct, source } = inputs.raiseOf(id)
    const thisYear = a.total * 12n
    const names = [...(planIdsOf.get(id) ?? [])].map((p) => plans.get(p)?.name).filter((n): n is string => !!n)
    return {
      softwareId: id, name, plan: names.length > 0 ? [...new Set(names)].sort((x, y) => x.localeCompare(y, 'ko')).join(' · ') : null,
      pct, source, contractId: inputs.latestOf(id), thisYear, nextYear: raisedAmount(thisYear, pct),
    }
  })
  rows.sort((x, y) => (y.nextYear > x.nextYear ? 1 : y.nextYear < x.nextYear ? -1 : x.name.localeCompare(y.name, 'ko')))
  return { rows, cpi: inputs.cpi }
}

/** 개요 줄 · 상세 머리의 합계 — 올해 · 내년 예상 합과 올해 대비 %, 가장 많이 오르는 소프트웨어(상승분이 같으면 앞 줄) */
function forecastTotals(rows: readonly { name: string; thisYear: bigint; nextYear: bigint }[]) {
  const thisYear = rows.reduce((s, r) => s + r.thisYear, 0n)
  const nextYear = rows.reduce((s, r) => s + r.nextYear, 0n)
  let top: { name: string; up: bigint } | null = null
  for (const r of rows) {
    const up = r.nextYear - r.thisYear
    if (up > 0n && (!top || up > top.up)) top = { name: r.name, up }
  }
  return { thisYear, nextYear, pct: changePct(thisYear, nextYear), top }
}

/**
 * 내년 소프트웨어 라이선스 예상 비용 상세(`/finance/forecast`). 머리 합계는 `forecastTotals` 의 합이다.
 * `cost` 조회와 `cost.dashSoftware` 가 없거나 `cost.forecast` 가 숨김이면 404(주소로 직접 와도, 리뷰 R-426). 금액 칸은 `cost.amount` 가 보일 때만 싣는다(절대 규칙 2).
 */
export async function getForecastFinance(ctx: Ctx, today = kstToday()): Promise<ForecastFinanceDto> {
  if (!canSeeForecast(ctx)) throw new NotFound()
  const showAmount = canSeeField(ctx, fields.amount)
  const { rows, cpi } = await forecastRows(ctx, today)
  const t = forecastTotals(rows)
  return {
    year: Number(today.slice(0, 4)) + 1,
    cpi,
    rows: rows.map((r) => ({
      softwareId: r.softwareId, name: r.name, plan: r.plan, pct: r.pct, source: r.source, contractId: r.contractId,
      ...(showAmount ? { thisYearKrw: r.thisYear.toString(), nextYearKrw: r.nextYear.toString() } : {}),
    })),
    ...(showAmount ? { thisYearKrw: t.thisYear.toString(), nextYearKrw: t.nextYear.toString(), pct: t.pct } : {}),
  }
}

/**
 * 소프트웨어 상세 · 수정의 "내년 예상 인상률(%)" 칸(screens "다른 화면에 더하는 칸", 리뷰 R-101 · R-122) — 그 소프트웨어의 `cost.amount` 가 보일 때만
 * (관리 책임자는 맡은 소프트웨어의 공개 범위로, 13-221. 없으면 404 — 화면은 보일 때만 부른다). 관리자 값과, 그 값을 비웠을 때 쓰는 자동 값 · 근거,
 * 그리고 이 사람이 지금 이 칸을 쓸 수 있는가(`editable` — 관리 책임자는 자동 값이 없을 때만).
 */
export async function findSoftwareRaise(ctx: Ctx, softwareId: string): Promise<SoftwareRaiseDto> {
  const raise = await findSoftwareRaiseSummary(ctx, softwareId)
  if (!raise) throw new NotFound()
  return raise
}

/**
 * `findSoftwareRaise` 와 같은 값이되, 금액이 보이지 않으면 404 대신 null — 소프트웨어 상세 요약 줄의 "내년 예상 인상률" 칸(screens 소프트웨어 상세
 * "요약 줄", 03-decisions 13-225 · 리뷰 R-125)은 상세를 여는 사람마다 그리므로, 칸을 뺄지를 이 값으로 고른다. 관리 책임자는 맡은 소프트웨어의
 * 공개 범위로 본다(13-221) — 화면이 따로 판정하지 않고 여기서 `managerId` 로 판정한다. 내년 예상 비용이 숨김이면 이 값도 null 이다(`canSeeRaise`, 리뷰 R-426).
 */
export async function findSoftwareRaiseSummary(ctx: Ctx, softwareId: string): Promise<SoftwareRaiseDto | null> {
  // 소프트웨어 상세를 열 수 있는 사람만(account `getSoftware` 와 같은 판정) — 금액 칸이 숨김인 것은 그다음, 없는 것이 정상이라 null
  if (!canReadSoftware(ctx)) throw new NotFound()
  const sw = await findSoftwareRaiseRow(prisma, softwareId)
  if (!sw || !canSeeRaise(ctx, sw.managerId)) return null
  const inputs = await raiseInputs(ctx)
  const auto = inputs.raiseOf(softwareId, false)
  const access = raiseWriteOf(ctx, sw.managerId)
  // 관리 책임자의 쓰기 판정은 `updateSoftwareRaise` 와 같다 — 자동 값이 없을 때만(13-221). 요약 줄 "입력" 버튼은 이 사람에게만(13-225)
  const byManager = access === 'noAuto' && auto.source === 'NONE'
  return { admin: inputs.admin.get(softwareId) ?? null, auto, editable: access === 'any' || byManager, summaryInput: byManager }
}

/** 관리 책임자가 인상률을 쓴 경로 — 변경 이력과 처리 내역 알림에 적는다(03-flows 21 "기록") */
const PATH_RAISE = '소프트웨어 상세 › 내년 예상 인상률'

/**
 * "내년 예상 인상률(%)" 쓰기(03-decisions 13-221 · 리뷰 R-122). 판정은 `raiseWriteOf` — 금액이 보이지 않으면 404(07-pitfalls 34), 보이지만 쓸 수
 * 없으면 403. 관리 책임자는 **자동 값이 없을 때만** 쓴다 — 자동 값은 같은 트랜잭션에서 계약을 읽어 판정하므로 화면을 거치지 않은 요청도 같다(절대 규칙 7).
 * 쓰기는 core 창구(`changeSoftwareRaiseIn`)라 `change_log` 가 같은 경계다. 관리 책임자 자격으로 썼으면 커밋 뒤 최고 관리자에게 보고한다(03-flows 21).
 * 값은 −50 ~ 100, 소수 한 자리(`parseRaise`), null 이면 비움(자동).
 */
export async function updateSoftwareRaise(
  ctx: Ctx, input: { softwareId: string; version: number; expectedRaisePct: string | null },
): Promise<void> {
  const done = await prisma.$transaction(async (tx) => {
    const sw = await findSoftwareRaiseRow(tx, input.softwareId)
    // `canSeeRaise` 와 같은 판정 — 구조 테스트(authz)이 policy 의 정책을 직접 부르는지 보므로 풀어 적는다
    if (!sw || !canSeeField(ctx, fields.amount, { managerId: sw.managerId }) || isHiddenFromReaders(ctx, fields.forecast)) throw new NotFound()
    const access = raiseWriteOf(ctx, sw.managerId)
    if (!access) throw new Forbidden()
    const pct = input.expectedRaisePct === null ? null : parseRaise(input.expectedRaisePct)
    if (pct === undefined) throw new Invalid('내년 예상 인상률은 -50 ~ 100 사이의 숫자로, 소수 한 자리까지 입력합니다. 비우면 자동으로 정합니다.')
    if (access === 'noAuto' && (await raiseBasis(tx)).autoOf(sw.id).source !== 'NONE') throw new Forbidden()
    const byManager = access === 'noAuto' && !canManageAccount(ctx)
    await changeSoftwareRaiseIn(tx, ctx, {
      id: sw.id, version: input.version, pct, ...(byManager ? { mark: { byManager: true as const, path: PATH_RAISE } } : {}),
    })
    return { sw, byManager }
  })
  if (done.byManager) {
    await reportManagerAction(ctx, { id: done.sw.id, label: done.sw.name, href: `/software/${done.sw.id}` }, '내년 예상 인상률을 변경했습니다', PATH_RAISE)
  }
}

// ── 소비자물가 수집(05-operations "소비자물가 수집", 03-decisions 13-189, 리뷰 R-101) ─────────

/**
 * 소비자물가 수집 작업 `cpi-collect`(매월 20일 11:00). 지난 24개월 지수를 받아(`ecos.ts`) 달마다 전년 동월 대비 상승률을 `cpi_rate` 에 넣는다 —
 * **이미 있는 달은 둔다**(한 번 쓴 숫자를 바꾸지 않는다). 그래서 빠진 달을 다음 달 작업이 채운다. 인증키(`ECOS_API_KEY`)가 없으면 아무것도 하지
 * 않는다. 받지 못하면 던진다 — 작업 기록이 남고 마지막 줄이 그대로 쓰인다. `fetchJson` 은 테스트가 응답을 흉내 낼 때 바꾼다(실제 호출 없음).
 * `cpi_rate` 는 그 표 자체가 수집 기록이라 `change_log` 를 남기지 않는다(03-service "이력을 따로 남기지 않는 자리").
 */
export async function runCpiCollect(now = new Date(), fetchJson?: EcosFetch): Promise<{ saved: number; skipped: 'no-key' | 'no-data' | null }> {
  const key = process.env.ECOS_API_KEY
  if (!key) {
    log.warn({ job: 'cpi-collect' }, '소비자물가 인증키가 없어 수집을 건너뛴다')
    return { saved: 0, skipped: 'no-key' }
  }
  const to = monthOf(kstToday(now))
  const rows = await fetchCpiIndex(key, addMonths(to, -(ECOS_MONTHS - 1)), to, fetchJson)
  const rates = cpiRates(rows ?? [])
  if (rates.length === 0) return { saved: 0, skipped: 'no-data' }
  const saved = await prisma.$transaction(async (tx) => (await tx.cpiRate.createMany({
    data: rates.map((r) => ({ period: r.period, rate: new Prisma.Decimal(r.rate.toFixed(1)), source: 'ecos' })),
    skipDuplicates: true,
  })).count)
  log.info({ job: 'cpi-collect', saved, got: rates.length }, '소비자물가 수집')
  return { saved, skipped: null }
}

// ── 클라우드 사용료 자동 반영(03-flows 38 · 03-decisions 13-342 · 리뷰 R-288) ─────────────────

export type CloudBillRunResult = {
  collect: Awaited<ReturnType<typeof collectCloudBills>>
  contracts: number
  months: number
  currencyMismatch: string[]
}

/**
 * 하루 한 번(예약 `cloud-bill`). core 가 받은 계정별 달 금액(`cloud_bill`)을 "연동 계정" 이 걸린 월 단위 계약의 달별 금액에 넣는다.
 * 확정된 달만, 결제가 붙지 않고 사람이 고치지 않은 달만(`planBillApply`). 계약 하나가 트랜잭션 하나 — 금액과 이력 한 줄을 함께(절대 규칙 6).
 * 수집이 실패해도 이전에 받은 확정 금액으로 반영은 그대로 돈다(이전 금액 유지).
 */
export async function runCloudBill(now = new Date(), collect = collectCloudBills): Promise<CloudBillRunResult> {
  const result = await collect(undefined, undefined, now)
  const linked = await prisma.contract.findMany({
    where: { cloudAccountId: { not: null }, archivedAt: null },
    select: { id: true, name: true, cloudAccountId: true, currency: true, fxRate: true },
  })
  let contracts = 0
  let months = 0
  const currencyMismatch: string[] = []
  for (const c of linked) {
    const bills = await cloudBillsOf(c.cloudAccountId!)
    if (bills.length === 0) continue
    const n = await prisma.$transaction(async (tx) => {
      const accruals = await tx.costAccrual.findMany({
        where: { contractId: c.id, period: { in: bills.map((b) => b.period) } },
        select: { id: true, period: true, amountKrw: true, paymentId: true, autoOff: true, autoAt: true },
      })
      const plan = planBillApply(
        bills,
        accruals.map((a) => ({ id: a.id, period: a.period, amountKrw: a.amountKrw.toString(), paid: a.paymentId !== null, autoOff: a.autoOff })),
        { currency: c.currency, fxRate: money(c.fxRate) },
      )
      if (plan.currencyMismatch) currencyMismatch.push(c.id)
      const autoOf = new Map(accruals.map((a) => [a.id, a.autoAt]))
      // 금액도 같고 이미 자동 표시가 있는 달은 건드리지 않는다 — 매일 같은 이력이 쌓이지 않게
      const todo = plan.apply.filter((x) => !(x.same && autoOf.get(x.accrualId)))
      if (todo.length === 0) return 0
      for (const x of todo) {
        await tx.costAccrual.update({ where: { id: x.accrualId }, data: { amountKrw: new Prisma.Decimal(x.after), autoAt: now } })
      }
      const changed = todo.filter((x) => !x.same)
      if (changed.length > 0) {
        // 계약마다 하루 한 줄 — 바뀐 달만 전후 값을 적는다(이력이 달마다 쌓이지 않게)
        await writeCollectChangeLog(tx, {
          entity: 'contract', entityId: c.id, type: 'ACCRUAL_AUTO',
          label: `${c.name} · AWS …${accountTail(c.cloudAccountId!)}`, action: 'UPDATE',
          before: Object.fromEntries(changed.map((x) => [x.period, x.before])),
          after: Object.fromEntries(changed.map((x) => [x.period, x.after])),
        })
      }
      return todo.length
    })
    if (n > 0) { contracts++; months += n }
  }
  if (currencyMismatch.length > 0) {
    log.warn({ job: 'cloud-bill', contracts: currencyMismatch.length }, '계약 통화와 청구 통화가 달라 반영하지 않은 계약이 있다')
  }
  return { collect: result, contracts, months, currencyMismatch }
}

/** 계약 상세의 자동 반영 상태 — 연동 계정이 없거나 연동하지 않은 설치처면 null */
export async function getContractCloud(ctx: Ctx, contractId: string, now = new Date()): Promise<ContractCloudDto | null> {
  requireRead(ctx)
  const p = cloudProvider()
  if (!p) return null
  const c = await prisma.contract.findUnique({ where: { id: contractId }, select: { cloudAccountId: true, cycle: true } })
  if (!c?.cloudAccountId || c.cycle !== 'MONTHLY') return null
  const [state, est] = await Promise.all([
    cloudBillState(now),
    cloudEstimateOf(c.cloudAccountId),
  ])
  return {
    accountTail: accountTail(c.cloudAccountId),
    lastOkAt: state?.lastOkAt ?? null,
    failed: billFailedFor(state, c.cloudAccountId),
    failedPeriod: billFailedFor(state, c.cloudAccountId) ? state!.lastPeriod : null,
    estimate: est,
  }
}

/**
 * "연동 계정" 선택 칸의 값 — 연동하지 않은 설치처면 null(칸을 그리지 않음).
 * 미리 선택(screens 계약 "클라우드 사용료 연동 계정"): 거래처가 AWS 인 월간 계약이 하나이고 연결 안 된 계정도 하나면 그 계약에 그 계정
 */
export async function listCloudAccountOptions(ctx: Ctx): Promise<CloudAccountOptionsDto | null> {
  requireRead(ctx)
  if (!cloudProvider()) return null
  const [accounts, linked, awsMonthly] = await Promise.all([
    cloudAccounts(),
    prisma.contract.findMany({ where: { cloudAccountId: { not: null } }, select: { id: true, name: true, cloudAccountId: true } }),
    prisma.contract.findMany({
      where: { cycle: 'MONTHLY', archivedAt: null, vendor: partText('AWS') },
      select: { id: true, cloudAccountId: true }, take: 2,
    }),
  ])
  const by = new Map(linked.map((l) => [l.cloudAccountId!, l]))
  const options = accounts.map((a) => ({ accountId: a.accountId, alias: a.alias, takenBy: by.get(a.accountId)?.name ?? null, takenId: by.get(a.accountId)?.id ?? null }))
  const free = options.filter((o) => !o.takenId)
  const only = awsMonthly.length === 1 && !awsMonthly[0]!.cloudAccountId && free.length === 1
  return { options, suggest: only ? { contractId: awsMonthly[0]!.id, accountId: free[0]!.accountId } : null }
}

/** 연결할 계약이 없는 계정 수 — 비용 · 계약 필터 줄 오른쪽 · 외부 연동 줄 아래 "연결할 계약 없음 · 계정 n개"(0 이면 그리지 않음) */
export async function countUnlinkedCloudAccounts(): Promise<number> {
  if (!cloudProvider()) return 0
  const [accounts, linked] = await Promise.all([
    cloudAccounts(),
    prisma.contract.findMany({ where: { cloudAccountId: { not: null } }, select: { cloudAccountId: true } }),
  ])
  const used = new Set(linked.map((l) => l.cloudAccountId))
  return accounts.filter((a) => !used.has(a.accountId)).length
}

/**
 * 대시보드 월간 비용 카드의 "클라우드 사용료 $903.22 · €120.00 [추정]" 한 줄(03-flows 38 · 디자인 회신 2026-12-23).
 * 연동 계정이 걸린 보관 안 된 월간 계약의 이번 달 추정액을 통화마다 더한다 — 원화로 바꾸지 않는다. 없으면 빈 배열(줄 숨김)
 */
export async function getCloudEstimateLine(ctx: Ctx, now = new Date()): Promise<{ amount: string; currency: string }[]> {
  requireRead(ctx)
  if (!cloudProvider()) return []
  const linked = await prisma.contract.findMany({
    where: { cloudAccountId: { not: null }, cycle: 'MONTHLY', archivedAt: null }, select: { cloudAccountId: true },
  })
  const period = kstPeriod(now)
  const by = new Map<string, number>()
  for (const e of await cloudEstimatesOf(linked.map((l) => l.cloudAccountId!))) {
    if (e.period !== period) continue
    by.set(e.currency, Math.round(((by.get(e.currency) ?? 0) + Number(e.amount)) * 100) / 100)
  }
  return [...by].sort(([a], [b]) => a.localeCompare(b)).map(([currency, v]) => ({ currency, amount: v.toFixed(2) }))
}

/** 대시보드 시작 순서 "계약" 단계의 완료 여부(flows/core-common 49, 리뷰 R-342) — 계약이 **있는지만** 읽는다(해지 · 보관도 등록한 계약이다) */
export async function findStartStepState(): Promise<{ done: boolean }> {
  return { done: (await prisma.contract.findFirst({ select: { id: true } })) !== null }
}
