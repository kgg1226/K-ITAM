import { Prisma } from '@prisma/client'
import { cloudBackupOfAsset } from '@/core/app/cloud/backup'
import { cloudLinkFits, dismissCloudLink } from '@/core/app/cloud/link'
import { cleanFileName } from '@/core/domain/text-normalize'
import { ATTACHMENT_REJECTED, attachmentKind } from '@/core/domain/attachment-kind'
import { prisma } from '@/core/infra/db'
import { reposIn, unitOfWork } from '@/core/infra/prisma/asset-repo'
import { SYSTEM_CTX, type Ctx } from '@/core/domain/auth/ctx'
import {
  canAcceptManager, canAssignManager, canDeleteAttachment, canDisposeAsset, canReadAsset, canReadAttachment, canRegisterAsset,
  canReadDirectory, canSeeField, canSeeFullAssetHistory, canWriteAsset, canWriteAttachment, canManageClassification, canReadClassification, canReadIpGuard,
} from '@/core/domain/auth/policy'
import { Conflict, DuplicateAsset, Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import {
  acceptReturn as ruleAcceptReturn, assign as ruleAssign, assignShared as ruleAssignShared, completeWipe as ruleCompleteWipe,
  dispose as ruleDispose, extendLoan as ruleExtendLoan, loanExtendCount, repairIn as ruleRepairIn, repairOut as ruleRepairOut,
  carryExtendCount, carryIn as ruleCarryIn, carryOut as ruleCarryOut, extendCarry as ruleExtendCarry,
  SHARED_HOLDER, STOCK_CIA, NOT_LOST_WHERE,
} from '@/core/domain/asset/rules'
import type { AssetLoan, CarryOutReason } from '@/core/domain/asset/types'
import { incidentKindOf } from '@/core/domain/asset/incident'
import { isCollectedOsDetail, nextOsDetail, normalizeOsDetail } from '@/core/domain/asset/os-detail'
import { TODAY_DUE_DAYS, dayIndex, dayOf, dayOfJson, dayToDate, kstDayOf, kstDayRange, kstDayStart, kstStamp, kstToday, shiftDayYears, shiftDays } from '@/core/domain/day'
import { showDate } from '@/core/ui/date'
import { EXAMPLE_ASSET_NO_PREFIX, isExampleAssetNo } from '@/core/domain/asset-no-format'
import { personAssetActionsOf, runCreateHooks, type CheckItem, type CheckPerson, type SearchHit } from '@/core/slots'
import { fileStore } from '@/core/infra/file-store'
import { errFields, log } from '@/core/infra/log'
import { purgeLogBefore, writeChangeLog, writeSystemChangeLog } from '@/core/app/record/change-log'
import { notify, resolveNotices } from '@/core/app/notify'
import {
  REASON_RECEIVER_LEFT, assertManagerCandidate, managerReasonOf, recordManagerChange, reportManagerAction,
  reportManagerAutoCancel, reportManagerReject,
} from '@/core/app/access/manager'
import {
  assertLeafClass, getClassCode, getClassPath, listAttrEmptyAssetIds, listClassLives, listRemovableClassIds, listLeafClasses, listLeafClassPaths, listLeafIdsUnder, listResolvedAttrDefs,
  listClassIdsNamedIn, listClassIdsWithAttrIn, listSecuritySystemClassIdsIn, validateAttrs,
} from '@/modules/classification/reads'
import {
  actorLabelerFor, getAssignTarget, getPersonStatus, getInheritedJobName, listOrgOptions, listPeopleByIds, listOrgSubtreeIds, listPersonJobs, listPersonNames, sameNameSubs, listKeyRolePersonIdsTx, listPersonBriefsTx,
  listPeopleToPick,
} from '@/modules/directory/reads'
import type { PersonPickListDto } from '@/modules/directory/reads'
import type {
  InstallLocationCounts, InstallLocationListDto, AssetDetailDto, AssetEventDto, PublicMarkDto, PublicTagDto, RecoveryDto, RecoveryTestDto, AssetLifeDto, AssetPageDto, AssetRowDto, ClassAssetsDto, DisposedPageDto, AttachmentDto, DashboardDto, HardwareCountDto, IncidentKind, IncidentStatus, LeaveAssetDto, OpStatus, PersonAssetsDto, AssignableAssetListDto,
} from './dto'
import {
  actionsFor, assetFilterOf, queryPersonIds, assetQueryOf, assetSentenceRows, classBars, daysUntil, warrantyTimeline, type WarrantyTimeline, disposeMismatch, leaveAssetsOf, loanProblem, carryProblem, carryInProblem, carryTag, topGroups, yearWindow, type AssetQuery,
  type AssetQueryChoices, type AssetQueryFilter, type LifeChange, type LifeState,
  RECOVERY_STALE_DAYS, drCounts, isCoreAsset, latestTest, recoveryGoalText, recoveryMinutesOf, recoveryOver, recoveryPlanProblem, recoveryStale, recoveryBackupOver,
  recoveryTestProblem, recoveryTookText, LOCATION_NONE, type MarkFilter, type RecoveryFilter, type RecoveryPoint, type RecoveryTime,
  EQUIP_KIND_KEY, INSPECT_CYCLE_KEY, LAST_INSPECTED_KEY, isInspectDue, inspectOverdueDays,
  SITE_WORK_MAX_ASSETS, siteWorkCounts, siteWorkProblem, vendorSuggestions, type SiteWorkCounts, type SiteWorkInput, type SiteWorkKind,
  WIFI_ENCRYPTION_KEY, weakAttrKeys, weakTitleOf, wirelessCountsOf, warrantyDueWhere, OS_DETAIL_NONE_WHERE,
} from './rules'
import { LIST_PAGE_SIZE, LIST_PAGE_SIZES, pageRange, sizeParam } from '@/core/domain/page-range'
import type { FilterOp, SentenceRow } from '@/core/domain/multi-filter'
import { MANAGER_INCLUDE, fields, holderOf, managerOf, pickName } from './visibility'
import { ko } from './locales/ko'
import { actorPersonIds } from '@/core/app/account/names'
import { ENDPOINT_FAIL_WHERE, endpointConfigured, endpointHiddenAttrKeys, endpointStatusOf, isNoncompliant } from '@/core/app/endpoint/read'
import { CLOUD_MISSING_WHERE, cloudConfigured, cloudMissingOf, cloudRegisterItems } from '@/core/app/cloud/read'
import { autoKeysOf, domainCheckOf, domainFailWhere, domainKeysOf } from '@/core/app/domain-check/read'
import { saveDomainAutoIn } from '@/core/app/domain-check/auto'
import { DOMAIN_AUTO_FIELD, DOMAIN_EVENT } from '@/core/domain/domain-check'
import { common, domainCheckText, publicText } from '@/core/locales/ko'
import { isFeatureOn } from '@/core/domain/features'
import { periodDeadline, periodStartDay } from '@/core/domain/periodic-check'
import { internetControlBasis, isInternetControlActive } from '@/core/app/settings/internet-control'
import { listUnmaskedExporterPersonIds } from '@/core/app/access/exporters'
import { latestIssueAssetIds } from '@/core/app/record/check-items'
import { RESOURCE_ID_KEY } from '@/core/app/cloud'
import {
  decideCandidateIn, pendingCandidatesOf, publicAssetIds, publicFilterShown, publicMarksIn, publicServerCountsIn, PUBLIC_EXPOSURE_EVENT, type PublicMark,
} from '@/core/app/asset/public'
import { CLOUD_PROVIDER_LABEL, cloudProviderOf } from '@/core/domain/cloud/parse'
import { sameText, partText } from '@/core/infra/text-match'

function requireRead(ctx: Ctx) {
  if (!canReadAsset(ctx)) throw new NotFound()
}

/** 맡은 사람이 없는 자산 — `canWriteAsset` 에 넘기면 권한(`asset` 수정)만 본다. */
const NO_MANAGER = { managerId: null }

/** 권한(`asset` 수정)으로 하는가 — 관리 책임자 칸과 관계없이. */
const byPermission = (ctx: Ctx) => canWriteAsset(ctx, NO_MANAGER)

type AssetBrief = { id: string; assetNo: string; name: string; managerId: string | null }
const ASSET_BRIEF = { id: true, assetNo: true, name: true, managerId: true } as const

/**
 * 그 자산을 고칠 수 있는가 — `asset` 수정 **또는 그 자산의 관리 책임자**(07-permissions, 단계 U-5b). 못 고치면 없는 것과
 * 같다 — 404(절대 규칙 7, step-U "맡지 않은 자산을 고치면 404").
 */
async function requireWriteOf(ctx: Ctx, id: string): Promise<AssetBrief> {
  const a = await prisma.asset.findUnique({ where: { id }, select: ASSET_BRIEF })
  if (!a || !canWriteAsset(ctx, a)) throw new NotFound(id)
  return a
}

/**
 * 관리 책임자 **자격으로** 한 일인가 — `asset` 수정 권한 없이 맡은 자산이라 할 수 있는 경우(03-flows 21 "보고"). 권한이
 * 있는 사람이 마침 관리 책임자이기도 하면 권한으로 한 일이다 — 이미 위임받은 사람이라 보고하지 않는다.
 */
const asManager = (ctx: Ctx, a: { managerId: string | null }) => !byPermission(ctx) && canWriteAsset(ctx, a)

/** 이력의 `after` 에 함께 적는 관리 책임자 표시와 경로(03-flows 21 "기록"). 권한으로 한 일이면 비어 있다. */
const markOf = (byManager: boolean, path: string) => (byManager ? { byManager: true, path } : {})

/** 화면 경로 — 이력과 처리 내역 알림에 그대로 적는다. */
const PATH_DETAIL = '자산 상세'
const PATH_EDIT = '자산 상세 › 수정'
const PATH_ATTACH = '자산 상세 › 첨부'

const labelOf = (a: { assetNo: string; name: string }) => `${a.assetNo} ${a.name}`

/** 등록 — 넘길 자산이 없다(05-questions X-2). 관리 책임자는 등록하지 않는다. */
function requireRegister(ctx: Ctx) {
  if (!canRegisterAsset(ctx)) throw new Forbidden()
}

/** 날짜 필터의 뜻. month = 이번 달 안에 만료, past = 이미 지남. */
export type DateWindow = 'month' | 'past'
/** 내용연수 만료 거르기 — 위 둘에 "올해" · "내년"(한국 시간 달력 해, 03-decisions 13-199 ①) */
export type EolWindow = DateWindow | 'thisYear' | 'nextYear'

export type AssetFilter = {
  classId?: string
  opStatus?: OpStatus
  incidentStatus?: IncidentStatus
  holderId?: string
  orgId?: string
  auditUnchecked?: boolean
  warranty?: DateWindow
  eol?: EolWindow
  q?: string
  /**
   * 맡은 사람이 퇴사해 **관리 책임자 재지정이 필요한** 자산만(02-data-model `asset.managerId` — 퇴사해도 비우지 않는다).
   * 화면은 `asset` 수정 권한에게만 거르기를 보인다.
   */
  managerLeft?: boolean
  /** 그 사람이 관리 책임자인 자산만(임직원 상세 "관리하는 자산 n개" 에서 옴, step-U U-12k). 공개 범위 표에 없는 칸이라 늘 건다 */
  managerId?: string
  /**
   * 분실 필터 버튼(03-decisions 13-2) — 사고 상태가 `NONE` 이 아닌 자산(분실 의심 · 조사 중 · 분실). 의심 단계부터 보여야 놓치지 않는다.
   * 종류가 분실인 자산만이다(13-412 · 리뷰 R-366) — 악성코드 등은 보안 사고 탭에서 본다.
   */
  lost?: boolean
  /**
   * **필터 버튼 여럿**(03-decisions 13-7, R-36) — 운영 상태와 분실. 운영 상태와 분실은 겹치므로("사용 중 AND 분실") 줄의 묶음을
   * `statusOp` 로 고른다(기본 OR). 운영 상태끼리의 AND 는 늘 0건이다 — 한 자산은 운영 상태를 하나만 가진다.
   */
  statuses?: AssetButton[]
  statusOp?: FilterOp
  /** 분류 · 사용자 · 조직을 여럿 고른 것(R-36) — 값이 하나뿐인 줄이라 늘 OR 다. 하나만 받던 `classId` 등과 함께 오면 둘 다 걸린다(AND) */
  classIds?: string[]
  holderIds?: string[]
  orgIds?: string[]
  /**
   * 그 속성 정의의 적용 범위에서 **값이 빈 자산**만(속성 수정 칸의 "빈 자산 n대 보기 →", 03-decisions 13-69 · 13-95, 리뷰 R-43). 폐기는 빠진다.
   * 다른 거르기와 달리 **무시하지 않는다** — 정의가 없거나 상세 정보(`asset.attrs`)를 볼 수 없으면 0건이다(`attrEmptyOf`).
   */
  attrEmpty?: string
  /** 보조저장매체 표시 분류(물려받은 것까지)의 자산만 — 관리대장(03-flows 28, 13-255 · 리뷰 R-193). 정기 점검 줄 끝 링크에서 온다 */
  media?: boolean
  /** `media` 를 푼 분류 id — service 가 채운다(`visibleFilter`) */
  mediaClassIds?: string[]
  /** 반출 중(반입 지연 포함)인 자산만 — 정기 점검 "반출입 이력 점검" 줄 끝 링크(03-flows 29 · 26, 13-256 · 리뷰 R-194) */
  carry?: boolean
  /** 보안 미준수만(13-278 ④) — 오늘 할 일 "보안 미준수 n대" 에서 온다. 필터 줄 조작은 없다 */
  security?: boolean
  /** 목록에 없음만(13-280 ④) — 결과 화면 · 오늘 할 일에서 온다. 필터 줄 조작은 없다 */
  cloudMissing?: boolean
  /** 도메인 · 인증서 자동 확인 사흘 이상 실패만(03-flows 33 · R-237) — 오늘 할 일에서 온다. 필터 줄 조작은 없다 */
  domainFail?: boolean
  /** 무상 수리 만료가 오늘부터 30일 안인 것만(13-401 ③ · 13-451) — 오늘 할 일 "무상 수리 만료" 에서 온다. 필터 줄 조작은 없다 */
  dueWarranty?: boolean
  /** OS 상세 버전이 없는 자산만(13-444 · R-414) — 보안 지원 종료 화면의 건수 링크에서 온다. 필터 줄 조작은 없다 */
  osDetailNone?: boolean
  /** 분실로 확정한 자산을 뺀다(13-461 · 리뷰 R-428) — 오늘 할 일 "초기화 필요" 와 그 알림에서 온다. 필터 줄 조작은 없다 */
  exceptLost?: boolean
  /** 복구 계획(03-flows 40 · R-256) — 핵심 자산 안에서. 화면 칸이 없으면 `assetFilterOf` 가 버린다 */
  recovery?: RecoveryFilter
  /** 표시(03-flows 42 · R-271) — 외부 공개 · 공개 후보. 화면 칸이 없으면 `assetFilterOf` 가 버린다 */
  mark?: MarkFilter
  /** 설치 위치(03-flows 26 · R-268) — 목록의 id 또는 `none`. 화면 칸이 없으면 `assetFilterOf` 가 버린다 */
  location?: string
  /** `location` 을 푼 위치 이름 — service 가 채운다(`visibleFilter`) */
  locationName?: string
}

/** 자산 목록의 필터 버튼 값(03-decisions 13-2) — 운영 상태 다섯과 분실 */
export type AssetButton = OpStatus | 'LOST'

/** 자산 목록의 필터 버튼이 세는 것(03-decisions 13-2). `total` 은 "전체" — 폐기를 포함한다. */
export type AssetStatusCounts = Record<'total' | OpStatus | 'LOST', number>

/** 자산 목록 한 쪽의 기본 건수(03-decisions 13-13) */
export const ASSET_PAGE_SIZE = LIST_PAGE_SIZE
/** 고를 수 있는 한 쪽 건수(03-decisions 13-13). 목록에 없는 값은 기본 건수로 둔다 — `size=100000` 으로 한 번에 전부 읽지 않게. 값은 목록 화면 공통 */
export const ASSET_PAGE_SIZES = LIST_PAGE_SIZES

/** 이번 달 1일부터 말일까지. 한국 달력 기준이다. */
function monthRange(): { start: Date; end: Date } {
  const [y, m] = kstToday().split('-').map(Number)
  return { start: new Date(Date.UTC(y, m - 1, 1)), end: new Date(Date.UTC(y, m, 0)) }
}

function dateFilter(w: EolWindow | undefined): Prisma.DateTimeNullableFilter | undefined {
  if (!w) return undefined
  if (w === 'past') return { lt: dayToDate(kstToday()) }
  if (w === 'thisYear' || w === 'nextYear') {
    const { from, to } = yearWindow(w, kstToday())
    return { gte: dayToDate(from), lte: dayToDate(to) }
  }
  const { start, end } = monthRange()
  return { gte: start, lte: end }
}

/**
 * 숨긴 정보로 거르는 질의를 받지 않는다(07-permissions "정보 공개 범위", 05-questions U4-5) — 숨긴 값을 필터로 알아내는
 * 길을 막는다. 사용자가 숨김이면 **사용자 · 조직 필터를 함께** 무시하고(조직은 사용자의 조직이다), 일련번호가 숨김이면
 * 검색 대상에서 일련번호만 뺀다 — 자산번호 · 이름 검색은 그대로다. 화면과 api 가 같은 길을 지난다.
 */
async function visibleFilter(ctx: Ctx, f: AssetFilter): Promise<{ f: AssetFilter; serial: boolean; ids?: string[] }> {
  const holder = canSeeField(ctx, fields.holder)
  const empty = f.attrEmpty !== undefined ? await attrEmptyOf(ctx, f.attrEmpty) : null
  const media = f.media ? { mediaClassIds: await listRemovableClassIds(ctx) } : {}
  // 표시(03-flows 42) — 판정 · 후보 자산 id. "값이 빈 자산" 과 함께면 둘 다인 자산만
  // 약한 설정은 속성 값으로 거르므로 기능이 꺼졌거나 속성이 숨김이면 받지 않는다(R-272 — 숨긴 값을 필터로 알아내는 길)
  // 인터넷 통제는 사용자(대상자)로 거르므로 사용자가 숨김이면 받지 않는다(R-274)
  const mark = (f.mark === 'weak' && !(wirelessOn(ctx) && canSeeField(ctx, fields.attrs))) || (f.mark === 'internet' && !canSeeField(ctx, fields.holder))
    ? undefined : f.mark
  const marked = mark ? await markedIds(ctx, mark) : null
  const ids = empty ? ('ids' in empty ? empty.ids : []) : null
  // 설치 위치(03-flows 26 · R-268) — 위치 미지정은 자산 id 로, 목록의 위치는 이름으로 거른다(값은 위치 이름)
  const placeName = f.location && f.location !== LOCATION_NONE
    ? (await prisma.installLocation.findUnique({ where: { id: f.location }, select: { name: true } }))?.name ?? null
    : undefined
  // 고른 사이에 지워진 위치는 0건
  const unplaced = f.location === LOCATION_NONE ? await unassignedLocationAssetIds() : placeName === null ? [] : null
  const place = placeName ? { locationName: placeName } : {}
  const both = [marked, ids, unplaced].reduce<string[] | null>((acc, xs) => (xs === null ? acc : acc === null ? xs : acc.filter((id) => xs.includes(id))), null)
  return {
    f: holder
      ? { ...(await orgSubtrees(ctx, f)), ...media, ...place }
      : { ...f, ...media, ...place, holderId: undefined, orgId: undefined, holderIds: undefined, orgIds: undefined },
    serial: canSeeField(ctx, fields.serial),
    ...(both ? { ids: both } : {}),
  }
}

/** 표시 값 → 자산 id(03-flows 42 · R-271) — 외부 공개(클라우드 판정 + 확인) · 대기 후보 */
async function markedIds(ctx: Ctx, mark: MarkFilter): Promise<string[]> {
  if (mark === 'weak') return weakAssetIds()
  if (mark === 'internet') return internetAssetIds(ctx)
  return mark === 'public' ? publicAssetIds() : [...(await pendingCandidatesOf()).keys()]
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** "값이 빈 자산" 거르기를 걸 수 없는 까닭 — 없는 정의(지워졌거나 주소가 틀림) · 상세 정보를 볼 수 없음 */
export type AttrEmptyBlocked = 'gone' | 'hidden'

/**
 * 자산 목록 `?attrEmpty=` 를 푼다(리뷰 R-43, 03-decisions 13-95 조건 3). 상세 정보(`asset.attrs`)가 숨김인 사람에게는 걸지 않는다 —
 * 숨긴 값을 거르기로 알아내는 길을 막는다(07-permissions "정보 공개 범위"). 판정은 classification 이 수정 칸과 같은 함수로 한다.
 * 걸 수 없으면 **까닭**을 돌려준다 — 부르는 쪽은 거르기를 무시하지 않고 0건으로 둔다(무시하면 걸러진 줄 알고 전체를 보게 된다).
 */
async function attrEmptyOf(ctx: Ctx, id: string): Promise<{ label: string; ids: string[] } | { blocked: AttrEmptyBlocked }> {
  if (!canSeeField(ctx, fields.attrs)) return { blocked: 'hidden' }
  if (!UUID.test(id)) return { blocked: 'gone' }
  try {
    return await listAttrEmptyAssetIds(ctx, id)
  } catch (e) {
    if (e instanceof NotFound) return { blocked: 'gone' }
    throw e
  }
}

/** 자산 목록 머리의 "{라벨} 값이 빈 자산" 꼬리표 · 걸 수 없는 까닭(screens "자산 목록"). 목록 · 건수와 같은 `attrEmptyOf` 를 지난다. */
/**
 * 사고 이력(신고 · 확정 · 종결)의 종류 — 분실 외 종류만 싣는다(13-412 · 리뷰 R-366). 신고는 뒤, 판정은 앞 스냅숏에 종류가 있고
 * 칸이 없는 이전 기록은 분실이다(`incidentKindOf`).
 */
function incidentKindLine(e: { type: string; before: unknown; after: unknown }): { incidentKind?: IncidentKind } {
  if (e.type !== 'LOST_REPORT' && e.type !== 'LOST_CONFIRM' && e.type !== 'LOST_DISMISS') return {}
  const kind = incidentKindOf(e.type === 'LOST_REPORT' ? e.after : e.before)
  return kind === 'LOSS' ? {} : { incidentKind: kind }
}

export async function getAttrEmptyFilter(ctx: Ctx, id: string): Promise<{ label: string } | { blocked: AttrEmptyBlocked }> {
  requireRead(ctx)
  const r = await attrEmptyOf(ctx, id)
  return 'blocked' in r ? r : { label: r.label }
}

/** 어떤 조직과도 맞지 않는 id — 조직으로 걸렀는데 남는 조직이 없을 때 "0건" 을 지키려고 쓴다(빈 목록은 "거르지 않음" 이다). */
const NO_ORG = '00000000-0000-0000-0000-000000000000'

/**
 * 조직으로 거를 때는 **고른 조직의 하위 조직까지**(03-decisions 13-44) — 조직도의 숫자와 자산 목록의 건수가 같게. 하위 조직은
 * `directory.reads` 가 준다. 하나만 받는 `orgId` 와 여럿 고른 `orgIds` 가 함께 오면 둘 다 걸린다(AND) — 같은 칸(사용자의 조직)을
 * 거르므로 두 하위 묶음의 겹침 하나로 바꾼다. 남는 조직이 없으면(없는 조직 · 겹치지 않음) 0건이다.
 */
async function orgSubtrees(ctx: Ctx, f: AssetFilter): Promise<AssetFilter> {
  const asked = [f.orgIds?.length ? f.orgIds : null, f.orgId ? [f.orgId] : null].filter((x): x is string[] => x !== null)
  if (asked.length === 0) return f
  const trees = await Promise.all(asked.map((ids) => listOrgSubtreeIds(ctx, ids)))
  const both = trees.reduce((a, b) => a.filter((id) => b.includes(id)))
  return { ...f, orgId: undefined, orgIds: both.length > 0 ? both : [NO_ORG] }
}

/**
 * 자산 목록의 "분실" — 사고가 있고 종류가 분실인 자산(13-412 · 리뷰 R-366). 분실 외 종류(악성코드 등)는 넣지 않는다.
 * 칸이 빈 이전 기록은 분실이다(`incidentKindOf`) — SQL 의 `NOT IN` 은 null 을 빼므로 null 을 따로 넣는다. 도넛 건수 · 필터 버튼 ·
 * `lost` 주소 조건이 같은 조건을 쓴다. `OR` 이 검색어 조건과 겹치지 않게 늘 `AND` 목록 안에 둔다.
 */
const LOSS_INCIDENT_WHERE = {
  incidentStatus: { not: 'NONE' as const },
  OR: [{ incidentKind: null }, { incidentKind: 'LOSS' as const }],
} satisfies Prisma.AssetWhereInput

/** 필터 버튼 하나의 조건 — 분실은 사고 상태 · 종류, 나머지는 운영 상태 */
function buttonWhere(b: AssetButton): Prisma.AssetWhereInput {
  return b === 'LOST' ? LOSS_INCIDENT_WHERE : { opStatus: b }
}

/**
 * 여러 개 고른 줄(R-36) — 한 줄 안은 OR(기본) 또는 AND, 줄과 줄 사이는 AND. 고른 것이 없는 줄은 걸지 않는다.
 * 목록 · 건수 · 쪽 구분이 이 하나를 지난다(04-ui "같은 조건 · 같은 권한").
 */
function multiWhere(f: AssetFilter): Prisma.AssetWhereInput[] {
  const out: Prisma.AssetWhereInput[] = []
  if (f.lost && !f.incidentStatus) out.push(LOSS_INCIDENT_WHERE)
  const buttons = (f.statuses ?? []).map(buttonWhere)
  if (buttons.length > 0) out.push(f.statusOp === 'and' ? { AND: buttons } : { OR: buttons })
  if (f.classIds?.length) out.push({ classId: { in: f.classIds } })
  if (f.holderIds?.length) {
    // 값 "공용"(03-flows 6 · R-273)은 사람 id 와 OR — 사용 조직이 있는 자산
    const people = f.holderIds.filter((id) => id !== SHARED_HOLDER)
    out.push({ OR: [
      ...(people.length > 0 ? [{ holderId: { in: people } }] : []),
      ...(f.holderIds.includes(SHARED_HOLDER) ? [{ sharedOrgId: { not: null } }] : []),
    ] })
  }
  if (f.orgIds?.length) out.push({ holder: { orgId: { in: f.orgIds } } })
  if (f.mediaClassIds) out.push({ classId: { in: f.mediaClassIds } })
  if (f.carry) out.push({ carryInDueAt: { not: null } })
  // 보안 미준수(13-278 ④) — 오늘 할 일 "보안 미준수 n대" 와 같은 조건. 연동 안 한 설치처는 거르지 않는다
  if (f.security && endpointConfigured()) out.push(ENDPOINT_FAIL_WHERE)
  // 목록에 없음(13-280 ④) — 오늘 할 일 "클라우드 목록 확인" 과 같은 조건. 연동 안 한 설치처는 거르지 않는다
  if (f.cloudMissing && cloudConfigured()) out.push(CLOUD_MISSING_WHERE)
  // 자동 확인 실패(03-flows 33) — 오늘 할 일 "자동 확인 실패 n건" 과 같은 조건
  if (f.domainFail) out.push(domainFailWhere())
  // 무상 수리 만료(13-401 ③) — 오늘 할 일의 무상 수리 건수와 같은 조건(`warrantyDueWhere`)
  if (f.dueWarranty) out.push(warrantyDueWhere(kstToday(), TODAY_DUE_DAYS))
  // OS 상세 버전이 없는 자산(13-444 · R-414) — 보안 지원 종료 화면의 건수와 같은 조건
  if (f.osDetailNone) out.push(OS_DETAIL_NONE_WHERE)
  // 분실로 확정한 자산 제외(13-461 · 리뷰 R-428) — 오늘 할 일 "초기화 필요" 의 건수와 같은 조건
  if (f.exceptLost) out.push(NOT_LOST_WHERE)
  // 복구 계획(03-flows 40 · R-256) — 핵심 자산 안에서
  if (f.recovery) out.push(recoveryWhere(f.recovery, kstToday()))
  // 설치 위치(03-flows 26 · R-268) — 값은 위치 이름
  if (f.locationName !== undefined) out.push({ attrs: { path: [INSTALL_LOCATION_KEY], equals: f.locationName } })
  return out
}

function where(f: AssetFilter, searchSerial: boolean, ids?: string[]): Prisma.AssetWhereInput {
  const warranty = dateFilter(f.warranty)
  const eol = dateFilter(f.eol)
  const multi = multiWhere(f)
  return {
    ...(multi.length > 0 ? { AND: multi } : {}),
    // "값이 빈 자산"(R-43) — 받은 id 안에서만. 다른 조건과 AND 다
    ...(ids ? { id: { in: ids } } : {}),
    ...(f.classId ? { classId: f.classId } : {}),
    ...(f.opStatus ? { opStatus: f.opStatus } : {}),
    ...(f.incidentStatus ? { incidentStatus: f.incidentStatus } : {}),
    ...(f.holderId ? { holderId: f.holderId } : {}),
    ...(f.orgId ? { holder: { orgId: f.orgId } } : {}),
    ...(f.auditUnchecked ? { auditUnchecked: true } : {}),
    // 폐기한 자산은 맡을 일이 없어 재지정 대상이 아니다(screens/lifecycle 2027-01-01, 13-428 · 리뷰 R-385)
    ...(f.managerLeft ? { manager: { status: 'LEFT' as const }, NOT: { opStatus: 'DISPOSED' as const } } : {}),
    ...(f.managerId ? { managerId: f.managerId } : {}),
    ...(warranty ? { warrantyUntil: warranty } : {}),
    ...(eol ? { eolUntil: eol } : {}),
    ...(f.q
      ? {
          OR: [
            { assetNo: partText(f.q) },
            { name: partText(f.q) },
            ...(searchSerial ? [{ serial: partText(f.q) }] : []),
          ],
        }
      : {}),
  }
}

/** 분류 경로는 건마다 체인을 타면 느려지므로 한 번 읽어 맵으로 쓴다. */
async function classPaths(ctx: Ctx, ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((x): x is string => Boolean(x)))]
  const out = new Map<string, string>()
  for (const id of unique) {
    try {
      const p = await getClassPath(ctx, id)
      out.set(id, p.names.join(' > '))
    } catch {
      // 분류가 지워졌을 수 있다. 목록이 죽지 않게 빈 값으로 둔다.
      out.set(id, '')
    }
  }
  return out
}

const ROW_INCLUDE = { holder: { select: { name: true } }, sharedOrg: { select: { name: true } }, ...MANAGER_INCLUDE, endpoint: { select: { encrypted: true, compliant: true } }, cloudMissing: { select: { since: true } } } as const
type RowSource = Prisma.AssetGetPayload<{ include: typeof ROW_INCLUDE }>

/** 목록 한 줄 — 목록 api 와 자산 목록 화면(쪽 구분)이 같은 모양을 쓴다. */
async function toRows(ctx: Ctx, rows: RowSource[]): Promise<AssetRowDto[]> {
  // 같은 이름일 때만 "조직 · 직책"(03-decisions 13-135 · 리뷰 R-54) — 이름이 보이는 사용자 · 관리 책임자만 넘긴다(가린 이름에는 없다)
  const shown = rows.flatMap((r) => [('holderName' in holderOf(ctx, r) ? r.holderId : null), r.managerId])
  const [paths, subs] = await Promise.all([classPaths(ctx, rows.map((r) => r.classId)), sameNameSubs(ctx, shown)])
  const secured = endpointConfigured()
  const clouded = cloudConfigured()
  // 외부 공개 태그 · 후보 줄(03-flows 42 · R-271) — 기능이 켜졌을 때만, 이 쪽의 자산만
  const [marks, pending] = publicOn(ctx)
    ? await Promise.all([publicMarksIn(), pendingCandidatesOf(rows.map((r) => r.id))])
    : [new Map<string, PublicMark>(), new Map<string, string[]>()]
  // 약한 설정 태그(03-flows 26 · R-272) — 기능이 켜졌고 상세 정보가 보일 때, 무선 AP 분류의 자산만
  const apClasses = wirelessOn(ctx) && canSeeField(ctx, fields.attrs) ? new Set(await wirelessClassIds()) : new Set<string>()
  // 인터넷 통제 태그(03-flows 26 · R-274) — 기능이 켜졌고 그 행의 사용자가 보일 때만(태그가 대상자임을 드러낸다)
  const internet = await internetMarksOf(ctx)
  // 작업 기록 대상(03-flows 45 · R-276) — 일괄 작업 줄 "작업 기록" 활성 판정. 기능이 꺼졌으면 비어 있다
  const siteIds = await siteWorkIdsOf(ctx, rows)
  return rows.map((r) => {
    const warrantyUntil = dayOf(r.warrantyUntil)
    const holder = holderOf(ctx, r)
    return {
      id: r.id, assetNo: r.assetNo, name: r.name,
      classPath: r.classId ? (paths.get(r.classId) ?? '') : '',
      classId: r.classId,
      // 이름과 id 를 한 판정으로 — 가린 줄은 둘 다 없다(rulebook 04-ui "연결 이동")
      ...holder,
      ...('holderName' in holder && r.holderId && subs.has(r.holderId) ? { holderSub: subs.get(r.holderId)! } : {}),
      // 공용(03-flows 6 "공용 배정" · R-273) — 사용자 이름과 같은 판정
      ...('holderName' in holder ? { sharedOrgName: r.sharedOrg?.name ?? null } : {}),
      // 관리 책임자 열(03-decisions 13-98 · 리뷰 R-53) — 상세 머리와 같은 판정
      ...managerOf(r),
      ...(r.managerId && subs.has(r.managerId) ? { managerSub: subs.get(r.managerId)! } : {}),
      opStatus: r.opStatus as OpStatus,
      incidentStatus: r.incidentStatus as IncidentStatus,
      incidentKind: r.incidentStatus === 'NONE' ? null : ((r.incidentKind as IncidentKind | null) ?? 'LOSS'),
      auditUnchecked: r.auditUnchecked,
      // 반출 태그(03-flows 29 "표시", 리뷰 R-194) — "반출 중" · 반입 예정일이 지나면 "반입 지연"
      carry: carryTag(dayOf(r.carryInDueAt), kstToday()),
      // 보안 미준수 태그(13-278 ④) — 연동하지 않았으면 남은 기록이 있어도 그리지 않는다
      securityFail: secured && r.endpoint !== null && isNoncompliant(r.endpoint),
      // 목록에 없음 태그(13-280 ④) — 폐기한 자산은 태그를 그리지 않는다(기존 폐기 흐름이 끝난 것)
      cloudMissing: clouded && r.cloudMissing !== null && r.opStatus !== 'DISPOSED',
      publicTag: r.opStatus === 'DISPOSED' ? null : tagOf(marks.get(r.id)),
      publicCandidates: r.opStatus === 'DISPOSED' ? [] : pending.get(r.id) ?? [],
      weakTitle: r.opStatus !== 'DISPOSED' && r.classId && apClasses.has(r.classId) ? weakTitleOf(attrsOf(r.attrs)) : null,
      internetTag: 'holderName' in holder ? internet.get(r.id) ?? null : null,
      warrantyUntil,
      warrantyDays: daysUntil(warrantyUntil),
      // 동작 api(`runAction`)가 받는 사람과 같은 판정 — `asset` 수정 또는 그 자산의 관리 책임자(07-permissions)
      canAct: canWriteAsset(ctx, { managerId: r.managerId }),
      ...(siteIds.has(r.id) ? { siteWork: true as const } : {}),
    }
  })
}

export async function listAssets(ctx: Ctx, filter: AssetFilter = {}): Promise<AssetRowDto[]> {
  requireRead(ctx)
  const { f, serial, ids } = await visibleFilter(ctx, filter)
  const rows = await prisma.asset.findMany({
    where: where(f, serial, ids),
    include: ROW_INCLUDE,
    orderBy: { assetNo: 'asc' },
  })
  return toRows(ctx, rows)
}

/**
 * 자산 목록 한 쪽(03-decisions ⑩ S-5, step-U U-12c). **목록 · 필터 버튼 건수와 같은 조건 · 같은 권한**(`visibleFilter` · `where`)으로
 * 전체 건수를 세고 그 쪽만 읽는다 — 예전 화면은 앞 500건만 그리고 나머지를 알리지 않고 뺐다(05-questions U12-9).
 * 쪽 번호는 넘치면 마지막 쪽으로 붙인다(`pageRange`). 같은 자산번호 순이라 쪽을 넘겨도 줄이 겹치지 않는다(자산번호는 유일).
 * 한 쪽 건수는 `ASSET_PAGE_SIZES` 가운데 하나만 받는다(13-13) — 화면이 거른 값을 여기서도 다시 거른다.
 */
export async function listAssetPage(
  ctx: Ctx, filter: AssetFilter = {}, page = 1, size: number = ASSET_PAGE_SIZE,
): Promise<AssetPageDto> {
  requireRead(ctx)
  const { f, serial, ids } = await visibleFilter(ctx, filter)
  const w = where(f, serial, ids)
  const take = sizeParam(size, ASSET_PAGE_SIZES, ASSET_PAGE_SIZE)
  const total = await prisma.asset.count({ where: w })
  const range = pageRange(total, take, page)
  const rows = await prisma.asset.findMany({
    where: w, include: ROW_INCLUDE, orderBy: { assetNo: 'asc' }, skip: range.skip, take,
  })
  return { rows: await toRows(ctx, rows), total, range, size: take }
}

// ── 자산 목록의 주소 거르기(R-36 · 13-183) ──
// 자산 목록 화면과 내보내기 화면의 "자산 목록 — 거른 조건" 이 **같은 함수**로 주소를 읽고, 같은 `visibleFilter` · `where` 로 거른다.

/** 고를 수 있는 값을 자산 목록 화면과 같은 권한으로 읽는다 — 사용자가 이 사람에게 숨김이면 사용자 · 조직은 고를 수 없다(05-questions U4-5) */
export async function listAssetQueryChoices(ctx: Ctx, q: AssetQuery = {}) {
  requireRead(ctx)
  const seeHolder = canSeeField(ctx, fields.holder)
  const ids = queryPersonIds(q)
  const [classes, people, orgs] = await Promise.all([
    listLeafClasses(ctx),
    // 주소가 가리키는 사람만 — 고를 수 있는 사람(퇴사 제외) 범위는 예전 전원 목록과 같다(13-362 · 리뷰 R-280)
    seeHolder && ids.length > 0 ? listPeopleByIds(ctx, ids).then((ps) => ps.filter((p) => p.status !== 'LEFT')) : Promise.resolve([]),
    seeHolder ? listOrgOptions(ctx) : Promise.resolve([]),
  ])
  // "복구 계획" 칸(03-flows 40) — 기능이 켜졌고 핵심 자산이 1대 이상일 때만
  const recovery = recoveryOn(ctx) && (await countCoreAssets()) > 0
  // "표시" 칸(03-flows 42) — 기능이 켜졌고 클라우드 연동 또는 후보 · 확인 줄이 있을 때만
  const mark = publicOn(ctx) && (await publicFilterShown())
  // "표시" 칸의 "약한 설정"(03-flows 26 · R-272) — 기능이 켜졌고 상세 정보(속성)가 보이며 무선 AP 분류가 하나라도 있을 때만
  const weak = wirelessOn(ctx) && canSeeField(ctx, fields.attrs) && (await countWirelessClasses()) > 0
  // "표시" 칸의 "인터넷 통제"(03-flows 26 · R-274) — 기능이 켜졌고 기준이 하나라도 켜졌으며 사용자가 보일 때만
  const internet = seeHolder && (await internetFilterShown(ctx))
  // "설치 위치" 칸(03-flows 26 · R-268) — 목록이 하나라도 있을 때만
  const locations = await listInstallLocationChoices(ctx)
  const out = { classes, people, orgs, canRegister: canRegisterAsset(ctx), recovery, mark, weak, internet, locations, shared: seeHolder }
  return out satisfies AssetQueryChoices
}

/**
 * 자산 목록 주소의 거르기를 **자산 목록 화면과 같은 길**로 푼다(03-decisions 13-183) — 고를 수 있는 값 · 주소 풀기 · 결과 문장 줄.
 * 거른 것이 없으면 `rows` 에 라벨이 하나도 없다. 내보내기 화면의 "자산 목록 — 거른 조건(…) n대" 와 내보낼 때 다시 거르기가 쓴다.
 */
async function resolveAssetQuery(ctx: Ctx, q: AssetQuery, statusSubject: string) {
  const choices = await listAssetQueryChoices(ctx, q)
  const f = assetFilterOf(q, choices)
  const empty = f.filter.attrEmpty !== undefined ? await getAttrEmptyFilter(ctx, f.filter.attrEmpty) : null
  const rows = assetSentenceRows(f, choices, empty && 'label' in empty ? empty.label : null, statusSubject)
  // "값이 빈 자산" 은 걸 수 없어도 0건으로 걸린 거르기다(13-95 조건 3) — 라벨이 없어도 거른 것으로 센다
  const filtered = rows.some((r) => r.labels.length > 0) || f.filter.attrEmpty !== undefined
  return { f, rows, filtered }
}

/** 자산 목록 화면과 같은 `visibleFilter` · `where` */
async function whereOfQuery(ctx: Ctx, f: AssetQueryFilter): Promise<Prisma.AssetWhereInput> {
  const { f: vf, serial, ids } = await visibleFilter(ctx, { ...f.filter, statuses: f.statuses, statusOp: f.statusOp })
  return where(vf, serial, ids)
}

/** 거른 조건 — 내보내기 화면에 보일 말 · 넘길 주소 값 · 건수. 거른 것이 없으면 null(자산 목록 전체와 같다) */
export type AssetQueryBrief = { query: Record<string, string[]>; rows: SentenceRow[]; total: number }

/**
 * 자산 목록 주소의 거르기 — 내보내기 화면의 자산 목록 줄(03-decisions 13-183). 건수는 자산 목록 화면의 결과 문장과 같은 조건 · 같은 권한이다.
 * 거른 것이 없으면(아는 이름 · 받는 값이 하나도 없음) null.
 */
export async function getAssetQueryBrief(ctx: Ctx, q: AssetQuery, statusSubject: string): Promise<AssetQueryBrief | null> {
  requireRead(ctx)
  const r = await resolveAssetQuery(ctx, q, statusSubject)
  if (!r.filtered) return null
  const total = await prisma.asset.count({ where: await whereOfQuery(ctx, r.f) })
  return { query: assetQueryOf(r.f), rows: r.rows, total }
}

/**
 * 자산 목록 주소의 거르기로 고른 자산 id — 자산번호 순, `limit` 건까지(부르는 쪽이 넘침을 판정). 화면이 보낸 id 목록을 믿지 않고
 * **서버가 다시 거른다**(13-183, 절대 규칙 7). 여러 쪽이어도 전부. 거른 것이 없으면 null.
 */
export async function listAssetIdsByQuery(
  ctx: Ctx, q: AssetQuery, limit: number,
): Promise<{ ids: string[]; query: Record<string, string[]> } | null> {
  requireRead(ctx)
  const r = await resolveAssetQuery(ctx, q, '')
  if (!r.filtered) return null
  const rows = await prisma.asset.findMany({
    where: await whereOfQuery(ctx, r.f), select: { id: true }, orderBy: { assetNo: 'asc' }, take: limit,
  })
  return { ids: rows.map((x) => x.id), query: assetQueryOf(r.f) }
}

/** 폐기 목록의 거르기(R-35) — 폐기 일시의 한국 날짜 기간. 비면 그쪽은 열어 둔다 */
export type DisposedFilter = { from?: string; to?: string }

/**
 * 폐기 목록(03-flows "폐기 확인과 폐기 목록" · R-35) — 폐기 이벤트를 **최근이 위**로, 자산 목록과 같은 조회 권한 · 공개 범위로.
 * 지금 폐기 상태인 자산의 폐기 이벤트만 센다. 쪽 크기는 자산 목록과 같은 목록(`ASSET_PAGE_SIZES`)으로 거른다.
 * 사유는 폐기 이벤트의 `note`(월별 내보내기 `폐기 자산.csv` 와 같은 값), 수행자 이름은 자산 이력과 같은 규칙이다.
 */
export async function listDisposedAssets(
  ctx: Ctx, filter: DisposedFilter = {}, page = 1, size: number = ASSET_PAGE_SIZE,
): Promise<DisposedPageDto> {
  requireRead(ctx)
  const at = kstDayRange(filter.from, filter.to)
  const where: Prisma.AssetEventWhereInput = {
    type: 'DISPOSE', asset: { opStatus: 'DISPOSED' }, ...(at ? { occurredAt: at } : {}),
  }
  const take = sizeParam(size, ASSET_PAGE_SIZES, ASSET_PAGE_SIZE)
  const total = await prisma.assetEvent.count({ where })
  const range = pageRange(total, take, page)
  const rows = await prisma.assetEvent.findMany({
    where, orderBy: [{ occurredAt: 'desc' }, { seq: 'desc' }], skip: range.skip, take,
    select: {
      occurredAt: true, note: true, actorId: true,
      asset: {
        select: {
          id: true, assetNo: true, name: true, classId: true, serial: true, model: true,
          _count: { select: { attachments: true } },
        },
      },
    },
  })
  const [actor, paths] = await Promise.all([
    actorLabelerFor(ctx, rows.map((r) => r.actorId)),
    classPaths(ctx, rows.map((r) => r.asset.classId)),
  ])
  const seeSerial = canSeeField(ctx, fields.serial)
  return {
    rows: rows.map(({ occurredAt, note, actorId, asset: a }) => ({
      assetId: a.id, at: occurredAt.toISOString(), assetNo: a.assetNo, name: a.name,
      classPath: a.classId ? (paths.get(a.classId) ?? '') : '',
      ...(seeSerial ? { serial: a.serial } : {}),
      model: a.model, reason: note, actor: actor(actorId), certificate: a._count.attachments > 0,
    })),
    total, range, size: take,
  }
}

/**
 * 자산 목록 필터 버튼의 건수(03-decisions 13-2). **목록과 같은 조건 · 같은 권한**으로 센다 — 같은 `visibleFilter` · `where` 를
 * 지나고, 버튼이 바꾸는 축(운영 상태 · 분실)만 뺀다. 버튼마다 **그 버튼 하나만 골랐을 때**의 수다(다른 줄 조건은 걸린 채, R-36). "전체" 는 폐기를 포함하고, 분실은 운영 상태와 겹친다(사용 중이면서 분실 의심).
 */
export async function countAssetsByStatus(ctx: Ctx, filter: AssetFilter = {}): Promise<AssetStatusCounts> {
  requireRead(ctx)
  const { f, serial, ids } = await visibleFilter(ctx, {
    ...filter, opStatus: undefined, incidentStatus: undefined, lost: undefined, statuses: undefined, statusOp: undefined,
  })
  const base = where(f, serial, ids)
  const [byOp, lost] = await Promise.all([
    prisma.asset.groupBy({ by: ['opStatus'], where: base, _count: { _all: true } }),
    prisma.asset.count({ where: { AND: [base, LOSS_INCIDENT_WHERE] } }),
  ])
  const out: AssetStatusCounts = { total: 0, IN_USE: 0, WIPE_REQUIRED: 0, IN_STOCK: 0, REPAIR: 0, DISPOSED: 0, LOST: lost }
  for (const r of byOp) {
    out[r.opStatus as OpStatus] = r._count._all
    out.total += r._count._all
  }
  return out
}

/** 자산 목록 위 세 카드의 값(03-decisions 13-234 · 리뷰 R-152) — 운영 상태 도넛은 `countAssetsByStatus` 를 그대로 쓴다 */
export type AssetListFigures = {
  /** 분류별 보유 대수(폐기 제외) — 대수 순 앞 여섯과 "그 외" */
  classes: { top: { classId: string | null; name: string; count: number }[]; rest: { kinds: number; count: number } }
  /** 무상 수리 만료 타임라인(오늘 앞뒤 1년) */
  warranty: WarrantyTimeline
  /** 보유 자산 가운데 무상 수리 만료일이 없는 대수 */
  warrantyNone: number
}

/**
 * 자산 목록 위 카드의 분류 막대 · 무상 수리 만료 타임라인(03-decisions 13-234 · 리뷰 R-152). 필터 버튼 건수(`countAssetsByStatus`)와
 * 같은 조건 · 같은 공개 범위로 세고(필터 버튼 줄은 빼고), **보유 자산만**(폐기 제외 — 대시보드 "하드웨어 자산" 과 같은 기준) 센다.
 * 분류 이름은 경로의 끝 이름이다.
 */
export async function getAssetListFigures(ctx: Ctx, filter: AssetFilter = {}): Promise<AssetListFigures> {
  requireRead(ctx)
  const { f, serial, ids } = await visibleFilter(ctx, {
    ...filter, opStatus: undefined, incidentStatus: undefined, lost: undefined, statuses: undefined, statusOp: undefined,
  })
  const held = { AND: [where(f, serial, ids), { opStatus: { not: 'DISPOSED' as const } }] }
  const [byClass, dated, warrantyNone] = await Promise.all([
    prisma.asset.groupBy({ by: ['classId'], where: held, _count: { _all: true } }),
    prisma.asset.findMany({ where: { AND: [held, { warrantyUntil: { not: null } }] }, select: { id: true, assetNo: true, warrantyUntil: true } }),
    prisma.asset.count({ where: { AND: [held, { warrantyUntil: null }] } }),
  ])
  const paths = await classPaths(ctx, byClass.map((r) => r.classId))
  const names = byClass.map((r) => ({
    classId: r.classId,
    name: (r.classId ? paths.get(r.classId)?.split(' > ').at(-1) : undefined) || ko.classNone,
    count: r._count._all,
  }))
  return {
    classes: classBars(names),
    warranty: warrantyTimeline(dated.map((r) => ({ id: r.id, assetNo: r.assetNo, date: dayOf(r.warrantyUntil)! }))),
    warrantyNone,
  }
}

/**
 * 전체 검색의 "자산" 묶음(step-U U-10). 자산 목록과 같은 조회 권한 · 공개 범위 — 자산번호 · 이름 · 모델로 찾고, 일련번호는
 * `asset.serial` 이, 사용자 이름은 `asset.holder` 가 보일 때만 찾는다(숨긴 칸으로 찾지 않는다, U4-5). 폐기 자산도 찾되 꼬리표를 붙인다.
 */
export async function listAssetHits(ctx: Ctx, q: string, limit: number): Promise<SearchHit[]> {
  requireRead(ctx)
  const ci = partText(q)
  const rows = await prisma.asset.findMany({
    where: {
      OR: [
        { assetNo: ci }, { name: ci }, { model: ci },
        ...(canSeeField(ctx, fields.serial) ? [{ serial: ci }] : []),
        ...(canSeeField(ctx, fields.holder) ? [{ holder: { name: ci } }] : []),
      ],
    },
    include: { holder: { select: { name: true } } },
    orderBy: { assetNo: 'asc' },
    take: limit,
  })
  const paths = await classPaths(ctx, rows.map((r) => r.classId))
  return rows.map((r) => {
    const holder = holderOf(ctx, r).holderName
    const sub = [r.assetNo, r.classId ? paths.get(r.classId) : '', holder ?? ''].filter(Boolean).join(' · ')
    return {
      kind: 'asset', id: r.id, label: r.name, sub, href: `/assets/${r.id}`,
      ...(r.opStatus === 'DISPOSED' ? { tag: ko.searchDisposed } : {}),
    }
  })
}

/**
 * 검색형 칸의 자산 후보 — 훈련 신고(03-flows 8 "훈련 신고의 자리와 규칙" · 리뷰 R-289)와 계약의 자산 연결(13-415 · 리뷰 R-370). 이 사람이 볼 수 있는
 * **폐기 전** 자산을 자산번호 · 이름 · 모델 · (보이면) 사용자 이름으로 찾는다. 검색어가 없으면 대상이 `limit` 이하일 때만 전부 준다(13-362 ⑤ 와 같은 규칙).
 * 둘째 줄은 대분류 · 사용자. `forContract` 는 폐기 자산도 찾고(지난 구매 계약의 등록) 둘째 줄 끝에 "폐기" 를 적으며, 일련번호가 보이면 그것으로도 찾는다
 */
export async function listAssetChoices(
  ctx: Ctx, q: string, limit: number, { forContract = false }: { forContract?: boolean } = {},
): Promise<{ id: string; assetNo: string; name: string; sub: string | null }[]> {
  requireRead(ctx)
  const v = q.trim()
  const ci = partText(v)
  const where: Prisma.AssetWhereInput = {
    ...(forContract ? {} : { opStatus: { not: 'DISPOSED' } }),
    ...(v ? {
      OR: [
        { assetNo: ci }, { name: ci }, { model: ci },
        ...(forContract && canSeeField(ctx, fields.serial) ? [{ serial: ci }] : []),
        ...(canSeeField(ctx, fields.holder) ? [{ holder: { name: ci } }] : []),
      ],
    } : {}),
  }
  const rows = await prisma.asset.findMany({ where, include: { holder: { select: { name: true } } }, orderBy: { assetNo: 'asc' }, take: limit + 1 })
  if (!v && rows.length > limit) return []
  const picked = rows.slice(0, limit)
  const paths = await classPaths(ctx, picked.map((r) => r.classId))
  return picked.map((r) => {
    const top = r.classId ? (paths.get(r.classId) ?? '').split(' > ')[0] : ''
    const sub = [top, holderOf(ctx, r).holderName ?? '', r.opStatus === 'DISPOSED' ? ko.searchDisposed : ''].filter(Boolean).join(' · ')
    return { id: r.id, assetNo: r.assetNo, name: r.name, sub: sub || null }
  })
}

export async function getAsset(ctx: Ctx, id: string): Promise<AssetDetailDto> {
  requireRead(ctx)
  // 07-permissions.md 의 dto 표: USER 는 최근 5건, ADMIN 이상은 전체.
  const historyTake = canSeeFullAssetHistory(ctx) ? 50 : 5
  const r = await prisma.asset.findUnique({
    where: { id },
    include: {
      holder: { select: { name: true } },
      sharedOrg: { select: { name: true } },
      ...MANAGER_INCLUDE,
      events: { orderBy: { occurredAt: 'desc' }, take: historyTake },
    },
  })
  if (!r) throw new NotFound(id)
  // 그 자산의 관리 책임자는 공개 범위의 "관리 책임자" 열을 따른다(05-questions X-7)
  const own = { managerId: r.managerId }
  const write = canWriteAsset(ctx, own)

  const path = r.classId ? await classPaths(ctx, [r.classId]) : new Map<string, string>()
  // 연동하면 `disk_enc` 칸은 보안 상태 줄이 대신한다 — 화면에서 내리고 값은 남긴다(13-278 ④)
  const hidden = endpointHiddenAttrKeys()
  const attrDefs = (r.classId ? await listResolvedAttrDefs(ctx, r.classId).catch(() => []) : []).filter((d) => !hidden.includes(d.key))
  // 수행자는 기록에 ID 만 있다. 이름은 여기서 한 번에 붙인다 — 화면이 찾지 않는다(screens.md "수행자 표시").
  // 이메일이 이 사람에게 숨김이면 이름만 적는다 — 이메일을 가진 directory 가 고른다(07-permissions, 단계 U-4).
  const actor = await actorLabelerFor(ctx, r.events.map((e) => e.actorId))
  // 수행자 이름 링크 — 계정에 이어진 사람 id 만(03-decisions 13-51)
  const persons = await actorPersonIds(r.events.map((e) => e.actorId))
  // 같은 이름일 때만 "조직 · 직책"(screens "사람 이름 옆 보조 글", 리뷰 R-57) — 머리 줄 사용자(이름이 보일 때만) · 관리 책임자 ·
  // 이관 대기 · 이력 수행자(이어진 임직원이 있을 때만). 가린 사용자는 넘기지 않는다(절대 규칙 2)
  const holder = holderOf(ctx, r)
  const subs = await sameNameSubs(ctx, [
    'holderName' in holder ? r.holderId : null, r.managerId, r.managerPendingId, ...persons.values(),
  ])
  const subOf = (id: string | null | undefined) => (id && subs.has(id) ? { sub: subs.get(id)! } : {})
  const mgr = managerOf(r)
  // 물려준 직무가 없는 INHERITED 는 재고 기본 등급이다 — 등록 때 기본값이 INHERITED 라 출처 칸만으로는 가를 수 없다(리뷰 R-33)
  const ciaFrom = r.ciaSource === 'INHERITED' && r.inheritedFrom
    ? { jobName: await getInheritedJobName(ctx, r.inheritedFrom, r.holderId) }
    : null
  // 보조저장매체 대여(03-flows 28) — 연장 횟수는 지금 배정 뒤의 LOAN_EXTEND 수(02-data-model `asset.loan*`)
  const removable = r.classId ? (await listRemovableClassIds(ctx)).includes(r.classId) : false
  const loanDue = r.opStatus === 'IN_USE' ? dayOf(r.loanDueAt) : null
  const loan = loanDue
    ? {
        dueAt: loanDue,
        extendCount: loanExtendCount((await prisma.assetEvent.findMany({
          where: { assetId: r.id, type: { in: ['ASSIGN', 'LOAN_EXTEND'] } }, select: { type: true },
          orderBy: [{ occurredAt: 'asc' }, { seq: 'asc' }],
        })).map((e) => e.type)),
      }
    : null
  // 기기 반출입(03-flows 29) — 반출 중이면 메타 줄 · 태그. 연장 횟수는 지금 반출 뒤의 CARRY_EXTEND 수
  const carryDue = dayOf(r.carryInDueAt)
  const carry = carryDue
    ? {
        outAt: dayOf(r.carryOutAt)!,
        dueAt: carryDue,
        tag: carryTag(carryDue, kstToday())!,
        extendCount: carryExtendCount((await prisma.assetEvent.findMany({
          where: { assetId: r.id, type: { in: ['CARRY_OUT', 'CARRY_EXTEND'] } }, select: { type: true },
          orderBy: [{ occurredAt: 'asc' }, { seq: 'asc' }],
        })).map((e) => e.type)),
      }
    : null
  // 반출 이력 줄의 승인자 이름(screens "반출 · 수리 맡김 · 승인 이름 · 반입 예정 날짜") — 관리 책임자처럼 공개 범위 밖이다
  const approverNames = await listPersonNames(ctx, [
    ...r.events.filter((e) => e.type === 'CARRY_OUT').map((e) => carryOutOf(e.after).approverId),
    // 작업 기록 줄의 승인자 · 작업자 이름(03-flows 45 "표시")
    ...r.events.filter((e) => e.type === 'SITE_WORK').flatMap((e) => [objOf(e.after).approverId, objOf(e.after).workerId]),
  ].filter((v): v is string => typeof v === 'string' && v !== ''))
  const security = await endpointStatusOf(r.id)

  return {
    id: r.id, version: r.version, assetNo: r.assetNo,
    ...(canSeeField(ctx, fields.serial, own) ? { serial: r.serial } : {}),
    name: r.name,
    classId: r.classId, classPath: r.classId ? (path.get(r.classId) ?? '') : '',
    ...(canSeeField(ctx, fields.attrs, own) ? { attrs: (r.attrs ?? {}) as Record<string, unknown> } : {}),
    // 옛 설치 위치 글(13-316 ③ 보완) — 값이 비어 위치 미지정일 때만 상세 칸 title 로
    ...(canSeeField(ctx, fields.attrs, own) && r.installLocationLegacy && locationValueOf(r.attrs) === null
      ? { installLocationLegacy: r.installLocationLegacy } : {}),
    // 무선 AP 약한 설정(13-320 ① · R-272) — 기능이 켜졌고 속성이 보이며 무선 AP 분류의 폐기하지 않은 자산일 때만. 상세는 약한 값 자체를 주황 글자로
    ...(await (async () => {
      if (!canSeeField(ctx, fields.attrs, own) || !wirelessOn(ctx) || r.opStatus === 'DISPOSED' || !r.classId) return {}
      if (!(await wirelessClassIds()).includes(r.classId)) return {}
      const a = attrsOf(r.attrs)
      const title = weakTitleOf(a)
      return title ? { weakTitle: title, weakKeys: weakAttrKeys(a) } : {}
    })()),
    // 인터넷 통제 대상 단말(03-flows 26 · R-274) — 목록 행과 같은 판정(기능 · 사용자 보임)
    ...(await (async () => {
      if (!canSeeField(ctx, fields.holder, own) || r.opStatus === 'DISPOSED') return {}
      const m = (await internetMarksOf(ctx)).get(r.id)
      return m ? { internetTag: m } : {}
    })()),
    // 보호설비 점검 기한 지남(13-317 ②) — 기능이 켜졌고 속성이 보일 때만
    ...(() => {
      if (!canSeeField(ctx, fields.attrs, own) || !isFeatureOn(ctx.features, 'protective-equipment')) return {}
      const n = inspectOverdueDays((r.attrs ?? {}) as Record<string, unknown>, kstToday())
      return n === null ? {} : { inspectOverdueDays: n }
    })(),
    attrDefs,
    opStatus: r.opStatus as OpStatus,
    incidentStatus: r.incidentStatus as IncidentStatus,
    incidentKind: r.incidentStatus === 'NONE' ? null : (r.incidentKind ?? 'LOSS'),
    auditUnchecked: r.auditUnchecked,
    repairAfterReturn: r.repairAfterReturn,
    ...holder,
    ...('holderName' in holder && r.holderId && subs.has(r.holderId) ? { holderSub: subs.get(r.holderId)! } : {}),
    // 공용(03-flows 6 "공용 배정" · R-273) — 사용자와 같은 판정
    ...('holderName' in holder ? { sharedOrgName: r.sharedOrg?.name ?? null } : {}),
    cia: { c: r.ciaC as 1 | 2 | 3, i: r.ciaI as 1 | 2 | 3, a: r.ciaA as 1 | 2 | 3 },
    ciaSource: r.ciaSource as 'INHERITED' | 'MANUAL',
    ciaFrom,
    warrantyUntil: dayOf(r.warrantyUntil),
    eolUntil: dayOf(r.eolUntil),
    noReplace: r.noReplace,
    model: r.model, osProduct: r.osProduct, osRelease: r.osRelease, osEdition: r.osEdition,
    osDetail: r.osDetail, osDetailAt: dayOf(r.osDetailAt),
    osDetailAuto: security && isCollectedOsDetail(r.osDetail, security.osDetail) ? kstToday(new Date(security.collectedAt)) : null,
    allowed: [
      ...actionsFor(
        r.opStatus as OpStatus,
        Boolean(r.holderId),
        r.incidentStatus as IncidentStatus,
      ),
    ],
    // 관리 책임자 이름은 공개 범위 표에 없다 — 목록 그 자체처럼 늘 보인다. 목록 열과 같은 판정(리뷰 R-53)
    manager: mgr.manager && { ...mgr.manager, ...subOf(mgr.manager.id) },
    managerPending: mgr.managerPending && { ...mgr.managerPending, ...subOf(mgr.managerPending.id) },
    can: { write, assignManager: canAssignManager(ctx) && r.opStatus !== 'DISPOSED', acceptManager: canAcceptManager(ctx, r) },
    events: r.events.map((e) => {
      const pid = e.actorId ? persons.get(e.actorId) : undefined
      return {
        id: e.id, type: e.type, at: e.occurredAt.toISOString(),
        // 자동 확인(03-flows 33)은 수행자가 없다 — "시스템" 대신 "자동 확인"
        actor: e.type === DOMAIN_EVENT || e.type === PUBLIC_EXPOSURE_EVENT ? domainCheckText.actor : actor(e.actorId), source: e.source,
        ...(pid ? { actorPersonId: pid } : {}),
        ...(pid && subs.has(pid) ? { actorSub: subs.get(pid)! } : {}),
        ...eventMark(e.after),
        ...(e.type === 'LOAN_EXTEND' ? { loanExtend: loanExtendOf(e.before, e.after, e.note) } : {}),
        ...(e.type === 'CARRY_EXTEND' ? { carryExtend: dueExtendOf(e.before, e.after, e.note, 'carryInDueAt') } : {}),
        ...(e.type === 'CARRY_OUT' ? { carryOut: carryOutLine(e.after, approverNames) } : {}),
        ...(e.type === 'CARRY_IN' ? { carryIn: { inAt: dayOfJson(objOf(e.after).carryInAt) } } : {}),
        ...(e.type === 'SITE_WORK' ? { siteWork: siteWorkLine(e.after, approverNames) } : {}),
        ...(e.type === 'ENDPOINT_SYNC' ? { endpointSync: endpointSyncOf(e.before, e.after) } : {}),
        ...osDetailLine(e.before, e.after),
        ...incidentKindLine(e),
      }
    }),
    loan,
    removable,
    carry,
    security,
    cloudMissing: await cloudMissingOf(r.id),
    domainCheck: await domainCheckOf(r.id, r.classId),
    // 핵심 자산 복구 계획(03-flows 40 · R-256) — 기능이 켜졌고 핵심 자산일 때만
    recovery: recoveryOn(ctx) && isCoreAsset(r) ? await recoveryOf({ id: r.id, manager: r.manager, attrs: r.attrs }, write, kstToday()) : null,
    // 외부 공개 근거 줄(03-flows 42 · R-271) — 기능이 켜졌을 때만. 폐기 자산은 판정에서 빠진다
    publicMark: publicOn(ctx) && r.opStatus !== 'DISPOSED' ? markDtoOf((await publicMarksIn()).get(r.id)) : null,
    // 작업 기록(03-flows 45 · R-276) — ⋯ 항목. 고칠 수 있는 사람 · 서버 · 네트워크 자산 · 기능 켜짐
    siteWork: write && (await isSiteWorkAsset(ctx, r)),
  }
}

/** 작업 기록 이력 한 줄(03-flows 45 "표시") — 종류 · 작업자 구분 · 승인 이름. 업체 이름 · 작업자 이름 · 내용은 title */
function siteWorkLine(after: unknown, names: Map<string, string>): NonNullable<AssetEventDto['siteWork']> {
  const a = objOf(after)
  const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null)
  const workerId = str(a.workerId)
  const vendor = str(a.vendorName)
  const approverId = str(a.approverId)
  const who = workerId ? (names.get(workerId) ?? null) : vendor
  return {
    kind: str(a.kind) ?? 'OTHER',
    worker: workerId ? 'PERSON' : 'VENDOR',
    approver: approverId ? (names.get(approverId) ?? null) : null,
    title: [who, str(a.content)].filter(Boolean).join(' · '),
  }
}

/** 보안 상태 수집 이력 한 줄의 재료(03-flows 6 `ENDPOINT_SYNC`) — before/after 의 OS 두 칸과 `encrypted`. 바뀐 쪽만 */
function endpointSyncOf(before: unknown, after: unknown): NonNullable<AssetEventDto['endpointSync']> {
  const b = objOf(before)
  const a = objOf(after)
  const os = (o: Record<string, unknown>) => [o.osProduct, o.osRelease].filter((v) => typeof v === 'string' && v).join(' ') || '—'
  const enc = (v: unknown) => (typeof v === 'boolean' ? v : null)
  return {
    os: os(b) !== os(a) ? { from: os(b), to: os(a) } : null,
    enc: enc(b.encrypted) !== enc(a.encrypted) ? { from: enc(b.encrypted), to: enc(a.encrypted) } : null,
  }
}

/** OS 상세 버전 이전 → 새(13-444 · R-414). 전 · 후가 모두 자산 모양이고 값이 다를 때만 — 등록은 변경이 아니다 */
function osDetailLine(before: unknown, after: unknown): { osDetail?: { from: string; to: string } } {
  const b = objOf(before)
  const a = objOf(after)
  if (!('osDetail' in a) || !('osDetail' in b)) return {}
  const v = (x: unknown) => (typeof x === 'string' && x ? x : null)
  if (v(b.osDetail) === v(a.osDetail)) return {}
  return { osDetail: { from: v(b.osDetail) ?? '—', to: v(a.osDetail) ?? '—' } }
}

/** 대여 연장 이력 한 줄의 재료 — before/after 의 반납 예정일과 사유(03-flows 28) */
function loanExtendOf(before: unknown, after: unknown, note: string | null): { from: string | null; to: string | null; reason: string | null } {
  return dueExtendOf(before, after, note, 'loanDueAt')
}

const objOf = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {})

/** 연장 이력 한 줄의 재료 — before/after 의 예정일과 사유(대여 연장 · 반입 연장 같은 꼴, 03-flows 28 · 29) */
function dueExtendOf(
  before: unknown, after: unknown, note: string | null, key: 'loanDueAt' | 'carryInDueAt',
): { from: string | null; to: string | null; reason: string | null } {
  return { from: dayOfJson(objOf(before)[key]), to: dayOfJson(objOf(after)[key]), reason: note }
}

/** 반출 이력의 after — 반출 칸(03-flows 29 "after 에 넷") */
function carryOutOf(after: unknown): { approverId: string | null } {
  const v = objOf(after).carryOutApproverId
  return { approverId: typeof v === 'string' ? v : null }
}

/** 반출 이력 한 줄 "반출 · 수리 맡김 · 승인 이름 · 반입 예정 날짜"(screens "자산 상세" 2026-12-17) — 기타면 메모를 사유 뒤에 */
function carryOutLine(after: unknown, names: Map<string, string>): { reason: string | null; memo: string | null; approver: string | null; dueAt: string | null } {
  const a = objOf(after)
  const approverId = carryOutOf(after).approverId
  return {
    reason: typeof a.carryOutReason === 'string' ? a.carryOutReason : null,
    memo: typeof a.carryOutMemo === 'string' ? a.carryOutMemo : null,
    approver: approverId ? (names.get(approverId) ?? null) : null,
    dueAt: dayOfJson(a.carryInDueAt),
  }
}

/**
 * 자산 상세 "라이프사이클" 띠의 재료(03-decisions 13-252 · 리뷰 R-190) — 그 자산의 이력(`asset_event`) 가운데 운영 상태 · 사용자 · 사고 상태가
 * 적힌 것만, 시각 · seq 순. 구간은 화면이 `lifeBand`(rules)로 만든다 — 새 데이터는 없다.
 *
 * - 사람은 dto 에 id 를 싣지 않는다(절대 규칙 2). 같은 사람인지 가르는 열쇠(`h1` …)만 싣고, 이름은 그 사람이 그 자산의 사용자였을 때
 *   이 사람에게 사용자 이름이 보이는 경우에만 싣는다(07-permissions `asset.holder` — 상세 머리의 사용자 칸과 같은 판정). 가린 사람은 색만 남는다.
 * - 조회 권한은 자산 상세와 같다(`getAsset`). 이력 목록의 "최근 5건"(07-permissions dto 표)은 이력 글이 대상이고, 띠는 상태 · 기간만 보인다.
 */
export async function getAssetLife(ctx: Ctx, id: string): Promise<AssetLifeDto> {
  requireRead(ctx)
  const r = await prisma.asset.findUnique({
    where: { id },
    select: {
      createdAt: true, classId: true, opStatus: true, incidentStatus: true, holderId: true, managerId: true,
      events: { select: { occurredAt: true, seq: true, before: true, after: true }, orderBy: [{ occurredAt: 'asc' }, { seq: 'asc' }] },
    },
  })
  if (!r) throw new NotFound(id)
  const keys = new Map<string, string>()
  const keyOf = (pid: string | null) => {
    if (!pid) return null
    if (!keys.has(pid)) keys.set(pid, `h${keys.size + 1}`)
    return keys.get(pid)!
  }
  const stateOf = (v: unknown): LifeState | null => {
    const o = typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : null
    if (!o || typeof o.opStatus !== 'string') return null
    return { status: o.opStatus as OpStatus, lost: o.incidentStatus === 'LOST', holder: keyOf(typeof o.holderId === 'string' ? o.holderId : null) }
  }
  const changes: LifeChange[] = r.events.flatMap((e) => {
    const after = stateOf(e.after)
    return after ? [{ at: e.occurredAt.toISOString(), seq: e.seq.toString(), before: stateOf(e.before), after }] : []
  })
  const current: LifeState = { status: r.opStatus as OpStatus, lost: r.incidentStatus === 'LOST', holder: keyOf(r.holderId) }
  const ids = [...keys.keys()].filter((pid) => canSeeField(ctx, fields.holder, { holderId: pid, managerId: r.managerId }))
  const [names, lives] = await Promise.all([listPersonNames(ctx, ids), r.classId ? listClassLives(ctx) : Promise.resolve([])])
  return {
    registeredOn: kstDayOf(r.createdAt)!,
    usefulLifeYears: lives.find((l) => l.id === r.classId)?.years ?? null,
    current, changes,
    names: Object.fromEntries(ids.flatMap((pid) => (names.has(pid) ? [[keys.get(pid)!, names.get(pid)!]] : []))),
  }
}

/** 이력의 `after` 에 적힌 관리 책임자 표시와 경로(03-flows 21). 다른 모양이면 없는 것으로 본다. */
function eventMark(after: unknown): { byManager: boolean; path: string | null } {
  const a = typeof after === 'object' && after !== null ? (after as Record<string, unknown>) : {}
  return { byManager: a.byManager === true, path: typeof a.path === 'string' ? a.path : null }
}

export type AssetInput = {
  name: string
  serial: string | null
  classId: string | null
  attrs: Record<string, unknown>
  model: string | null
  osProduct: string | null
  osRelease: string | null
  osEdition: string | null
  /** OS 상세 버전(03-decisions 13-444 · 리뷰 R-414). 빠지면 그대로. 기록일은 받지 않는다 — 값이 변경될 때 서버가 오늘로 정한다 */
  osDetail?: string | null
  warrantyUntil: string | null
  eolUntil: string | null
  /** 교체 안 함(02-data-model `asset.noReplace`, 리뷰 R-99) — 수정에서만 받는다. 빠지면 그대로 */
  noReplace?: boolean
  /**
   * 등록 · 수정 칸의 "관리 책임자" 고르기(03-flows 21 "자산 등록 · 수정 칸에서 지정할 때", 03-decisions 13-98 · 리뷰 R-53).
   * **최고 관리자만** 실을 수 있다 — 다른 사람이 실으면 지정 api 와 같은 404 다. 사유는 수정에서만 받는다(등록은 "자산 등록").
   */
  manager?: { personId: string; reason?: string | null }
  /**
   * 등록에서만 — 등록 칸 안의 위 층 조각(`asset.new`)이 실은 값(`{ <모듈 id>: 값 }`, 예: cost 의 취득일 — 03-decisions 13-198 · 리뷰 R-112).
   * **열어 보지 않고** core 의 갈고리(`runCreateHooks('asset', …)`)로 같은 트랜잭션에서 넘긴다
   */
  extra?: unknown
  /** 도메인 · 인증서 자동 확인(03-flows 33 · R-237) — 대상 분류일 때만 본다. 빠지면 그대로(등록은 켜짐) */
  domainAuto?: boolean
}

/**
 * 자동 확인 대상 분류의 저장 준비(03-flows 33 "켜고 끄기") — 켜짐이면 자동으로 채우는 날짜 칸은 사람 값을 받지 않고 원장 값을 둔다.
 * 화면을 거치지 않은 요청이 날짜를 바꿔 넣어도 같다. 대상 분류가 아니면 null
 */
async function domainSaveOf(
  classId: string | null, assetId: string | null, wanted: boolean | undefined,
): Promise<{ prevAuto: boolean | null; auto: boolean; keep: string[] } | null> {
  const keys = await domainKeysOf(classId)
  if (keys.length === 0) return null
  // 기록이 없으면 켜짐(domainCheckOf 의 기본값)
  const prev = assetId ? await domainCheckOf(assetId, classId) : null
  const prevAuto = prev ? prev.auto : null
  const auto = wanted ?? prevAuto ?? true
  return { prevAuto, auto, keep: autoKeysOf({ keys, auto, rdap: prev?.rdap ?? null }) }
}

/** 켜짐이면 자동 칸을 원장 값(등록이면 빈 값)으로 */
function keepAutoAttrs(attrs: Record<string, unknown>, from: Record<string, unknown>, keep: readonly string[]): Record<string, unknown> {
  if (keep.length === 0) return attrs
  const out = { ...attrs }
  for (const k of keep) {
    if (from[k] === undefined) delete out[k]
    else out[k] = from[k]
  }
  return out
}

/** 등록 칸에서 지정했을 때 `permission_change` 에 남는 사유(03-flows 21 — 공용 계정 만들기와 같은 모양) */
const REASON_REGISTER = '자산 등록'

/** 등록 · 수정 칸의 지정은 최고 관리자만 — 상세의 지정 api 와 같은 판정 · 같은 404(07-permissions) */
function requireFormManager(ctx: Ctx, m: AssetInput['manager']) {
  if (m && !canAssignManager(ctx)) throw new NotFound()
}

async function assertClassAndAttrs(
  ctx: Ctx,
  classId: string | null,
  attrs: Record<string, unknown>,
) {
  if (!classId) return
  await assertLeafClass(ctx, classId)
  const errors = await validateAttrs(ctx, classId, attrs)
  if (errors.length > 0) throw new Invalid(errors.join(' '))
  await assertInstallLocation(attrs)
}

/** 등록. 자산번호는 양식에서 뽑아 붙인다. */
export async function registerAsset(ctx: Ctx, input: AssetInput): Promise<{ id: string }> {
  requireRegister(ctx)
  requireFormManager(ctx, input.manager)
  const name = input.name.trim()
  if (!name) throw new Invalid('이름을 입력해야 합니다.')
  await assertClassAndAttrs(ctx, input.classId, input.attrs)

  // 분류는 classification 의 창구로만 읽는다 — `prisma.classification` 을 직접 쓰면
  // 층 방향은 맞아도 모듈 경계가 뚫린다(절대 규칙 3, 07-pitfalls 45).
  const classCode = input.classId ? await getClassCode(ctx, input.classId) : null
  const domain = await domainSaveOf(input.classId, null, input.domainAuto)
  // 보호설비 마지막 점검일은 자동값 — 등록 칸의 값을 받지 않는다(03-flows 26 · 리뷰 R-269)
  const attrs = keepAutoAttrs(domain ? keepAutoAttrs(input.attrs, {}, domain.keep) : input.attrs, {}, [LAST_INSPECTED_KEY])

  // 자산번호 발급·자산 생성·이력 기록 — 등록 칸에서 관리 책임자를 골랐으면 이관 대기 · permission_change 까지 — 이 한
  // 트랜잭션이다(절대 규칙 6). 받을 수 없는 사람이면 자산도 만들어지지 않는다(03-flows 21).
  const made = await prisma.$transaction(async (tx) => {
    const { asset, event, assetNo } = reposIn(tx)
    // 시리얼이 같은 자산이 이미 있으면 막는다 — 부분 유니크 인덱스가 DB 에서도 막는다.
    // 409 에 그 자산을 싣는다 — 화면이 "기존 자산으로 이동" · "그대로 편집" 을 묻는다(리뷰 R-65 다)
    if (input.serial) {
      const dup = await asset.findBySerial(input.serial)
      if (dup) {
        throw new DuplicateAsset(`시리얼 ${input.serial} 은 이미 ${dup.assetNo} 에 등록되어 있습니다.`, { field: 'serial', id: dup.id, assetNo: dup.assetNo })
      }
    }

    const created = await asset.create({
      assetNo: await assetNo.issue(classCode),
      serial: input.serial,
      name,
      classId: input.classId,
      attrs,
      // 등록 직후는 사용자 없는 재고다. 배정에서 비로소 등급을 물려받는다.
      opStatus: 'IN_STOCK',
      incidentStatus: 'NONE',
      auditUnchecked: false,
      holderId: null,
      cia: STOCK_CIA,
      ciaSource: 'INHERITED',
      inheritedFrom: null,
      warrantyUntil: input.warrantyUntil,
      eolUntil: input.eolUntil,
      model: input.model,
      osProduct: input.osProduct,
      osRelease: input.osRelease,
      osEdition: input.osEdition,
      ...nextOsDetail({ osDetail: null, osDetailAt: null }, normalizeOsDetail(input.osProduct, input.osDetail), kstToday()),
    })

    await event.append({
      assetId: created.id, type: 'REGISTER',
      before: null, after: domain ? { ...created, [DOMAIN_AUTO_FIELD]: domain.auto } : created,
      actorId: ctx.userId, source: 'ui',
    })
    if (domain) await saveDomainAutoIn(tx, created.id, domain.auto)
    // 위 층 모듈이 같은 트랜잭션에서 잇는다(등록 칸의 취득일 → 개별 취득일, 04-architecture `onCreate`). 하나라도 막히면 자산도 만들어지지 않는다
    await runCreateHooks('asset', tx, ctx, created.id, input.extra)
    if (!input.manager) return { id: created.id, transfer: null }
    const row = await managerRowIn(tx, created.id)
    await requestManagerIn(tx, ctx, row, input.manager.personId, REASON_REGISTER)
    return { id: created.id, transfer: { asset: row, personId: input.manager.personId, reason: REASON_REGISTER } }
  })
  // 받는 사람에게 알림 — 커밋 뒤(03-flows 21 "지정")
  if (made.transfer) await notifyManagerTransfer(made.transfer.asset, made.transfer.personId, made.transfer.reason)
  return { id: made.id }
}

/** 수정. 상태와 사용자는 여기서 바꾸지 않는다 — 전이 함수만 바꾼다. */
/** 직접 고친 자산번호의 길이 상한(03-flows "자산번호를 바꿀 때"). */
const ASSET_NO_MAX = 60

/**
 * 자산 수정. 자산번호는 둘 중 하나로만 바뀐다(2026-11-18, 03-decisions 6-1 · 03-flows "자산번호를 바꿀 때") —
 *
 * - `assetNo` — 자산 담당자 이상이 직접 고친다. 다른 자산(폐기 포함)이 쓰면 막는다.
 * - `reissueAssetNo` — **분류를 바꿀 때만** 새 분류의 코드로 양식대로 새로 받는다. 기본은 받지 않는다.
 *
 * 둘을 함께 보내면 막는다. 번호가 바뀐 수정은 `ASSET_NO_CHANGE` 한 건으로 남는다 — before·after 에
 * 자산 전체가 있어 바뀐 칸이 모두 보이고, 증적에서 옛 번호로 찾을 수 있다.
 */
export async function updateAsset(
  ctx: Ctx,
  input: AssetInput & { id: string; version: number; assetNo?: string; reissueAssetNo?: boolean },
): Promise<void> {
  const target = await requireWriteOf(ctx, input.id)
  requireFormManager(ctx, input.manager)
  const byManager = asManager(ctx, target)
  // 수정 칸의 지정은 사유가 필수다 — 상세의 "변경" 과 같다(03-flows 21). 트랜잭션 전에 본다
  const pick = input.manager ? { personId: input.manager.personId, reason: managerReasonOf(input.manager.reason) } : null
  const name = input.name.trim()
  if (!name) throw new Invalid('이름을 입력해야 합니다.')
  const typedNo = input.assetNo === undefined ? undefined : input.assetNo.trim()
  if (typedNo !== undefined) {
    if (!typedNo) throw new Invalid('자산번호를 비울 수 없습니다.')
    if (typedNo.length > ASSET_NO_MAX) throw new Invalid(`자산번호는 ${ASSET_NO_MAX}자까지입니다.`)
    if (isExampleAssetNo(typedNo)) {
      throw new Invalid(`"${EXAMPLE_ASSET_NO_PREFIX}" 로 시작하는 자산번호는 쓸 수 없습니다. CSV 가져오기가 예시 행으로 건너뜁니다.`)
    }
  }
  await assertClassAndAttrs(ctx, input.classId, input.attrs)
  // 새 번호를 받을 때만 새 분류의 코드를 읽는다. 분류는 classification 의 창구로(절대 규칙 3).
  const classCode = input.reissueAssetNo && input.classId ? await getClassCode(ctx, input.classId) : null
  const domain = await domainSaveOf(input.classId, input.id, input.domainAuto)

  let transfer: { asset: ManagerRow; personId: string; reason: string } | null = null
  try {
    await prisma.$transaction(async (tx) => {
      const { asset, event, assetNo } = reposIn(tx)
      const before = await asset.findById(input.id)
      if (!before) throw new NotFound(input.id)
      if (before.opStatus === 'DISPOSED') throw new Conflict('폐기된 자산은 수정할 수 없습니다.')

      if (input.serial && input.serial !== before.serial) {
        const dup = await asset.findBySerial(input.serial)
        if (dup) {
          throw new DuplicateAsset(`시리얼 ${input.serial} 은 이미 ${dup.assetNo} 에 등록되어 있습니다.`, { field: 'serial', id: dup.id, assetNo: dup.assetNo })
        }
      }

      // ── 자산번호 ──
      const typedChange = typedNo !== undefined && typedNo !== before.assetNo
      if (input.reissueAssetNo) {
        if (typedChange) throw new Invalid('자산번호를 직접 수정했으면 새 번호를 함께 받을 수 없습니다. 둘 중 하나만 선택하십시오.')
        if (input.classId === before.classId) throw new Invalid('새 번호는 분류를 변경할 때만 받을 수 있습니다.')
      }
      let nextNo = before.assetNo
      if (typedChange) {
        const dup = await asset.findByAssetNo(typedNo)
        if (dup && dup.id !== before.id) {
          throw new DuplicateAsset(`자산번호 ${typedNo} 는 이미 다른 자산(${dup.name})이 쓰고 있습니다.`, { field: 'assetNo', id: dup.id, assetNo: dup.assetNo })
        }
        nextNo = typedNo
      } else if (input.reissueAssetNo) {
        nextNo = await assetNo.issue(classCode)
      }

      // 화면이 들고 온 version 으로 저장한다. 어긋나면 repo 가 Conflict 를 던진다.
      const after = {
        ...before,
        version: input.version,
        assetNo: nextNo,
        name,
      serial: input.serial,
      classId: input.classId,
      // 보호설비 마지막 점검일은 자동값 — 원장 값 그대로(03-flows 26 · 리뷰 R-269)
      attrs: keepAutoAttrs(domain ? keepAutoAttrs(input.attrs, before.attrs, domain.keep) : input.attrs, before.attrs, [LAST_INSPECTED_KEY]),
      model: input.model,
      osProduct: input.osProduct,
      osRelease: input.osRelease,
      osEdition: input.osEdition,
      ...(input.osDetail === undefined ? {} : nextOsDetail(before, normalizeOsDetail(input.osProduct, input.osDetail), kstToday())),
      warrantyUntil: input.warrantyUntil,
        eolUntil: input.eolUntil,
        noReplace: input.noReplace ?? before.noReplace,
      }
      await asset.save(after)

      // 이름을 가른다 — 03-flows 의 이벤트 목록. 번호가 바뀌었으면 그 이름 하나로 남긴다.
      const attrChanged = JSON.stringify(before.attrs) !== JSON.stringify(after.attrs)
      // 자동 확인 켜고 끄기는 스냅숏 칸 `domainAuto` 로 남는다(03-flows 33) — 대상 분류일 때만
      const autoMark = (v: boolean | null) => (domain && v !== null ? { [DOMAIN_AUTO_FIELD]: v } : {})
      await event.append({
        assetId: input.id,
        type: nextNo !== before.assetNo ? 'ASSET_NO_CHANGE' : attrChanged ? 'ATTR_CHANGE' : 'FIELD_CHANGE',
        before: { ...before, ...autoMark(domain?.prevAuto ?? null) },
        after: { ...after, version: input.version + 1, ...markOf(byManager, PATH_EDIT), ...autoMark(domain?.auto ?? null) },
        actorId: ctx.userId, source: 'ui',
      })
      if (domain && domain.auto !== domain.prevAuto) {
        await saveDomainAutoIn(tx, input.id, domain.auto)
      }
      // 수정 칸에서 고른 사람 — 지금 관리 책임자나 대기 중인 사람과 다를 때만 지정한다(같으면 바꾸지 않음과 같다)
      if (pick) {
        const row = await managerRowIn(tx, input.id)
        if (pick.personId !== row.managerId && pick.personId !== row.managerPendingId) {
          await requestManagerIn(tx, ctx, row, pick.personId, pick.reason)
          transfer = { asset: row, ...pick }
        }
      }
    })
  } catch (e) {
    // 미리 찾은 뒤 저장하기 전에 남이 같은 번호를 썼다 — 유일 제약이 막는다.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      throw new Conflict('같은 자산번호나 시리얼을 다른 자산이 먼저 썼습니다. 새로 불러온 뒤 다시 저장하십시오.')
    }
    throw e
  }
  // 받는 사람에게 알림 — 커밋 뒤(03-flows 21 "지정"). `transfer` 는 콜백 안에서 채워 TS 가 좁히지 못한다
  const sent = transfer as { asset: ManagerRow; personId: string; reason: string } | null
  if (sent) await notifyManagerTransfer(sent.asset, sent.personId, sent.reason)
  // 관리 책임자 자격으로 고쳤으면 최고 관리자에게 알린다 — 커밋 뒤(03-flows 21 "보고")
  if (byManager) await reportManagerAction(ctx, { id: target.id, label: labelOf(target), href: `/assets/${target.id}` }, '자산 정보를 수정했습니다', PATH_EDIT)
}

/**
 * 자산 상세 "끝나는 날" 구획의 **교체 안 함** 체크(screens "다른 화면에 더하는 칸", 03-decisions 13-187, 리뷰 R-99). 수정과 같은
 * 권한(`asset` 수정 또는 그 자산의 관리 책임자)이고, 바꾸면 수정 이력(`FIELD_CHANGE`) 한 건 — 상태 변경과 이력이 한 트랜잭션이다(절대 규칙 6).
 * 폐기한 자산은 막는다(수정과 같다). 같은 값이면 아무것도 바꾸지 않는다.
 */
export async function updateAssetNoReplace(ctx: Ctx, input: { id: string; version: number; noReplace: boolean }): Promise<void> {
  const target = await requireWriteOf(ctx, input.id)
  const byManager = asManager(ctx, target)
  const changed = await prisma.$transaction(async (tx) => {
    const { asset, event } = reposIn(tx)
    const before = await asset.findById(input.id)
    if (!before) throw new NotFound(input.id)
    if (before.opStatus === 'DISPOSED') throw new Conflict('폐기된 자산은 수정할 수 없습니다.')
    if (before.version !== input.version) throw new Conflict(common.stale)
    if (before.noReplace === input.noReplace) return false
    const after = { ...before, noReplace: input.noReplace }
    await asset.save(after)
    await event.append({
      assetId: input.id, type: 'FIELD_CHANGE', before,
      after: { ...after, version: before.version + 1, ...markOf(byManager, PATH_DETAIL) },
      actorId: ctx.userId, source: 'ui',
    })
    return true
  })
  if (changed && byManager) {
    await reportManagerAction(ctx, { id: target.id, label: labelOf(target), href: `/assets/${target.id}` }, '자산 정보를 수정했습니다', PATH_DETAIL)
  }
}

// ── 상태 전이 ─────────────────────────────────────────
// 전이 규칙은 core/domain/asset/rules.ts 가 정본이다. 여기서 다시 판단하지 않는다.

type Action = 'ASSIGN' | 'RETURN' | 'WIPE_DONE' | 'REPAIR_IN' | 'REPAIR_OUT' | 'DISPOSE'

const EVENT_OF: Record<Action, string> = {
  ASSIGN: 'ASSIGN', RETURN: 'RETURN', WIPE_DONE: 'WIPE_DONE',
  REPAIR_IN: 'REPAIR_IN', REPAIR_OUT: 'REPAIR_OUT', DISPOSE: 'DISPOSE',
}

export async function runAction(
  ctx: Ctx,
  input: {
    id: string; action: Action
    holderId?: string
    /** 공용 배정(03-flows 6 "공용 배정", 13-321 · 리뷰 R-273) — 사람 대신 사용 조직. holderId 와 함께 오면 거절한다 */
    sharedOrgId?: string
    repairTo?: 'IN_USE' | 'WIPE_REQUIRED'
    /** 폐기 확인(R-35) — 사람이 다시 적은 자산번호 · 시리얼과 사유. 폐기에만 쓴다 */
    confirmAssetNo?: string
    confirmSerial?: string | null
    reason?: string
    /** 보조저장매체 대여(03-flows 28, 리뷰 R-193) — 그 분류의 자산을 배정할 때만 읽는다. 다른 자산이면 무시한다 */
    loan?: { approverId?: string | null; reason?: string | null; dueAt?: string | null }
  },
  now: Date = new Date(),
): Promise<void> {
  let target: AssetBrief | null = null
  if (input.action === 'DISPOSE') {
    if (!canDisposeAsset(ctx)) throw new Forbidden()
  } else {
    // 할당 · 회수 · 초기화 완료 · 수리 입고 · 출고 — `asset` 수정 또는 그 자산의 관리 책임자(05-questions U5-10 (가))
    target = await requireWriteOf(ctx, input.id)
  }
  const byManager = target !== null && asManager(ctx, target)

  // 배정은 사용자의 상태와 직무 등급을 읽어야 한다. 트랜잭션 밖에서 먼저 읽는다.
  let grade: { cia: { c: 1 | 2 | 3; i: 1 | 2 | 3; a: 1 | 2 | 3 }; jobRoleId: string } | null = null
  if (input.action === 'ASSIGN' && input.holderId && input.sharedOrgId) throw new Invalid(ko.sharedWithHolder)
  // 공용 배정 — 사용 조직이 있는 조직이어야 한다(화면 목록이 골라도 api 를 직접 부르면 통과한다). 등급은 바꾸지 않는다
  if (input.action === 'ASSIGN' && input.sharedOrgId
    && !(await listOrgOptions(ctx)).some((o) => o.id === input.sharedOrgId)) throw new Invalid(ko.sharedOrgMissing)
  if (input.action === 'ASSIGN' && input.holderId) {
    const target = await getAssignTarget(ctx, input.holderId)
    // 화면 목록이 퇴사자를 걸러도 api 를 직접 부르면 통과한다. 여기서 막는다.
    if (target.status === 'LEFT') {
      throw new Conflict('퇴사한 임직원에게는 자산을 할당하지 않습니다.')
    }
    grade = target.grade
  }
  // 보조저장매체 표시 분류(물려받은 것까지) — 그 분류의 자산이면 배정이 대여다(03-flows 28)
  const removable = input.action === 'ASSIGN' ? new Set(await listRemovableClassIds(ctx)) : new Set<string>()

  await prisma.$transaction(async (tx) => {
    const { asset, event, notice } = reposIn(tx)
    const before = await asset.findById(input.id)
    if (!before) throw new NotFound(input.id)

    let after
    let note: string | null = null
    switch (input.action) {
      case 'ASSIGN': {
        if (input.sharedOrgId) {
          // 보조저장매체는 대여라 공용으로 두지 않는다(03-flows 6 "공용 배정")
          if (before.classId && removable.has(before.classId)) throw new Invalid(ko.sharedRemovable)
          after = ruleAssignShared(before, input.sharedOrgId)
          break
        }
        if (!input.holderId) throw new Invalid('사용자를 선택해야 합니다.')
        const loan = before.classId && removable.has(before.classId) ? await loanOf(ctx, input.loan ?? {}, kstToday(now)) : null
        after = ruleAssign(before, input.holderId, grade, loan)
        break
      }
      case 'RETURN':
        after = ruleAcceptReturn(before)
        break
      case 'WIPE_DONE':
        after = ruleCompleteWipe(before)
        break
      case 'REPAIR_IN':
        after = ruleRepairIn(before)
        break
      case 'REPAIR_OUT':
        after = ruleRepairOut(before, input.repairTo ?? 'IN_USE')
        break
      case 'DISPOSE': {
        // 전이표가 먼저다 — 사용 중인 자산이면 "폐기할 수 있는 상태가 아니다" 가 더 쓸모 있는 까닭이다
        after = ruleDispose(before)
        // 폐기 확인(03-decisions 13-10 · R-35) — 화면과 같은 판정을 서버가 다시 한다. 화면을 건너 와도 막힌다
        const bad = disposeMismatch(before, { assetNo: input.confirmAssetNo, serial: input.confirmSerial, reason: input.reason })
        if (bad) throw new Invalid(bad)
        // 사유는 폐기 이력에 남는다 — 폐기 목록 · 월별 내보내기 `폐기 자산.csv` 의 "사유"(같은 트랜잭션, 절대 규칙 6)
        note = input.reason!.trim()
        break
      }
    }

    await asset.save(after)
    await event.append({
      assetId: after.id, type: EVENT_OF[input.action],
      before, after: { ...after, ...markOf(byManager, PATH_DETAIL) }, actorId: ctx.userId, source: 'ui', note,
    })
    // 폐기하면 관리 책임 이관 대기를 취소한다(03-flows lifecycle "함께 종료하는 기록", 13-428 · 리뷰 R-385) — 이관 요청 알림도 함께 처리 완료
    if (input.action === 'DISPOSE') await cancelPendingOnDisposeIn(tx, ctx, after.id)
    // 초기화 필요에서 벗어났고 남은 자산이 0대면 — 하루치 묶음 알림을 같은 트랜잭션에서 처리 완료로(03-decisions 13-28)
    if (before.opStatus === 'WIPE_REQUIRED' && after.opStatus !== 'WIPE_REQUIRED'
      && (await asset.count({ opStatus: 'WIPE_REQUIRED', notLost: true })) === 0) {
      await notice.resolve('WIPE_REQUIRED', null)
    }
  })
  if (byManager && target) {
    await reportManagerAction(ctx, { id: target.id, label: labelOf(target), href: `/assets/${target.id}` }, ACTION_REPORT[input.action], PATH_DETAIL)
  }
}

/**
 * 대여 세 칸을 확인해 도메인 값으로(03-flows 28) — 화면과 같은 판정(`loanProblem`). 승인자는 퇴사자가 아닌 임직원이어야 한다
 * (배정 받는 사람과 같은 확인 — 화면 목록이 걸러도 api 를 바로 부르면 통과한다).
 */
async function loanOf(
  ctx: Ctx, l: { approverId?: string | null; reason?: string | null; dueAt?: string | null }, today: string,
): Promise<AssetLoan> {
  const bad = loanProblem(l, today)
  if (bad) throw new Invalid(bad.message)
  const approver = await getAssignTarget(ctx, l.approverId!)
  if (approver.status === 'LEFT') throw new Invalid(ko.loanApproverLeft)
  return { approverId: l.approverId!, reason: l.reason!.trim(), dueAt: l.dueAt! }
}

/**
 * 대여 연장(03-flows 28, 03-decisions 13-255, 리뷰 R-193) — 사용 중인 대여 자산만. 새 반납 예정일은 지금 예정일 · 오늘보다 뒤, 연장 사유 필수.
 * 승인자 · 대여 사유는 그대로 두고 `loanDueAt` 만 바꾼다. 같은 트랜잭션에 `asset_event` `LOAN_EXTEND`(before/after = 반납 예정일,
 * note = 연장 사유). 권한은 배정과 같다(`asset` 수정 또는 그 자산의 관리 책임자).
 */
export async function extendAssetLoan(ctx: Ctx, input: { id: string; dueAt: string; reason: string }, now: Date = new Date()): Promise<void> {
  const target = await requireWriteOf(ctx, input.id)
  const byManager = asManager(ctx, target)
  await unitOfWork.run(async ({ asset, event }) => {
    const before = await asset.findById(input.id)
    if (!before) throw new NotFound(input.id)
    // 상태가 먼저다 — 대여 중이 아닌 자산이면 날짜보다 그 까닭이 쓸모 있다
    const after = ruleExtendLoan(before, input.dueAt)
    const bad = loanProblem({ reason: input.reason, dueAt: input.dueAt }, kstToday(now), before.loanDueAt)
    if (bad) throw new Invalid(bad.message)
    await asset.save(after)
    await event.append({
      assetId: after.id, type: 'LOAN_EXTEND',
      before: { loanDueAt: before.loanDueAt }, after: { loanDueAt: after.loanDueAt, ...markOf(byManager, PATH_DETAIL) },
      actorId: ctx.userId, source: 'ui', note: input.reason.trim(),
    })
  })
  if (byManager) {
    await reportManagerAction(ctx, { id: target.id, label: labelOf(target), href: `/assets/${target.id}` }, ko.loanExtendReport, PATH_DETAIL)
  }
}

/** 반출 기록에서 받는 칸(03-flows 29) — 화면 · api 가 넘긴다 */
export type CarryOutInput = {
  id: string; outAt: string; reason: string; memo?: string | null; approverId: string; dueAt: string
}

/**
 * 반출 기록(03-flows 29, 03-decisions 13-256, 리뷰 R-194) — 반출일(오늘 또는 앞) · 사유(기타면 메모 필수) · 승인자 · 반입 예정일(반출일 뒤).
 * 운영 상태는 바꾸지 않는다. 분실 · 폐기 자산이나 이미 반출 중이면 거절한다. `asset.carryOut*` 를 채우고 같은 트랜잭션에
 * `asset_event` `CARRY_OUT`(after = 반출 칸). 권한은 자산 수정(`asset` 수정 또는 그 자산의 관리 책임자) — 화면 · api 두 지점.
 */
export async function recordCarryOut(ctx: Ctx, input: CarryOutInput, now: Date = new Date()): Promise<void> {
  const target = await requireWriteOf(ctx, input.id)
  const byManager = asManager(ctx, target)
  const bad = carryProblem(input, kstToday(now))
  if (bad) throw new Invalid(bad.message)
  // 승인자는 퇴사자가 아닌 임직원(대여 승인자와 같은 확인, 03-flows 28)
  const approver = await getAssignTarget(ctx, input.approverId)
  if (approver.status === 'LEFT') throw new Invalid(ko.loanApproverLeft)
  const memo = (input.memo ?? '').trim() || null
  await unitOfWork.run(async ({ asset, event }) => {
    const before = await asset.findById(input.id)
    if (!before) throw new NotFound(input.id)
    const after = ruleCarryOut(before, {
      outAt: input.outAt, reason: input.reason as CarryOutReason, memo, approverId: input.approverId, dueAt: input.dueAt,
    })
    await asset.save(after)
    await event.append({
      assetId: after.id, type: 'CARRY_OUT', before: null,
      after: {
        carryOutAt: after.carryOutAt, carryOutReason: after.carryOutReason, carryOutMemo: after.carryOutMemo,
        carryOutApproverId: after.carryOutApproverId, carryInDueAt: after.carryInDueAt, ...markOf(byManager, PATH_DETAIL),
      },
      actorId: ctx.userId, source: 'ui', note: memo,
    })
  })
  if (byManager) {
    await reportManagerAction(ctx, { id: target.id, label: labelOf(target), href: `/assets/${target.id}` }, ko.carryOutReport, PATH_DETAIL)
  }
}

/**
 * 반입 기록(03-flows 29) — 반입일(반출일 뒤, 오늘 또는 앞). 반출 칸을 모두 비우고 같은 트랜잭션에 `CARRY_IN`(before = 반출 칸,
 * after = 반입일). 반출 중이 아니면 거절한다. 권한은 반출 기록과 같다.
 */
export async function recordCarryIn(ctx: Ctx, input: { id: string; inAt: string }, now: Date = new Date()): Promise<void> {
  const target = await requireWriteOf(ctx, input.id)
  const byManager = asManager(ctx, target)
  await unitOfWork.run(async ({ asset, event }) => {
    const before = await asset.findById(input.id)
    if (!before) throw new NotFound(input.id)
    // 상태가 먼저다 — 반출 중이 아닌 자산이면 날짜보다 그 까닭이 쓸모 있다
    const after = ruleCarryIn(before)
    const bad = carryInProblem(input.inAt, before.carryOutAt ?? '', kstToday(now))
    if (bad) throw new Invalid(bad)
    await asset.save(after)
    await event.append({
      assetId: after.id, type: 'CARRY_IN',
      before: {
        carryOutAt: before.carryOutAt, carryOutReason: before.carryOutReason, carryOutMemo: before.carryOutMemo,
        carryOutApproverId: before.carryOutApproverId, carryInDueAt: before.carryInDueAt,
      },
      after: { carryInAt: input.inAt, ...markOf(byManager, PATH_DETAIL) },
      actorId: ctx.userId, source: 'ui', note: null,
    })
  })
  if (byManager) {
    await reportManagerAction(ctx, { id: target.id, label: labelOf(target), href: `/assets/${target.id}` }, ko.carryInReport, PATH_DETAIL)
  }
}

/**
 * 반입 연장(03-flows 29, 28 의 대여 연장과 같은 꼴) — 반출 중일 때만. 새 반입 예정일은 지금 값 · 오늘보다 뒤, 연장 사유 필수(200자).
 * 승인자 그대로, `carryInDueAt` 만 바꾸고 같은 트랜잭션에 `CARRY_EXTEND`(before/after = 반입 예정일, note = 사유).
 */
export async function extendAssetCarry(ctx: Ctx, input: { id: string; dueAt: string; reason: string }, now: Date = new Date()): Promise<void> {
  const target = await requireWriteOf(ctx, input.id)
  const byManager = asManager(ctx, target)
  await unitOfWork.run(async ({ asset, event }) => {
    const before = await asset.findById(input.id)
    if (!before) throw new NotFound(input.id)
    const after = ruleExtendCarry(before, input.dueAt)
    const bad = loanProblem({ reason: input.reason, dueAt: input.dueAt }, kstToday(now), before.carryInDueAt, false, ko.carryDueMissing)
    if (bad) throw new Invalid(bad.message)
    await asset.save(after)
    await event.append({
      assetId: after.id, type: 'CARRY_EXTEND',
      before: { carryInDueAt: before.carryInDueAt }, after: { carryInDueAt: after.carryInDueAt, ...markOf(byManager, PATH_DETAIL) },
      actorId: ctx.userId, source: 'ui', note: input.reason.trim(),
    })
  })
  if (byManager) {
    await reportManagerAction(ctx, { id: target.id, label: labelOf(target), href: `/assets/${target.id}` }, ko.carryExtendReport, PATH_DETAIL)
  }
}

// ── 핵심 자산 복구 계획(03-flows 40, 03-decisions 13-302 · 리뷰 R-256) ──
// 핵심 자산 = 가용성 3 · 폐기 아님(따로 지정하는 칸 없음). 기능 `recovery-plan`(보안과 심사)이 꺼지면 구획 · 칸 · api 가 모두 없다.

/** 핵심 자산 — `isCoreAsset`(rules)과 같은 조건 */
const CORE_WHERE: Prisma.AssetWhereInput = { ciaA: 3, opStatus: { not: 'DISPOSED' } }

const recoveryOn = (ctx: Ctx) => isFeatureOn(ctx.features, 'recovery-plan')

/** 자산 목록 "복구 계획" 선택 칸의 조건 — 모두 핵심 자산 안에서. 테스트 1년 지남 = 테스트가 있고 365일 안의 테스트가 없음 */
function recoveryWhere(r: RecoveryFilter, today: string): Prisma.AssetWhereInput {
  const fresh = dayToDate(shiftDays(today, -RECOVERY_STALE_DAYS))
  if (r === 'none') return { AND: [CORE_WHERE, { recoveryPlan: { is: null } }] }
  if (r === 'untested') return { AND: [CORE_WHERE, { recoveryTests: { none: {} } }] }
  if (r === 'stale') return { AND: [CORE_WHERE, { recoveryTests: { some: {} } }, { recoveryTests: { none: { testedOn: { gte: fresh } } } }] }
  return CORE_WHERE
}

/** 핵심 자산 수 — 정기 점검 "재해 복구 테스트" 의 대상(04-architecture `checkTargets`) · 목록 선택 칸을 그릴지 */
export async function countCoreAssets(): Promise<number> {
  return prisma.asset.count({ where: CORE_WHERE })
}

/** 재해 복구 테스트 완료 때 남길 건수(03-flows 26 · 04-architecture `checkCounts`) — **받은 tx 로만 읽는다** */
export async function countRecoveryTx(tx: Prisma.TransactionClient, today: string = kstToday()) {
  const rows = await tx.asset.findMany({
    where: CORE_WHERE,
    select: { recoveryPlan: { select: { rto: true } }, recoveryTests: { select: { testedOn: true, minutes: true } } },
  })
  return drCounts(rows.map((r) => ({
    rto: (r.recoveryPlan?.rto ?? null) as RecoveryTime | null,
    tests: r.recoveryTests.map((t) => ({ testedOn: dayOf(t.testedOn)!, minutes: t.minutes })),
  })), today)
}

/** 상세 구획의 재료 — 핵심 자산이고 기능이 켜졌을 때만 부른다 */
async function recoveryOf(
  a: { id: string; manager: { name: string; status: string } | null; attrs: unknown }, can: boolean, today: string, now = new Date(),
): Promise<RecoveryDto> {
  const [plan, tests, files, backup] = await Promise.all([
    prisma.recoveryPlan.findUnique({
      where: { assetId: a.id },
      include: { owner: { select: { name: true, status: true } }, attachment: { select: { id: true, at: true } } },
    }),
    prisma.recoveryTest.findMany({ where: { assetId: a.id }, orderBy: [{ testedOn: 'desc' }, { createdAt: 'desc' }] }),
    can ? prisma.attachment.findMany({ where: { assetId: a.id }, select: { id: true, filename: true }, orderBy: { at: 'desc' } }) : Promise.resolve([]),
    // 마지막 백업(리뷰 R-291) — 클라우드 연동 · 자원 ID · 백업 조회 권한이 있을 때만(core 의 읽기 창구)
    cloudBackupOfAsset(a.attrs),
  ])
  const rto = (plan?.rto ?? null) as RecoveryTime | null
  const rpo = (plan?.rpo ?? null) as RecoveryPoint | null
  const rows: RecoveryTestDto[] = tests.map((t) => ({
    testedOn: dayOf(t.testedOn)!, minutes: t.minutes, took: recoveryTookText(t.minutes),
    over: rto !== null && recoveryOver(t.minutes, rto), note: t.note,
  }))
  const who = plan?.owner ?? a.manager
  return {
    version: plan?.version ?? null,
    rto, rpo,
    goal: rto ? recoveryGoalText(rto, rpo) : null,
    alternative: plan?.alternative ?? null,
    ownerId: plan?.ownerId ?? null,
    owner: who ? { name: who.name, left: who.status === 'LEFT' } : null,
    doc: plan?.attachment ? { id: plan.attachment.id, at: kstDayOf(plan.attachment.at) ?? '' } : null,
    last: rows[0] ? { ...rows[0], stale: recoveryStale(rows[0].testedOn, today) } : null,
    backup: backup ? { ...backup, over: backup.at !== null && recoveryBackupOver(rpo, backup.at, now) } : null,
    tests: rows,
    docChoices: files,
    can,
  }
}

/** 기능이 꺼졌으면 없는 것과 같다(03-flows 37) — api 404 */
function requireRecovery(ctx: Ctx) {
  if (!recoveryOn(ctx)) throw new NotFound()
}

/** 핵심 자산인가 — 트랜잭션 안에서 다시 본다(점수를 바꾸는 사이에 저장하지 않게) */
async function requireCoreIn(tx: Prisma.TransactionClient, id: string) {
  const a = await tx.asset.findUnique({ where: { id }, select: { ciaA: true, opStatus: true } })
  if (!a) throw new NotFound(id)
  if (!isCoreAsset(a)) throw new Invalid(ko.recovery.notCore)
}

export type RecoveryPlanUpdate = {
  id: string; version: number | null
  rto: string; rpo?: string | null; alternative?: string | null; ownerId?: string | null; attachmentId?: string | null
}

const planFields = (p: { rto: string; rpo: string | null; alternative: string | null; ownerId: string | null; attachmentId: string | null }) => ({
  rto: p.rto, rpo: p.rpo, alternative: p.alternative, ownerId: p.ownerId, attachmentId: p.attachmentId,
})

/**
 * 복구 계획 수정(03-flows 40) — 복구 목표 시간(필수) · 데이터 손실 허용 · 대체 수단 · 복구 담당(비우면 관리 책임자) · 절차 문서(이 자산의 첨부).
 * `recovery_plan` 한 줄을 만들거나 고치고 같은 트랜잭션에 `asset_event` `RECOVERY_PLAN`(before · after = 계획 칸). 낡은 판이면 거절.
 * 권한은 자산 수정(`asset` 수정 또는 그 자산의 관리 책임자) — 화면 · api 두 지점.
 */
export async function updateRecoveryPlan(ctx: Ctx, input: RecoveryPlanUpdate): Promise<void> {
  requireRecovery(ctx)
  const target = await requireWriteOf(ctx, input.id)
  const byManager = asManager(ctx, target)
  const bad = recoveryPlanProblem(input)
  if (bad) throw new Invalid(bad.message)
  const ownerId = input.ownerId || null
  if (ownerId) {
    const p = await getAssignTarget(ctx, ownerId).catch((e) => { if (e instanceof NotFound) return null; throw e })
    if (!p || p.status === 'LEFT') throw new Invalid(ko.recovery.ownerBad)
  }
  const data = {
    rto: input.rto as RecoveryTime, rpo: (input.rpo || null) as RecoveryPoint | null,
    alternative: (input.alternative ?? '').trim() || null, ownerId, attachmentId: input.attachmentId || null, updatedBy: ctx.userId,
  }
  await prisma.$transaction(async (tx) => {
    await requireCoreIn(tx, input.id)
    if (data.attachmentId && !(await tx.attachment.findFirst({ where: { id: data.attachmentId, assetId: input.id }, select: { id: true } }))) {
      throw new Invalid(ko.recovery.docBad)
    }
    const before = await tx.recoveryPlan.findUnique({ where: { assetId: input.id } })
    if ((before?.version ?? null) !== input.version) throw new Conflict(common.stale)
    if (before) {
      const n = await tx.recoveryPlan.updateMany({ where: { assetId: input.id, version: before.version }, data: { ...data, version: { increment: 1 } } })
      if (n.count !== 1) throw new Conflict(common.stale)
    } else {
      await tx.recoveryPlan.create({ data: { assetId: input.id, ...data } })
    }
    await reposIn(tx).event.append({
      assetId: input.id, type: 'RECOVERY_PLAN',
      before: before ? planFields(before) : null, after: { ...planFields(data), ...markOf(byManager, PATH_DETAIL) },
      actorId: ctx.userId, source: 'ui', note: null,
    })
  })
  if (byManager) {
    await reportManagerAction(ctx, { id: target.id, label: labelOf(target), href: `/assets/${target.id}` }, ko.recovery.planReport, PATH_DETAIL)
  }
}

/**
 * 복구 테스트 기록(03-flows 40) — 테스트일(오늘 또는 앞) · 걸린 시간(시간 0~72 · 분 10분 단위) · 개선 사항(목표 밖이면 필수).
 * 복구 계획이 있어야 한다. `recovery_test` 한 줄 + 같은 트랜잭션에 `RECOVERY_TEST`(after = 테스트일 · 걸린 분 · 개선 사항). 고치거나 지우지 않는다.
 */
export async function createRecoveryTest(
  ctx: Ctx, input: { id: string; testedOn: string; hours: number; minutes: number; note?: string | null }, now: Date = new Date(),
): Promise<void> {
  requireRecovery(ctx)
  const target = await requireWriteOf(ctx, input.id)
  const byManager = asManager(ctx, target)
  const note = (input.note ?? '').trim() || null
  await prisma.$transaction(async (tx) => {
    await requireCoreIn(tx, input.id)
    const plan = await tx.recoveryPlan.findUnique({ where: { assetId: input.id }, select: { rto: true } })
    if (!plan) throw new Invalid(ko.recovery.noPlan)
    const bad = recoveryTestProblem({ ...input, note }, kstToday(now), plan.rto as RecoveryTime)
    if (bad) throw new Invalid(bad.message)
    const minutes = recoveryMinutesOf(input.hours, input.minutes)!
    await tx.recoveryTest.create({ data: { assetId: input.id, testedOn: dayToDate(input.testedOn), minutes, note, createdBy: ctx.userId } })
    await reposIn(tx).event.append({
      assetId: input.id, type: 'RECOVERY_TEST', before: null,
      after: { testedOn: input.testedOn, minutes, note, ...markOf(byManager, PATH_DETAIL) },
      actorId: ctx.userId, source: 'ui', note,
    })
  })
  if (byManager) {
    await reportManagerAction(ctx, { id: target.id, label: labelOf(target), href: `/assets/${target.id}` }, ko.recovery.testReport, PATH_DETAIL)
  }
}

/** 즉시 내보내기 "핵심 자산 복구 계획" 한 줄(03-flows 40) — 화면의 말로 이미 바꾼 값. 사람 이름은 내보내기 쪽이 가림을 건다 */
export type RecoveryExportRow = {
  assetNo: string; name: string; classId: string | null
  rto: string; rpo: string; alternative: string; owner: string | null; doc: string
  testedOn: string; took: string; result: string; tests: number
}

/** 핵심 자산 수 — 내보내기 화면 대상 줄 "n건". 기능이 꺼졌거나 자산을 볼 수 없으면 null(줄 없음) */
export async function countRecoveryPlansNow(ctx: Ctx): Promise<number | null> {
  if (!recoveryOn(ctx) || !canReadAsset(ctx)) return null
  return countCoreAssets()
}

/**
 * 핵심 자산 복구 계획 내보내기의 행 — 자산 목록 대상과 같은 판정(자산 조회)으로 핵심 자산 전부, 자산번호 순. `limit` 건까지(부르는 쪽이 넘침을 판정).
 * 절대 규칙 7 — 이 함수가 권한을 다시 본다.
 */
export async function listRecoveryPlansNow(ctx: Ctx, limit: number): Promise<RecoveryExportRow[]> {
  requireRead(ctx)
  requireRecovery(ctx)
  const rows = await prisma.asset.findMany({
    where: CORE_WHERE, orderBy: { assetNo: 'asc' }, take: limit,
    select: {
      assetNo: true, name: true, classId: true, manager: { select: { name: true } },
      recoveryPlan: { include: { owner: { select: { name: true } }, attachment: { select: { filename: true } } } },
      recoveryTests: { select: { testedOn: true, minutes: true } },
    },
  })
  return rows.map((r) => {
    const p = r.recoveryPlan
    const rto = (p?.rto ?? null) as RecoveryTime | null
    const last = latestTest(r.recoveryTests.map((t) => ({ testedOn: dayOf(t.testedOn)!, minutes: t.minutes })))
    return {
      assetNo: r.assetNo, name: r.name, classId: r.classId,
      rto: rto ? ko.recoveryTime[rto]! : '', rpo: p?.rpo ? ko.recoveryPoint[p.rpo]! : '',
      alternative: p?.alternative ?? '', owner: (p?.owner ?? r.manager)?.name ?? null, doc: p?.attachment?.filename ?? '',
      testedOn: last?.testedOn ?? '', took: last ? recoveryTookText(last.minutes) : '',
      result: last && rto ? (recoveryOver(last.minutes, rto) ? ko.recovery.resultOver : ko.recovery.resultIn) : '',
      tests: r.recoveryTests.length,
    }
  })
}

/** 관리 책임자 처리 내역 알림에 적는 말 — 관리 책임자가 하는 동작만(07-permissions "관리 책임자가 맡은 객체에 할 수 있는 것") */
const ACTION_REPORT: Record<Action, string> = {
  ASSIGN: '자산을 할당했습니다', RETURN: '자산 회수를 접수했습니다', WIPE_DONE: '초기화 완료를 기록했습니다',
  REPAIR_IN: '수리 입고를 기록했습니다', REPAIR_OUT: '수리 완료를 기록했습니다', DISPOSE: '자산을 폐기했습니다',
}

// ── 관리 책임자 지정과 이관 확인 (03-flows 21, 03-decisions 8-3, 단계 U-5b) ─────────────────
// 소프트웨어(account)와 같은 흐름이다. 객체 이력은 `asset_event` 의 `MANAGER_CHANGE`(02-data-model `asset.managerId`).

/** 지정 · 취소는 최고 관리자만 — 없는 화면처럼 404 로 답한다(권한 관리와 같다). */
function requireAssignManager(ctx: Ctx) {
  if (!canAssignManager(ctx)) throw new NotFound()
}

type ManagerRow = AssetBrief & { managerPendingId: string | null; opStatus: string }
const MANAGER_ROW = { ...ASSET_BRIEF, managerPendingId: true, opStatus: true } as const

/** 폐기할 때 이관 대기를 취소하는 사유(13-428) */
const REASON_DISPOSED = '자산 폐기'

/** 폐기와 같은 트랜잭션 — 이관 대기가 있으면 비우고 `permission_change(MANAGER · 취소)` 를 남긴다(알림 처리 완료는 `recordManagerChange`). */
async function cancelPendingOnDisposeIn(tx: Prisma.TransactionClient, ctx: Ctx, assetId: string): Promise<void> {
  const row = await managerRowIn(tx, assetId)
  if (!row.managerPendingId) return
  await tx.asset.update({ where: { id: row.id }, data: { managerPendingId: null, version: { increment: 1 } } })
  await recordManagerChange(tx, ctx, {
    object: 'asset', id: row.id, label: labelOf(row), step: 'CANCEL', reason: REASON_DISPOSED,
    before: { managerId: row.managerId, pendingId: row.managerPendingId },
    after: { managerId: row.managerId, pendingId: null },
  })
}

/**
 * 관리 책임자 지정 — **이관 대기 칸에 넣는다.** 받는 사람이 "이관 확인" 을 누르기 전까지 지금 관리 책임자가 그대로 맡는다.
 * `permission_change(MANAGER · 요청)` 를 같은 트랜잭션에 남기고, 커밋 뒤 받는 사람에게 `MANAGER_TRANSFER` 를 보낸다.
 */
/**
 * 그 자산의 배정 창 받는 사람 후보(13-364). 범위 · 검색은 임직원 후보와 같고(13-362), 서약 기록 유무는 그 자산을 배정할 수
 * 있는 사람(`asset` 수정 또는 그 자산의 관리 책임자, 07-permissions 99행)에게만 싣는다. 배정할 수 없는 자산이면 404(절대 규칙 7).
 */
export async function listAssignPeopleToPick(ctx: Ctx, assetId: string, q: string | null): Promise<PersonPickListDto> {
  await requireWriteOf(ctx, assetId)
  return listPeopleToPick(ctx, 'assignable', q, { pledgeHint: true })
}

export async function assignAssetManager(ctx: Ctx, input: { assetId: string; personId: string; reason: string }): Promise<void> {
  requireAssignManager(ctx)
  const reason = managerReasonOf(input.reason)
  const a = await prisma.$transaction(async (tx) => {
    const before = await managerRowIn(tx, input.assetId)
    await requestManagerIn(tx, ctx, before, input.personId, reason)
    return before
  })
  await notifyManagerTransfer(a, input.personId, reason)
}

/** 관리 책임자 칸 · 대기 칸을 함께 읽는다. 없는 자산이면 404 */
async function managerRowIn(tx: Prisma.TransactionClient, assetId: string): Promise<ManagerRow> {
  const row = await tx.asset.findUnique({ where: { id: assetId }, select: MANAGER_ROW })
  if (!row) throw new NotFound(assetId)
  return row
}

/**
 * 지정의 안쪽 — 대기 칸에 받는 사람을 넣고 `permission_change(MANAGER · 요청)` 를 **받은 트랜잭션에** 남긴다. 상세의 "변경"
 * (`assignAssetManager`)과 등록 · 수정 칸(03-flows 21 "자산 등록 · 수정 칸에서 지정할 때", 리뷰 R-53)이 이 하나를 쓴다 — 받을 수
 * 있는 사람 조건 · 이관 확인을 건너뛰지 않는 것이 갈라지지 않게. 권한은 부르는 쪽이 이미 봤다. 알림은 커밋 뒤 `notifyManagerTransfer`.
 */
async function requestManagerIn(tx: Prisma.TransactionClient, ctx: Ctx, before: ManagerRow, personId: string, reason: string): Promise<void> {
  // 폐기한 자산은 맡을 일이 없다(03-flows lifecycle "폐기된 자산은 변경하지 않는다", 13-428)
  if (before.opStatus === 'DISPOSED') throw new Conflict('폐기된 자산은 수정할 수 없습니다.')
  if (before.managerId === personId) throw new Invalid('이미 이 자산의 관리 책임자입니다.')
  if (before.managerPendingId === personId) throw new Invalid('이미 이관을 기다리고 있습니다.')
  await assertManagerCandidate(tx, personId)
  await tx.asset.update({ where: { id: before.id }, data: { managerPendingId: personId, version: { increment: 1 } } })
  await recordManagerChange(tx, ctx, {
    object: 'asset', id: before.id, label: labelOf(before), step: 'REQUEST', reason,
    before: { managerId: before.managerId, pendingId: before.managerPendingId },
    after: { managerId: before.managerId, pendingId: personId },
  })
}

/** 받는 사람에게 `MANAGER_TRANSFER` — 커밋 뒤에만 부른다 */
async function notifyManagerTransfer(a: AssetBrief, personId: string, reason: string): Promise<void> {
  await notify({
    kind: 'MANAGER_TRANSFER',
    href: `/assets/${a.id}`,
    title: `관리 책임 이관 요청 — ${labelOf(a)}`,
    body: `최고 관리자가 회원님을 ${labelOf(a)} 의 관리 책임자로 지정했습니다. 사유: ${reason}\n` +
      '자산 상세의 "관리 책임 이관 요청" 상자에서 확인하면 수정 · 할당 · 회수 · 초기화 완료와 첨부 업로드를 맡습니다.',
    targetId: a.id,
    toPersonIds: [personId],
  })
}

/**
 * 스케줄 작업 `asset-manager-pending`(10분마다, 05-operations, 03-flows 21, 단계 U-8b). **받는 사람이 퇴사(`LEFT`)했으면** 이관 대기
 * 칸(`asset.managerPendingId`)을 비우고 `permission_change(MANAGER · 취소)` 를 시스템으로(`changedBy` 비움 · `source = SYSTEM`, 사유
 * "받는 사람 퇴사") 같은 트랜잭션에 남긴다. 커밋 뒤 최고 관리자 전원에게 알린다. **지금 관리 책임자는 그대로**, 휴직은 거두지 않는다.
 * 자산 하나가 한 트랜잭션이다 — 그 사이 확인 · 거절 · 취소로 대기가 바뀌었으면(받는 사람이 다르면) 건드리지 않는다.
 */
export async function runAssetManagerPendingCleanup(): Promise<{ cancelled: number }> {
  const rows = await prisma.asset.findMany({ where: { managerPendingId: { not: null } }, select: MANAGER_ROW })
  if (rows.length === 0) return { cancelled: 0 }
  const states = await listPersonJobs(SYSTEM_CTX, rows.map((r) => r.managerPendingId!))
  let cancelled = 0
  for (const r of rows.filter((x) => states.get(x.managerPendingId!)?.status === 'LEFT')) {
    const done = await prisma.$transaction(async (tx) => {
      const { count } = await tx.asset.updateMany({
        where: { id: r.id, managerPendingId: r.managerPendingId }, data: { managerPendingId: null, version: { increment: 1 } },
      })
      if (count === 0) return false
      await recordManagerChange(tx, SYSTEM_CTX, {
        object: 'asset', id: r.id, label: labelOf(r), step: 'CANCEL', reason: REASON_RECEIVER_LEFT, system: true,
        before: { managerId: r.managerId, pendingId: r.managerPendingId },
        after: { managerId: r.managerId, pendingId: null },
      })
      return true
    })
    if (!done) continue
    cancelled += 1
    await reportManagerAutoCancel({ id: r.id, label: labelOf(r), href: `/assets/${r.id}` })
  }
  return { cancelled }
}

/** 대기 중인 지정을 거둔다 — 최고 관리자만. `permission_change(MANAGER · 취소)`. */
export async function cancelAssetManagerTransfer(ctx: Ctx, input: { assetId: string; reason: string }): Promise<void> {
  requireAssignManager(ctx)
  const reason = managerReasonOf(input.reason)
  await prisma.$transaction(async (tx) => {
    const before = await tx.asset.findUnique({ where: { id: input.assetId }, select: MANAGER_ROW })
    if (!before) throw new NotFound(input.assetId)
    if (!before.managerPendingId) throw new Conflict('이관을 기다리는 지정이 없습니다.')
    await tx.asset.update({ where: { id: before.id }, data: { managerPendingId: null, version: { increment: 1 } } })
    await recordManagerChange(tx, ctx, {
      object: 'asset', id: before.id, label: labelOf(before), step: 'CANCEL', reason,
      before: { managerId: before.managerId, pendingId: before.managerPendingId },
      after: { managerId: before.managerId, pendingId: null },
    })
  })
}

/** 이관 확인 · 거절의 대상 — 대기 칸이 자기 사람일 때만 있다(그 밖은 404). */
async function pendingFor(tx: Prisma.TransactionClient, ctx: Ctx, assetId: string) {
  const a = await tx.asset.findUnique({ where: { id: assetId }, select: MANAGER_ROW })
  if (!a || !canAcceptManager(ctx, a)) throw new NotFound(assetId)
  return a as ManagerRow & { managerPendingId: string }
}

/**
 * 이관 확인 — 받는 사람만. 대기 칸을 관리 책임자 칸으로 옮기고 비운다. `permission_change(MANAGER · 확인)` 과 객체 이력
 * (`asset_event` 의 `MANAGER_CHANGE` — 전 · 후에 자산 전체를 담는다, 03-flows 6)을 한 트랜잭션에 남긴다(03-flows 21).
 */
export async function confirmAssetManager(ctx: Ctx, input: { assetId: string }): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const a = await pendingFor(tx, ctx, input.assetId)
    // 대기 중에 퇴사했거나 계정이 끊겼으면 맡을 수 없다
    await assertManagerCandidate(tx, a.managerPendingId)
    const { asset, event } = reposIn(tx)
    const snap = await asset.findById(a.id)
    if (!snap) throw new NotFound(a.id)
    await tx.asset.update({
      where: { id: a.id }, data: { managerId: a.managerPendingId, managerPendingId: null, version: { increment: 1 } },
    })
    await recordManagerChange(tx, ctx, {
      object: 'asset', id: a.id, label: labelOf(a), step: 'ACCEPT', reason: '이관 확인',
      before: { managerId: a.managerId, pendingId: a.managerPendingId },
      after: { managerId: a.managerPendingId, pendingId: null },
    })
    await event.append({
      assetId: a.id, type: 'MANAGER_CHANGE',
      before: { ...snap, managerId: a.managerId },
      after: { ...snap, version: snap.version + 1, managerId: a.managerPendingId },
      actorId: ctx.userId, source: 'ui',
    })
  })
}

/** 이관 거절 — 받는 사람만. 대기 칸을 비우고 `permission_change(MANAGER · 거절)`, 커밋 뒤 최고 관리자 전원에게 알린다. */
export async function rejectAssetManager(ctx: Ctx, input: { assetId: string; note?: string | null }): Promise<void> {
  const note = managerReasonOf(input.note, '이관 거절')
  const a = await prisma.$transaction(async (tx) => {
    const a = await pendingFor(tx, ctx, input.assetId)
    await tx.asset.update({ where: { id: a.id }, data: { managerPendingId: null, version: { increment: 1 } } })
    await recordManagerChange(tx, ctx, {
      object: 'asset', id: a.id, label: labelOf(a), step: 'REJECT', reason: note,
      before: { managerId: a.managerId, pendingId: a.managerPendingId },
      after: { managerId: a.managerId, pendingId: null },
    })
    return a
  })
  await reportManagerReject(ctx, { id: a.id, label: labelOf(a), href: `/assets/${a.id}` }, note)
}

/**
 * 사람들이 관리 책임자로 맡은 자산(`managedBy`, 04-architecture). 계정 화면의 "관리 책임자" 칸과 실제 권한
 * 내보내기의 근거가 쓴다. 폐기한 자산은 맡을 일이 없어 뺀다.
 */
export async function listManagedAssets(_ctx: Ctx, personIds: string[]): Promise<Map<string, { id: string; label: string }[]>> {
  const out = new Map<string, { id: string; label: string }[]>()
  if (personIds.length === 0) return out
  const rows = await prisma.asset.findMany({
    where: { managerId: { in: [...new Set(personIds)] }, opStatus: { not: 'DISPOSED' } },
    select: ASSET_BRIEF, orderBy: { assetNo: 'asc' },
  })
  for (const r of rows) out.set(r.managerId!, [...(out.get(r.managerId!) ?? []), { id: r.id, label: labelOf(r) }])
  return out
}

/** 대시보드. 숫자를 누르면 그 필터가 걸린 목록으로 간다 — docs/screens.md. */
/**
 * 대시보드의 자산 상태 막대. 오늘 할 일 카드(분실 자산 · 초기화 필요 · 계약 갱신 · 무상 수리 만료 · 실사 미확인)는 그 일을 가진 모듈의
 * 조각이다(screens.md "대시보드", 단계 U-7) — 이 함수는 상태별 수만 센다.
 */
export async function getDashboard(ctx: Ctx): Promise<DashboardDto> {
  requireRead(ctx)
  const [total, grouped] = await Promise.all([
    prisma.asset.count(),
    prisma.asset.groupBy({ by: ['opStatus'], _count: { _all: true } }),
  ])
  return { total, byStatus: grouped.map((g) => ({ status: g.opStatus as OpStatus, count: g._count._all })) }
}

/**
 * 대시보드 카드 줄의 "하드웨어 자산"(03-decisions 13-102, screens.md "대시보드" 카드 줄). **보유 자산**(폐기 제외)의 수와
 * 대분류별 대수(많은 순 앞 셋 + 나머지). 비용 공개 설정에 묶지 않고 자산 상태 막대(`getDashboard`)와 같은 조회 범위다(절대 규칙 7).
 * 자산은 말단 분류에 붙으므로 말단 → 대분류 이름은 분류의 읽기 창구로 받는다.
 */
export async function getHardwareCount(ctx: Ctx): Promise<HardwareCountDto> {
  requireRead(ctx)
  const [grouped, paths] = await Promise.all([
    prisma.asset.groupBy({ by: ['classId'], where: { opStatus: { not: 'DISPOSED' } }, _count: { _all: true } }),
    listLeafClassPaths(ctx),
  ])
  const topOf = new Map(paths.map((p) => [p.id, p.names[0] ?? ko.noClassName]))
  const rows = grouped.map((g) => ({ name: g.classId ? topOf.get(g.classId) ?? ko.noClassName : ko.noClassName, count: g._count._all }))
  const { top, rest } = topGroups(rows)
  return { total: rows.reduce((s, r) => s + r.count, 0), top, rest }
}

/** 초기화 필요 알림이 다시 가는 간격(03-flows 6 "48시간마다 알림 반복") — 카드의 "반납 뒤 2일 넘음" 도 같은 선이다. */
const WIPE_REMIND_MS = 48 * 60 * 60 * 1000

/**
 * 오늘 할 일의 "초기화 필요" 카드 — 초기화 필요인 자산 수와, 그 가운데 마지막 반납(`RETURN`)이 48시간 넘게 지난 수.
 * 반납 이력이 없는 자산(가져오기로 들어온 것 등)은 넘은 수에 넣지 않는다. 분실로 확정한 자산은 초기화할 기기가 없어 제외하고, 카드가 여는
 * 목록도 같은 조건(`exceptLost`)을 싣는다(13-461 · 리뷰 R-428).
 */
export async function countWipeRequired(ctx: Ctx, now = new Date()): Promise<{ total: number; overdue: number }> {
  requireRead(ctx)
  const rows = await prisma.asset.findMany({
    where: { opStatus: 'WIPE_REQUIRED', ...NOT_LOST_WHERE },
    select: { events: { where: { type: 'RETURN' }, orderBy: { occurredAt: 'desc' }, take: 1, select: { occurredAt: true } } },
  })
  const line = now.getTime() - WIPE_REMIND_MS
  return { total: rows.length, overdue: rows.filter((r) => r.events[0] && r.events[0].occurredAt.getTime() < line).length }
}

// ── 첨부 (03-flows 16, 단계 8) ─────────────────────────
//
// 자산·계약 첨부 모두 여기다 — attachment 는 lifecycle 의 표다. 계약 화면(cost)은 ui.ts 조각을 쓴다.
// 계약 표는 읽지 않는다. 계약이 있는지는 외래키가 본다.

/** 형식 거절 말 — 사유를 나누지 않고 파일 이름만 줄 끝에(13-310 ②) */
export const attachRejected = (filename: string) => `${ATTACHMENT_REJECTED} · ${filename}`

/** 한 파일 10MB(03-flows 16). 본문 상한은 아래 `ATTACHMENT_BODY_MAX_BYTES`(nginx · next.config 와 같은 11MB)다(05-operations). */
export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024

/**
 * 첨부 요청 본문 상한 — 파일 10MB 에 양식 머리를 더한 11MB(03-decisions 13-176 ①). nginx 의 `client_max_body_size 11m`
 * (05-operations) · `next.config.ts` 의 `proxyClientMaxBodySize` 와 같은 값이다. 셋이 같은지는 첨부 api 의 테스트가 본다.
 */
export const ATTACHMENT_BODY_MAX_BYTES = 11 * 1024 * 1024

export type AttachmentTarget = { assetId: string; contractId?: undefined } | { contractId: string; assetId?: undefined }

const targetOf = (t: AttachmentTarget) => ({ assetId: t.assetId ?? null, contractId: t.contractId ?? null })

function toAttachmentDto(a: { id: string; filename: string; size: number; at: Date }): AttachmentDto {
  return { id: a.id, filename: a.filename, size: a.size, at: kstStamp(a.at) }
}

/** 자산 또는 계약의 첨부 목록. 계약 첨부는 비용 권한이 없으면 없는 것과 같다(404). */
export async function listAttachments(ctx: Ctx, target: AttachmentTarget): Promise<AttachmentDto[]> {
  if (!canReadAttachment(ctx, targetOf(target))) throw new NotFound()
  const rows = await prisma.attachment.findMany({
    where: target.assetId ? { assetId: target.assetId } : { contractId: target.contractId },
    orderBy: { at: 'desc' },
  })
  return rows.map(toAttachmentDto)
}

/** 올리기. 파일을 먼저 두고 행을 만든다 — 저장소(S3)는 DB 트랜잭션에 들어오지 않는다. 행을 못 만들면 지운다. */
export async function createAttachment(
  ctx: Ctx,
  input: { target: AttachmentTarget; filename: string; bytes: Uint8Array },
): Promise<{ id: string }> {
  const target = targetOf(input.target)
  // 자산 첨부는 그 자산의 관리 책임자도 올린다 — 자산을 먼저 읽어 정책에 넘긴다(07-permissions, 단계 U-5)
  const asset = target.assetId
    ? await prisma.asset.findUnique({ where: { id: target.assetId }, select: ASSET_BRIEF })
    : undefined
  if (asset === null) throw new NotFound()
  if (!canWriteAttachment(ctx, target, asset)) throw new NotFound()
  const byManager = asset !== undefined && asManager(ctx, asset)
  if (input.bytes.byteLength === 0) throw new Invalid('빈 파일입니다.')
  if (input.bytes.byteLength > ATTACHMENT_MAX_BYTES) throw new Invalid('10MB 까지 받습니다.')
  const filename = cleanFileName(input.filename)
  // 업무 문서 형식만 — 확장자와 파일 앞부분이 함께 맞아야 한다(03-flows 16, 13-310). 사유는 나누지 않는다(우회 단서)
  if (!attachmentKind(filename, input.bytes)) throw new Invalid(attachRejected(filename))
  const id = crypto.randomUUID()
  const fileKey = `attachments/${id}`
  await fileStore().put(fileKey, input.bytes, 'application/octet-stream')
  let out: { id: string }
  try {
    out = await prisma.$transaction(async (tx) => {
      const after = await tx.attachment.create({
        data: { id, ...target, fileKey, filename, size: input.bytes.byteLength, uploadedBy: ctx.userId },
      })
      await writeChangeLog(tx, ctx, {
        entity: 'attachment', entityId: id, type: 'ATTACHMENT_ADD',
        label: filename, action: 'CREATE', after: { ...after, ...markOf(byManager, PATH_ATTACH) },
      })
      return { id }
    })
  } catch (e) {
    await fileStore().delete(fileKey).catch(() => {})
    // 계약이 없으면 외래키가 막는다 — 없는 것과 같다
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2003') throw new NotFound()
    throw e
  }
  // 관리 책임자 자격으로 올렸으면 최고 관리자에게 알린다 — 커밋 뒤(03-flows 21 "보고")
  if (byManager && asset) await reportManagerAction(ctx, { id: asset.id, label: labelOf(asset), href: `/assets/${asset.id}` }, `첨부를 올렸습니다 — ${filename}`, PATH_ATTACH)
  return out
}

/**
 * 지우기. 행과 이력을 한 트랜잭션에서 먼저, 파일은 그 뒤(03-flows 16). 파일을 먼저 지웠는데
 * 트랜잭션이 실패하면 사용자가 지우지 않은 첨부가 사라진다. 남은 바이트는 경고로만 남긴다.
 */
export async function deleteAttachment(ctx: Ctx, input: { id: string }): Promise<void> {
  const before = await prisma.attachment.findUnique({ where: { id: input.id } })
  // 지우기는 올리기와 따로 본다 — `asset` · `cost` 삭제. 관리 책임자는 지우지 않는다(05-questions U5-3)
  if (!before || !canDeleteAttachment(ctx, before)) throw new NotFound()
  await prisma.$transaction(async (tx) => {
    const r = await tx.attachment.deleteMany({ where: { id: before.id } })
    if (r.count === 0) throw new NotFound()
    await writeChangeLog(tx, ctx, {
      entity: 'attachment', entityId: before.id, type: 'ATTACHMENT_DELETE',
      label: before.filename, action: 'DELETE', before,
    })
  })
  await fileStore().delete(before.fileKey).catch((e) => {
    log.warn({ attachmentId: before.id, ...errFields(e) }, '첨부 행은 삭제했으나 파일을 삭제하지 못했다')
  })
}

/**
 * 내려받기 — 절대 규칙 7 의 "첨부 다운로드" 지점. **첨부 행을 읽어 정책을 묻고, 그다음에 파일을
 * 읽는다**(07-permissions "내려받기 지점"). 권한이 없으면 없는 것과 같다.
 */
export async function getAttachmentFile(ctx: Ctx, id: string): Promise<{ filename: string; bytes: Uint8Array }> {
  const a = await prisma.attachment.findUnique({ where: { id } })
  if (!a || !canReadAttachment(ctx, a)) throw new NotFound()
  const bytes = await fileStore().get(a.fileKey)
  if (!bytes) throw new NotFound()
  return { filename: a.filename, bytes }
}

// ── 일일 작업 (05-operations "스케줄 작업") ─────────────────

/** 알림 본문에 적는 자산의 상한. 넘으면 "외 N대" 로 줄인다 — 만료 알림과 같은 수다. */
const REMIND_LIST_MAX = 20

/**
 * 초기화 필요 알림 — 48시간마다(03-flows 6). 작업은 매일 09:00 에 깨어나고, 1970-01-01 부터 센
 * 한국 날짜가 **짝수인 날에만** 알림을 만든다(05-operations "초기화 필요 알림의 48시간마다").
 * 같은 날 다시 돌면 `dedupeKey` 가 막는다. 초기화가 필요한 자산이 없으면 만들지 않는다.
 */
export async function runWipeRequiredReminder(
  now = new Date(),
): Promise<{ due: boolean; pending: number; notified: boolean }> {
  const today = kstToday(now)
  if (dayIndex(today) % 2 !== 0) return { due: false, pending: 0, notified: false }

  // 분실로 확정한 자산은 제외한다 — 오늘 할 일 카드와 같은 조건(13-461 · 리뷰 R-428)
  const rows = await prisma.asset.findMany({
    where: { opStatus: 'WIPE_REQUIRED', ...NOT_LOST_WHERE },
    orderBy: { assetNo: 'asc' },
    select: { assetNo: true, name: true },
  })
  if (rows.length === 0) {
    // 남은 자산이 없다 — 다른 길(CSV 가져오기 등)로 0이 된 날도 지난 알림을 처리 완료로 바꾼다(03-flows 17)
    await prisma.$transaction((tx) => resolveNotices(tx, 'WIPE_REQUIRED', null, now))
    return { due: true, pending: 0, notified: false }
  }

  // 보낸 글 그대로 남으므로 여기서 완성한다(02-data-model). **사용자 이름은 적지 않는다** — 초기화 완료
  // 전까지 사용자가 남아 있지만, 알림 본문은 1년 남는다. 자산번호로 자산 화면에서 찾으면 된다.
  const lines = rows.slice(0, REMIND_LIST_MAX).map((a) => `  · ${a.assetNo} ${a.name}`)
  if (rows.length > REMIND_LIST_MAX) lines.push(`  ${ko.wipeRemindMore(rows.length - REMIND_LIST_MAX)}`)
  const id = await notify({
    kind: 'WIPE_REQUIRED',
    href: '/assets?status=WIPE_REQUIRED&exceptLost=1',
    dedupeKey: `WIPE_REQUIRED:${today}`,
    title: ko.wipeRemindTitle(rows.length),
    body: [ko.wipeRemindHead(showDate(today)), '', ...lines].join('\n'),
  })
  return { due: true, pending: rows.length, notified: id !== null }
}

/** `asset_event` 의 보관 기간(02-data-model "보관 3년"). */
const EVENT_RETAIN_YEARS = 3

/**
 * 보관 기간 정리 — `asset_event` 3년(05-operations "보관 기간 정리 작업"). 오늘(한국 날짜)에서 3년 전
 * 같은 날의 00:00 보다 이른 이력을 한 번에 지우고, 지운 사실을 `change_log` 에 한 줄 남긴다.
 * 그날 다시 돌면 기준이 같아 지울 것이 없고, 지운 것이 없으면 남기지 않는다.
 * 말일 시점 되살리기(reads 의 `listAssetsAsOf`)는 이력이 지워진 경우를 이미 받는다.
 */
export async function runAssetEventCleanup(now = new Date()): Promise<{ deleted: number; before: string }> {
  const before = shiftDayYears(kstToday(now), -EVENT_RETAIN_YEARS)
  const deleted = await prisma.$transaction(async (tx) => {
    // 앱 역할은 기록 표를 지울 수 없다 — 소유 역할의 정리 함수로만(13-268, 리뷰 R-218)
    const r = { count: await purgeLogBefore(tx, 'asset_event', kstDayStart(before)) }
    if (r.count === 0) return 0
    await writeSystemChangeLog(tx, {
      entity: 'asset_event', entityId: before, type: 'ASSET_EVENT_PURGE',
      label: `자산 이력 ${r.count}건 삭제 — ${before} 이전(보관 ${EVENT_RETAIN_YEARS}년)`,
      action: 'DELETE', before: { count: r.count, before },
    })
    return r.count
  })
  return { deleted, before }
}

// ── 임직원 상세의 보유 자산 (단계 U-8) ──────────────────

/**
 * 그 사람이 쓰는 자산 가운데 내게 보이는 것(폐기 제외) — 조각과 탭 건수가 **같은 판정**을 지나게 한 곳에 둔다(04-architecture
 * "조각을 탭으로"). 사용자 이름이 그 사람에 대해 보이면 다, 아니면 내가 관리 책임자인 자산만. 보일 것이 없으면 `null`.
 */
async function visiblePersonAssets(ctx: Ctx, personId: string) {
  requireRead(ctx)
  const seeAll = canSeeField(ctx, fields.holder, { holderId: personId })
  const assets = await prisma.asset.findMany({
    where: { holderId: personId, opStatus: { not: 'DISPOSED' } },
    select: { id: true, assetNo: true, name: true, managerId: true, opStatus: true, incidentStatus: true, repairAfterReturn: true },
    orderBy: { assetNo: 'asc' },
  })
  const shown = seeAll ? assets : assets.filter((a) => canSeeField(ctx, fields.holder, { holderId: personId, managerId: a.managerId }))
  return !seeAll && shown.length === 0 ? null : shown
}

/** 분류 상세에 보이는 최근 자산 수(03-decisions 13-45) */
const CLASS_RECENT = 10

/**
 * 분류 상세의 "이 분류의 자산"(조각 `class.detail`, screens "분류", 03-decisions 13-45) — 그 분류와 하위 분류에 붙은 자산 가운데
 * 폐기를 뺀 **최근 등록 10건**과 전체 수. 자산 목록과 같은 조회 권한이고, 사용자 이름은 자산 목록의 줄과 같은 판정(`holderOf`)이다.
 * 하위 분류는 `classification.reads` 가 준다 — 자산은 말단에만 붙는다.
 */
export async function listClassAssets(ctx: Ctx, classId: string): Promise<ClassAssetsDto> {
  requireRead(ctx)
  const leafIds = await listLeafIdsUnder(ctx, classId)
  const w: Prisma.AssetWhereInput = { classId: { in: leafIds }, opStatus: { not: 'DISPOSED' } }
  const [total, rows] = await Promise.all([
    prisma.asset.count({ where: w }),
    prisma.asset.findMany({
      where: w, include: ROW_INCLUDE, orderBy: [{ createdAt: 'desc' }, { assetNo: 'asc' }], take: CLASS_RECENT,
    }),
  ])
  return {
    total, leafIds,
    rows: rows.map((r) => ({ id: r.id, assetNo: r.assetNo, name: r.name, ...pickName(holderOf(ctx, r)), opStatus: r.opStatus as OpStatus })),
  }
}

/**
 * 퇴사 정리 상자의 "회수할 자산"(조각 `person.leave`, screens "임직원 상세", 03-decisions 13-161 · 리뷰 R-68). 그 사람이 사용자인 자산 가운데
 * **퇴사를 막는 것**(사용 중 · 수리 중, 13-155)만 — 보유 자산 탭과 같은 조회 권한 · 정보 공개 범위(`asset.holder`)를 지난다. 줄의 "회수 접수" 는
 * 그 자산을 회수할 수 있을 때만 싣는다(`canWriteAsset` — api 가 같은 판정을 다시 한다). 보일 것이 없으면 `null`(조각째 없다).
 */
export async function listLeaveAssets(ctx: Ctx, personId: string): Promise<LeaveAssetDto[] | null> {
  const shown = await visiblePersonAssets(ctx, personId)
  if (shown === null) return null
  return leaveAssetsOf(shown.map((a) => ({ ...a, opStatus: a.opStatus as OpStatus, incidentStatus: a.incidentStatus as IncidentStatus }))).map((a) => ({
    id: a.id, assetNo: a.assetNo, name: a.name, opStatus: a.opStatus as LeaveAssetDto['opStatus'],
    ...(a.send === null ? { lost: true as const } : canWriteAsset(ctx, { managerId: a.managerId }) ? { send: a.send } : {}),
  }))
}

/** 임직원 상세 탭 "보유 자산 n" 의 건수(03-decisions 13-22). 조각과 같은 판정 — 조각이 그려지지 않을 사람에게는 `null` */
export async function countPersonAssets(ctx: Ctx, personId: string): Promise<number | null> {
  const shown = await visiblePersonAssets(ctx, personId)
  return shown === null ? null : shown.length
}

/**
 * 임직원 상세의 "보유 자산" 조각(screens/directory "임직원 상세", 05-questions U8-4 (가) · 03-decisions 13-394 ① · 리뷰 R-339). 그 사람이 쓰는
 * 자산(폐기 제외)과 할당일 · 운영 상태. **사람으로 거른 자산 목록이라 자산 사용자(`asset.holder`)를 드러낸다** — 그 사람에 대해 사용자 이름이
 * 보이면 다 보이고(본인 · 관리 권한 · 공개), 아니면 내가 관리 책임자인 자산만 보인다. 보일 것이 없으면 `null` — 조각을 그리지 않는다.
 * 사용 중이고 그 자산을 수정할 수 있으면 줄에 `returnable`(줄 끝 [회수 접수]). `canAssign` 은 [자산 할당] 구획을 그릴지다.
 */
export async function getPersonAssets(ctx: Ctx, personId: string): Promise<PersonAssetsDto | null> {
  const shown = await visiblePersonAssets(ctx, personId)
  if (shown === null) return null
  // 할당일 — 그 자산의 가장 최근 할당 이력(지금 사용자에게 준 것)
  const events = shown.length === 0 ? [] : await prisma.assetEvent.findMany({
    where: { assetId: { in: shown.map((a) => a.id) }, type: 'ASSIGN' },
    orderBy: [{ occurredAt: 'desc' }, { seq: 'desc' }],
    select: { assetId: true, occurredAt: true },
  })
  const assignedAt = new Map<string, Date>()
  for (const e of events) if (!assignedAt.has(e.assetId)) assignedAt.set(e.assetId, e.occurredAt)
  const rows = shown.map((a) => {
    const at = assignedAt.get(a.id)
    const opStatus = a.opStatus as PersonAssetsDto['rows'][number]['opStatus']
    const returnable = opStatus === 'IN_USE' && canWriteAsset(ctx, { managerId: a.managerId })
    // 본인 상세에서 [회수 접수] 가 없는 줄은 위 층 모듈의 동작(사고 신고) 하나 — 버튼은 한 줄에 하나다(13-408 ②)
    const act = returnable ? undefined
      : personAssetActionsOf(ctx, { id: a.id, holderId: personId, opStatus: a.opStatus, incidentStatus: a.incidentStatus })[0]
    return {
      id: a.id, assetNo: a.assetNo, name: a.name, assignedOn: at ? kstToday(at) : null, opStatus,
      ...(returnable ? { returnable: true as const } : {}),
      ...(act ? { act } : {}),
    }
  })
  return { rows, canAssign: await canAssignTo(ctx, personId) }
}

/**
 * [자산 할당] 후보의 조건(03-flows lifecycle 6 "할당 · 회수를 시작하는 화면", 13-394 ①) — 재고 · 사고 상태 없음 · 보조저장매체 분류(물려받은 것
 * 까지) 제외, 그리고 보는 사람이 수정할 수 있는 자산(`asset` 수정이면 전부, 아니면 내가 관리 책임자인 것). 둘 다 아니면 `null`(후보 0건).
 * 분류가 없는 자산은 보조저장매체가 아니다 — `notIn` 만 쓰면 NULL 이 빠지므로 OR 로 둔다.
 */
async function assignableWhere(ctx: Ctx): Promise<Prisma.AssetWhereInput | null> {
  const all = canWriteAsset(ctx, NO_MANAGER)
  if (!all && ctx.personId === null) return null
  const removable = await listRemovableClassIds(ctx)
  return {
    opStatus: 'IN_STOCK', incidentStatus: 'NONE',
    ...(removable.length > 0 ? { OR: [{ classId: null }, { classId: { notIn: removable } }] } : {}),
    ...(all ? {} : { managerId: ctx.personId }),
  }
}

/**
 * [자산 할당] 구획을 그릴지(13-394 ①) — 퇴사하지 않은 사람이고, 보는 사람이 `asset` 수정 권한을 가졌거나 관리하는 후보 자산이 하나라도 있을 때.
 * `asset` 수정이면 재고 0건이어도 구획을 그린다(펼치면 빈 상태 한 줄).
 */
async function canAssignTo(ctx: Ctx, personId: string): Promise<boolean> {
  const where = await assignableWhere(ctx)
  if (where === null) return false
  if ((await getPersonStatus(ctx, personId)) === 'LEFT') return false
  if (canWriteAsset(ctx, NO_MANAGER)) return true
  return (await prisma.asset.count({ where })) > 0
}

/** [자산 할당] 후보 목록의 줄 수(screens/directory "자산 할당") */
const ASSIGNABLE_LIMIT = 20

/**
 * 임직원 상세 [자산 할당] 의 후보(13-394 ① · 리뷰 R-339, `GET /api/lifecycle/people/[id]/assignable?q=`). 조건은 `assignableWhere`, 검색어는
 * 자산번호 · 이름 · 분류 이름(대소문자 무시). 자산번호 순 최대 20줄과 전체 건수. 그 사람이 없으면 404, 퇴사했거나 권한이 없으면 0건이다.
 * 저장은 자산마다 동작 api(`runAction`)가 다시 판정한다 — 조회 뒤 상태가 바뀐 자산은 거기서 거절된다.
 */
export async function listAssignableAssets(ctx: Ctx, personId: string, q: string | null): Promise<AssignableAssetListDto> {
  // 임직원 상세를 열 수 있는 사람만(07-permissions — 지금은 누구나). 후보는 권한에 따라 0건이 된다
  if (!canReadDirectory(ctx)) throw new NotFound()
  const status = await getPersonStatus(ctx, personId)
  const base = await assignableWhere(ctx)
  if (base === null || status === 'LEFT') return { rows: [], total: 0 }
  const term = q?.trim() ?? ''
  const where: Prisma.AssetWhereInput = term
    ? {
        AND: [base, {
          OR: [
            { assetNo: partText(term) },
            { name: partText(term) },
            { class: { name: partText(term) } },
          ],
        }],
      }
    : base
  const [total, rows] = await Promise.all([
    prisma.asset.count({ where }),
    prisma.asset.findMany({
      where, orderBy: { assetNo: 'asc' }, take: ASSIGNABLE_LIMIT,
      select: { id: true, assetNo: true, name: true, class: { select: { name: true } } },
    }),
  ])
  return { total, rows: rows.map((r) => ({ id: r.id, assetNo: r.assetNo, name: r.name, className: r.class?.name ?? null })) }
}

/** 일괄 등록이 고를 수 있는 분류 — 속성 `resource_id`(자원 ID)가 있는 말단 분류(03-flows 23 · 31). 보통 "클라우드" 하나 */
export async function listCloudClasses(ctx: Ctx): Promise<{ id: string; label: string }[]> {
  if (!canRegisterAsset(ctx)) return []
  const out: { id: string; label: string }[] = []
  for (const c of await listLeafClasses(ctx)) {
    const defs = await listResolvedAttrDefs(ctx, c.id)
    if (!defs.some((d) => d.key === RESOURCE_ID_KEY)) continue
    const path = await getClassPath(ctx, c.id)
    out.push({ id: c.id, label: path.names.join(' > ') })
  }
  return out
}

/** 한 번에 등록하는 자원 수의 상한 — 한 트랜잭션이 너무 길어지지 않게 */
export const CLOUD_REGISTER_MAX = 200

/**
 * 클라우드 목록 대조 결과의 "일괄 등록"(03-flows 31 · 13-280 ①) — 고른 자원을 그 분류의 자산으로 등록한다. 자원 ID · 제공자 · 계정 ·
 * 리전 · 자원 종류를 그 분류에 있는 속성에만 채운다. 이름은 `Name` 태그, 없으면 자원 ID. 재고로 등록(`registerAsset` 과 같은 규칙) —
 * 이미 원장에 있는 자원은 건너뛴다. 등록 · 이력 · 위 층 연결이 한 트랜잭션이다(절대 규칙 6)
 */
export async function registerCloudAssets(ctx: Ctx, input: { classId: string; resourceIds: string[] }): Promise<{ created: number }> {
  requireRegister(ctx)
  const provider = cloudProviderOf(process.env.CLOUD_PROVIDER)
  if (!provider) throw new NotFound()
  if (input.resourceIds.length === 0) throw new Invalid('등록할 자원을 선택하십시오.')
  if (input.resourceIds.length > CLOUD_REGISTER_MAX) throw new Invalid(`한 번에 ${CLOUD_REGISTER_MAX}개까지 등록합니다.`)
  const classes = await listCloudClasses(ctx)
  if (!classes.some((c) => c.id === input.classId)) throw new Invalid('자원 ID 속성이 있는 분류를 선택하십시오.')
  const defs = await listResolvedAttrDefs(ctx, input.classId)
  const keys = new Set(defs.map((d) => d.key))
  const providerDef = defs.find((d) => d.key === 'provider')
  const items = await cloudRegisterItems(input.resourceIds)
  if (items.length === 0) throw new Conflict('선택한 자원은 이미 등록되어 있습니다.')

  const label = CLOUD_PROVIDER_LABEL[provider]
  const attrsOf = (i: (typeof items)[number]): Record<string, unknown> => {
    const a: Record<string, unknown> = { [RESOURCE_ID_KEY]: i.resourceId }
    // 선택 칸이면 선택지에 있을 때만(03-flows 23 "AWS · GCP · Azure · 기타")
    if (keys.has('provider') && (providerDef?.type !== 'select' || providerDef.options?.includes(label))) a.provider = label
    if (keys.has('cloud_account') && i.accountId) a.cloud_account = i.accountId
    if (keys.has('region')) a.region = i.region
    if (keys.has('resource_type')) a.resource_type = i.resourceType
    return a
  }
  // 속성 값 검사는 하나씩 — 필수 칸이 빈 분류면 여기서 막힌다(등록 화면과 같은 검사)
  for (const i of items) await assertClassAndAttrs(ctx, input.classId, attrsOf(i))
  const classCode = await getClassCode(ctx, input.classId)

  const created = await prisma.$transaction(async (tx) => {
    const { asset, event, assetNo } = reposIn(tx)
    let n = 0
    for (const i of items) {
      const made = await asset.create({
        assetNo: await assetNo.issue(classCode),
        serial: null,
        name: i.name,
        classId: input.classId,
        attrs: attrsOf(i),
        opStatus: 'IN_STOCK', incidentStatus: 'NONE', auditUnchecked: false, holderId: null,
        cia: STOCK_CIA, ciaSource: 'INHERITED', inheritedFrom: null,
        warrantyUntil: null, eolUntil: null, model: null, osProduct: null, osRelease: null, osEdition: null,
      })
      await event.append({ assetId: made.id, type: 'REGISTER', before: null, after: made, actorId: ctx.userId, source: 'ui' })
      await runCreateHooks('asset', tx, ctx, made.id, undefined)
      n++
    }
    return n
  }, { timeout: 120_000 })
  return { created }
}

/**
 * 클라우드 목록 대조 결과의 연결 후보 [연결](03-flows 31 "연결" · 03-decisions 13-313 · 리뷰 R-265) — 이미 등록한 자산의 속성 `resource_id` 를
 * 자원 ID 로 채운다. 결과 화면을 볼 수 있고(자산 등록) 그 자산을 수정할 수 있는 사람만. 같은 트랜잭션에서 후보 조건을 다시 보고(그 사이
 * 바뀌었으면 거절) 수정 이력(`FIELD_CHANGE`) 한 건을 남긴다(절대 규칙 6). 관리 책임자 자격으로 했으면 커밋 뒤 보고한다(수정과 같다)
 */
export async function linkCloudAsset(ctx: Ctx, input: { resourceId: string; assetId: string }): Promise<void> {
  requireRegister(ctx)
  const provider = cloudProviderOf(process.env.CLOUD_PROVIDER)
  if (!provider) throw new NotFound()
  const target = await requireWriteOf(ctx, input.assetId)
  const byManager = asManager(ctx, target)
  await prisma.$transaction(async (tx) => {
    const { asset, event } = reposIn(tx)
    const before = await asset.findById(input.assetId)
    if (!before) throw new NotFound(input.assetId)
    if (!(await cloudLinkFits(tx, provider, input.resourceId, input.assetId))) {
      throw new Conflict(ko.cloudLinkStale)
    }
    const after = { ...before, attrs: { ...(before.attrs ?? {}), [RESOURCE_ID_KEY]: input.resourceId } }
    await asset.save(after)
    await event.append({
      assetId: input.assetId, type: 'FIELD_CHANGE', before,
      after: { ...after, version: before.version + 1, ...markOf(byManager, PATH_DETAIL) },
      actorId: ctx.userId, source: 'ui',
    })
  })
  if (byManager) {
    await reportManagerAction(ctx, { id: target.id, label: labelOf(target), href: `/assets/${target.id}` }, '자산 정보를 수정했습니다', PATH_DETAIL)
  }
}

/** 연결 후보 확인 창의 "다른 자원"(03-flows 31) — 그 짝을 다시 후보로 보이지 않는다. 결과 화면을 볼 수 있는 사람(자산 등록)만, 이력 없음 */
export async function dismissCloudAssetLink(ctx: Ctx, input: { resourceId: string; assetId: string }): Promise<void> {
  requireRegister(ctx)
  if (!cloudProviderOf(process.env.CLOUD_PROVIDER)) throw new NotFound()
  requireRead(ctx)
  if (!(await prisma.asset.count({ where: { id: input.assetId } }))) throw new NotFound(input.assetId)
  await dismissCloudLink(input.resourceId, input.assetId)
}

// ── 외부 공개 서버(03-flows 42 · 03-decisions 13-319 · 리뷰 R-271) ──────────────────────────────
// 판정 · 후보 표는 core 의 것(core/app/asset/public). 이 모듈은 목록 태그 · 후보 줄 · 상세 근거 줄 · 확인/아님 저장 · 정기 점검 건수를 맡는다.
// 기능 `public-servers`(보안과 심사)가 꺼지면 태그 · 줄 · 칸이 모두 없고 api 는 404.

const publicOn = (ctx: Ctx) => isFeatureOn(ctx.features, 'public-servers')

function tagOf(m: PublicMark | undefined): PublicTagDto | null {
  if (!m || !m.exposed) return null
  return { wide: m.wide, why: m.source === 'CONFIRMED' ? 'CONFIRMED' : m.kind ?? 'EC2' }
}

function markDtoOf(m: PublicMark | undefined): PublicMarkDto | null {
  if (!m) return null
  return { wide: m.wide, why: m.source === 'CONFIRMED' ? 'CONFIRMED' : m.kind ?? 'EC2', exposed: m.exposed, address: m.address, ports: m.ports, at: m.at.toISOString() }
}

/** 공개 후보 대기 수 — 목록 머리 "공개 후보 n"(기능이 꺼지면 0) */
export async function countPendingPublicCandidates(ctx: Ctx): Promise<number> {
  requireRead(ctx)
  if (!publicOn(ctx)) return 0
  return [...(await pendingCandidatesOf()).values()].reduce((n, ips) => n + ips.length, 0)
}

/**
 * 외부 공개 후보 확인 · 아님(03-flows 42 "확인 · 아님"). 권한은 자산 수정(`asset` 수정 또는 관리 책임자) — 화면 · api 두 지점.
 * 대기 줄이 아니면(다른 사람이 먼저 답함) 충돌. 같은 트랜잭션에 `PUBLIC_CANDIDATE` 이력
 */
async function answerCandidate(ctx: Ctx, input: { id: string; ip: string }, confirm: boolean): Promise<void> {
  if (!publicOn(ctx)) throw new NotFound()
  await requireWriteOf(ctx, input.id)
  if ((await prisma.asset.findUnique({ where: { id: input.id }, select: { opStatus: true } }))?.opStatus === 'DISPOSED') throw new NotFound(input.id)
  const ok = await prisma.$transaction((tx) => decideCandidateIn(tx, { assetId: input.id, ip: input.ip, confirm, userId: ctx.userId }))
  if (!ok) throw new Conflict(publicText.candidateGone)
}

/** 외부 공개 후보 "확인" — 태그가 붙는다 */
export const confirmPublicCandidate = (ctx: Ctx, input: { id: string; ip: string }) => answerCandidate(ctx, input, true)

/** 외부 공개 후보 "아님" — 줄이 사라지고 같은 IP 는 다시 올리지 않는다 */
export const dismissPublicCandidate = (ctx: Ctx, input: { id: string; ip: string }) => answerCandidate(ctx, input, false)

/** 정기 점검 "공개 서버 점검" 완료 때 남길 건수(03-flows 26 · 13-319 ④) — 외부 공개 자산 · 관리 포트 열림. 받은 tx 로만 */
export async function countPublicServersTx(tx: Prisma.TransactionClient): Promise<{ servers: number; wide: number }> {
  return publicServerCountsIn(tx)
}

/** 외부 공개 자산 수 — 정기 점검 대상이 있는가(13-319 ④ "대상 없음") */
export async function countPublicServers(): Promise<number> {
  return (await publicAssetIds()).length
}

// ── 무선 AP 약한 설정 · 비인가 무선 점검(03-flows 26 "무선 AP · 비인가 무선 점검 줄", 03-decisions 13-320 · 리뷰 R-272) ──
// 무선 AP = 속성 `wifi_encryption`(암호화 방식)을 가진 분류(물려받음 포함)의 폐기하지 않은 자산.

const wirelessOn = (ctx: Ctx) => isFeatureOn(ctx.features, 'wireless-check')
const attrsOf = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? v : {}) as Record<string, unknown>

/** 무선 AP 분류 id — 물려받은 분류까지 */
async function wirelessClassIds(): Promise<string[]> {
  return listClassIdsWithAttrIn(WIFI_ENCRYPTION_KEY)
}

/** 무선 AP 분류 수(04-architecture `checkTargets`, 13-326 ①) — 0 이면 정기 점검 "대상 없음" · "표시" 칸에 "약한 설정" 값 없음 */
export async function countWirelessClasses(): Promise<number> {
  return (await wirelessClassIds()).length
}

/** 무선 AP(폐기 제외)의 속성 — **받은 tx 로만 읽는다** */
async function wirelessAssetsTx(tx: Prisma.TransactionClient): Promise<{ id: string; attrs: Record<string, unknown> }[]> {
  const classIds = await listClassIdsWithAttrIn(WIFI_ENCRYPTION_KEY, tx)
  if (classIds.length === 0) return []
  const rows = await tx.asset.findMany({ where: { classId: { in: classIds }, opStatus: { not: 'DISPOSED' } }, select: { id: true, attrs: true } })
  return rows.map((r) => ({ id: r.id, attrs: attrsOf(r.attrs) }))
}

/** 정기 점검 "비인가 무선 점검" 완료 창 표 · 완료 때 남길 건수(04-architecture `checkCounts`) — 무선 AP · 약한 설정 수와 업무 · 외부인별 수. 받은 tx 로만 */
export async function countWirelessTx(tx: Prisma.TransactionClient) {
  return wirelessCountsOf((await wirelessAssetsTx(tx)).map((r) => r.attrs))
}

/** "표시: 약한 설정" 의 자산 id(03-flows 26) */
async function weakAssetIds(): Promise<string[]> {
  return (await wirelessAssetsTx(prisma as unknown as Prisma.TransactionClient)).filter((r) => weakAttrKeys(r.attrs).length > 0).map((r) => r.id)
}

// ── 보안시스템 정책 검토(03-flows 26 · 03-decisions 13-314 · 리뷰 R-266) ──────────────────────

/**
 * 정기 점검 "보안시스템 정책 검토" 의 대상 자산 줄 — 보안시스템 표시 분류(물려받은 것까지)의 폐기하지 않은 자산, 자산번호 순
 * (04-architecture `checkItems`). **받은 tx 로만 읽는다** — 저장 때 같은 트랜잭션에서 다시 읽어 화면이 보낸 줄과 맞춘다.
 */
export async function listSecuritySystemItemsTx(tx: Prisma.TransactionClient): Promise<{ assetId: string; assetNo: string; name: string }[]> {
  const classIds = await listSecuritySystemClassIdsIn(tx)
  if (classIds.length === 0) return []
  const rows = await tx.asset.findMany({
    where: { classId: { in: classIds }, opStatus: { not: 'DISPOSED' } },
    select: { id: true, assetNo: true, name: true }, orderBy: { assetNo: 'asc' },
  })
  return rows.map((r) => ({ assetId: r.id, assetNo: r.assetNo, name: r.name }))
}

/** 정기 점검 "보안시스템 정책 검토" 의 대상 자산 수(04-architecture `checkTargets`, 13-326 ①) — 슬롯은 있고 없음만 돌려준다 */
export async function countSecuritySystemAssets(): Promise<number> {
  return (await listSecuritySystemItemsTx(prisma as unknown as Prisma.TransactionClient)).length
}

// ── 보호설비 점검(03-flows 26 "보호설비 점검 줄", 03-decisions 13-317 · 리뷰 R-269) ──
// 대상 = 속성 `inspect_cycle` 을 가진 분류(물려받음 포함)의 폐기하지 않은 자산 가운데 점검 주기 값이 있는 것.

/** 점검 주기를 적은 보호설비(폐기 제외) — **받은 tx 로만 읽는다**. 자산번호 순 */
async function protectiveAssetsTx(tx: Prisma.TransactionClient) {
  const classIds = await listClassIdsWithAttrIn(INSPECT_CYCLE_KEY, tx)
  if (classIds.length === 0) return []
  const rows = await tx.asset.findMany({
    where: { classId: { in: classIds }, opStatus: { not: 'DISPOSED' } },
    select: { id: true, assetNo: true, name: true, attrs: true }, orderBy: { assetNo: 'asc' },
  })
  return rows.flatMap((r) => {
    const attrs = (r.attrs && typeof r.attrs === 'object' ? r.attrs : {}) as Record<string, unknown>
    const cycle = attrs[INSPECT_CYCLE_KEY]
    return typeof cycle === 'string' && cycle.trim() !== '' ? [{ ...r, attrs, cycle }] : []
  })
}

/**
 * 정기 점검 "보호설비 점검" 완료 창 줄 — 이번 분기에 점검 주기가 돌아온 설비만(04-architecture `checkItems`). 종류 칸 title 은 점검 주기.
 * **받은 tx 로만 읽는다** — 저장 때 같은 트랜잭션에서 다시 읽어 화면이 보낸 줄과 맞춘다
 */
export async function listProtectiveItemsTx(tx: Prisma.TransactionClient, today: string): Promise<CheckItem[]> {
  return (await protectiveAssetsTx(tx)).filter((r) => isInspectDue(r.attrs, today)).map((r) => {
    const kind = r.attrs[EQUIP_KIND_KEY]
    return {
      assetId: r.id, assetNo: r.assetNo, name: r.name,
      kind: typeof kind === 'string' && kind.trim() !== '' ? kind : '—',
      kindTitle: common.checks.protectiveTable.cycleTitle(r.cycle),
    }
  })
}

/** 점검 주기를 적은 보호설비 수(04-architecture `checkTargets`, 13-326 ①) — 슬롯은 있고 없음만 돌려준다 */
export async function countProtectiveAssets(): Promise<number> {
  return (await protectiveAssetsTx(prisma as unknown as Prisma.TransactionClient)).length
}

/**
 * 보호설비 점검 완료 뒤 같은 트랜잭션에서 그 설비의 마지막 점검일을 완료일로(04-architecture `checkDone`, 13-317 ②). **받은 tx 로만 쓴다**.
 * 변경 이력은 정기 점검 한 줄(`after.items`)이 맡는다 — 자산마다 줄을 더하지 않는다(03-flows 26)
 */
export async function updateInspectedTx(tx: Prisma.TransactionClient, items: readonly CheckItem[], day: string): Promise<void> {
  for (const it of items) {
    const row = await tx.asset.findUnique({ where: { id: it.assetId }, select: { attrs: true } })
    if (!row) continue
    const attrs = (row.attrs && typeof row.attrs === 'object' ? row.attrs : {}) as Record<string, unknown>
    await tx.asset.update({ where: { id: it.assetId }, data: { attrs: { ...attrs, [LAST_INSPECTED_KEY]: day } as Prisma.InputJsonValue } })
  }
}

// ── 설치 위치 목록(03-flows 26 "설치 위치 목록", 02-data-model `install_location`, 03-decisions 13-316 · 리뷰 R-268) ──
// 속성 `install_location` 의 값은 위치 이름 그대로다. 목록이 하나라도 있으면 목록에 없는 이름을 받지 않는다. 목록 관리는 `classification` 수정.

/** 속성 열쇠 — 템플릿 "서버 · 네트워크"(03-flows 23) */
export const INSTALL_LOCATION_KEY = 'install_location'

const locationValueOf = (attrs: unknown): string | null => {
  const v = attrs && typeof attrs === 'object' ? (attrs as Record<string, unknown>)[INSTALL_LOCATION_KEY] : undefined
  return typeof v === 'string' && v.trim() !== '' ? v : null
}

/** 등록 · 수정 때 — 목록이 있으면 그 안의 이름만(목록이 비면 자유 글 그대로) */
async function assertInstallLocation(attrs: Record<string, unknown>) {
  const v = locationValueOf(attrs)
  if (v === null) return
  if ((await prisma.installLocation.count()) === 0) return
  if ((await prisma.installLocation.count({ where: { name: v } })) === 0) throw new Invalid(ko.location.notInList)
}

/** 위치별 대수 · 위치 미지정 수(폐기 제외) — 설정 목록 · 정기 점검 완료 창 · 완료 때 남길 건수가 같이 쓴다. **받은 `tx` 로만 읽는다** */
export async function countInstallLocationsTx(tx: Prisma.TransactionClient): Promise<InstallLocationCounts> {
  const [locations, classIds] = await Promise.all([
    tx.installLocation.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, protectedZone: true } }),
    listClassIdsWithAttrIn(INSTALL_LOCATION_KEY, tx),
  ])
  const assets = await tx.asset.findMany({
    where: { opStatus: { not: 'DISPOSED' }, OR: [{ classId: { in: classIds } }, { attrs: { path: [INSTALL_LOCATION_KEY], not: Prisma.AnyNull } }] },
    select: { classId: true, attrs: true },
  })
  const by = new Map<string, number>()
  let unassigned = 0
  for (const a of assets) {
    const v = locationValueOf(a.attrs)
    if (v === null) { if (a.classId && classIds.includes(a.classId)) unassigned++; continue }
    by.set(v, (by.get(v) ?? 0) + 1)
  }
  return {
    locations: locations.map((l) => ({ id: l.id, name: l.name, protectedZone: l.protectedZone, count: by.get(l.name) ?? 0 })),
    unassigned,
  }
}

/** 위치 미지정 자산 id(03-flows 26 · R-268) — 설치 위치 속성이 있는 분류의 자산 중 값이 빈 것(폐기 포함 — 목록 필터는 모든 상태를 본다) */
async function unassignedLocationAssetIds(): Promise<string[]> {
  const classIds = await listClassIdsWithAttrIn(INSTALL_LOCATION_KEY)
  if (classIds.length === 0) return []
  const rows = await prisma.asset.findMany({ where: { classId: { in: classIds } }, select: { id: true, attrs: true } })
  return rows.filter((a) => locationValueOf(a.attrs) === null).map((a) => a.id)
}

/** 설치 위치 목록의 줄 수 — 정기 점검 "설치 위치 현행화" 의 대상은 하나라도 있을 때(04-architecture `checkTargets`) */
export async function countInstallLocations(): Promise<number> {
  return prisma.installLocation.count()
}

/** 자산 등록 · 수정 칸 · 자산 목록 필터가 고를 이름(이름 순). 목록이 비면 빈 배열 — 칸 · 필터를 그리지 않는다 */
export async function listInstallLocationChoices(ctx: Ctx): Promise<{ id: string; name: string }[]> {
  requireRead(ctx)
  return prisma.installLocation.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } })
}

/** 설정 "설치 위치" 목록 — `classification` 보기 이상 */
export async function listInstallLocations(ctx: Ctx): Promise<InstallLocationListDto> {
  if (!canReadClassification(ctx)) throw new NotFound()
  const c = await countInstallLocationsTx(prisma as unknown as Prisma.TransactionClient)
  const rows = await prisma.installLocation.findMany({ select: { id: true, version: true } })
  const version = new Map(rows.map((r) => [r.id, r.version]))
  return {
    rows: c.locations.map((l) => ({ ...l, version: version.get(l.id) ?? 1 })),
    unassigned: c.unassigned,
    canManage: canManageClassification(ctx),
  }
}

function locationNameOf(v: string): string {
  const name = v.trim()
  if (!name) throw new Invalid(ko.location.nameRequired)
  if (name.length > 60) throw new Invalid(ko.location.nameTooLong)
  return name
}

function requireLocationManage(ctx: Ctx) {
  if (!canManageClassification(ctx)) throw new Forbidden()
}

/** 위치 추가 — 변경 이력 `SETTING_UPDATE`(근무지 목록과 같은 꼴) */
export async function createInstallLocation(ctx: Ctx, input: { name: string; protectedZone: boolean }): Promise<{ id: string }> {
  requireLocationManage(ctx)
  const name = locationNameOf(input.name)
  return prisma.$transaction(async (tx) => {
    // 같은 이름 — 이름 변경과 같은 기준(대소문자 무시, 13-355 ①). 거절 문구에 겹친 위치의 저장된 이름(②)
    const same = await tx.installLocation.findFirst({ where: { name: sameText(name) }, select: { name: true } })
    if (same) throw new Conflict(ko.location.duplicateOf(same.name))
    const row = await tx.installLocation.create({ data: { name, protectedZone: input.protectedZone } })
    await writeChangeLog(tx, ctx, {
      entity: 'install_location', entityId: row.id, type: 'SETTING_UPDATE', label: name, action: 'CREATE',
      after: { name, protectedZone: input.protectedZone },
    })
    return { id: row.id }
  })
}

/**
 * 이름 · 보호구역 변경. 이름을 바꾸면 같은 트랜잭션에서 그 이름을 쓰는 자산의 값도 바꾼다(자산마다 이력은 남기지 않는다 — 위치 한 줄).
 * 다른 위치와 같은 이름으로 바꾸면 그 위치로 합친다(이 위치는 지우고, 보호구역은 남는 쪽 값).
 */
export async function updateInstallLocation(
  ctx: Ctx, input: { id: string; version: number; name?: string; protectedZone?: boolean; merge?: boolean },
): Promise<void> {
  requireLocationManage(ctx)
  const name = input.name === undefined ? undefined : locationNameOf(input.name)
  await prisma.$transaction(async (tx) => {
    const before = await tx.installLocation.findUnique({ where: { id: input.id } })
    if (!before) throw new NotFound(input.id)
    if (before.version !== input.version) throw new Conflict(ko.location.stale)
    // 합칠 상대 — 대소문자 · 앞뒤 공백만 다른 이름도 같은 이름이다(13-353 ①). 자기 이름의 대소문자만 바꾸는 것은 합침이 아니다
    const target = name !== undefined && name !== before.name
      ? await tx.installLocation.findFirst({ where: { name: sameText(name), NOT: { id: before.id } } })
      : null
    // 확인 창을 거치지 않은 합침은 거절한다(13-353 ④) — 되돌릴 수 없으므로 서버가 확인 표시를 본다
    if (target && input.merge !== true) throw new Conflict(ko.location.mergeUnconfirmed)
    const moved = name !== undefined && name !== before.name ? await renameLocationValuesTx(tx, before.name, target?.name ?? name) : 0
    if (target) {
      await tx.installLocation.delete({ where: { id: before.id } })
      await writeChangeLog(tx, ctx, {
        entity: 'install_location', entityId: target.id, type: 'SETTING_UPDATE', label: target.name, action: 'UPDATE',
        before: { merged: before.name }, after: { name: target.name, assets: moved },
      })
      return
    }
    const data = {
      ...(name !== undefined ? { name } : {}),
      ...(input.protectedZone !== undefined ? { protectedZone: input.protectedZone } : {}),
    }
    const { count } = await tx.installLocation.updateMany({ where: { id: input.id, version: input.version }, data: { ...data, version: { increment: 1 } } })
    if (count === 0) throw new Conflict(ko.location.stale)
    await writeChangeLog(tx, ctx, {
      entity: 'install_location', entityId: before.id, type: 'SETTING_UPDATE', label: name ?? before.name, action: 'UPDATE',
      before: { name: before.name, protectedZone: before.protectedZone }, after: { ...data, ...(moved > 0 ? { assets: moved } : {}) },
    })
  }, { timeout: 120_000, maxWait: 10_000 }) // 그 위치의 자산 수천 대의 값을 함께 바꾼다(리뷰 R-380, 다른 대량 작업과 같은 120초)
}

/** 그 이름을 쓰는 자산 값을 새 이름으로 — 폐기한 자산도 바꾼다(이름은 위치의 것이므로) */
async function renameLocationValuesTx(tx: Prisma.TransactionClient, from: string, to: string): Promise<number> {
  const rows = await tx.asset.findMany({ where: { attrs: { path: [INSTALL_LOCATION_KEY], equals: from } }, select: { id: true, attrs: true } })
  for (const r of rows) {
    await tx.asset.update({ where: { id: r.id }, data: { attrs: { ...(r.attrs as Record<string, unknown>), [INSTALL_LOCATION_KEY]: to } } })
  }
  return rows.length
}

/** 지우기 — 그 이름을 쓰는 자산이 있으면(폐기 포함) 거절 */
export async function deleteInstallLocation(ctx: Ctx, input: { id: string }): Promise<void> {
  requireLocationManage(ctx)
  await prisma.$transaction(async (tx) => {
    const row = await tx.installLocation.findUnique({ where: { id: input.id } })
    if (!row) throw new NotFound(input.id)
    const here = { attrs: { path: [INSTALL_LOCATION_KEY], equals: row.name } }
    const [total, disposed] = await Promise.all([
      tx.asset.count({ where: here }),
      tx.asset.count({ where: { ...here, opStatus: 'DISPOSED' } }),
    ])
    if (total > 0) throw new Conflict(ko.location.inUse({ total, disposed }))
    await tx.installLocation.delete({ where: { id: row.id } })
    await writeChangeLog(tx, ctx, {
      entity: 'install_location', entityId: row.id, type: 'SETTING_UPDATE', label: row.name, action: 'DELETE',
      before: { name: row.name, protectedZone: row.protectedZone },
    })
  })
}

// ── 공용 기기 · 업무환경 보안 점검(03-flows 6 "공용 배정" · 26 "업무환경 보안 점검 줄", 03-decisions 13-321 · 리뷰 R-273) ──
// 공용 기기 = 사용 조직(sharedOrgId)이 있는 폐기하지 않은 자산. 공용 PC = 분류(물려받음 포함)에 `mdm` · `disk_enc` 속성이 있거나
// PC 보안 상태 수집 값이 있는 자산, 복합기 = PC 가 아니고 분류 경로 이름에 "복합기" 가 들어간 자산, 그 밖 = 나머지.

const PC_ATTR_KEYS = ['mdm', 'disk_enc'] as const
const PRINTER_WORD = '복합기'

/** 정기 점검 "업무환경 보안 점검" 완료 창 표 · 완료 때 남길 건수(04-architecture `checkCounts`). 받은 tx 로만 읽는다 */
export async function countWorkplaceTx(tx: Prisma.TransactionClient) {
  const [pcA, pcB, printerIds, rows] = await Promise.all([
    listClassIdsWithAttrIn(PC_ATTR_KEYS[0], tx),
    listClassIdsWithAttrIn(PC_ATTR_KEYS[1], tx),
    listClassIdsNamedIn(PRINTER_WORD, tx),
    tx.asset.findMany({
      where: { sharedOrgId: { not: null }, opStatus: { not: 'DISPOSED' } },
      select: { id: true, classId: true, endpoint: { select: { encrypted: true, compliant: true } } },
    }),
  ])
  const pcClass = new Set([...pcA, ...pcB])
  const printerClass = new Set(printerIds)
  const pcs = rows.filter((r) => (r.classId !== null && pcClass.has(r.classId)) || r.endpoint !== null)
  const printers = rows.filter((r) => !pcs.includes(r) && r.classId !== null && printerClass.has(r.classId)).length
  const secured = endpointConfigured()
  return {
    devices: rows.length, pcs: pcs.length, printers, others: rows.length - pcs.length - printers,
    uncollected: secured ? pcs.filter((r) => r.endpoint === null).length : null,
    noncompliant: secured ? pcs.filter((r) => r.endpoint !== null && isNoncompliant(r.endpoint)).length : null,
  }
}

// ── 인터넷 접속 통제(03-flows 26 "인터넷 접속 통제 확인 줄", 03-decisions 13-322 · 리뷰 R-274 — ISMS-P 2.6.7) ──
// 대상자 = 켠 기준(1등급 직무 · 가림 없는 내보내기 권한자)에 걸리는 재직 · 휴직 임직원. 대상 단말 = 대상자가 사용자인 폐기하지 않은 PC
// (업무환경 보안 점검의 "공용 PC" 와 같은 판정 — 분류에 `mdm` · `disk_enc` 가 있거나 PC 보안 상태 수집 값이 있는 자산). 저장하지 않고 그때 계산한다.

type InternetReason = 'keyRoles' | 'exporters'

const internetFeatureOn = (ctx: Ctx) => isFeatureOn(ctx.features, 'internet-control')

/** 대상자 → 대상 이유(기준 순서). 기준이 모두 꺼졌으면 빈 지도. **받은 tx 로만 읽는다** */
async function internetTargetsTx(tx: Prisma.TransactionClient): Promise<Map<string, InternetReason[]>> {
  const basis = await internetControlBasis(tx)
  const out = new Map<string, InternetReason[]>()
  const add = (ids: readonly string[], why: InternetReason) => { for (const id of ids) out.set(id, [...(out.get(id) ?? []), why]) }
  if (basis.keyRoles) add(await listKeyRolePersonIdsTx(tx), 'keyRoles')
  if (basis.exporters) add(await listUnmaskedExporterPersonIds(tx), 'exporters')
  return out
}

/** 그 사람들이 사용자인 폐기하지 않은 PC — 자산번호 순. **받은 tx 로만 읽는다** */
async function internetDevicesTx(tx: Prisma.TransactionClient, personIds: readonly string[]) {
  if (personIds.length === 0) return []
  const [pcA, pcB] = await Promise.all([listClassIdsWithAttrIn(PC_ATTR_KEYS[0], tx), listClassIdsWithAttrIn(PC_ATTR_KEYS[1], tx)])
  const pcClass = [...new Set([...pcA, ...pcB])]
  return tx.asset.findMany({
    where: {
      holderId: { in: [...personIds] }, opStatus: { not: 'DISPOSED' },
      OR: [...(pcClass.length ? [{ classId: { in: pcClass } }] : []), { endpoint: { isNot: null } }],
    },
    select: { id: true, assetNo: true, name: true, holderId: true, holder: { select: { name: true } } },
    orderBy: { assetNo: 'asc' },
  })
}

/** 대상 이유 글 — "1등급 직무 · 내보내기 권한"(태그 title · 완료 창 대상 이유 칸) */
const internetReasonText = (why: readonly InternetReason[]) => why.map((w) => common.internetControl.reason[w]).join(' · ')

/** 정기 점검 "인터넷 접속 통제 확인" 완료 때 남길 건수(04-architecture `checkCounts`) — 대상자 · 대상 단말 · 배정된 PC 가 없는 대상자 수. 받은 tx 로만 */
export async function countInternetControlTx(tx: Prisma.TransactionClient): Promise<{ people: number; devices: number; noDevice: number }> {
  const targets = await internetTargetsTx(tx)
  const devices = await internetDevicesTx(tx, [...targets.keys()])
  const holders = new Set(devices.map((d) => d.holderId))
  return { people: targets.size, devices: devices.length, noDevice: [...targets.keys()].filter((id) => !holders.has(id)).length }
}

/** 정기 점검 완료 창에 미리 채울 대상 단말 줄(04-architecture `checkItems`) — 사용자 이름은 화면용(`user`, 기록에 남지 않는다). 받은 tx 로만 */
export async function listInternetControlItemsTx(tx: Prisma.TransactionClient): Promise<CheckItem[]> {
  const targets = await internetTargetsTx(tx)
  const devices = await internetDevicesTx(tx, [...targets.keys()])
  return devices.map((d) => ({
    assetId: d.id, assetNo: d.assetNo, name: d.name, kind: internetReasonText(targets.get(d.holderId!) ?? []), user: d.holder?.name ?? '—',
  }))
}

/** 정기 점검 완료 창 "단말 없음 k명" 펼침 목록(04-architecture `checkPeople`, 13-358) — 배정된 PC 가 없는 대상자, 조직 순 → 이름 순. 화면용. 받은 tx 로만 */
export async function listInternetNoDevicePeopleTx(tx: Prisma.TransactionClient): Promise<CheckPerson[]> {
  const targets = await internetTargetsTx(tx)
  const holders = new Set((await internetDevicesTx(tx, [...targets.keys()])).map((d) => d.holderId))
  const missing = [...targets.keys()].filter((id) => !holders.has(id))
  return (await listPersonBriefsTx(tx, missing)).map((p) => ({
    personId: p.id, name: p.name, org: p.org, reason: internetReasonText(targets.get(p.id) ?? []),
  }))
}

/** 인터넷 통제 대상자 수(04-architecture `checkTargets`, 13-326 ①) — 기준이 모두 꺼졌으면 0. 슬롯은 있고 없음만 돌려준다 */
export async function countInternetControlTargets(): Promise<number> {
  return (await internetTargetsTx(prisma as unknown as Prisma.TransactionClient)).size
}

/** 대상 단말 → 대상 이유 · 주황 여부(가장 최근 완료 기록에서 이상 있음). 기능이 꺼졌으면 빈 지도 */
async function internetMarksOf(ctx: Ctx): Promise<Map<string, { title: string; issue: boolean }>> {
  if (!internetFeatureOn(ctx)) return new Map()
  const db = prisma as unknown as Prisma.TransactionClient
  const targets = await internetTargetsTx(db)
  if (targets.size === 0) return new Map()
  const [devices, issues] = await Promise.all([internetDevicesTx(db, [...targets.keys()]), latestIssueAssetIds('INTERNET_CONTROL_REVIEW')])
  return new Map(devices.map((d) => [d.id, { title: internetReasonText(targets.get(d.holderId!) ?? []), issue: issues.has(d.id) }]))
}

/** "표시" 칸의 "인터넷 통제" 값을 넣을지 — 기능이 켜졌고 기준이 하나라도 켜졌을 때(03-flows 26) */
async function internetFilterShown(ctx: Ctx): Promise<boolean> {
  return internetFeatureOn(ctx) && isInternetControlActive(await internetControlBasis())
}

/** "표시: 인터넷 통제" 의 자산 id */
async function internetAssetIds(ctx: Ctx): Promise<string[]> {
  return [...(await internetMarksOf(ctx)).keys()]
}

/**
 * 접속 보안 탭 "인터넷 접속 통제" 구획의 기준마다 자동값 "n명 · 단말 m대"(03-flows 26 "설정 구획 값") — 꺼진 기준도 센다(켜면 몇 대인지 미리 안다).
 * 접속 보안 조회 권한이 없거나 기능이 꺼졌으면 null. 숫자만 돌려준다
 */
export async function getInternetControlSummary(ctx: Ctx): Promise<{ basis: { keyRoles: boolean; exporters: boolean }; keyRoles: { people: number; devices: number }; exporters: { people: number; devices: number } } | null> {
  if (!canReadIpGuard(ctx) || !internetFeatureOn(ctx)) return null
  const db = prisma as unknown as Prisma.TransactionClient
  const [basis, keyIds, expIds] = await Promise.all([internetControlBasis(), listKeyRolePersonIdsTx(db), listUnmaskedExporterPersonIds(db)])
  const count = async (ids: string[]) => ({ people: ids.length, devices: (await internetDevicesTx(db, ids)).length })
  const [keyRoles, exporters] = await Promise.all([count(keyIds), count(expIds)])
  return { basis, keyRoles, exporters }
}

// ── 서버 · 네트워크 작업 기록(03-flows 45 · 26 "보호구역 작업 기록 검토 줄", 03-decisions 13-324 · 리뷰 R-276) ──
// 대상 = 속성 `rack`(랙 위치, 템플릿 "서버 · 네트워크")을 가진 분류(물려받음 포함)의 폐기하지 않은 자산.

/** 속성 열쇠 — 템플릿 "서버 · 네트워크"(03-flows 23)에만 있는 칸 */
export const RACK_KEY = 'rack'

export const siteWorkOn = (ctx: Ctx) => isFeatureOn(ctx.features, 'site-work')

/** 서버 · 네트워크 분류 id — 물려받은 분류까지. **받은 `db` 로만 읽는다** */
async function siteWorkClassIds(db: Pick<Prisma.TransactionClient, 'classification' | 'attrDef'> = prisma): Promise<string[]> {
  return listClassIdsWithAttrIn(RACK_KEY, db)
}

/** 서버 · 네트워크 분류 수(04-architecture `checkTargets`) — 0 이면 정기 점검 "대상 없음"(03-flows 26) */
export async function countSiteWorkClasses(): Promise<number> {
  return (await siteWorkClassIds()).length
}

/** 이 자산에 작업 기록을 남길 수 있는가 — 기능 · 서버 · 네트워크 분류 · 폐기 아님(03-flows 45 "대상"). 권한은 부르는 쪽이 본다 */
async function isSiteWorkAsset(ctx: Ctx, a: { classId: string | null; opStatus: string }): Promise<boolean> {
  if (!siteWorkOn(ctx) || !a.classId || a.opStatus === 'DISPOSED') return false
  return (await siteWorkClassIds()).includes(a.classId)
}

/** 목록 줄 가운데 작업 기록 대상 자산 id — 일괄 작업 줄 "작업 기록" 의 활성 판정(03-flows 45 "기록") */
async function siteWorkIdsOf(ctx: Ctx, rows: readonly { id: string; classId: string | null; opStatus: string }[]): Promise<Set<string>> {
  if (!siteWorkOn(ctx) || rows.length === 0) return new Set()
  const classes = new Set(await siteWorkClassIds())
  return new Set(rows.filter((r) => r.classId && classes.has(r.classId) && r.opStatus !== 'DISPOSED').map((r) => r.id))
}

/**
 * 작업 기록 창의 업체 이름 제안 중 lifecycle 몫 — 지난 작업 기록의 업체 이름(03-flows 45 "작업자"). 계약 업체 이름은 core 의
 * `vendorNamesOf`(cost 가 건다)로 화면이 따로 받아 합친다
 */
export async function listSiteWorkVendors(ctx: Ctx): Promise<string[]> {
  // 기록 창을 여는 사람(자산 조회 이상)에게만 — 업체 이름도 자산 이력의 일부다
  if (!canReadAsset(ctx)) throw new Forbidden()
  if (!siteWorkOn(ctx)) return []
  const rows = await prisma.siteWork.findMany({ where: { vendor: { not: null } }, distinct: ['vendor'], select: { vendor: true }, take: 500 })
  return vendorSuggestions(rows.map((r) => r.vendor))
}

/**
 * 작업 기록(03-flows 45) — 자산 상세 ⋯ 와 목록 일괄이 같은 함수를 부른다. 자산마다 `site_work` 한 줄 + 같은 트랜잭션에 `asset_event` `SITE_WORK`
 * 와 `change_log` `SITE_WORK`. 한 대라도 거절되면 아무것도 남기지 않는다(한 트랜잭션). 권한은 자산마다 수정(관리 책임자 포함, 절대 규칙 7).
 * 승인자 · 작업자(임직원)는 재직 · 휴직자, 승인자는 본인 · 작업자 외(service 가 다시 본다 — 화면의 비활성은 인가가 아니다).
 */
export async function recordSiteWork(ctx: Ctx, input: SiteWorkInput & { ids: string[] }, now: Date = new Date()): Promise<{ count: number }> {
  if (!siteWorkOn(ctx)) throw new NotFound()
  const ids = [...new Set(input.ids ?? [])]
  if (ids.length === 0) throw new Invalid(ko.siteWork.notTarget)
  if (ids.length > SITE_WORK_MAX_ASSETS) throw new Invalid(ko.siteWork.tooMany(SITE_WORK_MAX_ASSETS))
  const targets = await Promise.all(ids.map((id) => requireWriteOf(ctx, id)))
  const bad = siteWorkProblem(input, kstToday(now), ctx.personId)
  if (bad) throw new Invalid(bad.message)
  const approver = await getAssignTarget(ctx, input.approverId)
  if (approver.status === 'LEFT') throw new Invalid(ko.siteWork.personLeft)
  const person = input.workerType === 'PERSON'
  if (person) {
    const worker = await getAssignTarget(ctx, input.workerId!)
    if (worker.status === 'LEFT') throw new Invalid(ko.siteWork.personLeft)
  }
  const kind = input.kind as SiteWorkKind
  const data = {
    workedOn: input.workedOn, kind,
    workerId: person ? input.workerId! : null,
    vendorName: person ? null : (input.vendor ?? '').trim(),
    approverId: input.approverId,
    content: (input.content ?? '').trim() || null,
  }
  const batchId = ids.length > 1 ? crypto.randomUUID() : null
  const managed = targets.filter((t) => asManager(ctx, t))
  await prisma.$transaction(async (tx) => {
    // 대상은 같은 트랜잭션에서 다시 본다 — 분류 · 폐기가 그 사이 바뀌었으면 거절
    const classes = new Set(await siteWorkClassIds(tx))
    const rows = await tx.asset.findMany({ where: { id: { in: ids } }, select: { id: true, assetNo: true, name: true, classId: true, opStatus: true } })
    if (rows.length !== ids.length || rows.some((r) => !r.classId || !classes.has(r.classId) || r.opStatus === 'DISPOSED')) {
      throw new Invalid(ko.siteWork.notTarget)
    }
    const events = reposIn(tx).event
    for (const r of rows.sort((a, b) => a.assetNo.localeCompare(b.assetNo))) {
      const byManager = managed.some((m) => m.id === r.id)
      const row = await tx.siteWork.create({
        data: {
          assetId: r.id, workedOn: dayToDate(data.workedOn), kind, workerId: data.workerId, vendor: data.vendorName,
          approverId: data.approverId, content: data.content, batchId, createdBy: ctx.userId,
        },
        select: { id: true },
      })
      await events.append({
        assetId: r.id, type: 'SITE_WORK', before: null,
        after: { ...data, ...(batchId ? { batchId } : {}), ...markOf(byManager, PATH_DETAIL) },
        actorId: ctx.userId, source: 'ui', note: data.content,
      })
      await writeChangeLog(tx, ctx, {
        entity: 'site_work', entityId: row.id, type: 'SITE_WORK', label: `${r.assetNo} ${r.name}`, action: 'CREATE',
        after: { ...data, ...(batchId ? { batchId } : {}) },
      })
    }
  })
  for (const t of managed) {
    await reportManagerAction(ctx, { id: t.id, label: labelOf(t), href: `/assets/${t.id}` }, ko.siteWork.menu, PATH_DETAIL)
  }
  return { count: ids.length }
}

/**
 * 정기 점검 "보호구역 작업 기록 검토" 완료 창 표 · 완료 때 남길 건수(03-flows 26, 04-architecture `checkCounts`) — 작업일이 그 분기 안인 줄.
 * **받은 `tx` 로만 읽는다**
 */
export async function countSiteWorkTx(tx: Prisma.TransactionClient, period: string): Promise<SiteWorkCounts> {
  const from = periodStartDay('QUARTERLY', period)
  const to = periodDeadline('QUARTERLY', period)
  const rows = await tx.siteWork.findMany({
    where: { workedOn: { gte: dayToDate(from), lte: dayToDate(to) } }, select: { kind: true, vendor: true },
  })
  return siteWorkCounts(rows.map((r) => ({ kind: r.kind, vendor: r.vendor !== null })))
}

/**
 * 보안 위반 수집(03-flows 46, 03-decisions 13-325 · 리뷰 R-277)이 읽는 자산 쪽 위반 — 받은 `tx` 로만. 권한 판정 없음(수집 작업 · 테스트가 부른다).
 * 반입 · 반납은 예정일이 `today` 보다 앞인 것, PC 보안은 연동했을 때만 폐기하지 않은 미준수 자산. 연동이 없으면 `endpoint` 는 null — 찾지도 닫지도 않는다.
 * 분실로 확정한 자산은 세 종류 모두에서 제외한다 — 열린 줄은 다음 수집 때 해소로 닫힌다(03-flows loss "분실로 확정한 자산", 13-461 · 리뷰 R-428)
 */
export async function listAssetViolationsTx(
  tx: Pick<Prisma.TransactionClient, 'asset'>, today: string,
): Promise<{ carry: { assetId: string; due: string }[]; loan: { assetId: string; due: string }[]; endpoint: string[] | null }> {
  const before = dayToDate(today)
  const [carry, loan, endpoint] = await Promise.all([
    tx.asset.findMany({ where: { carryInDueAt: { not: null, lt: before }, ...NOT_LOST_WHERE }, select: { id: true, carryInDueAt: true } }),
    tx.asset.findMany({ where: { opStatus: 'IN_USE', loanDueAt: { not: null, lt: before }, ...NOT_LOST_WHERE }, select: { id: true, loanDueAt: true } }),
    endpointConfigured()
      ? tx.asset.findMany({ where: { ...ENDPOINT_FAIL_WHERE, opStatus: { not: 'DISPOSED' } }, select: { id: true } })
      : Promise.resolve(null),
  ])
  return {
    carry: carry.map((r) => ({ assetId: r.id, due: dayOf(r.carryInDueAt)! })),
    loan: loan.map((r) => ({ assetId: r.id, due: dayOf(r.loanDueAt)! })),
    endpoint: endpoint ? endpoint.map((r) => r.id) : null,
  }
}
