// 월간 내보내기(03-flows 15). 층 3.
//
// 아래 층은 reads 로만 읽는다(절대 규칙 3). 자기 표는 export_snapshot 하나다. 묶음은 달마다 하나,
// 만든 모습 그대로 5년 — 고치지 않고 다시 만들지 않는다.

import { isFeatureOn } from '@/core/domain/features'
import { createHash } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import { fileStore } from '@/core/infra/file-store'
import { AREAS, SYSTEM_CTX, type Ctx } from '@/core/domain/auth/ctx'
import {
  canExport, canManagePermissions, canReadAllAccounts, canReadAsset, canReadAudit, canReadChangeLog, canReadExport, canReadExports,
  canReadLoss, canSeeCost, canSeeLoginLog,
} from '@/core/domain/auth/policy'
import { Conflict, Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import { kstStamp, kstToday } from '@/core/domain/day'
import { showDate } from '@/core/ui/date'
import { storeZip } from '@/core/domain/archive/zip'
import { listChangesForExport, listOwnChanges, writeChangeLog, writeSystemChangeLog } from '@/core/app/record/change-log'
import { listDeploysBetween } from '@/core/app/record/deploy-record'
import { notify } from '@/core/app/notify'
import { reportUnmaskedExport } from '@/core/app/notify/anomaly'
import { requirePiReason, writePiExport } from '@/core/app/record/pi-access'
import { actorLabeler, actorNameLabeler, listAccountLabels, listAccountNames, unknownActor } from '@/core/app/account/names'
import { maskLogin, maskName } from '@/core/domain/mask'
import {
  ASSET_QUERY_KEYS, countAssetsNow, countRecoveryPlansNow, listRecoveryPlansNow, getAssetQueryBrief, listAssetEventsBetween, listAssetIdsByQuery, listAssetsAsOf, listAssetsNow, listRiskFactsNow,
  type AssetQuery,
} from '@/modules/lifecycle/reads'
import { filterCondition } from '@/core/domain/multi-filter'
import { getClassPath, listResolvedAttrDefs } from '@/modules/classification/reads'
import { listPeopleBriefs } from '@/modules/directory/reads'
import { listCostsForExport, listMonthlyCosts, listSoftwareRenewals } from '@/modules/cost/reads'
import { countLedgerUsers, listLedgerUsersForExport } from '@/core/app/access/ledger-users'
import { countAccountsForExport, countSoftwareForExport, listAccountsForExport, listSoftware } from '@/modules/account/reads'
import { getLatestAuditBrief, getLatestAuditForExport } from '@/modules/inventory-audit/reads'
import { listLoginLogsForExport } from '@/modules/ip-guard/reads'
import { listEosDates } from '@/modules/eol/reads'
import { endpointConfigured } from '@/core/app/endpoint/read'
import { cloudConfigured } from '@/core/app/cloud/read'
import type {
  AssetsPresetDto, ExportDto, ExportListDto, ExportOrigin, InstantExportDto, InstantRecordDto, InstantSummaryDto, InstantTargetDto,
} from './dto'
import {
  assetsFile, changesFile, changesFilterOf, changesFilterText, costsFile, defaultPeriod, deploysFile, disposedFile, FILES,
  INSTANT_FILES, INSTANT_ROW_LIMIT, INSTANT_TARGET_FEATURE, instantAccountsFile, instantAssetsFile, instantAuditFile, instantChangesFile,
  instantCostsFile, instantFilename, instantRecoveryFile, instantRiskFile, riskOffText, instantLoginsFile, instantManifestText, instantSoftwareFile, instantUsersFile, isLastMonthlyAttempt,
  manifestText, manualPeriods, bundleFilename, rangeFilename, rangeMonths, rangeProblem, rangeYears,
  orderTargets, PERIOD_TARGETS, periodProblem, periodRange, periodText, previousPeriod, retentionCutoff,
  type ChangesFilter, type CsvFile, type InstantLookup, type InstantPeriod, type InstantTarget, type Lookup, type SoftwareExportRow,
} from './rules'
import { ko } from './locales/ko'
import { AREA_LABEL, LEVEL_LABEL, common } from '@/core/locales/ko'

const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/

const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')

/** 월간 묶음 목록은 `export` 조회(05-questions U3-9). 권한이 없으면 404. */
function requireRead(ctx: Ctx) {
  if (!canReadExports(ctx)) throw new NotFound()
}

/** 수동 생성 · 내려받기는 `export` 수정. 목록만 보는 사람에게는 403. */
function requireExport(ctx: Ctx) {
  requireRead(ctx)
  if (!canExport(ctx)) throw new Forbidden()
}

// ── 묶음 만들기 ──────────────────────────────────────

/**
 * 이벤트의 수행자. 5년 보관 파일이라 **이름만** — 이메일로 대신하지 않는다(03-flows 15). 못 찾은 수행자와
 * 시스템은 화면과 같은 규칙으로 적는다(screens.md "수행자 표시"). `user` 는 core 창구로(R-12).
 */
const actorNames = (ids: (string | null)[]) => actorNameLabeler(ids)

/** 그 달의 파일을 만들어 zip 하나로. 아래 층은 reads 로만 읽는다. */
async function buildBundle(ctx: Ctx, period: string, generatedAt: Date, origin: ExportOrigin) {
  const { from, to } = periodRange(period)
  const [assets, events, costs, deploys] = await Promise.all([
    listAssetsAsOf(ctx, to),
    listAssetEventsBetween(ctx, from, to),
    listMonthlyCosts(ctx, period),
    // 운영 배포 기록(13-304 ②) — core 의 기록 표, 사람 정보가 없다
    listDeploysBetween(from, to),
  ])

  const shapes = [...assets, ...events.flatMap((e) => [e.before, e.after])].filter((s) => s !== null)
  const classIds = [...new Set(shapes.map((s) => s.classId).filter((x): x is string => Boolean(x)))]
  const [paths, defs, people, actors] = await Promise.all([
    Promise.all(classIds.map(async (id) => [id, (await getClassPath(ctx, id).catch(() => null))?.names.join(' > ') ?? ''] as const)),
    Promise.all(classIds.map(async (id) => [id, await listResolvedAttrDefs(ctx, id).catch(() => [])] as const)),
    // 사용자 · 관리 책임자(리뷰 R-53)의 이름 · 조직
    listPeopleBriefs(ctx, shapes.flatMap((s) => [s.holderId, s.managerId]).filter((x): x is string => Boolean(x))),
    actorNames(events.map((e) => e.actorId)),
  ])
  const pathOf = new Map(paths)
  const defsOf = new Map(defs)
  const look: Lookup = {
    classPath: (id) => (id ? pathOf.get(id) ?? '' : ''),
    attrLabels: (id) => (id ? defsOf.get(id) ?? [] : []).map((d) => ({ key: d.key, label: d.label })),
    person: (id) => (id ? people.get(id) ?? null : null),
    actor: actors,
    opStatus: ko.opStatus, eventType: ko.eventType,
    source: ko.exportSource, contractCycle: ko.contractCycle, yes: ko.exportYes, no: ko.exportNo,
  }

  const disposed = disposedFile(events, look)
  const deployed = deploysFile(deploys, look)
  const csvs = [
    assetsFile(assets, look), changesFile(events, look), ...(disposed ? [disposed] : []), costsFile(costs, look),
    ...(deployed ? [deployed] : []),
  ]
  const enc = new TextEncoder()
  const files = csvs.map((f) => {
    const bytes = enc.encode(f.text)
    return { name: f.name, rows: f.rows, sha256: sha256(bytes), bytes }
  })
  const manifest = manifestText({
    period, generatedAt, origin: ko.exportOrigin[origin] ?? origin,
    files, disposedNone: disposed === null, deploysNone: deployed === null,
  })
  // zip 의 시각 칸은 시간대가 없다 — 받는 사람이 보는 한국 시각으로 옮겨 적는다
  const zip = storeZip(
    [...files.map((f) => ({ name: f.name, bytes: f.bytes })), { name: FILES.manifest, bytes: enc.encode(manifest) }],
    new Date(generatedAt.getTime() + 9 * 3_600_000),
  )
  return { zip, files: files.map(({ name, rows, sha256 }) => ({ name, rows, sha256 })), hasCost: costs.length > 0 }
}

/**
 * 묶음 하나를 만들어 둔다. 파일을 먼저 두고 행을 만든다 — 저장소(S3)는 DB 트랜잭션에 들어오지 않는다.
 * 같은 달을 동시에 만들면 유일 제약이 하나만 남기고, 진 쪽은 자기 파일을 지우고 물러난다.
 *
 * @param actor 수동 생성한 사람. 자동이면 null — 이력은 수행자 없음·system
 */
async function saveBundle(
  period: string, origin: ExportOrigin, actor: Ctx | null, now: Date,
): Promise<{ id: string; created: boolean }> {
  // 스케줄 작업은 core 의 SYSTEM_CTX 로 원장을 읽는다 — 사람이 아니다. 이력에는 수행자 없음 · system 으로 남는다(X-4).
  const built = await buildBundle(actor ?? SYSTEM_CTX, period, now, origin)
  const id = crypto.randomUUID()
  // 열쇠마다 id 를 붙인다 — 같은 달을 동시에 만들 때 서로의 파일을 덮지 않게
  const fileKey = `exports/${period}-${id}.zip`
  const digest = sha256(built.zip)
  await fileStore().put(fileKey, built.zip, 'application/zip')
  try {
    await prisma.$transaction(async (tx) => {
      await tx.exportSnapshot.create({
        data: {
          id, period, fileKey, sha256: digest, size: built.zip.byteLength, files: built.files,
          hasCost: built.hasCost, origin, generatedBy: actor?.userId ?? null, generatedAt: now,
        },
      })
      const entry = {
        entity: 'export_snapshot', entityId: id, type: 'EXPORT_CREATE',
        label: `${period} — ${ko.exportOrigin[origin]}`, action: 'CREATE' as const,
        after: { period, sha256: digest, size: built.zip.byteLength, origin, files: built.files },
      }
      if (actor) await writeChangeLog(tx, actor, entry)
      else await writeSystemChangeLog(tx, entry)
    })
  } catch (e) {
    await fileStore().delete(fileKey).catch(() => {})
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return { id: '', created: false }
    throw e
  }
  await notify({
    kind: 'EXPORT_READY', targetId: id, href: '/exports',
    title: ko.exportReadyTitle(showDate(period)), body: ko.exportReadyBody(showDate(period), built.files.length + 1),
    dedupeKey: `export:${period}`,
  })
  return { id, created: true }
}

const hasBundle = async (period: string) =>
  (await prisma.exportSnapshot.count({ where: { period } })) > 0

// ── 화면 ─────────────────────────────────────────────

function toDto(ctx: Ctx, s: {
  id: string; period: string; generatedAt: Date; origin: string; files: Prisma.JsonValue
  size: number; sha256: string; hasCost: boolean
}): ExportDto {
  return {
    id: s.id, period: s.period, generatedAt: kstStamp(s.generatedAt), origin: s.origin as ExportOrigin,
    files: (Array.isArray(s.files) ? s.files : []) as ExportDto['files'],
    size: s.size, sha256Short: s.sha256.slice(0, 12), canDownload: canReadExport(ctx, s),
  }
}

/** 월별 묶음 목록과, 수동으로 만들 수 있는 지난 달(아직 없는 달). */
export async function listExports(ctx: Ctx, now = new Date()): Promise<ExportListDto> {
  requireRead(ctx)
  const rows = await prisma.exportSnapshot.findMany({ orderBy: { period: 'desc' }, take: 60 })
  const dtos = rows.map((r) => toDto(ctx, r))
  // 기간 다운로드는 받을 수 있는 묶음만 센다(행마다 canReadExport — 연도 칸의 수 · 빠진 달 수가 실제로 담기는 것과 같게)
  const periods = dtos.filter((d) => d.canDownload).map((d) => d.period)
  return {
    rows: dtos, missing: manualPeriods(now, new Set(rows.map((r) => r.period))),
    range: { periods, years: rangeYears(periods, now) },
  }
}

/** 수동 생성 — 아직 묶음이 없는 지난 달(최근 12개월)만. 이미 있는 달은 다시 만들지 않는다. */
export async function createExport(ctx: Ctx, input: { period: string }, now = new Date()): Promise<{ id: string }> {
  requireExport(ctx)
  if (!PERIOD_RE.test(input.period)) throw new Invalid('기간은 YYYY-MM 으로 입력하십시오.')
  const existing = await prisma.exportSnapshot.findMany({ select: { period: true } })
  if (!manualPeriods(now, new Set(existing.map((e) => e.period))).includes(input.period)) {
    throw new Conflict('이미 묶음이 있거나 만들 수 없는 달입니다. 지난 12개월 중 묶음이 없는 달만 선택하십시오.')
  }
  const r = await saveBundle(input.period, 'MANUAL', ctx, now)
  if (!r.created) throw new Conflict('그 사이 같은 달 묶음이 만들어졌습니다. 화면을 새로고침하십시오.')
  return { id: r.id }
}

/**
 * 내려받기 — 절대 규칙 7 의 "내보내기" 지점. **묶음 행을 읽어 정책을 묻고, 그다음에 파일을 읽는다**
 * (07-permissions "내려받기 지점"). 권한이 없으면 없는 것과 같다.
 */
export async function getExportFile(ctx: Ctx, id: string): Promise<{ filename: string; bytes: Uint8Array }> {
  const s = await prisma.exportSnapshot.findUnique({ where: { id } })
  if (!s || !canReadExport(ctx, s)) throw new NotFound()
  const bytes = await fileStore().get(s.fileKey)
  if (!bytes) throw new NotFound()
  return { filename: bundleFilename(s.period), bytes }
}

/**
 * 월별 묶음의 기간 다운로드(03-flows 15 "월별 묶음의 기간 다운로드", 13-390 ② · 리뷰 R-331) — 절대 규칙 7 의 "내보내기" 지점.
 * 고른 기간의 묶음 행을 읽어 **행마다 정책을 묻고, 그다음에 파일을 읽는다**(07-permissions "내려받기 지점"). 저장된 원본 zip 을
 * 다시 만들지 않고 그대로 담으므로 묶음마다의 SHA-256 은 달별 다운로드와 같다. 하나라도 읽지 못하거나 SHA-256 이 기록과 다르면
 * 전체를 실패로 돌린다 — 일부만 담은 파일을 보내지 않는다. 기능 "월간 내보내기" 가 꺼져 있으면 없는 것과 같다.
 */
export async function getExportRangeFile(
  ctx: Ctx, input: { from: string; to: string }, now = new Date(),
): Promise<{ filename: string; bytes: Uint8Array }> {
  requireRead(ctx)
  if (!isFeatureOn(ctx.features, 'monthly-export')) throw new NotFound()
  const problem = rangeProblem(input, now)
  if (problem) throw new Invalid(ko.rangeProblem[problem])
  const rows = await prisma.exportSnapshot.findMany({
    where: { period: { in: rangeMonths(input.from, input.to) } }, orderBy: { period: 'asc' },
  })
  const allowed = rows.filter((r) => canReadExport(ctx, r))
  if (allowed.length === 0) throw new NotFound()
  const entries: { name: string; bytes: Uint8Array }[] = []
  const broken: string[] = []
  for (const r of allowed) {
    const bytes = await fileStore().get(r.fileKey).catch(() => null)
    if (!bytes || sha256(bytes) !== r.sha256) broken.push(r.period)
    else entries.push({ name: bundleFilename(r.period), bytes })
  }
  if (broken.length > 0) throw new Conflict(ko.rangeBroken(broken.map((p) => showDate(p))))
  return {
    filename: rangeFilename(allowed[0]!.period, allowed.at(-1)!.period),
    // zip 의 시각 칸은 시간대가 없다 — 받는 사람이 보는 한국 시각으로 옮겨 적는다(묶음을 만들 때와 같다)
    bytes: storeZip(entries, new Date(now.getTime() + 9 * 3_600_000)),
  }
}

// ── 일일 작업 ────────────────────────────────────────

/** 매월 1일 09:00·09:10·09:20·09:30. 이미 있으면 건너뛰고, 09:30 도 실패하면 알린다(05-operations). */
export async function runMonthlyExport(now = new Date()): Promise<{ period: string; created: boolean }> {
  const period = previousPeriod(now)
  if (await hasBundle(period)) return { period, created: false }
  try {
    return { period, created: (await saveBundle(period, 'SCHEDULE', null, now)).created }
  } catch (e) {
    if (isLastMonthlyAttempt(now)) {
      await notify({
        kind: 'EXPORT_FAILED', href: '/exports', title: ko.exportFailTitle(showDate(period)), body: ko.exportFailBody(showDate(period)),
        dedupeKey: `export-failed:${period}:${kstToday(now)}`,
      })
    }
    throw e
  }
}

/** 놓친 실행 보정 — 매일 10:00. 전월 묶음이 없으면 만든다. 실패하면 알린다. */
export async function runExportCatchUp(now = new Date()): Promise<{ period: string; created: boolean }> {
  const period = previousPeriod(now)
  if (await hasBundle(period)) return { period, created: false }
  try {
    return { period, created: (await saveBundle(period, 'CATCH_UP', null, now)).created }
  } catch (e) {
    await notify({
      kind: 'EXPORT_FAILED', href: '/exports', title: ko.exportFailTitle(showDate(period)), body: ko.exportFailBody(showDate(period)),
      dedupeKey: `export-failed:${period}:${kstToday(now)}`,
    })
    throw e
  }
}

/**
 * 만든 뒤 5년이 지난 묶음을 지운다(03-flows 15 "보관과 파기"). 묶음마다 파일을 먼저 지우고, 한
 * 트랜잭션에서 행을 지우며 `EXPORT_PURGE` 를 남긴다 — CSV 원본 정리(03-flows 14)와 같은 순서.
 */
export async function runExportCleanup(now = new Date()): Promise<{ purged: number }> {
  const old = await prisma.exportSnapshot.findMany({ where: { generatedAt: { lt: retentionCutoff(now) } } })
  for (const s of old) {
    await fileStore().delete(s.fileKey)
    await prisma.$transaction(async (tx) => {
      const r = await tx.exportSnapshot.deleteMany({ where: { id: s.id } })
      if (r.count === 0) return
      await writeSystemChangeLog(tx, {
        entity: 'export_snapshot', entityId: s.id, type: 'EXPORT_PURGE',
        label: `${s.period} — 보관 5년 경과`, action: 'DELETE',
        before: { period: s.period, sha256: s.sha256, generatedAt: s.generatedAt, origin: s.origin },
      })
    })
  }
  return { purged: old.length }
}

// ── 즉시 내보내기 (03-flows 15 "즉시 내보내기", 단계 U-12i) ──────────

/** 생성 기록의 대상 종류(06-glossary "대상 종류" `instant_export`)와 이벤트 */
const INSTANT_ENTITY = 'instant_export'
const INSTANT_EVENT = 'EXPORT_GENERATED'
/** 최근 내보낸 기록 줄 수 — 5행, 전체는 변경 이력에서(13-390 ② · screens/evidence "최근 내보낸 기록") */
const RECENT_LIMIT = 5

/**
 * 대상마다 그 원장을 가진 쪽이 보는 조회 권한 — 각 모듈의 reads(변경 이력은 core 의 창구)가 같은 판정을 다시 한다. 없으면 대상 줄을
 * 잠그고(로그인 이력은 줄이 없다 — 13-30), api 로 불러도 막는다(월간 묶음의 계약 · 비용이 `cost` 조회를 보는 것과 같은 꼴).
 */
const CAN_READ_TARGET: Record<InstantTarget, (ctx: Ctx) => boolean> = {
  assets: canReadAsset,
  accounts: canReadAllAccounts,
  changes: canReadChangeLog,
  logins: canSeeLoginLog,
  audit: canReadAudit,
  // 2026-12-01(03-decisions 13-108 ~ 13-110, 리뷰 R-45) — 소프트웨어는 계정 목록과 같은 `software` 조회(좌석 · 이용자 · 관리 책임자가 빠짐없이
  // 실린다), 비용은 `cost` 조회, 원장 사용자는 권한 관리와 같은 자리라 최고 관리자만
  software: canReadAllAccounts,
  costs: canSeeCost,
  users: canManagePermissions,
  // 핵심 자산 복구 계획(13-302 · 리뷰 R-256) — 자산 목록과 같은 `asset` 조회, 기능 `recovery-plan` 이 켜졌을 때만
  recovery: (ctx) => canReadAsset(ctx) && isFeatureOn(ctx.features, 'recovery-plan'),
  // 위험 평가 자료(13-327 · 리뷰 R-279) — 자산 목록과 같은 `asset` 조회, 기능 `risk-export` 가 켜졌을 때만. 사고 칸은 따로 `loss` 조회를 본다
  risk: (ctx) => canReadAsset(ctx) && isFeatureOn(ctx.features, INSTANT_TARGET_FEATURE.risk),
}

/** 위험 평가 자료의 칸 — 보안 사고 조회가 없으면 사고 칸을 뺀다(소프트웨어 갱신일과 같은 규칙, 03-flows 15) */
const riskWithIncidents = (ctx: Ctx) => canReadLoss(ctx)

type GeneratedAfter = {
  targets?: string[]
  selected?: number | null
  /** 자산 목록 화면의 거르기 값(13-183) — 있으면 자산 목록은 그 조건으로 다시 거른 것 */
  assetQuery?: Record<string, string[]> | null
  period?: InstantPeriod | null
  masked?: boolean
  files?: { name: string; rows: number }[]
}

/** 생성 기록 한 줄의 "내용" — 대상(고른 자산 수) · 기간 · 가림(정본 Ex13 "변경 이력 · 10월" 꼴) */
function recordContent(after: GeneratedAfter): string {
  const parts = (after.targets ?? []).map((t) => {
    const word = ko.targetShort[t] ?? t
    if (t === 'assets' && typeof after.selected === 'number') return `${word}(${ko.pickedAssets(after.selected)})`
    // 거른 조건으로 내보낸 자산 수는 파일의 행 수다 — 조건의 말(사람 이름이 들 수 있음)은 적지 않는다
    if (t === 'assets' && after.assetQuery) {
      const rows = after.files?.find((f) => f.name === INSTANT_FILES.assets)?.rows
      return `${word}(${ko.filteredAssets(Number(rows) || 0)})`
    }
    return word
  })
  if (after.period?.from && after.period.to) parts.push(periodText(after.period))
  if (after.masked) parts.push(ko.recordMasked)
  return parts.join(' · ')
}

/**
 * 내보내기 화면의 즉시 내보내기 몫 — 대상 줄(건수 · 잠금)과 최근 내보낸 기록. 화면을 여는 권한은 월별 목록과 같은 `export` 조회,
 * 새 내보내기는 `export` 수정이 있을 때만 그린다(05-questions U3-9 와 같은 나눔).
 */
export async function getInstantExport(ctx: Ctx, now = new Date()): Promise<InstantExportDto> {
  requireRead(ctx)
  const can = (t: InstantTarget) => CAN_READ_TARGET[t](ctx)
  const [assets, accounts, audit, rows, software, users] = await Promise.all([
    can('assets') ? countAssetsNow(ctx) : null,
    can('accounts') ? countAccountsForExport(ctx) : null,
    can('audit') ? getLatestAuditBrief(ctx) : null,
    listOwnChanges(INSTANT_ENTITY, [INSTANT_EVENT], RECENT_LIMIT),
    can('software') ? countSoftwareForExport(ctx) : null,
    can('users') ? countLedgerUsers(ctx) : null,
  ])
  const recovery = await countRecoveryPlansNow(ctx)
  const targets: InstantTargetDto[] = [
    { key: 'assets', label: ko.targetLabel.assets!, available: assets !== null, note: assets === null ? ko.targetNoAccess : ko.targetCount(assets) },
    // 위험 평가 자료(13-327 · 리뷰 R-279) — 자산 목록 바로 아래. 기능이 꺼졌으면 줄이 없다. 칸 목록은 title(디자인 합의)
    ...(isFeatureOn(ctx.features, INSTANT_TARGET_FEATURE.risk)
      ? [{
        key: 'risk' as const, label: ko.targetLabel.risk!, available: can('risk'), note: can('risk') ? ko.targetRiskNote : ko.targetNoAccess,
        ...(can('risk') ? { title: riskWithIncidents(ctx) ? ko.targetRiskTitle : ko.targetRiskTitle.replace(' · 사고(1년)', '') } : {}),
      }]
      : []),
    { key: 'accounts', label: ko.targetLabel.accounts!, available: accounts !== null, note: accounts === null ? ko.targetNoAccess : ko.targetCount(accounts) },
    { key: 'changes', label: ko.targetLabel.changes!, available: can('changes'), note: can('changes') ? ko.targetPeriod : ko.targetNoAccess },
    // 로그인 이력은 볼 권한이 없으면 줄이 없다 — 잠긴 줄로도 보이지 않는다(03-decisions 13-30)
    ...(can('logins') ? [{ key: 'logins' as const, label: ko.targetLabel.logins!, available: true, note: ko.targetPeriod }] : []),
    {
      key: 'audit', label: ko.targetLabel.audit!, available: audit !== null,
      note: !can('audit') ? ko.targetNoAccess : audit === null ? ko.targetNoRound : ko.targetAudit(audit.name, audit.items),
    },
    // 소프트웨어 · 원장 사용자 · 비용(13-107 ~ 13-110). 원장 사용자는 최고 관리자가 아니면 잠긴 줄 — 까닭은 "최고 관리자만"
    { key: 'software', label: ko.targetLabel.software!, available: software !== null, note: software === null ? ko.targetNoAccess : ko.targetCount(software) },
    { key: 'users', label: ko.targetLabel.users!, available: users !== null, note: users === null ? ko.targetSuperadminOnly : ko.targetPeople(users) },
    { key: 'costs', label: ko.targetLabel.costs!, available: can('costs'), note: can('costs') ? ko.targetPeriodCosts : ko.targetNoAccess },
    // 핵심 자산 복구 계획(13-302 · 리뷰 R-256) — 기능이 꺼졌으면 줄이 없다
    ...(isFeatureOn(ctx.features, 'recovery-plan')
      ? [{ key: 'recovery' as const, label: ko.targetLabel.recovery!, available: recovery !== null, note: recovery === null ? ko.targetNoAccess : ko.targetCount(recovery) }]
      : []),
  ]
  // 수행자는 화면의 "수행자 표시" 규칙(이름 (이메일)) — 변경 이력 화면과 같은 말
  const actor = await actorLabeler(rows.map((r) => r.actorId))
  const recent: InstantRecordDto[] = rows.map((r) => {
    const after = (r.after ?? {}) as GeneratedAfter
    return {
      id: r.id, at: kstStamp(r.at), actor: actor(r.actorId), content: recordContent(after),
      rows: (after.files ?? []).reduce((n, f) => n + (Number(f.rows) || 0), 0),
    }
  })
  return { canGenerate: canExport(ctx), targets, recent, period: defaultPeriod(now) }
}

/** 주소에서 자산 목록 거르기 이름만 남긴다 — 그 밖의 이름(내보내기 화면의 `target` · `start` 따위, 모르는 이름)은 버린다 */
function assetQueryIn(q: Readonly<Record<string, unknown>>): AssetQuery {
  const out: AssetQuery = {}
  for (const k of ASSET_QUERY_KEYS) {
    const v = q[k]
    if (typeof v === 'string') out[k] = v
    else if (Array.isArray(v)) out[k] = v.filter((x): x is string => typeof x === 'string')
  }
  return out
}

/**
 * 자산 목록 화면의 "이 조건으로 내보내기 →" 로 왔을 때의 자산 목록 줄(03-decisions 13-183) — 주소의 거르기를 **자산 목록 화면과 같은 함수**로
 * 다시 거른 말과 건수. 모르는 이름 · 받지 않는 값은 버린다. 자산 목록을 볼 권한이 없거나 거른 것이 없으면 null(자산 목록 전체로 연다).
 */
export async function getAssetsPreset(ctx: Ctx, q: Readonly<Record<string, unknown>>): Promise<AssetsPresetDto | null> {
  requireRead(ctx)
  if (!CAN_READ_TARGET.assets(ctx)) return null
  const brief = await getAssetQueryBrief(ctx, assetQueryIn(q), ko.assetsStatusSubject)
  const text = brief ? filterCondition(brief.rows) : null
  // "값이 빈 자산" 을 걸 수 없으면(없는 정의 · 숨김) 말이 없어도 0건으로 걸린 거르기다 — 그 까닭은 자산 목록 화면이 보인다
  return brief ? { query: brief.query, text: text ?? ko.assetsFilterBlocked, count: brief.total } : null
}

/**
 * 즉시 내보내기 — 절대 규칙 7 의 "내보내기" 지점(07-permissions "내려받기 지점" `/api/exports/instant`).
 * 고른 대상의 CSV 묶음(zip)을 만들어 **곧바로 돌려준다. 서버에 남기지 않는다**(03-decisions 11-2) — 파일 저장소에도,
 * DB 에도. 만든 사실만 `change_log` 에 `EXPORT_GENERATED` 로 남기고(파일 내용 없음), **기록이 커밋된 뒤에** 파일을 돌려준다 —
 * 기록 없이 파일이 나가는 길이 없다. 정보 공개 범위로 거르지 않는다(내보내기는 공개 범위 밖).
 *
 * @param input.assetIds 자산 목록의 "선택 항목 내보내기" 로 고른 자산(03-decisions 13-12). 자산 목록 대상에만 걸린다.
 * @param input.period 기간(한국 날짜) — 변경 이력 · 로그인 이력에만 걸린다. 끝일이 시작일보다 앞서면 만들지 않는다
 * @param input.changes 변경 이력 화면에서 들고 온 거르기(03-decisions 13-32) — 화면의 목록과 같은 판정으로 다시 거른다
 * @param input.mask 개인정보 가림 — 사람 이름 · 로그인 아이디 · 이메일, 변경 이력은 대상 · 전 · 후 칸을 뺀다(03-flows 15 "가림")
 */
export async function createInstantExport(
  ctx: Ctx,
  input: {
    targets: readonly string[]
    assetIds?: readonly string[] | null
    /** 자산 목록 화면의 거르기(03-decisions 13-183) — 고른 자산(`assetIds`)이 있으면 그것이 먼저다 */
    assetQuery?: Readonly<Record<string, unknown>> | null
    period?: { from?: string | null; to?: string | null } | null
    changes?: { entity?: readonly string[] | null; entityId?: string | null } | null
    mask: boolean
    /** 가림을 끌 때만 — 개인정보 접속기록의 사유(03-flows 36, 13-289 · 리뷰 R-243). 없으면 400 */
    reason?: string | null
    memo?: string | null
  },
  now = new Date(),
): Promise<{ filename: string; bytes: Uint8Array; summary: InstantSummaryDto }> {
  // 절대 규칙 7 — 내보내기 지점의 정책은 이 함수 안에서 직접 묻는다(07-permissions "내려받기 지점")
  requireRead(ctx)
  if (!canExport(ctx)) throw new Forbidden()
  const targets = orderTargets(input.targets)
  if (targets.length === 0) throw new Invalid(ko.pickOne)
  for (const t of targets) if (!CAN_READ_TARGET[t](ctx)) throw new Forbidden()
  // 가림을 끈 내보내기는 사유가 있어야 만든다(13-289 ②) — 파일을 읽기 전에 막는다. 켠 내보내기는 사유를 받지 않는다
  const why = input.mask ? null : requirePiReason({ reason: input.reason, memo: input.memo })
  // 고른 자산 · 자산 목록의 조건은 자산 목록과 위험 평가 자료(같은 자산 원장, 13-327 · 리뷰 392) 둘에 걸린다
  const byAsset = targets.includes('assets') || targets.includes('risk')
  const ids = byAsset && input.assetIds ? [...new Set(input.assetIds)] : null
  if (ids !== null && ids.length === 0) throw new Invalid(ko.instantNoPicked)
  // 자산 목록 화면의 거르기(13-183) — 고른 자산이 없을 때만. 화면이 보낸 id 목록을 믿지 않고 자산 목록 화면과 같은 함수로 **다시 거른다**
  // (내보내는 사람이 볼 수 있는 자산만, 절대 규칙 7). 거른 것이 남지 않으면(모르는 이름 · 받지 않는 값만) 자산 목록 전체와 같다
  const byQuery = byAsset && ids === null && input.assetQuery
    ? await listAssetIdsByQuery(ctx, assetQueryIn(input.assetQuery), INSTANT_ROW_LIMIT + 1)
    : null
  // 기간 — 걸리는 대상이 있으면 꼭 있어야 하고, 끝일이 앞서면 늘 막는다(화면과 같은 판정)
  const usesPeriod = targets.some((t) => PERIOD_TARGETS.includes(t))
  const problem = periodProblem(input.period)
  if (problem === 'reversed') throw new Invalid(common.periodProblemText('reversed', false))
  if (usesPeriod && problem === 'missing') throw new Invalid(ko.periodMissing)
  const period: InstantPeriod | null = usesPeriod ? { from: input.period!.from!, to: input.period!.to! } : null
  const filter: ChangesFilter | null =
    targets.includes('changes') && input.changes ? changesFilterOf(input.changes.entity ?? undefined, input.changes.entityId ?? undefined) : null

  // 상한보다 한 줄 더 읽어 넘침을 안다 — 몰래 자르지 않는다
  const over = INSTANT_ROW_LIMIT + 1
  const [assets, accounts, changes, logins, audit] = await Promise.all([
    targets.includes('assets') ? listAssetsNow(ctx, { ids: ids ?? byQuery?.ids ?? null, limit: over }) : [],
    targets.includes('accounts') ? listAccountsForExport(ctx, over) : [],
    targets.includes('changes') && period
      ? listChangesForExport(
        ctx,
        { entity: filter?.entity, entityId: filter?.target?.entityId, from: period.from, to: period.to, limit: over },
        { mask: input.mask },
      )
      : null,
    targets.includes('logins') && period ? listLoginLogsForExport(ctx, { from: period.from, to: period.to, limit: over }) : [],
    targets.includes('audit') ? getLatestAuditForExport(ctx, over) : null,
  ])
  // 소프트웨어 · 원장 사용자 · 비용(03-decisions 13-108 ~ 13-110) — 각자 그 원장을 가진 쪽의 창구가 권한을 다시 본다
  const [software, users, costs] = await Promise.all([
    targets.includes('software') ? listSoftware(ctx, { limit: over }) : [],
    targets.includes('users') ? listLedgerUsersForExport(ctx, over) : [],
    targets.includes('costs') && period ? listCostsForExport(ctx, { from: period.from, to: period.to, limit: over }) : { months: [], rows: [] },
  ])
  const recoveryRows = targets.includes('recovery') ? await listRecoveryPlansNow(ctx, over) : []
  // 위험 평가 자료(13-327 · 리뷰 R-279 · 392) — 자산 목록과 같은 범위: 폐기하지 않은 자산 전부, 또는 고른 자산 · 다시 거른 조건의 자산
  const riskAssets = targets.includes('risk') ? await listAssetsNow(ctx, { ids: ids ?? byQuery?.ids ?? null, limit: over }) : []
  // 갱신일은 비용의 칸 — `cost` 조회가 있을 때만 읽고 칸을 둔다(13-109, 03-flows 15)
  // 칸이 있는지는 권한만 보고 정한다 — 소프트웨어가 없어도 머리는 같다
  const withRenew = canSeeCost(ctx)
  const renewals = withRenew && software.length > 0
    ? await listSoftwareRenewals(ctx, software.map((sw) => ({ id: sw.id, plans: sw.plans.map((p) => ({ id: p.id, name: p.name ?? '' })) })))
    : null
  if (targets.includes('audit') && audit === null) throw new Invalid(ko.instantNoRound)
  const tooMany = (t: InstantTarget, n: number) => {
    if (n > INSTANT_ROW_LIMIT) throw new Invalid(ko.instantTooMany(ko.targetLabel[t]!, INSTANT_ROW_LIMIT))
  }
  tooMany('assets', assets.length)
  tooMany('accounts', accounts.length)
  tooMany('changes', changes?.rows.length ?? 0)
  tooMany('logins', logins.length)
  tooMany('audit', audit?.items.length ?? 0)
  tooMany('users', users.length)
  tooMany('costs', costs.rows.length)
  tooMany('recovery', recoveryRows.length)
  tooMany('risk', riskAssets.length)
  const [riskFacts, riskEos] = riskAssets.length > 0
    ? await Promise.all([
      listRiskFactsNow(ctx, riskAssets.map((a) => a.id), now),
      listEosDates(ctx, riskAssets.map((a) => ({ assetId: a.id, osProduct: a.osProduct, osRelease: a.osRelease, osEdition: a.osEdition }))),
    ])
    : [[], new Map<string, string>()]

  // 실사 결과의 자산은 지금 모습(폐기한 자산도) — 자산번호 · 이름 · 분류 · 사용자
  const auditAssets = audit ? await listAssetsNow(ctx, { ids: audit.items.map((i) => i.assetId), limit: over }) : []
  const shapes = [...assets, ...auditAssets, ...riskAssets]
  const classIds = [...new Set([...shapes, ...recoveryRows].map((a) => a.classId).filter((x): x is string => Boolean(x)))]
  const personIds = [...shapes.flatMap((a) => [a.holderId, a.managerId]), ...accounts.map((a) => a.personId)].filter((x): x is string => Boolean(x))
  const [paths, defs, people, checkers, loginAccounts] = await Promise.all([
    Promise.all(classIds.map(async (id) => [id, (await getClassPath(ctx, id).catch(() => null))?.names.join(' > ') ?? ''] as const)),
    // 속성 칸은 자산 목록만 쓴다
    Promise.all((assets.length > 0 ? classIds : []).map(async (id) => [id, await listResolvedAttrDefs(ctx, id).catch(() => [])] as const)),
    listPeopleBriefs(ctx, personIds),
    listAccountNames(audit?.items.map((i) => i.checkedBy) ?? []),
    // 로그인 이력의 등록된 계정 — "이름 (이메일)", 가림이면 둘 다 가린다(13-30)
    listAccountLabels(logins.map((r) => r.userId), { mask: input.mask }),
  ])
  const pathOf = new Map(paths)
  const defsOf = new Map(defs)
  const name = (v: string) => (input.mask ? maskName(v) ?? '' : v)
  const look: InstantLookup = {
    classPath: (id) => (id ? pathOf.get(id) ?? '' : ''),
    attrLabels: (id) => (id ? defsOf.get(id) ?? [] : []).map((d) => ({ key: d.key, label: d.label })),
    person: (id) => {
      const p = id ? people.get(id) : undefined
      // 직책은 가리지 않는다 — 조직과 같은 쪽(03-decisions 13-134 · 리뷰 R-54)
      return p ? { name: name(p.name), orgPath: p.orgPath, title: p.title } : null
    },
    actor: (id) => (id === null ? '' : name(checkers.get(id) ?? unknownActor(id))),
    login: (v) => (input.mask ? maskLogin(v) : v),
    // 확인한 사람 — 계정을 찾지 못하면 "알 수 없음 (ID 앞 8자)"(가릴 이름이 없다)
    checker: (id) => (id === null ? null : checkers.has(id) ? name(checkers.get(id)!) : unknownActor(id)),
    autoChecker: (provider) => ko.auditAutoChecker(provider),
    opStatus: ko.opStatus, eventType: ko.eventType,
    source: ko.exportSource, contractCycle: ko.contractCycle, yes: ko.exportYes, no: ko.exportNo,
    accountStatus: ko.accountStatus, auditStatus: ko.auditStatus,
    // 계정을 찾지 못한 줄(등록되지 않은 아이디 · 지운 계정)은 로그인 이력 모듈이 이미 가린 아이디 — 스위치와 상관없다
    loginAccount: (userId, maskedId) => (userId ? loginAccounts.get(userId) : undefined) ?? maskedId,
  }

  const csvs: CsvFile[] = []
  if (targets.includes('assets')) csvs.push(instantAssetsFile(assets, look))
  if (targets.includes('risk')) {
    const factsOf = new Map(riskFacts.map((f) => [f.assetId, f]))
    csvs.push(instantRiskFile(
      riskAssets.map((a) => ({ asset: a, facts: factsOf.get(a.id) ?? null, eos: riskEos.get(a.id) ?? null })),
      {
        ...look, withIncidents: riskWithIncidents(ctx), today: kstToday(now), grade: common.securityGrade,
        eos: (day, ended) => (ended ? ko.risk.eosEnded : ko.risk.eosOngoing)(showDate(day)), pc: ko.risk.pc, cloud: ko.risk.cloud,
      },
    ))
  }
  if (targets.includes('accounts')) csvs.push(instantAccountsFile(accounts, look))
  if (changes) csvs.push(instantChangesFile(changes))
  if (targets.includes('logins')) csvs.push(instantLoginsFile(logins, look))
  if (audit) csvs.push(instantAuditFile(audit, new Map(auditAssets.map((a) => [a.id, a])), look))
  if (targets.includes('software')) {
    // 플랜마다 한 줄, 플랜이 없는 소프트웨어는 플랜 칸이 빈 한 줄(13-109). 관리 책임자는 사람 이름이라 가림을 따른다
    const rowsOf: SoftwareExportRow[] = software.flatMap((sw) => {
      const base = { software: sw.name, type: ko.softwareType[sw.type] ?? sw.type, manager: sw.manager ? name(sw.manager.name) : null }
      if (sw.plans.length === 0) {
        return [{ ...base, plan: null, used: null, cap: null, users: null, renewOn: renewals?.bySoftware.get(sw.id) ?? null }]
      }
      // 기본 플랜 하나뿐이면 플랜 열은 빈 칸(03-decisions 13-127) — 좌석 · 이용자는 그대로 적는다
      const solo = sw.plans.length === 1 && sw.plans[0]!.isDefault
      return sw.plans.map((p) => ({
        ...base, plan: solo ? '' : p.name ?? null, used: p.used ?? null, cap: p.seatTotal ?? null, users: p.members ?? null,
        renewOn: renewals?.byPlan.get(p.id) ?? null,
      }))
    })
    tooMany('software', rowsOf.length)
    csvs.push(instantSoftwareFile(rowsOf, withRenew, ko.seatUnlimited))
  }
  if (targets.includes('users')) {
    csvs.push(instantUsersFile(users, {
      login: look.login, name, superadmin: ko.userSuperadmin, user: ko.userGeneral, active: ko.userActive, locked: ko.userLocked,
      yes: ko.exportYes, areas: AREAS.map((a) => ({ key: a, label: AREA_LABEL[a] })), level: (n) => LEVEL_LABEL[n],
      basis: (b) => (b.kind === 'superadmin' ? ko.userBasis.superadmin : b.kind === 'own' ? ko.userBasis.own
        : b.kind === 'group' ? ko.userBasis.group(b.name) : ko.userBasis.manager(b.label)),
    }))
  }
  if (targets.includes('costs')) csvs.push(instantCostsFile(costs, { yes: ko.exportYes, no: ko.exportNo }))
  if (targets.includes('recovery')) csvs.push(instantRecoveryFile(recoveryRows, { classPath: look.classPath, name }))

  const enc = new TextEncoder()
  const files = csvs.map((f) => {
    const bytes = enc.encode(f.text)
    return { name: f.name, rows: f.rows, columns: f.columns ?? [], sha256: sha256(bytes), bytes }
  })
  const targetsText = targets
    .map((t) => (t === 'assets' && ids ? ko.pickedAssetsLabel(ids.length)
      : t === 'assets' && byQuery ? ko.assetsFilteredRecord(assets.length)
      : t === 'changes' && filter ? ko.changesFilteredLabel(changesFilterText(filter)) : ko.targetLabel[t]!))
    .join(' · ')
  const manifest = instantManifestText({
    generatedAt: now, targets: targetsText, period, changesFilter: filter, masked: input.mask,
    dropped: changes?.dropped ?? [], hasLogins: targets.includes('logins'),
    withEmail: targets.includes('changes') || targets.includes('logins') || targets.includes('users'), files,
    riskOff: targets.includes('risk') ? riskOffText(!endpointConfigured(), !cloudConfigured()) : null,
  })
  // zip 의 시각 칸은 시간대가 없다 — 받는 사람이 보는 한국 시각으로 옮겨 적는다(월간 묶음과 같다)
  const zip = storeZip(
    [...files.map((f) => ({ name: f.name, bytes: f.bytes })), { name: INSTANT_FILES.manifest, bytes: enc.encode(manifest) }],
    new Date(now.getTime() + 9 * 3_600_000),
  )
  const digest = sha256(zip)
  const filename = instantFilename(now)

  // 기록 먼저 — 커밋되지 않으면 파일도 나가지 않는다. 파일 내용 · 이름 · 아이디는 적지 않는다
  const changeLogId = await prisma.$transaction(async (tx) => {
    const id = await writeChangeLog(tx, ctx, {
      entity: 'instant_export', entityId: crypto.randomUUID(), type: 'EXPORT_GENERATED',
      label: `${targetsText}${period ? ` · ${periodText(period)}` : ''}${input.mask ? ` — ${ko.recordMasked}` : ''}`, action: 'CREATE',
      after: {
        targets, selected: ids?.length ?? null, period,
        // 자산 목록 화면의 거르기 — 받은 값만(id · 코드 · 검색어, 이름 · 이메일 없음, 13-183)
        assetQuery: byQuery?.query ?? null,
        // 변경 이력의 거르기 — 대상 종류와 대상 id 만(이름 없음)
        changes: filter ? { entity: filter.entity, entityId: filter.target?.entityId ?? null } : null,
        masked: input.mask,
        files: files.map(({ name: n, rows }) => ({ name: n, rows })), sha256: digest, filename,
      },
    })
    // 개인정보 접속기록 — 같은 트랜잭션(03-flows 36 "내보내기"). 남지 않으면 파일도 나가지 않는다
    if (why) await writePiExport(tx, ctx, { scope: targetsText, reason: why.reason, memo: why.memo, changeLogId: id }, now)
    return id
  })
  // 가림을 끈 내보내기는 그 자리에서 최고 관리자 전원에게 알린다(13-311) — 기록이 커밋된 뒤, 파일을 돌려주기 전에
  if (!input.mask) await reportUnmaskedExport(ctx, { targets: targetsText, rows: files.reduce((n, f) => n + f.rows, 0), changeLogId })

  const actor = await actorLabeler([ctx.userId])
  return {
    filename,
    bytes: zip,
    summary: {
      filename, generatedAt: kstStamp(now), actor: actor(ctx.userId), masked: input.mask, selected: ids?.length ?? null,
      filtered: byQuery ? assets.length : null,
      period: period ? periodText(period) : null,
      files: files.map(({ name: n, rows, columns }) => ({ name: n, rows, columns })), sha256Short: digest.slice(0, 12),
    },
  }
}
