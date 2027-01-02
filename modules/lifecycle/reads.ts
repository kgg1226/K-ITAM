// 다른 모듈에 공개하는 읽기 전용 창구. 쓰기는 공개하지 않는다.
import { prisma } from '@/core/infra/db'
import type { Prisma } from '@prisma/client'
import { dayOf, dayOfJson, daysBetween, kstDayOf, kstStamp, kstToday } from '@/core/domain/day'
import type { Ctx } from '@/core/domain/auth/ctx'
import type { IncidentKind, IncidentStatus, OpStatus } from '@/core/domain/asset/types'
import { incidentKindOf } from '@/core/domain/asset/incident'
import { NOT_LOST_WHERE } from '@/core/domain/asset/rules'
import { canReadAsset, canSeeField } from '@/core/domain/auth/policy'
import { NotFound } from '@/core/domain/errors'
import { fields, holderOf } from './visibility'
import { listPersonNames } from '@/modules/directory/reads'
import { listClassIdsWithAttrIn } from '@/modules/classification/reads'
import { INSTALL_LOCATION_KEY } from './service'
import { endpointConfigured, isNoncompliant } from '@/core/app/endpoint/read'
import { cloudConfigured } from '@/core/app/cloud/read'
import { RESOURCE_ID_KEY } from '@/core/app/cloud'

// 공개 함수가 돌려주는 타입도 여기서 내보낸다.
export type { AssetRowDto, DashboardDto, OpStatus } from './dto'

/** 사람들이 관리 책임자로 맡은 자산(`managedBy`, 04-architecture, 단계 U-5b). slot 이 core 에 넘긴다 */
export { listManagedAssets } from './service'
/** 접속 보안 탭 "인터넷 접속 통제" 구획의 기준 · 자동값(03-flows 26 · 13-322 · 리뷰 R-274) — ip-guard 가 그린다. 숫자만 돌려준다 */
export { getInternetControlSummary } from './service'

/**
 * 자산 목록 주소의 거르기(03-decisions 13-183) — 내보내기 화면의 "자산 목록 — 거른 조건(…) n대" 와 내보낼 때 다시 거르기.
 * 자산 목록 화면과 **같은 주소 풀기 · 같은 `visibleFilter` · `where`** 를 지난다(새 거르기를 만들지 않는다).
 */
export { getAssetQueryBrief, listAssetIdsByQuery } from './service'
// 보안 위반 수집(03-flows 46 · 리뷰 R-277)의 자산 쪽 위반 — 받은 tx 로만, 권한 판정 없음(수집 작업 · 테스트가 부른다)
export { listAssetViolationsTx } from './service'
// 훈련 신고의 자산 후보(리뷰 R-289) — loss 의 검색형 칸이 쓴다
export { listAssetChoices } from './service'
export { ASSET_QUERY_KEYS } from './rules'
import { OS_DETAIL_NONE_WHERE, warrantyDueWhere } from './rules'
import { sameText, partText } from '@/core/infra/text-match'
export type { AssetQueryBrief } from './service'

/** 핵심 자산 복구 계획 내보내기(03-flows 40 · 리뷰 R-256) — 즉시 내보내기의 대상 줄 건수 · 행. 권한 · 기능은 service 가 다시 본다 */
export { countRecoveryPlansNow, listRecoveryPlansNow } from './service'
export type { RecoveryExportRow } from './service'
export type { AssetQuery } from './rules'

function requireRead(ctx: Ctx) {
  if (!canReadAsset(ctx)) throw new NotFound()
}

/** 어느 사람이 들고 있는 자산 수. 퇴사 처리와 실사에서 쓴다. */
export async function countHeldByPerson(ctx: Ctx, personId: string): Promise<number> {
  requireRead(ctx)
  return prisma.asset.count({
    where: { holderId: personId, opStatus: { not: 'DISPOSED' } },
  })
}

/**
 * 여러 자산의 이름을 한 번에. 계약 대상에 자산이 들어가므로 cost 가 쓴다.
 * 자산번호를 함께 보여주지 않으면 같은 이름이 여럿일 때 구분되지 않는다.
 */
export async function listAssetLabels(
  ctx: Ctx,
  ids: string[],
): Promise<Map<string, string>> {
  requireRead(ctx)
  if (ids.length === 0) return new Map()
  const rows = await prisma.asset.findMany({
    where: { id: { in: [...new Set(ids)] } },
    select: { id: true, assetNo: true, name: true },
  })
  return new Map(rows.map((r) => [r.id, `${r.assetNo} ${r.name}`]))
}

/** 어느 분류를 쓰는 자산 수. 분류 삭제를 막는 근거가 된다. */
export async function countByClass(ctx: Ctx, classId: string): Promise<number> {
  requireRead(ctx)
  return prisma.asset.count({ where: { classId } })
}

/** 보증 만료가 가까운 자산. 만료 알림(expiry, 층 3)이 날마다 센다. */
export type WarrantyDueDto = {
  assetId: string
  assetNo: string
  name: string
  /** 'YYYY-MM-DD' */
  on: string
  /** 오늘 기준 남은 날. 지난 건은 음수. */
  days: number
}

/**
 * 무상 수리가 오늘부터 `withinDays` 안에 끝나는 자산. **이미 만료된 것은 넣지 않는다**(03-flows 13 "갱신이 지난 계약", 13-451 · 리뷰 R-416) —
 * 계약과 달리 만료 뒤에는 처리할 일이 없어 대시보드와 만료 알림에 계속 남기만 한다. 폐기된 자산은 뺀다.
 */
export async function listWarrantyDue(
  ctx: Ctx,
  withinDays = 60,
): Promise<WarrantyDueDto[]> {
  requireRead(ctx)
  const today = kstToday()
  // 자산 목록 `?due=warranty` 와 같은 조건(13-401 ③ · R-354)
  const rows = await prisma.asset.findMany({
    where: warrantyDueWhere(today, withinDays),
    select: { id: true, assetNo: true, name: true, warrantyUntil: true },
    orderBy: { warrantyUntil: 'asc' },
  })
  return rows.map((r) => {
    const on = dayOf(r.warrantyUntil)!
    return { assetId: r.id, assetNo: r.assetNo, name: r.name, on, days: daysBetween(today, on) }
  })
}

/**
 * 보조저장매체 반납 예정일이 `withinDays` 안이거나 지난 대여 자산(03-flows 28 "반납 알림", 03-decisions 13-255, 리뷰 R-193) — 사용 중이고
 * 반납 예정일이 있는 것만. 대시보드 "곧 만료" 의 "반납" 줄(expiry)이 읽는다. 회수하면 `loan*` 이 비므로 저절로 빠진다.
 */
export async function listLoanDue(ctx: Ctx, withinDays = 30): Promise<WarrantyDueDto[]> {
  requireRead(ctx)
  const today = kstToday()
  const until = new Date(`${today}T00:00:00.000Z`)
  until.setUTCDate(until.getUTCDate() + withinDays)
  const rows = await prisma.asset.findMany({
    // 분실로 확정한 자산은 반납받을 기기가 없어 제외한다(03-flows loss "분실로 확정한 자산", 13-461 · 리뷰 R-428)
    where: { opStatus: 'IN_USE', loanDueAt: { not: null, lte: until }, ...NOT_LOST_WHERE },
    select: { id: true, assetNo: true, name: true, loanDueAt: true },
    orderBy: { loanDueAt: 'asc' },
  })
  return rows.map((r) => {
    const on = dayOf(r.loanDueAt)!
    return { assetId: r.id, assetNo: r.assetNo, name: r.name, on, days: daysBetween(today, on) }
  })
}

/**
 * 반입 예정일이 `withinDays` 안이거나 지난 반출 자산(03-flows 29 "표시", 03-decisions 13-256, 리뷰 R-194) — 대시보드 "곧 만료" 의 "반입"
 * 줄(expiry)이 읽는다. 운영 상태와 무관하다. 반입 기록으로 `carryOut*` 이 비면 저절로 빠진다.
 */
export async function listCarryDue(ctx: Ctx, withinDays = 30): Promise<WarrantyDueDto[]> {
  requireRead(ctx)
  const today = kstToday()
  const until = new Date(`${today}T00:00:00.000Z`)
  until.setUTCDate(until.getUTCDate() + withinDays)
  const rows = await prisma.asset.findMany({
    // 분실로 확정한 자산은 반입할 기기가 없어 제외한다(13-461 · 리뷰 R-428)
    where: { carryInDueAt: { not: null, lte: until }, ...NOT_LOST_WHERE },
    select: { id: true, assetNo: true, name: true, carryInDueAt: true },
    orderBy: { carryInDueAt: 'asc' },
  })
  return rows.map((r) => {
    const on = dayOf(r.carryInDueAt)!
    return { assetId: r.id, assetNo: r.assetNo, name: r.name, on, days: daysBetween(today, on) }
  })
}

/** 네트워크 구성도 그리기(03-flows 48)의 자산 한 줄 — 번호 · 이름 · 모델만 */
export type NetworkAssetDto = { id: string; assetNo: string; name: string; model: string | null; disposed: boolean }

/** 구성도 그리기 후보 목록의 상한 — 넘으면 검색을 서버에서 한다(리뷰 R-328) */
export const NETWORK_ASSET_LIMIT = 500

const netAssetSelect = { id: true, assetNo: true, name: true, model: true, opStatus: true } as const
const netAssetOf = (r: { id: string; assetNo: string; name: string; model: string | null; opStatus: string }): NetworkAssetDto =>
  ({ id: r.id, assetNo: r.assetNo, name: r.name, model: r.model, disposed: r.opStatus === 'DISPOSED' })

/**
 * 네트워크 구성도 그리기(03-flows 48)의 자산 후보 — 설치 위치 속성이 있는 분류(서버 · 네트워크)의 폐기 아닌 자산, 자산번호 순으로
 * `limit` 개까지. `q` 가 있으면 자산번호 · 이름 · 모델에 그 글자가 든 것만(대소문자 무시). `more` 는 상한을 넘었는지.
 * 그림에 이미 연결된 자산은 이 목록과 별도로 `listAssetsByIds` 가 모두 읽는다 — 상한 때문에 빠지지 않게(리뷰 R-328).
 */
export async function listNetworkAssets(
  ctx: Ctx, opts: { q?: string; limit?: number } = {},
): Promise<{ rows: NetworkAssetDto[]; more: boolean }> {
  requireRead(ctx)
  const limit = opts.limit ?? NETWORK_ASSET_LIMIT
  const q = opts.q?.trim()
  const classIds = await listClassIdsWithAttrIn(INSTALL_LOCATION_KEY)
  const rows = await prisma.asset.findMany({
    where: {
      classId: { in: classIds }, opStatus: { not: 'DISPOSED' },
      ...(q ? { OR: (['assetNo', 'name', 'model'] as const).map((k) => ({ [k]: partText(q) })) } : {}),
    },
    select: netAssetSelect,
    orderBy: { assetNo: 'asc' },
    take: limit + 1,
  })
  return { rows: rows.slice(0, limit).map(netAssetOf), more: rows.length > limit }
}

/**
 * id 로 고른 자산(폐기 포함) — 구성도 그림에 연결된 자산의 이름 · 폐기 표시용. 그림의 장비 상한(200)이 곧 조회량의 상한이다(리뷰 R-328).
 */
export async function listAssetsByIds(ctx: Ctx, ids: readonly string[]): Promise<NetworkAssetDto[]> {
  requireRead(ctx)
  if (ids.length === 0) return []
  const rows = await prisma.asset.findMany({ where: { id: { in: [...ids] } }, select: netAssetSelect, orderBy: { assetNo: 'asc' } })
  return rows.map(netAssetOf)
}

/** OS 가 적힌 자산. 보안 지원 종료 판정(eol, 층 2)이 읽는다. */
export type OsAssetDto = {
  assetId: string
  assetNo: string
  name: string
  /** `hw_support` 조인 키. 비어 있으면 상위 OS 지원을 알 수 없다. */
  model: string | null
  osProduct: string
  osRelease: string
  /** `e` · `w` · `e-lts` 등. **빈 값이면 그 릴리스의 가장 이른 종료일로 판정한다**(03-flows 7). */
  osEdition: string
  /** 사용자 이름. `asset.holder` 가 이 사람에게 숨김이면 칸이 없다 — 이 모듈이 걸러서 낸다(05-questions U4-4). */
  holderName?: string | null
  /** 사용자 이름 링크(step-U U-12k) — 이름과 같은 판정으로, 숨김이면 칸이 없다 */
  holderId?: string | null
}

/**
 * OS 제품과 릴리스가 **둘 다** 적힌 자산. 하나라도 비면 판정할 수 없으므로 뺀다 —
 * 화면에서 "OS 미기재" 로 따로 세는 것은 자산 목록이 할 일이다.
 * 폐기된 자산과 분실로 확정한 자산(13-461 · 리뷰 R-428 — 업그레이드할 기기가 없다)은 뺀다.
 *
 * 상한에 닿은 사실을 숨기지 않는다(07-pitfalls 16). `total` 이 `rows.length` 보다
 * 크면 화면이 그 사실을 적는다.
 */
export async function listOsAssets(
  ctx: Ctx,
  limit = 1000,
): Promise<{ rows: OsAssetDto[]; total: number }> {
  requireRead(ctx)
  const where = {
    opStatus: { not: 'DISPOSED' as const },
    osProduct: { not: null },
    osRelease: { not: null },
    ...NOT_LOST_WHERE,
  }
  const [total, rows] = await Promise.all([
    prisma.asset.count({ where }),
    prisma.asset.findMany({
      where,
      select: {
        id: true, assetNo: true, name: true, model: true,
        osProduct: true, osRelease: true, osEdition: true,
        holderId: true, holder: { select: { name: true } },
      },
      orderBy: [{ osProduct: 'asc' }, { osRelease: 'asc' }, { assetNo: 'asc' }],
      take: limit,
    }),
  ])
  return {
    total,
    rows: rows.map((r) => ({
      assetId: r.id,
      assetNo: r.assetNo,
      name: r.name,
      model: r.model,
      osProduct: r.osProduct!,
      osRelease: r.osRelease!,
      osEdition: r.osEdition ?? '',
      ...holderOf(ctx, r),
    })),
  }
}


/**
 * OS 상세 버전이 없는 자산 수(docs/screens/eol.md "OS 상세 버전이 없는 자산", 13-444 · R-414) — 자산 목록 `?osDetail=none` 과 같은 조건.
 * 자산 조회 권한을 본다.
 */
export async function countOsDetailNone(ctx: Ctx): Promise<number> {
  requireRead(ctx)
  return prisma.asset.count({ where: OS_DETAIL_NONE_WHERE })
}

/**
 * 자산 하나의 OS(03-decisions 13-97 · 리뷰 R-52) — 자산 상세 "끝나는 날" 의 보안 지원 종료 줄을 eol(층 2)이 그릴 때 읽는다.
 * 자산 조회 권한을 본다 — 상세 화면과 같은 판정이다. 없는 자산이면 404. 빈 칸은 `null` 그대로 낸다(판정은 eol 이 한다).
 */
export async function getAssetOs(
  ctx: Ctx,
  assetId: string,
): Promise<{ osProduct: string | null; osRelease: string | null; osEdition: string | null }> {
  requireRead(ctx)
  const r = await prisma.asset.findUnique({
    where: { id: assetId },
    select: { osProduct: true, osRelease: true, osEdition: true },
  })
  if (!r) throw new NotFound(assetId)
  return r
}

// ── 사고 상태 (단계 7) — loss 가 쓴다. 자산 표의 주인은 이 모듈이라 읽기를 여기서 연다 ──

export type IncidentAssetDto = {
  id: string
  assetNo: string
  name: string
  /**
   * `asset.holder` 가 이 사람에게 숨김이면 id 와 이름이 함께 없다(05-questions U4-3 · U4-4). 본인 자산과 `asset` 조회
   * 권한자에게는 늘 온다 — 분실 신고 판정(`canReportLost`)은 그 둘만 통과시키므로 거른 값으로 판정해도 결과가 같다.
   */
  holderId?: string | null
  holderName?: string | null
  opStatus: string
  incidentStatus: 'NONE' | 'SUSPECT_LOST' | 'INVESTIGATING' | 'LOST'
  /** 사고 종류(03-flows 8, 리뷰 R-240). 사고 상태가 NONE 이면 null */
  incidentKind: IncidentKind | null
  auditUnchecked: boolean
  /** 기밀성 등급. 체크리스트에서 개인정보·기밀 확인을 먼저 할 자산을 가린다(03-flows 8). */
  ciaC: number
  version: number
}

const INCIDENT_SELECT = {
  id: true, assetNo: true, name: true, holderId: true, opStatus: true, incidentStatus: true, incidentKind: true,
  auditUnchecked: true, ciaC: true, version: true, holder: { select: { name: true } },
} as const

function toIncidentDto(ctx: Ctx, r: {
  id: string; assetNo: string; name: string; holderId: string | null; opStatus: string
  incidentStatus: IncidentAssetDto['incidentStatus']; incidentKind: IncidentKind | null; auditUnchecked: boolean; ciaC: number; version: number
  holder: { name: string } | null
}): IncidentAssetDto {
  return {
    id: r.id, assetNo: r.assetNo, name: r.name, opStatus: r.opStatus, incidentStatus: r.incidentStatus,
    // 마이그레이션이 채우지만, 사고 중인데 비어 있으면 분실로 읽는다(02-data-model)
    incidentKind: r.incidentStatus === 'NONE' ? null : (r.incidentKind ?? 'LOSS'),
    auditUnchecked: r.auditUnchecked, ciaC: r.ciaC, version: r.version,
    ...holderOf(ctx, r),
  }
}

/** 사고 상태가 있는 자산. 판정을 기다리는 것과 분실 확정된 것이다. */
export async function listIncidentAssets(ctx: Ctx): Promise<IncidentAssetDto[]> {
  requireRead(ctx)
  const rows = await prisma.asset.findMany({
    where: { incidentStatus: { not: 'NONE' } },
    select: INCIDENT_SELECT,
    orderBy: { assetNo: 'asc' },
  })
  return rows.map((r) => toIncidentDto(ctx, r))
}

/** 한 자산의 사고 판단용 모양. 없으면 null — 부르는 쪽이 404 로 바꾼다. */
export async function findIncidentAsset(ctx: Ctx, id: string): Promise<IncidentAssetDto | null> {
  requireRead(ctx)
  const r = await prisma.asset.findUnique({ where: { id }, select: INCIDENT_SELECT })
  return r ? toIncidentDto(ctx, r) : null
}

export type IncidentEventDto = {
  id: string
  at: string
  assetId: string
  assetNo: string
  type: string
  note: string | null
  actorId: string | null
  source: string
  /** 그 사고의 종류 — 신고 · 승격은 후, 판정은 전 스냅숏에서(칸이 없던 때는 분실, 리뷰 R-240) */
  kind: IncidentKind
}

const REPORT_TYPES = ['LOST_REPORT', 'AUDIT_ESCALATE'] as const

/** 이력 한 줄의 사고 종류 — 신고 · 승격은 그 뒤 자산, 판정은 그 앞 자산에 종류가 있다. */
const eventKind = (r: { type: string; before: unknown; after: unknown }): IncidentKind =>
  incidentKindOf((REPORT_TYPES as readonly string[]).includes(r.type) ? r.after : r.before)

/** 최근 사고 이력(신고·승격·확정·종결). 보안 사고 화면의 아래쪽이다. */
export async function listIncidentEvents(ctx: Ctx, limit = 50): Promise<IncidentEventDto[]> {
  requireRead(ctx)
  const rows = await prisma.assetEvent.findMany({
    where: { type: { in: ['LOST_REPORT', 'AUDIT_ESCALATE', 'LOST_CONFIRM', 'LOST_DISMISS'] } },
    orderBy: { occurredAt: 'desc' },
    take: limit,
    select: {
      id: true, occurredAt: true, assetId: true, type: true, note: true, actorId: true, source: true,
      before: true, after: true, asset: { select: { assetNo: true } },
    },
  })
  return rows.map((r) => ({
    id: r.id, at: kstStamp(r.occurredAt), assetId: r.assetId, assetNo: r.asset.assetNo,
    type: r.type, note: r.note, actorId: r.actorId, source: r.source, kind: eventKind(r),
  }))
}

/**
 * 기간 안의 사고 신고(신고 · 실사 승격) 종류 — 보안 사고 탭 머리의 "올해 종류별 건수" 값 줄(screens "보안 사고", 리뷰 R-240).
 * 종류만 돌려준다(자산 · 사람을 싣지 않는다).
 */
export async function listIncidentReportKinds(ctx: Ctx, from: Date, to: Date): Promise<IncidentKind[]> {
  requireRead(ctx)
  const [rows, toDrills] = await Promise.all([
    prisma.assetEvent.findMany({
      where: { type: { in: [...REPORT_TYPES] }, occurredAt: { gte: from, lt: to } },
      select: { id: true, assetId: true, occurredAt: true, type: true, before: true, after: true },
      orderBy: { occurredAt: 'asc' },
    }),
    // 훈련으로 바꾼 신고는 원래 신고가 남아 있어도 세지 않는다(03-flows 8 "훈련 ↔ 실제 변경의 처리" · 13-368 ⑤)
    prisma.assetEvent.findMany({
      where: { type: 'LOST_TO_DRILL', occurredAt: { gte: from } },
      select: { assetId: true, occurredAt: true },
    }),
  ])
  const dropped = new Set<string>()
  for (const t of toDrills) {
    // 그 변경 바로 앞의 그 자산 신고
    let hit: (typeof rows)[number] | undefined
    for (const r of rows) if (r.type === 'LOST_REPORT' && r.assetId === t.assetId && r.occurredAt <= t.occurredAt) hit = r
    if (hit) dropped.add(hit.id)
  }
  return rows.filter((r) => !dropped.has(r.id)).map(eventKind)
}

/**
 * 그 자산의 가장 최근 신고(`LOST_REPORT`) — "훈련으로 변경" 이 훈련 줄을 원래 신고의 시각 · 계정 · 사유 · 종류로 만든다(03-flows 8, 리뷰 R-289).
 * 받은 tx 로만, 권한 판정 없음(loss 가 판정한 뒤 부른다)
 */
export async function findIncidentReportTx(tx: Prisma.TransactionClient, assetId: string): Promise<{ at: Date; actorId: string | null; note: string | null; kind: IncidentKind } | null> {
  const r = await tx.assetEvent.findFirst({
    where: { assetId, type: 'LOST_REPORT' }, orderBy: { occurredAt: 'desc' },
    select: { occurredAt: true, actorId: true, note: true, type: true, before: true, after: true },
  })
  return r ? { at: r.occurredAt, actorId: r.actorId, note: r.note, kind: eventKind(r) } : null
}

// ── 실사 (단계 7) — inventory-audit 가 쓴다 ──

/** 실사 대상 — 폐기되지 않고 분실로 확정하지 않은 모든 자산(03-flows 9 "회차 열기", 분실은 13-461 · 리뷰 R-428). */
export async function listAuditTargetIds(ctx: Ctx): Promise<string[]> {
  requireRead(ctx)
  const rows = await prisma.asset.findMany({ where: { opStatus: { not: 'DISPOSED' }, ...NOT_LOST_WHERE }, select: { id: true } })
  return rows.map((r) => r.id)
}

/**
 * 받은 자산 중 실사 대상에서 빠진 것 — 회차를 시작한 뒤 폐기했거나 분실로 확정한 자산(docs/flows/inventory-audit "회차를 시작한 뒤
 * 폐기한 자산", 13-428 · 리뷰 R-385, 분실은 docs/flows/loss "분실로 확정한 자산", 13-461 · 리뷰 R-428). 되찾으면(사고 상태 `NONE`) 다시 대상이다.
 * 받은 `tx`(트랜잭션 또는 기본 클라이언트)로 읽고 권한 판정이 없다 — 자산 id 만 돌려주므로 드러나는 값이 없고,
 * 유예 만료 작업(사람 없음)과 마감 트랜잭션이 함께 쓴다.
 */
export async function listAuditGoneIdsIn(
  tx: Prisma.TransactionClient, ids: readonly string[],
): Promise<Map<string, 'DISPOSED' | 'LOST'>> {
  if (ids.length === 0) return new Map()
  const rows = await tx.asset.findMany({
    where: { id: { in: [...new Set(ids)] }, OR: [{ opStatus: 'DISPOSED' }, { incidentStatus: 'LOST' }] },
    select: { id: true, opStatus: true },
  })
  // 분실로 확정한 뒤 폐기한 자산은 폐기로 센다
  return new Map(rows.map((r) => [r.id, r.opStatus === 'DISPOSED' ? 'DISPOSED' : 'LOST']))
}

/**
 * 받은 자산 중 실사 자동 확인을 할 수 있는 것 — 사고 상태가 `NONE` 이고 폐기하지 않은 자산(docs/flows/inventory-audit "자동 확인",
 * 13-469 · 리뷰 R-435). 분실 신고한 기기가 접속해도 판정은 담당자가 한다. `listAuditGoneIdsIn` 과 같이 받은 `tx` 로 읽고 권한 판정이 없다.
 */
export async function listAuditAutoIdsIn(tx: Prisma.TransactionClient, ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set()
  const rows = await tx.asset.findMany({
    where: { id: { in: [...new Set(ids)] }, incidentStatus: 'NONE', opStatus: { not: 'DISPOSED' } }, select: { id: true },
  })
  return new Set(rows.map((r) => r.id))
}

/**
 * 실사 조사 대상의 판정 결과(docs/screens/inventory-audit "폐기한 자산과 판정이 끝난 자산", 13-428 · 리뷰 R-385) — 자산마다 승격 시각
 * 뒤의 **첫** 판정(분실 확정 `LOST_CONFIRM` · 종결 `LOST_DISMISS`). 이후 같은 자산에 다른 사고가 신고되어 다시 판정해도 이 회차의 결과는
 * 변경되지 않는다. 판정 전이면 맵에 없다.
 */
export async function listAuditVerdicts(
  ctx: Ctx, items: readonly { assetId: string; since: Date }[],
): Promise<Map<string, 'LOST' | 'CLOSED'>> {
  requireRead(ctx)
  const out = new Map<string, 'LOST' | 'CLOSED'>()
  if (items.length === 0) return out
  const from = new Date(Math.min(...items.map((i) => i.since.getTime())))
  const rows = await prisma.assetEvent.findMany({
    where: { assetId: { in: [...new Set(items.map((i) => i.assetId))] }, type: { in: ['LOST_CONFIRM', 'LOST_DISMISS'] }, occurredAt: { gte: from } },
    select: { assetId: true, type: true, occurredAt: true },
    orderBy: [{ occurredAt: 'asc' }, { seq: 'asc' }],
  })
  const since = new Map(items.map((i) => [i.assetId, i.since.getTime()]))
  for (const r of rows) {
    if (out.has(r.assetId) || r.occurredAt.getTime() < since.get(r.assetId)!) continue
    out.set(r.assetId, r.type === 'LOST_CONFIRM' ? 'LOST' : 'CLOSED')
  }
  return out
}

/**
 * 받은 자산마다 보안 사고의 마지막 판정(분실 확정 `LOST_CONFIRM` · 종결 `LOST_DISMISS`) 시각 — 실사가 유예 중 항목이 아직 미확인인지
 * 판정할 때 쓴다. 미확인(회차 마감) 뒤에 판정이 있으면 그 항목은 끝난 것이다(docs/flows/inventory-audit "여러 회차에 걸친 미확인",
 * 13-434 · 리뷰 R-393). `listAuditGoneIdsIn` 과 같이 받은 `tx` 로 읽고 권한 판정이 없다 — 자산 id 와 시각만 돌려준다.
 */
export async function listLastVerdictAtIn(tx: Prisma.TransactionClient, ids: readonly string[]): Promise<Map<string, Date>> {
  if (ids.length === 0) return new Map()
  const rows = await tx.assetEvent.groupBy({
    by: ['assetId'], where: { assetId: { in: [...new Set(ids)] }, type: { in: ['LOST_CONFIRM', 'LOST_DISMISS'] } }, _max: { occurredAt: true },
  })
  return new Map(rows.filter((r) => r._max.occurredAt).map((r) => [r.assetId, r._max.occurredAt!]))
}

/**
 * 받은 자산 중 실사 미확인 표시가 있는 것 — 실사가 유예 중 항목이 아직 미확인인지 판정할 때 쓴다(확인 · 판정 · 폐기로 표시가 내려간 자산의
 * 항목은 제외, 13-434 · 리뷰 R-393). `listAuditGoneIdsIn` 과 같이 받은 `tx` 로 읽고 권한 판정이 없다.
 */
export async function listAuditUncheckedIdsIn(tx: Prisma.TransactionClient, ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set()
  const rows = await tx.asset.findMany({
    where: { id: { in: [...new Set(ids)] }, auditUnchecked: true, opStatus: { not: 'DISPOSED' } }, select: { id: true },
  })
  return new Set(rows.map((r) => r.id))
}

/**
 * 자산번호로 자산을 찾는다 — 실사 "자산번호로 확인"(03-flows 9, 13-180). 앞뒤 공백을 떼고 대소문자는 가리지 않는다.
 * 대소문자만 다른 번호가 둘 이상이면 똑같이 친 번호를 고르고, 그것도 없으면 찾지 못한 것으로 한다 — 어느 자산인지 정할 수 없다.
 * 폐기 여부로 거르지 않는다 — 대상인지는 실사가 회차 항목으로 판정한다.
 */
export async function findAssetIdByNo(ctx: Ctx, assetNo: string): Promise<string | null> {
  requireRead(ctx)
  const no = assetNo.trim()
  if (!no) return null
  const rows = await prisma.asset.findMany({
    where: { assetNo: sameText(no) },
    select: { id: true, assetNo: true },
    take: 10,
  })
  if (rows.length === 1) return rows[0]!.id
  return rows.find((r) => r.assetNo === no)?.id ?? null
}

export type AssetBriefDto = {
  id: string
  assetNo: string
  name: string
  /** `asset.holder` 가 이 사람에게 숨김이면 칸이 없다. 실사 화면은 `asset` 조회 권한자만 열므로 늘 온다. */
  holderName?: string | null
  /** 사용자 이름 링크(step-U U-12k) — 이름과 같은 판정으로 */
  holderId?: string | null
  incidentStatus: string
  auditUnchecked: boolean
}

/**
 * 여러 자산의 자산번호만 — 실사 표가 자산번호 순으로 쪽을 나눌 때 쓴다(리뷰 R-380). 자산 수천 대에서도 사용자 · 이름을 함께 읽지 않는다.
 * 쪽에 보일 줄의 모양은 `listAssetBriefs` 로 따로 읽는다.
 */
export async function listAssetNos(ctx: Ctx, ids: readonly string[]): Promise<Map<string, string>> {
  requireRead(ctx)
  if (ids.length === 0) return new Map()
  const rows = await prisma.asset.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, assetNo: true } })
  return new Map(rows.map((r) => [r.id, r.assetNo]))
}

/** 여러 자산의 목록용 모양. 실사 항목 표가 자산번호·이름·사용자를 함께 보여 준다. */
export async function listAssetBriefs(ctx: Ctx, ids: string[]): Promise<Map<string, AssetBriefDto>> {
  requireRead(ctx)
  if (ids.length === 0) return new Map()
  const rows = await prisma.asset.findMany({
    where: { id: { in: [...new Set(ids)] } },
    select: {
      id: true, assetNo: true, name: true, incidentStatus: true, auditUnchecked: true, holderId: true, holder: { select: { name: true } },
    },
  })
  return new Map(rows.map((r) => [r.id, {
    id: r.id, assetNo: r.assetNo, name: r.name, ...holderOf(ctx, r),
    incidentStatus: r.incidentStatus, auditUnchecked: r.auditUnchecked,
  }]))
}

// ── CSV 가져오기 (단계 7) — integrity 가 쓴다 ──

export type ImportAssetDto = {
  id: string
  version: number
  assetNo: string
  serial: string | null
  name: string
  classId: string | null
  attrs: Record<string, unknown>
  opStatus: 'IN_USE' | 'WIPE_REQUIRED' | 'IN_STOCK' | 'REPAIR' | 'DISPOSED'
  holderId: string | null
  /** 공용 자산의 사용 조직 · 회수한 뒤 수리 중 — CSV 의 수리 완료 판정(core `canRepairOutToUse`, 13-435 · 리뷰 R-394) */
  sharedOrgId: string | null
  repairAfterReturn: boolean
  incidentStatus: IncidentStatus
  /** 사고 종류 — 분실로 확정한 자산의 거절 문장이 쓴다(13-461 · 리뷰 R-428) */
  incidentKind: IncidentKind | null
  model: string | null
  osProduct: string | null
  osRelease: string | null
  osEdition: string | null
  /** OS 상세 버전(13-444 · R-414) */
  osDetail: string | null
  warrantyUntil: string | null
  eolUntil: string | null
}

/**
 * 자산번호·시리얼로 한 번에 찾는다. 가져오기의 대조(03-flows 14)가 쓴다.
 * **정보 공개 범위로 거르지 않는다** — 대조에 쓰는 값이고, 가져오기는 `asset` 수정 권한자만 하므로 그 사람에게는 모두 보인다.
 */
export async function listAssetsByKeys(ctx: Ctx, assetNos: string[], serials: string[]): Promise<ImportAssetDto[]> {
  requireRead(ctx)
  if (assetNos.length === 0 && serials.length === 0) return []
  const rows = await prisma.asset.findMany({
    where: { OR: [{ assetNo: { in: [...new Set(assetNos)] } }, { serial: { in: [...new Set(serials)] } }] },
  })
  return rows.map((r) => ({
    id: r.id, version: r.version, assetNo: r.assetNo, serial: r.serial, name: r.name, classId: r.classId,
    attrs: (r.attrs ?? {}) as Record<string, unknown>, opStatus: r.opStatus, holderId: r.holderId,
    sharedOrgId: r.sharedOrgId, repairAfterReturn: r.repairAfterReturn, incidentStatus: r.incidentStatus, incidentKind: r.incidentKind, model: r.model, osProduct: r.osProduct, osRelease: r.osRelease,
    osEdition: r.osEdition, osDetail: r.osDetail, warrantyUntil: dayOf(r.warrantyUntil), eolUntil: dayOf(r.eolUntil),
  }))
}

// ── 월간 내보내기 (단계 8) — evidence 가 쓴다 ──

/** 이력 jsonb(`before`·`after`)에서 꺼낸 자산 모양. 날짜 칸은 'YYYY-MM-DD'. */
export type AssetShapeDto = {
  id: string
  assetNo: string
  name: string
  classId: string | null
  serial: string | null
  model: string | null
  opStatus: string
  incidentStatus: string
  /** 사고 종류 — 이력에 칸이 없던 때(13-286 이전)는 null(분실로 읽는다). CSV 의 "사고 상태" 가 분실 외 종류를 "사고 · 악성코드" 로 적는다(리뷰 R-366) */
  incidentKind: string | null
  auditUnchecked: boolean
  holderId: string | null
  /**
   * 관리 책임자(사람 id, 03-decisions 13-98 · 리뷰 R-53). 이력의 자산 모양에는 대개 이 칸이 없다 — 관리 책임자는 이관 확인
   * (`MANAGER_CHANGE`)으로만 바뀌므로 `listAssetsAsOf` 가 그 이력으로 되살린다. 지금 행에서 읽은 모양에는 그대로 있다.
   */
  managerId: string | null
  cia: { c: number; i: number; a: number }
  osProduct: string | null
  osRelease: string | null
  osEdition: string | null
  /** OS 상세 버전과 기록일(13-444 · R-414). 이 칸이 생기기 전의 이력에는 없다 — null 로 읽는다 */
  osDetail: string | null
  osDetailAt: string | null
  warrantyUntil: string | null
  eolUntil: string | null
  attrs: Record<string, unknown>
}

const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null)

/**
 * 이력에 남아 있는 옛 이름. **이력은 고치지 않으므로**(02-data-model "append-only") 읽는 쪽이 받는다.
 * 2026-11-13 에 운영 상태 `WIPE_PENDING` 을 `WIPE_REQUIRED` 로, 실사 미확인 칸 `auditFlag` 를
 * `auditUnchecked` 로 바꿨다(06-glossary "이름은 뜻을 담는다"). 그전에 남은 이력에는 옛 글자가 있다.
 */
const LEGACY_OP_STATUS: Record<string, string> = { WIPE_PENDING: 'WIPE_REQUIRED' }

/** jsonb 한 덩이를 자산 모양으로. 자산이 아니면(빈 before 등) null. */
function shapeOf(v: unknown): AssetShapeDto | null {
  if (!v || typeof v !== 'object') return null
  const a = v as Record<string, unknown>
  if (typeof a.id !== 'string' || typeof a.assetNo !== 'string') return null
  return {
    id: a.id, assetNo: a.assetNo, name: String(a.name ?? ''),
    classId: str(a.classId), serial: str(a.serial), model: str(a.model),
    opStatus: LEGACY_OP_STATUS[String(a.opStatus ?? '')] ?? String(a.opStatus ?? ''),
    incidentStatus: String(a.incidentStatus ?? 'NONE'), incidentKind: str(a.incidentKind),
    auditUnchecked: a.auditUnchecked === true || a.auditFlag === true, holderId: str(a.holderId), managerId: str(a.managerId),
    // 도메인 모양은 cia 묶음, 행 모양은 ciaC·ciaI·ciaA 다 — 둘 다 받는다
    cia: typeof a.cia === 'object' && a.cia
      ? { c: Number((a.cia as Record<string, unknown>).c), i: Number((a.cia as Record<string, unknown>).i), a: Number((a.cia as Record<string, unknown>).a) }
      : { c: Number(a.ciaC), i: Number(a.ciaI), a: Number(a.ciaA) },
    osProduct: str(a.osProduct), osRelease: str(a.osRelease), osEdition: str(a.osEdition),
    osDetail: str(a.osDetail), osDetailAt: str(a.osDetail) ? dayOfJson(a.osDetailAt) : null,
    warrantyUntil: dayOfJson(a.warrantyUntil), eolUntil: dayOfJson(a.eolUntil),
    attrs: (a.attrs && typeof a.attrs === 'object' ? a.attrs : {}) as Record<string, unknown>,
  }
}

/**
 * 기준 시각 직전 원장의 모습 — 폐기되지 않은 자산 전체(03-flows 15 "말일 시점을 되살린다").
 * 자산마다 기준 시각 전 마지막 이벤트의 `after`. 그 이벤트가 보관 기간(3년)으로 지워졌으면 기준
 * 시각 뒤 첫 이벤트의 `before`, 그것도 없으면 그 뒤로 바뀐 적이 없으므로 지금 행이다.
 * 시각이 같은 이벤트(한 트랜잭션)는 `seq` 가 큰 쪽이 나중이다.
 * **정보 공개 범위로 거르지 않는다** — 내보내기는 공개 범위 밖이다(`export` 권한이 곧 전체 열람, 05-questions U4-4 (다)).
 */
export async function listAssetsAsOf(ctx: Ctx, cutoff: Date): Promise<AssetShapeDto[]> {
  requireRead(ctx)
  const existed = await prisma.asset.findMany({ where: { createdAt: { lt: cutoff } } })
  const ids = existed.map((a) => a.id)
  const lastBefore = await prisma.assetEvent.findMany({
    where: { assetId: { in: ids }, occurredAt: { lt: cutoff } },
    orderBy: [{ assetId: 'asc' }, { occurredAt: 'desc' }, { seq: 'desc' }],
    distinct: ['assetId'],
    select: { assetId: true, after: true },
  })
  const state = new Map<string, AssetShapeDto | null>(lastBefore.map((e) => [e.assetId, shapeOf(e.after)]))
  const missing = ids.filter((id) => !state.has(id))
  if (missing.length > 0) {
    const firstAfter = await prisma.assetEvent.findMany({
      where: { assetId: { in: missing }, occurredAt: { gte: cutoff } },
      orderBy: [{ assetId: 'asc' }, { occurredAt: 'asc' }, { seq: 'asc' }],
      distinct: ['assetId'],
      select: { assetId: true, before: true },
    })
    for (const e of firstAfter) state.set(e.assetId, shapeOf(e.before))
  }
  for (const a of existed) if (!state.get(a.id)) state.set(a.id, shapeOf(a))
  const managers = await managersAsOf(ids, cutoff, new Map(existed.map((a) => [a.id, a.managerId])))
  return [...state.values()]
    .filter((s): s is AssetShapeDto => s !== null && s.opStatus !== 'DISPOSED')
    .map((s) => ({ ...s, managerId: managers.get(s.id) ?? null }))
    .sort((x, y) => x.assetNo.localeCompare(y.assetNo))
}

/**
 * 기준 시각 직전의 관리 책임자(리뷰 R-53). 관리 책임자 칸은 이관 확인(`MANAGER_CHANGE`)으로만 바뀐다(03-flows 21) — 그래서 자산마다
 * 기준 시각 전 마지막 `MANAGER_CHANGE` 의 `after`, 없으면 기준 시각 뒤 첫 `MANAGER_CHANGE` 의 `before`, 그것도 없으면 그 뒤로 바뀐
 * 적이 없으므로 지금 행의 값이다(위 자산 모양과 같은 순서). 이관 대기는 맡기 전이라 넣지 않는다.
 */
async function managersAsOf(ids: string[], cutoff: Date, now: Map<string, string | null>): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>()
  if (ids.length === 0) return out
  const pick = (v: unknown) => (v && typeof v === 'object' ? str((v as Record<string, unknown>).managerId) : null)
  const before = await prisma.assetEvent.findMany({
    where: { assetId: { in: ids }, type: 'MANAGER_CHANGE', occurredAt: { lt: cutoff } },
    orderBy: [{ assetId: 'asc' }, { occurredAt: 'desc' }, { seq: 'desc' }],
    distinct: ['assetId'],
    select: { assetId: true, after: true },
  })
  for (const e of before) out.set(e.assetId, pick(e.after))
  const rest = ids.filter((id) => !out.has(id))
  if (rest.length > 0) {
    const after = await prisma.assetEvent.findMany({
      where: { assetId: { in: rest }, type: 'MANAGER_CHANGE', occurredAt: { gte: cutoff } },
      orderBy: [{ assetId: 'asc' }, { occurredAt: 'asc' }, { seq: 'asc' }],
      distinct: ['assetId'],
      select: { assetId: true, before: true },
    })
    for (const e of after) out.set(e.assetId, pick(e.before))
  }
  for (const id of ids) if (!out.has(id)) out.set(id, now.get(id) ?? null)
  return out
}

/** 즉시 내보내기의 자산 한 줄 — 월간 현황과 같은 모양에 취득일을 더한다(03-flows 15 "즉시 내보내기"). */
export type AssetNowDto = AssetShapeDto & {
  /** 'YYYY-MM-DD' */
  purchasedAt: string | null
}

/**
 * 지금 원장 — 폐기하지 않은 자산 전체, 또는 고른 자산(`ids`, 자산 목록의 "선택 항목 내보내기"). 자산번호 순.
 * 고른 자산은 있는 것만 — 폐기한 자산도 고른 것이면 넣는다. 많아도 `limit` 건까지만 읽는다(부르는 쪽이 넘침을 판정).
 * **정보 공개 범위로 거르지 않는다** — 내보내기는 공개 범위 밖이다(위 `listAssetsAsOf` 와 같다).
 */
export async function listAssetsNow(ctx: Ctx, opts: { ids?: string[] | null; limit: number }): Promise<AssetNowDto[]> {
  requireRead(ctx)
  const rows = await prisma.asset.findMany({
    where: opts.ids ? { id: { in: [...new Set(opts.ids)] } } : { opStatus: { not: 'DISPOSED' } },
    orderBy: { assetNo: 'asc' },
    take: opts.limit,
  })
  return rows.flatMap((r) => {
    const s = shapeOf(r)
    return s ? [{ ...s, purchasedAt: dayOf(r.purchasedAt) }] : []
  })
}

/** 자산이 한 대라도 있는가 — 대시보드 시작 순서 "자산" 단계(integrity, flows/core-common 49 · 리뷰 R-342). 건수를 세지 않는다. 권한은 시작 순서의 모음 함수가 먼저 본다 */
export async function hasAnyAsset(): Promise<boolean> {
  return (await prisma.asset.findFirst({ select: { id: true } })) !== null
}

/** 폐기하지 않은 자산 수 — 내보내기 화면의 대상 줄 "자산 목록 n건". */
export async function countAssetsNow(ctx: Ctx): Promise<number> {
  requireRead(ctx)
  return prisma.asset.count({ where: { opStatus: { not: 'DISPOSED' } } })
}

export type AssetEventRowDto = {
  at: Date
  assetId: string
  type: string
  before: AssetShapeDto | null
  after: AssetShapeDto | null
  actorId: string | null
  source: string
  note: string | null
}

/** [from, to) 사이의 자산 이력 전부. 시각, 같은 시각이면 `seq` 순서(03-flows 15 "자산 변동 이력"). */
export async function listAssetEventsBetween(ctx: Ctx, from: Date, to: Date): Promise<AssetEventRowDto[]> {
  requireRead(ctx)
  const rows = await prisma.assetEvent.findMany({
    where: { occurredAt: { gte: from, lt: to } },
    orderBy: [{ occurredAt: 'asc' }, { seq: 'asc' }],
    select: { occurredAt: true, assetId: true, type: true, before: true, after: true, actorId: true, source: true, note: true },
  })
  return rows.map((r) => ({
    at: r.occurredAt, assetId: r.assetId, type: r.type,
    before: shapeOf(r.before), after: shapeOf(r.after),
    actorId: r.actorId, source: r.source, note: r.note,
  }))
}

// ── 대시보드 비용 · 구매 정보 (단계 U-7) ──────────────────────

/** 하드웨어 비용의 재료 한 대 — 계산에만 쓴다. 이름 · 자산번호가 없다. */
export type CostAssetDto = {
  id: string
  classId: string | null
  /** 묶을 때만 쓴다(팀 · 직무 · 사용자별). 화면에 사용자 이름을 보일지는 `show.holder` 다 */
  holderId: string | null
  /** 공용 자산의 사용 조직(03-flows 6 · 13 "공용", R-273) — 묶을 때만 쓴다. 있으면 재고가 아니다 */
  sharedOrgId: string | null
  eolUntil: string | null
  /** 개별 구매가(원 정수 문자열) · 취득일 */
  purchasePrice: string | null
  purchasedAt: string | null
  /** 교체 안 함 — 교체 예상가에서만 뺀다(리뷰 R-99) */
  noReplace: boolean
  /** 운영 상태 · 분실 상태 — 교체 예정은 사용 중 · 수리 중이고 분실 확정이 아닌 자산만 센다(03-decisions 13-210, 리뷰 R-116) */
  opStatus: OpStatus
  incidentStatus: IncidentStatus
}

/**
 * 하드웨어 비용 카드의 재료 — **폐기하지 않은 자산 전부**(분실 자산도 폐기 전까지 센다, 05-questions U7-5 (가)). 화면에는
 * `cost` 가 묶은 금액만 그린다 — 카드를 그릴지는 `cost` 가 `cost.dashHardware` 로 정한다(05-questions X-1).
 * 사용자 이름을 화면에 보일지(사용자별 탭)는 이 모듈이 `asset.holder` 로 판정해 `show` 에 담는다(05-questions U4-4).
 */
export async function listCostAssets(ctx: Ctx): Promise<{ assets: CostAssetDto[]; show: { holder: boolean } }> {
  requireRead(ctx)
  const rows = await prisma.asset.findMany({
    where: { opStatus: { not: 'DISPOSED' } },
    select: {
      id: true, classId: true, holderId: true, sharedOrgId: true, eolUntil: true, purchasePrice: true, purchasedAt: true, noReplace: true,
      opStatus: true, incidentStatus: true,
    },
  })
  return {
    assets: rows.map((r) => ({
      id: r.id, classId: r.classId, holderId: r.holderId, sharedOrgId: r.sharedOrgId, eolUntil: dayOf(r.eolUntil),
      purchasePrice: r.purchasePrice === null ? null : r.purchasePrice.toString(), purchasedAt: dayOf(r.purchasedAt),
      noReplace: r.noReplace, opStatus: r.opStatus, incidentStatus: r.incidentStatus,
    })),
    show: { holder: canSeeField(ctx, fields.holder) },
  }
}

/**
 * 재무 감가상각의 재료 한 대(03-flows 13 "하드웨어 감가상각", 리뷰 R-99). 계산에만 쓴다 — 이름 · 자산번호 · 사용자가 없다.
 * `disposedOn` · `lostOn` 은 **지금** 폐기 · 분실 확정인 자산의 그 일이 일어난 날(한국 날짜, 가장 최근 `DISPOSE` · `LOST_CONFIRM` 이력).
 * 이력이 없으면(예전 가져오기) 자산을 마지막으로 고친 날로 본다.
 */
export type DepreciationAssetDto = {
  id: string
  classId: string | null
  eolUntil: string | null
  purchasePrice: string | null
  purchasedAt: string | null
  noReplace: boolean
  disposedOn: string | null
  lostOn: string | null
  /** 자산 이름 — 하드웨어 상세 "계산 제외" 펼침 줄(03-decisions 13-199 ②) */
  name: string
  /** 운영 상태 — 교체 예상가는 사용 중 · 수리 중 자산만 센다(03-decisions 13-210, 리뷰 R-116). 감가상각 · 잔존가 · 처분 손실은 상태와 관계없다 */
  opStatus: OpStatus
}

/**
 * 감가상각 재료 — **폐기 · 분실 확정 자산까지 전부**(처분 손실을 그달에 한 번 센다, 03-flows 13 "하드웨어 감가상각" 6). 화면에는 `cost` 가
 * 묶은 금액만 그린다 — 그릴지는 `cost` 가 `cost.dashHardware` 로 정한다.
 */
export async function listDepreciationAssets(ctx: Ctx): Promise<DepreciationAssetDto[]> {
  requireRead(ctx)
  const rows = await prisma.asset.findMany({
    select: {
      id: true, name: true, classId: true, eolUntil: true, purchasePrice: true, purchasedAt: true, noReplace: true,
      opStatus: true, incidentStatus: true, updatedAt: true,
    },
  })
  const ended = rows.filter((r) => r.opStatus === 'DISPOSED' || r.incidentStatus === 'LOST').map((r) => r.id)
  const events = ended.length === 0 ? [] : await prisma.assetEvent.findMany({
    where: { assetId: { in: ended }, type: { in: ['DISPOSE', 'LOST_CONFIRM'] } },
    select: { assetId: true, type: true, occurredAt: true },
    orderBy: [{ occurredAt: 'asc' }, { seq: 'asc' }],
  })
  // 가장 최근 것이 남는다 — 되돌린 뒤 다시 폐기했으면 다시 한 날
  const last = new Map<string, Date>()
  for (const e of events) last.set(`${e.assetId}:${e.type}`, e.occurredAt)
  const on = (id: string, type: string, fallback: Date) => kstDayOf(last.get(`${id}:${type}`) ?? fallback)
  return rows.map((r) => ({
    id: r.id, name: r.name, classId: r.classId, eolUntil: dayOf(r.eolUntil),
    purchasePrice: r.purchasePrice === null ? null : r.purchasePrice.toString(), purchasedAt: dayOf(r.purchasedAt),
    noReplace: r.noReplace, opStatus: r.opStatus,
    disposedOn: r.opStatus === 'DISPOSED' ? on(r.id, 'DISPOSE', r.updatedAt) : null,
    lostOn: r.incidentStatus === 'LOST' ? on(r.id, 'LOST_CONFIRM', r.updatedAt) : null,
  }))
}

/** 자산 상세의 "구매 정보" 조각이 쓰는 한 대(02-data-model `asset.purchasePrice`). 자산 조회 권한이 있어야 한다. */
export type AssetPurchaseDto = {
  id: string
  version: number
  purchasePrice: string | null
  purchasedAt: string | null
  /** 그 자산의 관리 책임자 — `cost.purchase` 의 "관리 책임자" 열 판정에 쓴다(07-permissions) */
  managerId: string | null
}

export async function getAssetPurchase(ctx: Ctx, id: string): Promise<AssetPurchaseDto> {
  requireRead(ctx)
  const r = await prisma.asset.findUnique({
    where: { id },
    select: { id: true, version: true, purchasePrice: true, purchasedAt: true, managerId: true },
  })
  if (!r) throw new NotFound(id)
  return {
    id: r.id, version: r.version, managerId: r.managerId,
    purchasePrice: r.purchasePrice === null ? null : r.purchasePrice.toString(), purchasedAt: dayOf(r.purchasedAt),
  }
}

// ── 구매 정보 가져오기(03-flows 14-2, 리뷰 R-192) — cost 가 쓴다 ──

/** 구매 정보 가져오기의 대조 한 대. 권한 판정(`cost.purchase` · `cost` 수정)은 `cost` 가 관리 책임자로 한다. */
export type PurchaseImportAssetDto = {
  id: string
  version: number
  assetNo: string
  name: string
  managerId: string | null
  purchasePrice: string | null
  purchasedAt: string | null
}

function purchaseImportRow(r: {
  id: string; version: number; assetNo: string; name: string; managerId: string | null; purchasePrice: { toString(): string } | null; purchasedAt: Date | null
}): PurchaseImportAssetDto {
  return {
    id: r.id, version: r.version, assetNo: r.assetNo, name: r.name, managerId: r.managerId,
    purchasePrice: r.purchasePrice === null ? null : r.purchasePrice.toString(), purchasedAt: dayOf(r.purchasedAt),
  }
}

const PURCHASE_IMPORT_SELECT = {
  id: true, version: true, assetNo: true, name: true, managerId: true, purchasePrice: true, purchasedAt: true,
} as const

/** 자산번호로 한 번에 찾는다 — 분실 · 폐기 자산도 돌려준다(03-flows 14-2 "분실 · 폐기 자산도 받는다") */
export async function listPurchaseImportAssets(ctx: Ctx, assetNos: string[]): Promise<PurchaseImportAssetDto[]> {
  requireRead(ctx)
  if (assetNos.length === 0) return []
  const rows = await prisma.asset.findMany({ where: { assetNo: { in: [...new Set(assetNos)] } }, select: PURCHASE_IMPORT_SELECT })
  return rows.map(purchaseImportRow)
}

/** 구매가와 취득일이 둘 다 빈 자산 — 예시 파일이 자산번호 · 이름을 미리 채운다(03-flows 14-2). 자산번호 순 */
export async function listPurchaseBlankAssets(ctx: Ctx): Promise<PurchaseImportAssetDto[]> {
  requireRead(ctx)
  const rows = await prisma.asset.findMany({
    where: { purchasePrice: null, purchasedAt: null }, select: PURCHASE_IMPORT_SELECT, orderBy: { assetNo: 'asc' },
  })
  return rows.map(purchaseImportRow)
}

// ── 대시보드 최근 변경 (단계 U-7b) ──────────────────────────

/** 대시보드 "최근 변경" 의 자산 한 줄 — 할당 · 반납 · 분실 신고. 사용자 이름은 `asset.holder` 가 보일 때만 있다. */
export type RecentAssetChangeDto = {
  id: string
  at: Date
  kind: 'ASSIGN' | 'RETURN' | 'LOST_REPORT'
  assetId: string
  assetNo: string
  holderName?: string | null
  /** 사용자 id — `holderName` 과 같은 판정으로 싣는다(이름이 보일 때만). 같은 이름 판정에 쓴다(리뷰 R-57) — 화면에 보내지 않는다 */
  holderId?: string | null
  /** 같은 수행자의 할당을 묶을 때만 쓴다 — 화면에 보내지 않는다 */
  actorId: string | null
  /** 분실 외 사고의 신고이면 그 종류 — 줄은 "사고 신고", 종류는 title(13-412 · 리뷰 R-366). 분실이면 칸이 없다 */
  incidentKind?: IncidentKind
}

const RECENT_TYPES = ['ASSIGN', 'RETURN', 'LOST_REPORT'] as const

/**
 * 자산 이력의 할당 · 반납 · 분실 신고를 최근 순으로(screens.md "대시보드", 단계 U-7b). 사용자는 할당이면 받은 사람,
 * 반납이면 돌려준 사람이고, 이름은 이 모듈이 `asset.holder` 로 거른다 — 그 자산의 관리 책임자 · 본인 예외 포함(07).
 */
export async function listRecentAssetChanges(ctx: Ctx, limit: number): Promise<RecentAssetChangeDto[]> {
  requireRead(ctx)
  const rows = await prisma.assetEvent.findMany({
    where: { type: { in: [...RECENT_TYPES] } },
    orderBy: [{ occurredAt: 'desc' }, { seq: 'desc' }],
    take: Math.min(limit, 200),
    select: {
      id: true, occurredAt: true, type: true, assetId: true, before: true, after: true, actorId: true,
      asset: { select: { assetNo: true, managerId: true } },
    },
  })
  const holderIdOf = (r: (typeof rows)[number]) => {
    const snap = (r.type === 'RETURN' ? r.before : r.after) as Record<string, unknown> | null
    return snap && typeof snap.holderId === 'string' ? snap.holderId : null
  }
  const name = await listPersonNames(ctx, rows.map(holderIdOf).filter((x): x is string => x !== null))
  return rows.map((r) => {
    const holderId = holderIdOf(r)
    const h = holderOf(ctx, { holderId, holder: holderId ? { name: name.get(holderId) ?? '' } : null, managerId: r.asset.managerId })
    return {
      id: r.id, at: r.occurredAt, kind: r.type as RecentAssetChangeDto['kind'], assetId: r.assetId, assetNo: r.asset.assetNo,
      actorId: r.actorId,
      ...(r.type === 'LOST_REPORT' && incidentKindOf(r.after) !== 'LOSS' ? { incidentKind: incidentKindOf(r.after) } : {}),
      ...('holderName' in h ? { holderName: h.holderName ?? null, holderId: h.holderId ?? null } : {}),
    }
  })
}

// ── 접속 위치 기록(03-flows 30, 리뷰 R-195) — ip-guard 가 쓴다 ──

/**
 * 자산번호 → 기기 이름 순으로 자산을 찾는다(03-flows 30 "자산은 자산번호 → 기기 이름 순"). 자산번호는 대소문자를 가리지 않고, 기기 이름은 정확히
 * 같고 **한 대만** 맞을 때만 찾은 것으로 본다(같은 이름이 둘이면 잇지 않는다). 키는 받은 값 그대로.
 */
export async function findAssetsForAccess(ctx: Ctx, keys: string[]): Promise<Map<string, string>> {
  requireRead(ctx)
  const want = [...new Set(keys.map((k) => k.trim()).filter(Boolean))]
  const out = new Map<string, string>()
  for (let i = 0; i < want.length; i += 1000) {
    const part = want.slice(i, i + 1000)
    const [byNo, byName] = await Promise.all([
      prisma.asset.findMany({
        where: { assetNo: sameText(part) },
        select: { id: true, assetNo: true },
      }),
      prisma.asset.findMany({ where: { name: { in: part } }, select: { id: true, name: true } }),
    ])
    const names = new Map<string, string[]>()
    for (const r of byName) names.set(r.name, [...(names.get(r.name) ?? []), r.id])
    for (const k of part) {
      const no = byNo.filter((r) => r.assetNo.toLowerCase() === k.toLowerCase())
      const hit = no.length === 1 ? no[0]!.id : (no.find((r) => r.assetNo === k)?.id ?? null)
      if (hit) { out.set(k, hit); continue }
      const n = names.get(k)
      if (n?.length === 1) out.set(k, n[0]!)
    }
  }
  return out
}

/**
 * 즉시 내보내기 "위험 평가 자료"(03-flows 15 · 03-decisions 13-327 · 리뷰 R-279)의 자산 쪽 자동 값 — 자산 모양(`listAssetsNow`)에 없는 넷.
 * 사용 조직(공용 배정), PC 보안 상태(연동했고 보고가 있을 때만), 클라우드 대조(연동했고 자원 ID 가 있을 때만), 최근 1년 보안 사고 신고 수.
 * 값은 말이 아니라 코드다 — 말은 내보내기 쪽이 붙인다. 절대 규칙 7 — 이 함수가 자산 조회를 다시 본다
 */
export type RiskFactsDto = {
  assetId: string
  /** 공용 배정(03-flows 6 "공용 배정")의 조직 이름 — 사람에게 할당된 자산은 null(조직은 사람 쪽에서) */
  sharedOrgName: string | null
  /** 'OK' 준수 · 'FAIL' 미준수(암호화 안 됨 또는 정책 미준수, 13-278 ④) · null 연동 안 함 또는 보고 없음 */
  pc: 'OK' | 'FAIL' | null
  /** 'SAME' 목록에 있음 · 'MISSING' 목록에 없음(13-280 ④) · null 연동 안 함 또는 자원 ID 없음 */
  cloud: 'SAME' | 'MISSING' | null
  /** 신고 · 실사 승격(`LOST_REPORT` · `AUDIT_ESCALATE`) 중 최근 1년(365일) 안의 수 — 0 도 0 */
  incidents: number
}

export async function listRiskFactsNow(ctx: Ctx, assetIds: string[], now = new Date()): Promise<RiskFactsDto[]> {
  requireRead(ctx)
  if (assetIds.length === 0) return []
  const ids = [...new Set(assetIds)]
  const secured = endpointConfigured()
  const clouded = cloudConfigured()
  const since = new Date(now.getTime() - 365 * 86_400_000)
  const [rows, reports] = await Promise.all([
    prisma.asset.findMany({
      where: { id: { in: ids } },
      select: {
        id: true, attrs: true, sharedOrg: { select: { name: true } },
        endpoint: { select: { encrypted: true, compliant: true } }, cloudMissing: { select: { since: true } },
      },
    }),
    prisma.assetEvent.groupBy({
      by: ['assetId'], where: { assetId: { in: ids }, type: { in: [...REPORT_TYPES] }, occurredAt: { gte: since } }, _count: { _all: true },
    }),
  ])
  const counted = new Map(reports.map((r) => [r.assetId, r._count._all]))
  const byId = new Map(rows.map((r) => [r.id, r]))
  return ids.flatMap((id) => {
    const r = byId.get(id)
    if (!r) return []
    const attrs = (r.attrs && typeof r.attrs === 'object' ? r.attrs : {}) as Record<string, unknown>
    const resourceId = str(attrs[RESOURCE_ID_KEY])
    return [{
      assetId: id,
      sharedOrgName: r.sharedOrg?.name ?? null,
      pc: secured && r.endpoint && (r.endpoint.encrypted !== null || r.endpoint.compliant !== null)
        ? (isNoncompliant(r.endpoint) ? 'FAIL' as const : 'OK' as const) : null,
      cloud: clouded && resourceId ? (r.cloudMissing ? 'MISSING' as const : 'SAME' as const) : null,
      incidents: counted.get(id) ?? 0,
    }]
  })
}
