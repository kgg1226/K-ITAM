import type { UnknownColumn } from '@/core/domain/csv/header'
import { createHash } from 'node:crypto'
import { prisma } from '@/core/infra/db'
import { cleanFileName } from '@/core/domain/text-normalize'
import { decodeCsv, decodeCsvBytes, type CsvEncoding } from '@/core/domain/csv/decode'
import { CsvError, parseCsv } from '@/core/domain/csv/parse'
import { toCsv } from '@/core/domain/csv/write'
import { personSubText } from '@/core/domain/person-sub'
import { LIST_PAGE_SIZE, LIST_PAGE_SIZES, pageRange, sizeParam, type PageRange } from '@/core/domain/page-range'
import type { Prisma } from '@prisma/client'
import type { Ctx } from '@/core/domain/auth/ctx'
import {
  isSuperadmin, canAssignManager, canManageAccount, canReadKeyRoleList, canDeleteJobRole, canDeleteOrg, canManageAccessLocation, canManageDirectory, canSeeAccessLocation, canManageJobGrade, canMarkPersonLeft, canReadDirectory, canReadJobGrade, canRegisterAsset, canSeeField,
} from '@/core/domain/auth/policy'
import { Conflict, Forbidden, Invalid, NotFound, requireConfirm } from '@/core/domain/errors'
import { countJobDefaultPlans } from '@/core/app/account/job-defaults'
import { LEAVE_BLOCKING_STATUSES, NOT_LOST_WHERE } from '@/core/domain/asset/rules'
import { writeChangeLog, writeCollectChangeLog } from '@/core/app/record/change-log'
import { daysBetween, dayOf, dayToDate, kstDayStart, kstToday, shiftDayYears, shiftDays } from '@/core/domain/day'
import { maskLogin } from '@/core/domain/mask'
import { isFeatureOn } from '@/core/domain/features'
import {
  UNKNOWN_STALE_DAYS, docusignSession, fetchDocusign, fetchDocusignFile, fetchXapi, matchRecords, realSyncFetch, reasonOf,
  syncProvider, type DocusignSession, type SyncFailReason, type SyncFetch, type SyncKind, type SyncRecord, type SyncEnv,
} from './sync'
import { fetchPeople, judgePeople, type ProviderUser, type SyncPerson } from './people-sync'
import { realSeatFetch, seatReasonOf, type SeatFailReason, type SeatFetch, type SeatProvider } from '@/core/app/workspace/http'
import { hasWorkspaceConn, openWorkspaceConn } from '@/core/app/workspace/connection'
import { peopleSyncConfirmedAt, saveFeatureTx } from '@/core/app/settings/features'
import { showDate } from '@/core/ui/date'
import { changeEnumWord } from '@/core/domain/change-words'
import { notify, resolveNotices } from '@/core/app/notify'
import { fileStore } from '@/core/infra/file-store'
import { errFields, log } from '@/core/infra/log'
import { completeCheckAutoIn } from '@/core/app/record/periodic-check'
import { recordPiView } from '@/core/app/record/pi-access'
import {
  DISPOSED_NAME, disposedEmail, lockLoginOfPerson, maskLoginOfEmail, renameLoginOfPerson, unlockLoginOfPerson,
} from '@/core/app/account/lock'
import {
  countInheritedByRole,
  countHolderAssets, countInheritedAssets, regradeHolderAssets, regradeInheritedAssets,
  type GradeSource,
} from '@/core/app/asset/regrade'
import { countSharedAssetsOfOrgTx } from '@/core/app/asset/shared'
import { listManagerCandidateIds } from '@/core/app/access/manager'
import { revokeDisposedLoginTx } from '@/core/app/access/delete-account'
import { readCiaCriteria, saveCiaCriteria } from '@/core/app/settings/module-setting'
import { accessLocationMode } from '@/core/app/settings/access-location'
import { securityGrade } from '@/core/domain/security-grade'
import { countActiveAccountsOf } from '@/core/app/software/held'
import { sameNameSubs } from '@/core/app/person/same-name'
import type {
  Cia, CiaCriteria, CriteriaDto, Grade, GradeImpactDto, JobRoleDto, OrgMemberDto, OrgNodeDto, PeopleImportApplyDto, PeopleImportPreviewDto,
  PersonDetailDto, PersonDto, PersonEmployment, PersonStatus, WorkLocationDto, TrainingImportApplyDto, TrainingImportPreviewDto,
  TrainingSyncLineDto, PersonPickDto, PersonPickListDto, PeopleSyncPreviewDto, PeopleSyncExcludedDto, PeopleSyncLineDto, PeopleSyncReason,
} from './dto'
import {
  REVERT_REASON_MAX, canChangeStatus, statusDenied, canMarkLeft, checkCriteria, criteriaOf, isCia, isDefaultCriteria, defaultRetainUntil, isRetainTooEarly,
  findSiblingNamed, orgNameKey,
  PEOPLE_IMPORT_COLUMNS, PEOPLE_TEMPLATE_ROWS, countJudged, judgePeopleRows, orgLookup, peopleTemplateFilename, readPeopleHeader,
  type JudgedPersonRow, type PeopleImportAt, workLocationError,
  PEOPLE_IMPORT_OPTIONAL, nextEmployment, externalDaysLeft, externalEnded, type EmploymentFields, type EmploymentInput,
  PLEDGE_FILE_MAX_BYTES, TRAINING_IMPORT_COLUMNS, TRAINING_TEMPLATE_ROWS, countTraining, judgeTrainingRows, pledgeDayError, readTrainingHeader,
  trainingTemplateFilename, keyRoleListFilename, yearRange, isThisYear, type JudgedTrainingRow, type SecurityFilter, type TrainingImportColumn,
} from './rules'
import { runCreateHooks, type SearchHit } from '@/core/slots'
import { ko } from './locales/ko'
import { accountHolderRef, assetHolderRef, fields } from './visibility'
import { integrationWarn, type IntegrationStatus } from '@/core/domain/integration'
import { partText } from '@/core/infra/text-match'

const MAX_ORG_DEPTH = 5
/** 기능 "임직원 자동 반영"(03-flows 14-3 · 리뷰 R-300) */
const PEOPLE_SYNC = 'people-sync'

function requireRead(ctx: Ctx) {
  if (!canReadDirectory(ctx)) throw new NotFound()
}

function requireManage(ctx: Ctx) {
  if (!canManageDirectory(ctx)) throw new Forbidden()
}

/** 조직 지우기는 `directory` 삭제다(05-questions U3-9). */
function requireDeleteOrg(ctx: Ctx) {
  if (!canDeleteOrg(ctx)) throw new Forbidden()
}

/** 직무 지우기는 `job_grade` 삭제다(05-questions U3-9). */
function requireDeleteJobRole(ctx: Ctx) {
  if (!canDeleteJobRole(ctx)) throw new Forbidden()
}

/**
 * 직무 및 보안 등급 화면의 값(직무별 등급 · C · I · A 점수 · 물려받은 자산 수 · 기준 문구)은 `job_grade` 조회다(03-decisions
 * 13-171 ①). 없으면 화면 · api 모두 없는 것과 같다 — 직무 이름만 쓰는 자리는 `reads.ts` 의 `listJobRoleNames`(이름 · id, `directory` 조회)로 읽는다.
 */
function requireReadJobGrade(ctx: Ctx) {
  if (!canReadJobGrade(ctx)) throw new NotFound()
}

/** 직무 · CIA 점수 편집은 `job_grade` 권한이다 — 임직원 · 조직 편집(`directory`)과 따로 준다(05-questions X-2). */
function requireJobGrade(ctx: Ctx) {
  if (!canManageJobGrade(ctx)) throw new Forbidden()
}

// ── 임직원 ────────────────────────────────────────────

/** 임직원 목록의 거르기 조건 — 목록 · 한 쪽 · 건수가 같은 조건을 쓴다(리뷰 R-280) */
export type PeopleFilter = {
  status?: PersonStatus
  /** 그 조직에 **바로** 속한 사람(조직 구성원 표 — 03-decisions 13-44) */
  orgId?: string
  /** 그 조직과 **하위 조직**의 사람(임직원 목록의 조직 필터 — 13-44, step-U U-12k) */
  orgTreeId?: string
  /** 그 직무의 사람. `person.job` 이 이 사람에게 숨김이면 무시한다(U-4 "가린 칸의 거르기는 무시") */
  jobRoleId?: string
  /** 퇴사 제외(재직 + 휴직) — 소속 인원 숫자와 같은 범위(03-decisions 13-53). `status` 와 함께 오면 `status` 가 이긴다 */
  current?: boolean
  /** 보안 필터(03-flows 34 · 리뷰 R-238) — 서약 없음 · 올해 교육 미이수. 퇴사자는 빠진다. `directory` 수정이 아니면 무시한다 */
  security?: SecurityFilter
  /** 외부 인력(03-flows 39 · 리뷰 R-254) — 퇴사 제외. `ENDED` 는 종료 예정일이 지난 사람만(오늘은 아직 지나지 않음) */
  external?: 'ALL' | 'ENDED'
  /** 직무의 보안 등급(03-flows 6, 13-301 · 리뷰 R-255) — 1등급이 주요 직무자. `person.job` 이 숨김이거나 기능 `key-roles` 가 꺼졌으면 무시한다 */
  grade?: Grade
  /** "확인 필요"(03-flows 14-3 · 리뷰 R-300) — 확인 필요 줄이 있거나, 자동 등록한 재직 · 휴직자가 조직 없음. 기능 `people-sync` 가 꺼졌으면 무시한다 */
  check?: boolean
  }

/** 거르기 조건을 조회 조건으로 — 공개 범위 · 권한으로 무시할 값은 여기서 뺀다 */
async function peopleWhere(ctx: Ctx, filter: PeopleFilter, todayDay: string): Promise<Prisma.PersonWhereInput> {
  const sec = filter.security && canManageDirectory(ctx) ? securityWhere(filter.security, kstToday()) : null
  const tree = filter.orgTreeId ? await subtreeOrgIdsOf([filter.orgTreeId]) : null
  const job = filter.jobRoleId && canSeeField(ctx, fields.job) ? filter.jobRoleId : undefined
  const gradeRoles = filter.grade && canFilterGrade(ctx) ? await jobRoleIdsOfGrade(prisma, filter.grade) : null
  return {
    ...(filter.status ? { status: filter.status } : filter.current ? { status: { not: 'LEFT' as const } } : {}),
    ...(filter.orgId ? { orgId: filter.orgId } : {}),
    ...(tree ? { orgId: { in: tree } } : {}),
    ...(job ? { jobRoleId: job } : {}),
    // 보안 등급과 보안 설정 조건은 같은 AND 에 모은다 — 따로 펼치면 뒤의 것이 앞의 것을 덮는다
    ...(gradeRoles || sec ? { AND: [...(gradeRoles ? [{ jobRoleId: { in: gradeRoles } }] : []), ...(sec ? [sec] : [])] } : {}),
    ...(filter.external ? externalWhere(filter.external, todayDay) : {}),
    ...(filter.check && isFeatureOn(ctx.features, PEOPLE_SYNC) ? { OR: syncCheckWhere, disposals: { none: {} } } : {}),
  }
}

/**
 * 대시보드 오늘 할 일 "임직원 변경 확인"(13-376 ④ · 리뷰 R-308) — 임직원 목록 "확인 필요" 와 같은 조건 · 같은 사유 차례(저장한 이유 → 조직 없음).
 * 퇴사 처리를 할 사람 · 기능 켜짐일 때만 — 아니면 null
 */
export async function countPeopleChecksToday(ctx: Ctx): Promise<{ count: number; reasons: PeopleSyncReason[] } | null> {
  if (!canManageDirectory(ctx) || !isFeatureOn(ctx.features, PEOPLE_SYNC)) return null
  const live = { disposals: { none: {} } }
  const [count, stored, noOrg] = await Promise.all([
    prisma.person.count({ where: { OR: syncCheckWhere, ...live } }),
    prisma.peopleSyncCheck.groupBy({ by: ['reason'], where: { person: live }, _count: { _all: true } }),
    prisma.person.count({ where: { ...syncCheckWhere[1]!, syncCheck: { is: null }, ...live } }),
  ])
  const got = new Map<PeopleSyncReason, number>([...stored.map((r) => [r.reason as PeopleSyncReason, r._count._all] as const), ['NO_ORG', noOrg]])
  const reasons = (['SUSPENDED', 'LEFT_ACTIVE', 'NO_ORG'] as const).filter((r) => (got.get(r) ?? 0) > 0)
  return { count, reasons }
}

/**
 * 외부 연동 상태 한 틀(03-decisions 13-383 ⑤ · 리뷰 R-314) — "보안 교육 이수" · "보안 서약" 줄 하나. 설정 화면 줄(`getTrainingSyncLines`)과
 * 같은 읽기(`syncLine`)다. 최고 관리자 · 기능 켜짐일 때만, 아니면 null
 */
export async function getTrainingIntegration(ctx: Ctx, kind: SyncKind, now: Date = new Date(), env: SyncEnv = process.env): Promise<IntegrationStatus | null> {
  if (!isSuperadmin(ctx) || !isFeatureOn(ctx.features, 'training-sync')) return null
  const l = await syncLine(kind, now, env)
  const key = kind === 'TRAINING' ? 'training' : 'pledge'
  if (l.state === 'NONE') return { key, state: 'OFF', lastOkAt: null, failDays: 0 }
  if (l.state === 'NO_RUN') return { key, state: 'NO_HISTORY', lastOkAt: null, failDays: 0 }
  return l.state === 'OK'
    ? { key, state: 'CONNECTED', lastOkAt: l.lastOkAt, failDays: 0 }
    : { key, state: 'FAILING', lastOkAt: l.lastOkAt, failDays: l.days }
}

/** 외부 연동 상태 한 틀 — 임직원 자동 반영. 설정 화면 줄(`getPeopleSyncLine`)과 같은 값. 최고 관리자 · 기능 켜짐일 때만, 아니면 null */
export async function getPeopleIntegration(ctx: Ctx, now: Date = new Date()): Promise<IntegrationStatus | null> {
  const l = await getPeopleSyncLine(ctx, now)
  if (!l) return null
  if (l.state === 'NO_RUN') return { key: 'people', state: 'NO_HISTORY', lastOkAt: null, failDays: 0 }
  return l.state === 'OK' ? { key: 'people', state: 'CONNECTED', lastOkAt: l.lastOkAt, failDays: 0 } : { key: 'people', state: 'FAILING', lastOkAt: null, failDays: l.days }
}

/** "확인 필요" 줄의 조건 — 저장한 이유가 있거나 "조직 없음"(계산) */
const syncCheckWhere: Prisma.PersonWhereInput[] = [
  { syncCheck: { isNot: null } },
  { syncCreatedAt: { not: null }, status: { in: ['ACTIVE', 'ON_LEAVE'] }, orgId: null, syncHidden: { none: { reason: 'NO_ORG' } } },
]

type SyncReasonInput = {
  status: string; orgId: string | null; syncCreatedAt: Date | null
  syncCheck: { reason: string } | null; syncHidden: { reason: string }[]
}
/** 지금 보이는 확인 필요 이유 하나 — 저장한 줄이 먼저, 없으면 "조직 없음"(계산, 숨기지 않았을 때) */
function syncReasonOf(p: SyncReasonInput): PeopleSyncReason | null {
  if (p.syncCheck) return p.syncCheck.reason as PeopleSyncReason
  if (p.syncCreatedAt && p.status !== 'LEFT' && p.orgId === null && !p.syncHidden.some((h) => h.reason === 'NO_ORG')) return 'NO_ORG'
  return null
}

/** 목록 줄의 확인 필요 이유 · 자동 등록 시각 — 기능이 켜졌을 때만 */
function syncOfRow(ctx: Ctx, p: SyncReasonInput & { _count: { disposals: number } }) {
  if (!isFeatureOn(ctx.features, PEOPLE_SYNC) || p._count.disposals > 0) return {}
  const reason = syncReasonOf(p)
  return {
    ...(reason ? { syncCheck: reason } : {}),
    ...(p.syncCreatedAt ? { syncCreatedDay: kstToday(p.syncCreatedAt) } : {}),
  }
}

const PEOPLE_INCLUDE = {
  org: { select: { name: true } },
  jobRole: { select: { name: true, ciaC: true, ciaI: true, ciaA: true } },
  // 보유 중인 자산만 센다. 폐기된 것은 보유로 보지 않는다.
  _count: { select: { assets: { where: { opStatus: { not: 'DISPOSED' } } }, disposals: true } },
  syncCheck: { select: { reason: true } },
  syncHidden: { select: { reason: true } },
} satisfies Prisma.PersonInclude

/** 같은 상태 · 같은 이름이어도 쪽을 넘길 때 줄이 겹치지 않게 id 를 끝에 둔다 */
const PEOPLE_ORDER: Prisma.PersonOrderByWithRelationInput[] = [{ status: 'asc' }, { name: 'asc' }, { id: 'asc' }]

export async function listPeople(ctx: Ctx, filter: PeopleFilter = {}): Promise<PersonDto[]> {
  requireRead(ctx)
  const todayDay = kstToday()
  const rows = await prisma.person.findMany({ where: await peopleWhere(ctx, filter, todayDay), include: PEOPLE_INCLUDE, orderBy: PEOPLE_ORDER })
  return toPersonRows(ctx, rows, todayDay)
}

/**
 * 임직원 목록 한 쪽(13-329 ② · 리뷰 R-280) — 자산 목록과 같은 쪽 나눔(`listAssetPage`). 같은 조건으로 전체 건수를 세고 그 쪽만 읽는다.
 * 위 카드 · 조직 칩 숫자는 쪽과 관계없이 전체 기준이라 화면이 `listPeople` 로 따로 센다. 한 쪽 건수는 `LIST_PAGE_SIZES` 가운데 하나만 받는다.
 */
export async function listPeoplePage(
  ctx: Ctx, filter: PeopleFilter = {}, page = 1, size: number = LIST_PAGE_SIZE,
): Promise<{ rows: PersonDto[]; total: number; range: PageRange; size: number }> {
  requireRead(ctx)
  const todayDay = kstToday()
  const where = await peopleWhere(ctx, filter, todayDay)
  const take = sizeParam(size, LIST_PAGE_SIZES, LIST_PAGE_SIZE)
  const total = await prisma.person.count({ where })
  const range = pageRange(total, take, page)
  const rows = await prisma.person.findMany({ where, include: PEOPLE_INCLUDE, orderBy: PEOPLE_ORDER, skip: range.skip, take })
  return { rows: toPersonRows(ctx, rows, todayDay), total, range, size: take }
}

function toPersonRows(ctx: Ctx, rows: Prisma.PersonGetPayload<{ include: typeof PEOPLE_INCLUDE }>[], todayDay: string): PersonDto[] {
  const today = dayToDate(todayDay)
  // 이메일 · 직무는 정보 공개 범위를 따른다 — 숨김이면 칸째 뺀다(07-permissions, 단계 U-4). 이름 · 조직은 목록 그 자체다(U4-2).
  const seeEmail = canSeeField(ctx, fields.email)
  const seeJob = canSeeField(ctx, fields.job)
  return rows.map((p) => ({
    id: p.id, version: p.version, name: p.name,
    ...(seeEmail ? { email: p.email } : {}),
    orgId: p.orgId, orgName: p.org?.name ?? null, title: p.title,
    ...(seeJob ? {
      jobRoleId: p.jobRoleId, jobRoleName: p.jobRole?.name ?? null,
      jobGrade: p.jobRole ? securityGrade(p.jobRole.ciaC, p.jobRole.ciaI, p.jobRole.ciaA) as Grade : null,
    } : {}),
    status: p.status as PersonStatus,
    retainUntil: dayOf(p.retainUntil),
    ...employmentOfRow(p),
    endsPast: externalEnded({ ...employmentOfRow(p), status: p.status as PersonStatus }, todayDay),
    // 사람마다 그 사람의 자산을 센 값이다 — 본인 줄은 늘 보인다(U4-3). 판정은 `asset.holder` 의 사본으로(U4-7)
    ...(canSeeField(ctx, assetHolderRef, { holderId: p.id }) ? { assetCount: p._count.assets } : {}),
    disposed: p._count.disposals > 0,
    disposable: isDisposable(p.status as PersonStatus, p.retainUntil, p._count.disposals > 0, today),
    ...syncOfRow(ctx, p),
  }))
}

/**
 * 전체 검색의 "사람" 묶음(step-U U-10). 임직원 목록과 같은 조회 권한 · 공개 범위 — 이름으로 찾고, 이메일은 `person.email` 이
 * 보일 때만 찾는다. 직무도 보일 때만 싣는다. **파기한 사람(이름을 가린 사람)은 찾지 않는다**(03-flows 18).
 */
export async function listPersonHits(ctx: Ctx, q: string, limit: number): Promise<SearchHit[]> {
  requireRead(ctx)
  const ci = partText(q)
  const seeEmail = canSeeField(ctx, fields.email)

  const rows = await prisma.person.findMany({
    where: { disposals: { none: {} }, OR: [{ name: ci }, ...(seeEmail ? [{ email: ci }] : [])] },
    include: { org: { select: { name: true } } },
    orderBy: [{ status: 'asc' }, { name: 'asc' }],
    take: limit,
  })
  return rows.map((p) => ({
    kind: 'person', id: p.id, label: p.name, href: `/people/${p.id}`,
    // "조직 · 직책"(03-decisions 13-99 · 리뷰 R-54) — 직무는 공개 범위로 가려지는 정보라 쓰지 않는다
    sub: personSubText({ orgName: p.org?.name, title: p.title }),
    ...(p.status !== 'ACTIVE' ? { tag: ko.personStatus[p.status] } : {}),
  }))
}

/** 파기할 수 있나 — 퇴사했고, 보유기간이 지났고(오늘보다 이른 날), 아직 파기하지 않았다(03-flows 18). */
function isDisposable(status: PersonStatus, retainUntil: Date | null, disposed: boolean, today: Date): boolean {
  return status === 'LEFT' && !disposed && retainUntil !== null && retainUntil < today
}

/** 행의 고용 형태 · 업체 · 종료일(03-flows 39 · 리뷰 R-254) — 날짜는 'YYYY-MM-DD' */
function employmentOfRow(p: { employment: PersonEmployment; vendor: string | null; endsOn: Date | null }): EmploymentFields {
  return { employment: p.employment, vendor: p.vendor, endsOn: dayOf(p.endsOn) }
}

/** 외부 인력 필터 — 퇴사 제외. `ENDED` 는 종료 예정일이 오늘보다 이른 사람(03-flows 39) */
function externalWhere(kind: 'ALL' | 'ENDED', today: string): Prisma.PersonWhereInput {
  return {
    employment: 'EXTERNAL', status: { not: 'LEFT' },
    ...(kind === 'ENDED' ? { endsOn: { lt: dayToDate(today) } } : {}),
  }
}

/** 고용 형태 입력을 저장할 값으로 — 규칙은 `nextEmployment` 하나(03-flows 39 "저장 규칙") */
function employmentData(before: EmploymentFields, input: EmploymentInput): { employment: PersonEmployment; vendor: string | null; endsOn: Date | null } {
  const next = nextEmployment(before, input)
  if (typeof next === 'string') throw new Invalid(ko.employmentErrors[next])
  return { employment: next.employment, vendor: next.vendor, endsOn: next.endsOn ? dayToDate(next.endsOn) : null }
}

/**
 * 대시보드 "곧 만료" 의 외부 인력 줄(03-flows 39 · 리뷰 R-254) — 퇴사가 아닌 외부 인력 가운데 종료 예정일이 `days` 안이거나 지난 사람.
 * `directory` 수정 권한(퇴사 처리를 할 사람)에게만 — 아니면 빈 목록. 이름 · 업체는 공개 범위를 두지 않는다(목록과 같음)
 */
export async function listExternalDue(ctx: Ctx, days: number): Promise<{ personId: string; name: string; vendor: string | null; on: string; days: number }[]> {
  if (!canManageDirectory(ctx)) return []
  const today = kstToday()
  const rows = await prisma.person.findMany({
    where: { employment: 'EXTERNAL', status: { not: 'LEFT' }, endsOn: { not: null, lte: dayToDate(shiftDays(today, days)) } },
    select: { id: true, name: true, vendor: true, endsOn: true },
  })
  return rows.map((r) => {
    const on = dayOf(r.endsOn)!
    return { personId: r.id, name: r.name, vendor: r.vendor, on, days: daysBetween(today, on) }
  })
}

/** 오늘 할 일 "외부 인력 종료 n명"(03-flows 39) — 종료 예정일이 지난 퇴사 전 외부 인력 수. `directory` 수정이 아니면 null(그리지 않음) */
export async function countExternalEnded(ctx: Ctx): Promise<number | null> {
  if (!canManageDirectory(ctx)) return null
  return prisma.person.count({ where: externalWhere('ENDED', kstToday()) })
}

/** 직책의 길이 상한(02-data-model person.title, 리뷰 R-54) */
export const TITLE_MAX = 40

/** 직책 — 앞뒤 공백을 빼고 비면 null, 40자를 넘으면 막는다. 보내지 않았으면(undefined) 그대로 */
function titleOf(raw: string | null | undefined): string | null | undefined {
  if (raw === undefined) return undefined
  const v = raw?.trim() ?? ''
  if (v.length > TITLE_MAX) throw new Invalid(`직책은 ${TITLE_MAX}자까지입니다.`)
  return v || null
}

export async function createPerson(
  ctx: Ctx,
  input: { email: string; name: string; orgId: string | null; jobRoleId: string | null; title?: string | null } & EmploymentInput,
): Promise<PersonDto> {
  requireManage(ctx)
  const name = input.name.trim()
  if (!name) throw new Invalid('이름을 입력해야 합니다.')
  const title = titleOf(input.title) ?? null
  // 고용 형태(03-flows 39) — 보내지 않으면 임직원
  const employment = employmentData({ employment: 'EMPLOYEE', vendor: null, endsOn: null }, input)

  try {
    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.person.create({
        data: {
          email: input.email.trim().toLowerCase(), name,
          orgId: input.orgId, jobRoleId: input.jobRoleId, title, ...employment,
          // 직무를 정한 시각 — 직무 기본 라이선스 요청(account, 03-flows 21)이 읽는다(02-data-model person.jobAssignedAt)
          jobAssignedAt: input.jobRoleId ? new Date() : null,
        },
      })
      await writeChangeLog(tx, ctx, {
        entity: 'person', entityId: row.id,
        type: 'PERSON_CREATE', label: `${row.name} <${row.email}>`,
        action: 'CREATE', after: row,
      })
      return row
    })
    return (await listPeople(ctx, {})).find((p) => p.id === created.id)!
  } catch (e) {
    // 메시지에 이메일을 넣지 않는다 — 룰북 03. 입력칸 값은 화면에 이미 있다.
    if (isUnique(e)) throw new Conflict('이미 등록된 이메일입니다.')
    throw e
  }
}

/** 그 직무의 등급. 직무가 없으면 물려줄 것이 없다. */
async function gradeOf(jobRoleId: string | null): Promise<GradeSource> {
  if (!jobRoleId) return null
  const r = await prisma.jobRole.findUnique({ where: { id: jobRoleId } })
  if (!r) throw new NotFound(jobRoleId)
  return {
    cia: { c: r.ciaC as 1 | 2 | 3, i: r.ciaI as 1 | 2 | 3, a: r.ciaA as 1 | 2 | 3 },
    jobRoleId: r.id,
  }
}

/**
 * 직무를 옮기면 함께 갱신될 자산 수. 수정 화면에 들어갈 때 먼저 보여준다 —
 * 직무 등급 변경과 같은 절차다(03-flows 3단계).
 */
export async function getHolderImpact(ctx: Ctx, personId: string): Promise<GradeImpactDto> {
  requireRead(ctx)
  return { jobRoleId: personId, affected: await countHolderAssets(personId) }
}

export async function updatePerson(
  ctx: Ctx,
  input: {
    id: string; version: number
    name?: string; orgId?: string | null; jobRoleId?: string | null; title?: string | null
    /** 근무지(13-257) — 접속 위치를 볼 수 있고 켜져 있을 때만 받는다 */
    workLocationId?: string | null
  } & EmploymentInput,
): Promise<{ regraded: number; skipped: number }> {
  requireManage(ctx)
  if (input.workLocationId !== undefined) {
    if (!canSeeAccessLocation(ctx) || !(await accessLocationMode()).on) throw new Forbidden()
  }
  const name = input.name?.trim()
  if (input.name !== undefined && !name) throw new Invalid('이름을 입력해야 합니다.')
  const title = titleOf(input.title)

  let roleChanged = false

  await prisma.$transaction(async (tx) => {
    const before = await tx.person.findUnique({ where: { id: input.id } })
    if (!before) throw new NotFound(input.id)

    roleChanged = input.jobRoleId !== undefined && before.jobRoleId !== input.jobRoleId
    // 숨긴 근무지는 새로 고를 수 없다(03-flows 30) — 이미 고른 값을 그대로 보내는 것은 된다
    if (input.workLocationId && input.workLocationId !== before.workLocationId) {
      const place = await tx.workLocation.findUnique({ where: { id: input.workLocationId }, select: { archivedAt: true } })
      if (!place || place.archivedAt) throw new Invalid(ko.workLocationErrors.gone)
    }
    // 고용 형태 · 업체 · 종료일(03-flows 39) — 셋 가운데 하나라도 오면 규칙대로 셋을 함께 적는다
    const touchEmployment = input.employment !== undefined || input.vendor !== undefined || input.endsOn !== undefined
    const employment = touchEmployment ? employmentData(employmentOfRow(before), input) : null

    const { count } = await tx.person.updateMany({
      where: { id: input.id, version: input.version },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(input.orgId !== undefined ? { orgId: input.orgId } : {}),
        ...(input.jobRoleId !== undefined ? { jobRoleId: input.jobRoleId } : {}),
        ...(title !== undefined ? { title } : {}),
        ...(input.workLocationId !== undefined ? { workLocationId: input.workLocationId } : {}),
        ...(employment ?? {}),
        // 직무를 바꾼 시각 — 같은 트랜잭션에서 적는다. 직무를 비우면 함께 비운다(02-data-model person.jobAssignedAt)
        ...(roleChanged ? { jobAssignedAt: input.jobRoleId ? new Date() : null } : {}),
        version: { increment: 1 },
      },
    })
    if (count === 0) throw new Conflict(ko.stale)

    const after = await tx.person.findUnique({ where: { id: input.id } })
    await writeChangeLog(tx, ctx, {
      entity: 'person', entityId: input.id,
      type: 'PERSON_UPDATE', label: `${after!.name} <${after!.email}>`,
      action: 'UPDATE', before, after,
    })
    // 로그인 계정의 이름도 같은 트랜잭션에서(03-flows 18 "이름을 변경할 때", 13-438)
    if (after!.name !== before.name) await renameLoginOfPerson(tx, after!)
    // 조직장이 다른 조직으로 옮기면 그 조직의 조직장을 비운다 — 같은 트랜잭션(03-flows 6, 03-decisions 13-43)
    if (input.orgId !== undefined && before.orgId !== input.orgId) {
      await clearHeadOf(tx, ctx, input.id, 'PERSON_MOVED', input.orgId)
    }
  })

  // 직무를 옮기면 그 사람이 들고 있는 자산의 등급도 새 직무를 따라간다.
  // 수백 건이 될 수 있어 사람 저장과 다른 트랜잭션으로 끊어 돌린다 — 직무 등급 변경과 같다.
  if (!roleChanged) return { regraded: 0, skipped: 0 }
  const { updated, skipped } = await regradeHolderAssets(
    ctx, input.id, await gradeOf(input.jobRoleId ?? null),
  )
  return { regraded: updated, skipped }
}

/** 직무 이동 뒤 아직 갱신되지 못한 보유 자산 수. 끊긴 일괄 갱신을 이어갈 때 쓴다. */
export async function getPendingHolderRegrade(
  ctx: Ctx,
  personId: string,
): Promise<GradeImpactDto> {
  requireRead(ctx)
  const p = await prisma.person.findUnique({ where: { id: personId } })
  if (!p) throw new NotFound(personId)
  return {
    jobRoleId: personId,
    affected: await countHolderAssets(personId, await gradeOf(p.jobRoleId)),
  }
}

/** 남은 보유 자산을 이어 갱신한다. 사람을 다시 저장하지 않아도 부를 수 있다. */
export async function regradeHolderRemaining(
  ctx: Ctx,
  personId: string,
): Promise<{ regraded: number; skipped: number }> {
  requireManage(ctx)
  const p = await prisma.person.findUnique({ where: { id: personId } })
  if (!p) throw new NotFound(personId)
  const { updated, skipped } = await regradeHolderAssets(ctx, personId, await gradeOf(p.jobRoleId))
  return { regraded: updated, skipped }
}

/**
 * 퇴사를 막는 자산 — 사용자의 자산 가운데 회수 접수하지 않은 것(03-decisions 13-155). 회수 접수한 뒤 수리 입고한 기기(`repairAfterReturn`)는
 * 받은 기기라 빠진다(13-435 · 리뷰 R-394) — core `blocksLeave` 와 같은 기준이다. 분실로 확정한 자산도 빠진다(13-461 · 리뷰 R-428).
 */
const LEAVE_BLOCKING_ASSETS = {
  opStatus: { in: [...LEAVE_BLOCKING_STATUSES] }, NOT: { opStatus: 'REPAIR', repairAfterReturn: true }, ...NOT_LOST_WHERE,
} satisfies Prisma.AssetWhereInput

/**
 * 퇴사 정리 상자의 "퇴사 확정" 을 켤지(03-decisions 13-161 · 리뷰 R-68) — 퇴사를 막는 자산의 수. 퇴사 처리(`changePersonStatus`)와
 * **같은 셈**이다. 상자는 막는 것을 바꾸지 않는다 — 단추가 켜져도 서버가 퇴사 처리 때 다시 센다. 퇴사 처리를 할 수 있는 사람만 읽는다.
 */
export async function countLeaveBlockingAssets(ctx: Ctx, personId: string): Promise<number> {
  if (!canMarkPersonLeft(ctx)) throw new Forbidden()
  // 퇴사 처리와 같은 길 — 사람 줄의 관계 수(`_count.assets`)로 센다. 자산 표(lifecycle 소유)를 직접 읽지 않는다(tests/arch/layer)
  const p = await prisma.person.findUnique({
    where: { id: personId }, select: { _count: { select: { assets: { where: LEAVE_BLOCKING_ASSETS } } } },
  })
  if (!p) throw new NotFound(personId)
  return p._count.assets
}

/**
 * 상태 변경. 퇴사는 시스템 운영자만 하고, 회수 접수하지 않은 자산(사용 중 · 수리 중)이 남아 있으면 막는다(03-decisions 13-155).
 * 퇴사로 바꿀 때 보유기간을 함께 정한다 — docs/screens.md.
 */
export async function changePersonStatus(
  ctx: Ctx,
  input: { id: string; version: number; status: PersonStatus; retainUntil?: string },
): Promise<void> {
  if (input.status === 'LEFT') {
    if (!canMarkPersonLeft(ctx)) throw new Forbidden()
  } else {
    requireManage(ctx)
  }
  // 파기 예정일의 가장 이른 날은 내일(한국 날짜, 03-decisions 13-172 ②) — 날짜 칸의 `min` 과 같은 규칙. 칸이 비어 오면 아래 기본값
  const today = kstToday()
  if (input.status === 'LEFT' && input.retainUntil !== undefined && isRetainTooEarly(input.retainUntil, today)) {
    throw new Invalid(ko.retainTooEarly)
  }

  await prisma.$transaction(async (tx) => {
    const before = await tx.person.findUnique({
      where: { id: input.id },
      // 퇴사를 막는 셈은 사용 중 · 수리 중만(03-decisions 13-155, 리뷰 R-65 바) — 회수 접수한 자산(초기화 필요)은 받은 기기다.
      // 사용자 · 등급은 초기화 완료까지 남아(03-flows 6) 그 기기를 찾을 실마리가 끊기지 않는다. 목록의 보유 자산 수(폐기 제외)와는 다른 셈이다.
      // 퇴사 정리 상자의 "회수할 자산"(리뷰 R-68)과 같은 목록(`LEAVE_BLOCKING_STATUSES`)이다
      include: { _count: { select: { assets: { where: LEAVE_BLOCKING_ASSETS } } } },
    })
    if (!before) throw new NotFound(input.id)

    if (!canChangeStatus(before.status as PersonStatus, input.status)) {
      throw statusDenied(before.status as PersonStatus, input.status)
    }
    if (input.status === 'LEFT' && !canMarkLeft(before._count.assets)) {
      throw new Conflict(
        `회수 접수하지 않은 자산이 ${before._count.assets}건 남아 있어 퇴사 처리할 수 없습니다. 회수 접수를 먼저 하십시오.`,
      )
    }
    // 같은 이메일의 로그인 계정을 막는다(03-flows 18, F-1). 같은 트랜잭션 — 막지 못하면 퇴사 처리도 되돌린다.
    if (input.status === 'LEFT') await lockLoginOfPerson(tx, ctx, { id: before.id, email: before.email })

    const retainUntil =
      input.status === 'LEFT'
        ? dayToDate(input.retainUntil ?? defaultRetainUntil(today))
        : null

    const { count } = await tx.person.updateMany({
      where: { id: input.id, version: input.version },
      data: { status: input.status, retainUntil, version: { increment: 1 } },
    })
    if (count === 0) throw new Conflict(ko.stale)

    const after = await tx.person.findUnique({ where: { id: input.id } })
    await writeChangeLog(tx, ctx, {
      entity: 'person', entityId: input.id,
      type: input.status === 'LEFT' ? 'PERSON_LEFT' : 'PERSON_STATUS',
      // 상태는 화면 말(13-159 ④) — 같은 줄 변경 내용이 쓰는 06-glossary "상태값" 표 하나
      label: `${before.name} → ${changeEnumWord('person', 'status', input.status) ?? input.status}`,
      action: 'UPDATE', before, after,
    })
    // 조직장이 퇴사하면 조직장을 비운다 — 같은 트랜잭션(03-flows 18, 03-decisions 13-43). 휴직은 그대로 둔다
    if (input.status === 'LEFT') await clearHeadOf(tx, ctx, input.id, 'PERSON_LEFT')
  })
}

/**
 * 퇴사 되돌리기 — 파기 전의 퇴사자를 재직으로 되돌린다(01-structure R-23, 03-flows 18, 03-decisions "확정 (2026-11-19, 셋째)").
 * 시스템 운영자만. 상태는 재직, 보유기한은 비우고, 같은 이메일의 로그인 막음을 지운다. 끊었던 세션은 되살리지 않는다.
 * 사람 행 · 막음 · 이력(`PERSON_STATUS` + 사유, `LOGIN_UNLOCK`)이 한 트랜잭션이다(절대 규칙 6).
 * 파기한 사람은 되돌리지 못한다 — 이름 · 이메일이 이미 가려졌다. 새 사람으로 등록한다.
 */
export async function revertPersonLeft(
  ctx: Ctx,
  input: { id: string; version: number; reason: string },
): Promise<void> {
  if (!canMarkPersonLeft(ctx)) throw new Forbidden()
  const reason = input.reason.trim()
  if (!reason) throw new Invalid('퇴사 취소 사유를 입력해야 합니다.')
  if (reason.length > REVERT_REASON_MAX) throw new Invalid(`사유는 ${REVERT_REASON_MAX}자까지 입력할 수 있습니다.`)

  await prisma.$transaction(async (tx) => {
    const found = await tx.person.findUnique({
      where: { id: input.id },
      include: { _count: { select: { disposals: true } } },
    })
    if (!found) throw new NotFound(input.id)
    const { _count, ...before } = found
    if (_count.disposals > 0) throw new Conflict('파기한 사람은 퇴사를 취소할 수 없습니다. 새 사람으로 등록하십시오.')
    if (before.status !== 'LEFT') throw new Conflict('퇴사한 사람만 퇴사를 취소할 수 있습니다.')

    const { count } = await tx.person.updateMany({
      where: { id: before.id, version: input.version },
      data: { status: 'ACTIVE', retainUntil: null, version: { increment: 1 } },
    })
    if (count === 0) throw new Conflict('다른 사람이 먼저 수정했습니다. 새로 불러온 뒤 다시 하십시오.')
    await unlockLoginOfPerson(tx, ctx, { email: before.email })

    const after = await tx.person.findUniqueOrThrow({ where: { id: before.id } })
    await writeChangeLog(tx, ctx, {
      entity: 'person', entityId: before.id, type: 'PERSON_STATUS',
      label: `${before.name} → ${changeEnumWord('person', 'status', 'ACTIVE')} (퇴사 취소)`,
      action: 'UPDATE', before, after: { ...after, reason },
    })
  })
}

/**
 * 파기 — 보유기간이 지난 퇴사자의 이름 · 이메일을 되돌릴 수 없는 값으로 바꾸고 직책을 비운다(2026-11-19, 03-flows 18 ·
 * 03-decisions 5-3 (가) · 13-136 — 직책은 조직과 함께 한 사람을 가리킨다. 조직은 그대로).
 * 행은 지우지 않는다(자산 · 계정 · 이력이 그 행을 가리킨다). 같은 이메일의 로그인 계정도 함께 가린다(F-1).
 * 사람 행 · 계정 · `person_disposal` · 이력이 한 트랜잭션이다(절대 규칙 6). 이력에는 이름 · 이메일 · 직책을 적지 않는다.
 */
export async function disposePerson(ctx: Ctx, input: { id: string; version: number }, now = new Date()): Promise<void> {
  if (!canMarkPersonLeft(ctx)) throw new Forbidden()
  let pledgeFiles: string[] = []
  await prisma.$transaction(async (tx) => {
    const p = await tx.person.findUnique({
      where: { id: input.id },
      include: { _count: { select: { disposals: true } } },
    })
    if (!p) throw new NotFound(input.id)
    const disposed = p._count.disposals > 0
    if (disposed) throw new Conflict('이미 파기한 사람입니다.')
    if (p.status !== 'LEFT') throw new Conflict('퇴사한 사람만 파기할 수 있습니다.')
    if (!isDisposable(p.status as PersonStatus, p.retainUntil, disposed, dayToDate(kstToday(now)))) {
      throw new Conflict(`보유기간(${showDate(dayOf(p.retainUntil), { empty: '없음' })})이 지나야 파기할 수 있습니다.`)
    }

    const { count } = await tx.person.updateMany({
      where: { id: p.id, version: input.version },
      data: { name: DISPOSED_NAME, email: disposedEmail(p.id), title: null, workLocationId: null, vendor: null, endsOn: null, version: { increment: 1 } },
    })
    if (count === 0) throw new Conflict('다른 사람이 먼저 수정했습니다. 새로 불러온 뒤 다시 하십시오.')
    // 가리기 **전의** 이메일로 계정을 찾는다.
    const { maskedUserId } = await maskLoginOfEmail(tx, ctx, p.email)
    // 가린 계정의 권한을 회수한다 — 계정 삭제와 같은 처리(03-flows 18, 13-467 · 리뷰 R-433)
    if (maskedUserId) await revokeDisposedLoginTx(tx, ctx, maskedUserId)
    // 임직원 자동 반영의 보인 시각 · 확인 필요 줄(03-flows 14-3 "보관" · 18) — 같은 directory 의 표라 같은 트랜잭션에서
    await tx.peopleSyncSeen.deleteMany({ where: { email: p.email } })
    await tx.peopleSyncCheck.deleteMany({ where: { personId: p.id } })
    await tx.peopleSyncHidden.deleteMany({ where: { personId: p.id } })
    await tx.personDisposal.create({
      data: { personId: p.id, retainedUntil: p.retainUntil!, disposedAt: now, disposedBy: ctx.userId, method: 'MASK' },
    })
    // 보안 서약 · 교육 이수(03-flows 18 · 34, 리뷰 R-238) — 줄을 지우고, 서약서 파일은 커밋 뒤 지운다
    pledgeFiles = (await tx.securityPledge.findMany({ where: { personId: p.id, fileKey: { not: null } }, select: { fileKey: true } }))
      .map((f) => f.fileKey!)
    await tx.securityPledge.deleteMany({ where: { personId: p.id } })
    await tx.trainingCompletion.deleteMany({ where: { personId: p.id } })
    // 파기할 사람이 0명이 되면 — 보유기간 경과 묶음 알림을 같은 트랜잭션에서 처리 완료로(03-decisions 13-28, 03-flows 17)
    if ((await tx.person.count({ where: retentionOverdue(kstToday(now)) })) === 0) {
      await resolveNotices(tx, 'PERSON_RETENTION', null, now)
    }
    await writeChangeLog(tx, ctx, {
      entity: 'person', entityId: p.id, type: 'PERSON_DISPOSE',
      label: `임직원 파기 — ${p.id.slice(0, 8)}`,
      action: 'UPDATE',
      before: { status: 'LEFT', retainUntil: dayOf(p.retainUntil) },
      after: { method: 'MASK' },
    })
  })
  await deletePledgeFiles(input.id, pledgeFiles)
}

// ── 조직 ──────────────────────────────────────────────

/**
 * 조직도. 숫자(`peopleCount`)는 그 조직과 **하위 조직 전체**의 인원이고 퇴사자만 뺀다 — 휴직자는 센다(03-flows 6 "조직과 분류의
 * 숫자", 03-decisions 13-44). 사람 수는 조직마다 한 번에 세고(`groupBy`) 트리를 아래에서 위로 더한다. 조직장 이름은 목록 그 자체다.
 */
export async function listOrgTree(ctx: Ctx): Promise<OrgNodeDto[]> {
  requireRead(ctx)
  const [rows, counts] = await Promise.all([
    prisma.org.findMany({
      include: { head: { select: { name: true } } },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    }),
    prisma.person.groupBy({
      by: ['orgId'], where: { orgId: { not: null }, status: { not: 'LEFT' } }, _count: { _all: true },
    }),
  ])
  const direct = new Map(counts.map((c) => [c.orgId!, c._count._all]))
  const nodes = new Map<string, OrgNodeDto>()
  for (const o of rows) {
    nodes.set(o.id, {
      id: o.id, version: o.version, parentId: o.parentId, name: o.name, sortOrder: o.sortOrder,
      peopleCount: 0, headId: o.headId, headName: o.head?.name ?? null, children: [],
    })
  }
  const roots: OrgNodeDto[] = []
  for (const o of rows) {
    const node = nodes.get(o.id)!
    if (o.parentId && nodes.has(o.parentId)) nodes.get(o.parentId)!.children.push(node)
    else roots.push(node)
  }
  // 뿌리에서 내려가며 더한다 — 상위 관계가 끊겨 뿌리에서 닿지 않는 조직은 화면에도 없다(지금과 같다)
  const total = (n: OrgNodeDto): number =>
    (n.peopleCount = (direct.get(n.id) ?? 0) + n.children.reduce((sum, c) => sum + total(c), 0))
  roots.forEach(total)
  return roots
}

/**
 * 이 조직들과 그 아래 조직 전체의 id(고른 순서 뒤에 하위). 조직 표를 한 번 읽어 아래로 따라간다 — 이미 본 조직은 다시 보지 않으므로
 * 상위 관계가 끊겨 순환이 있어도 멈춘다. 없는 id 는 빠진다.
 */
async function subtreeOrgIdsOf(ids: string[]): Promise<string[]> {
  if (ids.length === 0) return []
  const rows = await prisma.org.findMany({ select: { id: true, parentId: true } })
  const kids = new Map<string, string[]>()
  for (const r of rows) if (r.parentId) kids.set(r.parentId, [...(kids.get(r.parentId) ?? []), r.id])
  const known = new Set(rows.map((r) => r.id))
  const seen = new Set<string>()
  const queue = ids.filter((id) => known.has(id))
  while (queue.length > 0) {
    const id = queue.shift()!
    if (seen.has(id)) continue
    seen.add(id)
    queue.push(...(kids.get(id) ?? []))
  }
  return [...seen]
}

/** 다른 모듈이 조직으로 거를 때 — 고른 조직의 하위 조직까지(03-decisions 13-44). reads 가 연다. */
export async function listSubtreeOrgIds(ctx: Ctx, ids: string[]): Promise<string[]> {
  requireRead(ctx)
  return subtreeOrgIdsOf(ids)
}

/**
 * 조직 상세의 "보유 자산 n대"(03-flows 6, 03-decisions 13-44 · 13-53) — 그 조직과 하위 조직의 사람이 사용자인 자산, 폐기 제외.
 * **퇴사한 사용자의 자산도 센다** — 회수할 자산이 숫자에서 빠지지 않게, 누르면 간 자산 목록 `?orgId=` 와 같은 집합(13-53).
 * 자산 사용자에서 나온 값이라 `asset.holder` 가 일반으로 보일 때만 준다(사람별 자산 수와 같은 공개 범위). 여러 사람의 합이라
 * 본인 예외는 없다. 숨김이면 `null` — 화면이 칸째 뺀다. 임직원 목록의 자산 수와 같은 길(`_count.assets`)로 센다.
 */
export async function countOrgAssets(ctx: Ctx, orgId: string): Promise<number | null> {
  requireRead(ctx)
  if (!canSeeField(ctx, assetHolderRef)) return null
  const ids = await subtreeOrgIdsOf([orgId])
  if (ids.length === 0) throw new NotFound(orgId)
  const people = await prisma.person.findMany({
    where: { orgId: { in: ids } },
    select: { _count: { select: { assets: { where: { opStatus: { not: 'DISPOSED' } } } } } },
  })
  return people.reduce((sum, p) => sum + p._count.assets, 0)
}

/**
 * 조직 구성원 표(screens "조직 관리") — 그 조직에 **바로 속한** 사람(하위 조직 사람은 그 조직을 골라 본다, 03-decisions 13-44).
 * 임직원 목록과 같은 줄 · 같은 공개 범위에 활성 계정 수와 조직장 표시를 더한다. 계정 수는 `software.holder` 의 사본으로 판정한다
 * (03-decisions 13-18) — 그 사람에 대해 보이면 싣고(본인 줄은 늘), 아니면 칸이 없다. 계정 표는 위 층의 것이라 core 창구로 센다.
 */
export async function listOrgMembers(ctx: Ctx, orgId: string): Promise<OrgMemberDto[]> {
  requireRead(ctx)
  const org = await prisma.org.findUnique({ where: { id: orgId }, select: { headId: true } })
  if (!org) throw new NotFound(orgId)
  const people = await listPeople(ctx, { orgId })
  const seen = people.filter((p) => canSeeField(ctx, accountHolderRef, { holderId: p.id }))
  // 같은 이름일 때만 "조직 · 직책"(screens "사람 이름 옆 보조 글", 리뷰 R-57). 파기해 이름을 가린 사람은 판정 함수가 뺀다
  const [accounts, subs] = await Promise.all([countActiveAccountsOf(seen.map((p) => p.id)), sameNameSubs(ctx, people.map((p) => p.id))])
  return people.map((p) => ({
    ...p,
    ...(accounts.has(p.id) ? { accountCount: accounts.get(p.id)! } : {}),
    ...(subs.has(p.id) ? { sub: subs.get(p.id)! } : {}),
    isHead: p.id === org.headId,
  }))
}

/**
 * 그 사람이 조직장인 조직의 조직장을 비운다(03-flows 6 · 18, 03-decisions 13-43). 퇴사 · 조직 이동이 **자기 트랜잭션(tx)** 안에서
 * 부른다 — 사람 변경 · 조직장 비우기 · 이력이 한 경계다(절대 규칙 6). 조직마다 `ORG_UPDATE` 한 줄, 사유는 `after.reason`.
 * `keepOrgId` — 옮겨 간 조직(그 조직의 조직장일 수는 없지만, 같은 조직으로 "옮기면" 비우지 않는다).
 * 사람 행을 먼저 고친 뒤 부르므로(행 잠금), 같은 때 그 사람을 조직장으로 고른 저장이 끝나기를 기다렸다가 본다 — `updateOrg` 참고.
 */
async function clearHeadOf(
  tx: Prisma.TransactionClient, ctx: Ctx, personId: string, reason: 'PERSON_LEFT' | 'PERSON_MOVED', keepOrgId?: string | null,
): Promise<void> {
  const orgs = await tx.org.findMany({
    where: { headId: personId, ...(keepOrgId ? { id: { not: keepOrgId } } : {}) },
  })
  for (const before of orgs) {
    await tx.org.update({ where: { id: before.id }, data: { headId: null, version: { increment: 1 } } })
    const after = await tx.org.findUniqueOrThrow({ where: { id: before.id } })
    await writeChangeLog(tx, ctx, {
      entity: 'org', entityId: before.id, type: 'ORG_UPDATE',
      label: before.name, action: 'UPDATE', before, after: { ...after, reason },
    })
  }
}

async function depthOf(tx: { org: { findUnique: typeof prisma.org.findUnique } }, id: string) {
  let depth = 1
  let cur = await tx.org.findUnique({ where: { id } })
  while (cur?.parentId) {
    depth += 1
    if (depth > MAX_ORG_DEPTH) throw new Conflict('조직 단계가 너무 깊습니다.')
    cur = await tx.org.findUnique({ where: { id: cur.parentId } })
  }
  return depth
}

/** 그 조직을 뿌리로 한 가지의 높이. 자신만 있으면 1 이다. */
async function heightOf(
  tx: { org: { findMany: typeof prisma.org.findMany } },
  id: string,
  depth = 1,
): Promise<number> {
  const children = await tx.org.findMany({ where: { parentId: id }, select: { id: true } })
  if (children.length === 0) return depth
  const heights = await Promise.all(children.map((c) => heightOf(tx, c.id, depth + 1)))
  return Math.max(...heights)
}

/**
 * 같은 상위(최상위끼리 포함) 아래 같은 이름의 다른 조직이 있으면 막는다(02-data-model org · 03-decisions 13-178). 유일 인덱스가 없어
 * (이미 겹친 행이 있을 수 있다) 같은 때 들어온 두 저장이 서로를 못 보고 함께 통과할 수 있다 — 트랜잭션 잠금 하나로 조직 이름 검사를
 * 한 줄로 세운다. 잠금은 이 트랜잭션이 끝나면 풀린다.
 */
async function assertOrgNameFree(
  tx: Prisma.TransactionClient, target: { id?: string; parentId: string | null; name: string },
): Promise<void> {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('org:name'))::text AS locked`
  const siblings = await tx.org.findMany({
    where: { parentId: target.parentId }, select: { id: true, parentId: true, name: true },
  })
  if (findSiblingNamed(siblings, target)) throw new Conflict(ko.orgNameTaken(orgNameKey(target.name)))
}

export async function createOrg(
  ctx: Ctx,
  input: { parentId: string | null; name: string },
): Promise<{ id: string }> {
  requireManage(ctx)
  const name = input.name.trim()
  if (!name) throw new Invalid('이름을 입력해야 합니다.')

  // 만든 조직의 id 만 돌려준다 — 화면이 그 조직을 고른 채로 돌아가게(U-12e)
  return prisma.$transaction(async (tx) => {
    if (input.parentId) {
      const parent = await tx.org.findUnique({ where: { id: input.parentId } })
      if (!parent) throw new NotFound(input.parentId)
      if ((await depthOf(tx, input.parentId)) >= MAX_ORG_DEPTH) {
        throw new Conflict(`조직은 ${MAX_ORG_DEPTH}단계까지만 만듭니다.`)
      }
    }
    await assertOrgNameFree(tx, { parentId: input.parentId, name })
    const last = await tx.org.findFirst({
      where: { parentId: input.parentId },
      orderBy: { sortOrder: 'desc' },
    })
    const row = await tx.org.create({
      data: { parentId: input.parentId, name, sortOrder: (last?.sortOrder ?? -1) + 1 },
    })
    await writeChangeLog(tx, ctx, {
      entity: 'org', entityId: row.id, type: 'ORG_CREATE',
      label: row.name, action: 'CREATE', after: row,
    })
    return { id: row.id }
  })
}

export async function updateOrg(
  ctx: Ctx,
  input: {
    id: string; version: number; name?: string; sortOrder?: number; parentId?: string | null
    /** 조직장(03-decisions 13-43) — 그 조직에 바로 속한 재직자. `null` 이면 비운다. 빼면 그대로 */
    headId?: string | null
  },
): Promise<void> {
  requireManage(ctx)
  const name = input.name?.trim()
  if (input.name !== undefined && !name) throw new Invalid('이름을 입력해야 합니다.')
  if (input.parentId !== undefined && input.parentId === input.id) {
    throw new Conflict('자기 자신을 상위 조직으로 둘 수 없습니다.')
  }

  await prisma.$transaction(async (tx) => {
    const before = await tx.org.findUnique({ where: { id: input.id } })
    if (!before) throw new NotFound(input.id)

    // 자기 자손을 상위로 두면 순환이 생긴다.
    // 상한은 깊이 제한이 아니라 조직 총 건수다 — 깊이 제한을 쓰면 깊은 사슬에서 추적이 끊긴다.
    if (input.parentId) {
      const limit = await tx.org.count()
      let cur = await tx.org.findUnique({ where: { id: input.parentId } })
      let hops = 0
      while (cur) {
        if (cur.id === input.id) throw new Conflict('하위 조직을 상위로 둘 수 없습니다.')
        if (++hops > limit) throw new Conflict('조직 상위 관계가 끊어져 있습니다.')
        cur = cur.parentId ? await tx.org.findUnique({ where: { id: cur.parentId } }) : null
      }
    }

    // 옮길 때도 깊이를 본다. 추가에만 검사를 두면 이동으로 5단계를 넘길 수 있다.
    if (input.parentId) {
      const parentDepth = await depthOf(tx, input.parentId)
      const subtree = await heightOf(tx, input.id)
      if (parentDepth + subtree > MAX_ORG_DEPTH) {
        throw new Conflict(`이동하면 ${parentDepth + subtree}단계가 됩니다. ${MAX_ORG_DEPTH}단계까지만 둘 수 있습니다.`)
      }
    }

    // 같은 상위 아래 같은 이름(13-178) — 이름이나 상위가 **바뀔 때만** 본다. 이미 겹쳐 있던 조직도 조직장 · 순서는 고칠 수 있다
    const nextParent = input.parentId !== undefined ? input.parentId : before.parentId
    const nextName = name ?? before.name
    if (nextParent !== before.parentId || orgNameKey(nextName) !== orgNameKey(before.name)) {
      await assertOrgNameFree(tx, { id: input.id, parentId: nextParent, name: nextName })
    }

    // 조직장은 그 조직에 **바로 속한 재직자**만(03-flows 6). 사람 행을 잠그고 본다 — 같은 때 그 사람을 다른 조직으로 옮기거나 퇴사
    // 처리하면 그 저장이 끝난 값을 보고 막거나, 이 저장이 먼저 끝나면 그쪽이 조직장을 비운다(`clearHeadOf`). 바꾸지 않으면 보지 않는다
    // — 휴직한 조직장도 이름 · 상위만 고칠 수 있다.
    if (input.headId && input.headId !== before.headId) {
      await tx.$queryRaw`SELECT 1 FROM person WHERE id = ${input.headId}::uuid FOR UPDATE`
      const head = await tx.person.findUnique({ where: { id: input.headId }, select: { orgId: true, status: true } })
      if (!head) throw new NotFound(input.headId)
      if (head.orgId !== input.id) throw new Conflict('조직장은 이 조직에 바로 속한 임직원 가운데 선택하십시오.')
      if (head.status !== 'ACTIVE') throw new Conflict('조직장은 재직 중인 임직원 가운데 선택하십시오.')
    }

    const { count } = await tx.org.updateMany({
      where: { id: input.id, version: input.version },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
        ...(input.headId !== undefined ? { headId: input.headId } : {}),
        version: { increment: 1 },
      },
    })
    if (count === 0) throw new Conflict(ko.stale)

    const after = await tx.org.findUnique({ where: { id: input.id } })
    await writeChangeLog(tx, ctx, {
      entity: 'org', entityId: input.id, type: 'ORG_UPDATE',
      label: after!.name, action: 'UPDATE', before, after,
    })
  })
}

/**
 * 재직자 · 휴직자 · 하위 조직 · 공용 자산이 있으면 막는다. 퇴사자(파기한 사람 포함)만 남았으면 확인을 받고
 * 상위 조직으로 옮긴 뒤(없으면 비움) 삭제한다 — 사람마다 `PERSON_UPDATE` 한 줄, 한 트랜잭션(flows/lifecycle 6 "조직 · 직무 · 분류 · 설치 위치를 삭제할 때", 리뷰 R-424).
 */
export async function deleteOrg(ctx: Ctx, id: string, opts: { confirmed?: boolean } = {}): Promise<void> {
  requireDeleteOrg(ctx)
  await prisma.$transaction(async (tx) => {
    const row = await tx.org.findUnique({ where: { id } })
    if (!row) throw new NotFound(id)

    const children = await tx.org.count({ where: { parentId: id } })
    if (children > 0) throw new Conflict('하위 조직이 있어 삭제할 수 없습니다. 아래부터 삭제하십시오.')

    const people = await tx.person.count({ where: { orgId: id, status: { not: 'LEFT' } } })
    if (people > 0) throw new Conflict(`소속 임직원이 ${people}명 있어 삭제할 수 없습니다.`)

    // 공용 자산의 사용 조직(03-flows 6 "공용 배정" · 리뷰 385) — 지우면 "사용 중 · 사용자 없음" 이 되므로 막는다
    const shared = await countSharedAssetsOfOrgTx(tx, id)
    if (shared > 0) throw new Conflict(`공용 자산이 ${shared}대 있어 삭제할 수 없습니다.`)

    // 거절 조건을 모두 본 뒤 확인을 묻는다(R-424). 남은 사람은 모두 퇴사자다
    const left = await tx.person.findMany({ where: { orgId: id }, orderBy: { id: 'asc' } })
    const parent = row.parentId ? await tx.org.findUnique({ where: { id: row.parentId } }) : null
    requireConfirm(opts.confirmed ?? false, [left.length > 0 && ko.orgDeleteLeft(left.length, parent?.name ?? null)])
    for (const before of left) {
      const after = await tx.person.update({ where: { id: before.id }, data: { orgId: parent?.id ?? null, version: { increment: 1 } } })
      await writeChangeLog(tx, ctx, { entity: 'person', entityId: after.id, type: 'PERSON_UPDATE', label: `${after.name} <${after.email}>`, action: 'UPDATE', before, after })
    }
    await tx.org.delete({ where: { id } })
    await writeChangeLog(tx, ctx, {
      entity: 'org', entityId: id, type: 'ORG_DELETE',
      label: row.name, action: 'DELETE', before: row,
    })
  })
}

// ── 직무와 등급 ───────────────────────────────────────

/** 직무 및 보안 등급 화면의 표 — 등급 · 점수 · 물려받은 자산 수가 실린다. `job_grade` 조회(13-171 ①) */
export async function listJobRoles(ctx: Ctx): Promise<JobRoleDto[]> {
  requireReadJobGrade(ctx)
  const [rows, inherited] = await Promise.all([
    prisma.jobRole.findMany({
      // 인원은 퇴사 제외(03-decisions 13-53) — 조직 인원과 같은 기준, 누르면 간 임직원 목록(퇴사 제외)의 건수와 같다
      include: { _count: { select: { people: { where: { status: { not: 'LEFT' } } } } } },
      orderBy: [{ order: 'asc' }, { name: 'asc' }],
    }),
    countInheritedByRole(),
  ])
  return rows.map((r) => ({
    id: r.id, version: r.version, name: r.name,
    cia: { c: r.ciaC as 1 | 2 | 3, i: r.ciaI as 1 | 2 | 3, a: r.ciaA as 1 | 2 | 3 },
    order: r.order, peopleCount: r._count.people, inheritedAssets: inherited.get(r.id) ?? 0,
  }))
}

export async function createJobRole(
  ctx: Ctx,
  /**
   * `extra` — 직무 추가 칸이 함께 보낸 위 층 모듈의 값(`{ <모듈 id>: 값 }`, 예: account 의 기본 라이선스). **열어 보지 않고** core 의
   * 갈고리로 넘긴다(03-decisions 13-93) — 모양 · 권한 검사는 갈고리가 한다
   */
  input: { name: string; cia: Cia; extra?: unknown },
): Promise<void> {
  requireJobGrade(ctx)
  const name = input.name.trim()
  if (!name) throw new Invalid('이름을 입력해야 합니다.')
  if (!isCia(input.cia)) throw new Invalid('등급은 1~3 이어야 합니다.')

  try {
    await prisma.$transaction(async (tx) => {
      const last = await tx.jobRole.findFirst({ orderBy: { order: 'desc' } })
      const row = await tx.jobRole.create({
        data: {
          name, ciaC: input.cia.c, ciaI: input.cia.i, ciaA: input.cia.a,
          order: (last?.order ?? -1) + 1,
        },
      })
      await writeChangeLog(tx, ctx, {
        entity: 'job_role', entityId: row.id, type: 'ROLE_CREATE',
        label: `${row.name} (${row.ciaC}/${row.ciaI}/${row.ciaA})`,
        action: 'CREATE', after: row,
      })
      // 위 층 모듈이 같은 트랜잭션에서 잇는다(기본 라이선스 — 04-architecture `onCreate`). 하나라도 막히면 직무도 만들어지지 않는다
      await runCreateHooks('job_role', tx, ctx, row.id, input.extra)
    })
  } catch (e) {
    if (isUnique(e)) throw new Conflict('같은 이름의 직무가 이미 있습니다.')
    throw e
  }
}

/** 등급을 바꾸기 전에 영향받는 자산 수를 보여준다 — docs/design/03-flows.md 1단계. */
export async function getGradeImpact(ctx: Ctx, jobRoleId: string): Promise<GradeImpactDto> {
  requireReadJobGrade(ctx)
  return { jobRoleId, affected: await countInheritedAssets(jobRoleId) }
}

/**
 * 아직 직무 등급을 물려받지 못한 자산 수.
 * 일괄 갱신이 중간에 멈췄을 때 남은 건을 보여주고 이어 갱신하는 데 쓴다.
 */
export async function getPendingRegrade(ctx: Ctx, jobRoleId: string): Promise<GradeImpactDto> {
  requireReadJobGrade(ctx)
  const role = await prisma.jobRole.findUnique({ where: { id: jobRoleId } })
  if (!role) throw new NotFound(jobRoleId)
  const cia = { c: role.ciaC as 1 | 2 | 3, i: role.ciaI as 1 | 2 | 3, a: role.ciaA as 1 | 2 | 3 }
  return { jobRoleId, affected: await countInheritedAssets(jobRoleId, cia) }
}

/**
 * 남은 자산을 이어 갱신한다. 직무를 저장하지 않아도 부를 수 있다 —
 * 중간에 실패한 일괄 갱신을 재실행으로 이어가라는 docs/design/03-flows.md 3단계.
 */
export async function regradeRemaining(
  ctx: Ctx,
  jobRoleId: string,
): Promise<{ regraded: number; skipped: number }> {
  requireJobGrade(ctx)
  const role = await prisma.jobRole.findUnique({ where: { id: jobRoleId } })
  if (!role) throw new NotFound(jobRoleId)
  const cia = { c: role.ciaC as 1 | 2 | 3, i: role.ciaI as 1 | 2 | 3, a: role.ciaA as 1 | 2 | 3 }
  const { updated, skipped } = await regradeInheritedAssets(ctx, jobRoleId, cia)
  return { regraded: updated, skipped }
}

// 직무 삭제는 물려받은 자산이 남아 있으면 막는다 — deleteJobRole 을 보라.

/**
 * 직무 수정. 등급이 바뀌면 물려받은 자산을 100건씩 끊어 갱신한다.
 * 자산 갱신은 직무 저장 트랜잭션 밖이다 — 수백 건 동안 잠금을 끌지 않기 위해서다.
 */
export async function updateJobRole(
  ctx: Ctx,
  input: { id: string; version: number; name?: string; cia?: Cia; order?: number },
): Promise<{ regraded: number }> {
  requireJobGrade(ctx)
  const name = input.name?.trim()
  if (input.name !== undefined && !name) throw new Invalid('이름을 입력해야 합니다.')
  if (input.cia !== undefined && !isCia(input.cia)) throw new Invalid('등급은 1~3 이어야 합니다.')

  let gradeChanged = false

  try {
    await prisma.$transaction(async (tx) => {
      const before = await tx.jobRole.findUnique({ where: { id: input.id } })
      if (!before) throw new NotFound(input.id)

      gradeChanged =
        input.cia !== undefined &&
        (before.ciaC !== input.cia.c || before.ciaI !== input.cia.i || before.ciaA !== input.cia.a)

      const { count } = await tx.jobRole.updateMany({
        where: { id: input.id, version: input.version },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(input.cia !== undefined
            ? { ciaC: input.cia.c, ciaI: input.cia.i, ciaA: input.cia.a }
            : {}),
          ...(input.order !== undefined ? { order: input.order } : {}),
          version: { increment: 1 },
        },
      })
      if (count === 0) throw new Conflict(ko.stale)

      const after = await tx.jobRole.findUnique({ where: { id: input.id } })
      await writeChangeLog(tx, ctx, {
        entity: 'job_role', entityId: input.id, type: 'ROLE_UPDATE',
        label: `${after!.name} (${after!.ciaC}/${after!.ciaI}/${after!.ciaA})`,
        action: 'UPDATE', before, after,
      })
    })
  } catch (e) {
    if (isUnique(e)) throw new Conflict('같은 이름의 직무가 이미 있습니다.')
    throw e
  }

  if (!gradeChanged || !input.cia) return { regraded: 0 }
  const { updated } = await regradeInheritedAssets(ctx, input.id, input.cia)
  return { regraded: updated }
}

export async function deleteJobRole(ctx: Ctx, id: string, opts: { confirmed?: boolean } = {}): Promise<void> {
  requireDeleteJobRole(ctx)
  await prisma.$transaction(async (tx) => {
    const row = await tx.jobRole.findUnique({ where: { id } })
    if (!row) throw new NotFound(id)

    const people = await tx.person.count({ where: { jobRoleId: id, status: { not: 'LEFT' } } })
    if (people > 0) throw new Conflict(`이 직무인 임직원이 ${people}명 있어 삭제할 수 없습니다.`)

    // 등급을 물려받은 자산이 남아 있으면 지울 수 없다.
    // 지우면 inheritedFrom 이 사라진 직무를 가리켜 그 자산의 등급을 더는 갱신할 수 없다.
    const assets = await tx.asset.count({ where: { inheritedFrom: id } })
    if (assets > 0) {
      throw new Conflict(`이 직무의 등급을 물려받은 자산이 ${assets}건 있어 삭제할 수 없습니다.`)
    }

    // 기본 라이선스 지정도 함께 삭제된다 — 있으면 확인(confirm-0101, 리뷰 R-389)
    const defaults = await countJobDefaultPlans(tx, id)
    const left = await tx.person.findMany({ where: { jobRoleId: id }, orderBy: { id: 'asc' } })
    // 퇴사자 줄이 먼저, 기본 라이선스 줄이 다음(confirm-0101 "퇴사자만 남은 조직과 직무", 리뷰 R-424)
    requireConfirm(opts.confirmed ?? false, [left.length > 0 && ko.roleDeleteLeft(left.length), defaults > 0 && ko.roleDeleteDefaults(defaults)])
    for (const before of left) {
      const after = await tx.person.update({ where: { id: before.id }, data: { jobRoleId: null, version: { increment: 1 } } })
      await writeChangeLog(tx, ctx, { entity: 'person', entityId: after.id, type: 'PERSON_UPDATE', label: `${after.name} <${after.email}>`, action: 'UPDATE', before, after })
    }
    await tx.jobRole.delete({ where: { id } })
    await writeChangeLog(tx, ctx, {
      entity: 'job_role', entityId: id, type: 'ROLE_DELETE',
      label: row.name, action: 'DELETE', before: row,
    })
  })
}

// ── 임직원 가져오기(03-flows 14-1, 03-decisions 13-240, 리뷰 R-176) ──────────────
// 14 의 묶음 표 · 이력 · 되돌리기를 쓰지 않는다. 미리보기는 저장하지 않고, 적용 때 같은 파일로 다시 판정한다.

/** 파일 크기와 행 수 상한 — 자산 가져오기(03-flows 14)와 같다. api 도 크기를 먼저 본다 */
export const PEOPLE_IMPORT_MAX_BYTES = 1_000_000
export const PEOPLE_IMPORT_MAX_ROWS = 2_000

/** 가져오기는 `directory` 수정. 권한이 없으면 화면 · api 모두 없는 것과 같다(R-176 "권한 없이 주소로 열면 404") */
function requireImportPeople(ctx: Ctx) {
  if (!canManageDirectory(ctx)) throw new NotFound()
}

function readPeopleCsv(bytes: Uint8Array): { at: PeopleImportAt; rows: string[][]; unknown: UnknownColumn[]; encoding: CsvEncoding } {
  if (bytes.byteLength > PEOPLE_IMPORT_MAX_BYTES) throw new Invalid(ko.importTooBig)
  let table: string[][]
  let encoding: CsvEncoding = 'utf-8'
  try {
    // UTF-8 · CP949 해석은 가져오기 다섯 종류가 같은 함수다(리뷰 R-415)
    const d = decodeCsvBytes(bytes)
    encoding = d.encoding
    table = parseCsv(d.text)
  } catch (e) {
    if (e instanceof CsvError) throw new Invalid(e.message)
    throw e
  }
  if (table.length < 2) throw new Invalid(ko.importNeedRows)
  if (table.length - 1 > PEOPLE_IMPORT_MAX_ROWS) throw new Invalid(ko.importTooManyRows)
  const head = readPeopleHeader(table[0]!, table.slice(1))
  if ('missing' in head) throw new Invalid(ko.importMissingCols(head.missing.join(', ')))
  return { at: head.at, rows: table.slice(1), unknown: head.unknown, encoding }
}

/** 지금 원장으로 줄마다 판정한다. 적용은 트랜잭션 안에서 같은 함수를 부른다 */
async function judgePeopleFile(tx: Prisma.TransactionClient, file: ReturnType<typeof readPeopleCsv>): Promise<JudgedPersonRow[]> {
  const [people, orgs, roles] = await Promise.all([
    tx.person.findMany({ select: { id: true, email: true, name: true, orgId: true, jobRoleId: true, title: true, status: true, version: true, employment: true, vendor: true, endsOn: true } }),
    tx.org.findMany({ select: { id: true, parentId: true, name: true } }),
    tx.jobRole.findMany({ select: { id: true, name: true } }),
  ])
  return judgePeopleRows(file.at, file.rows, {
    people: people.map((p) => ({ ...p, endsOn: dayOf(p.endsOn) })), orgs: orgLookup(orgs), roles: new Map(roles.map((r) => [r.name.trim(), r.id])), encoding: file.encoding,
  })
}

/**
 * 판정의 지문 — 적용할 줄(신규 · 변경)과 그대로 · 오류 줄의 행 번호 · 대상 · 버전 · 바꿀 값. 미리보기와 적용의 지문이 다르면
 * 그 사이 원장이 바뀐 것이다(03-flows 14-1 "미리보기와 달라졌으면 적용하지 않고 새 미리보기").
 */
function fingerprintOf(rows: readonly JudgedPersonRow[]): string {
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex')
}

function previewOf(rows: readonly JudgedPersonRow[], unknown: UnknownColumn[]): PeopleImportPreviewDto {
  return {
    counts: countJudged(rows),
    errors: rows.flatMap((r) => (r.kind === 'ERROR' ? [{ rowNo: r.rowNo, reasons: r.reasons }] : [])),
    unknown,
    fingerprint: fingerprintOf(rows),
  }
}

/** 미리보기 — 저장하지 않는다. 파일 원문도 남기지 않는다 */
export async function getPeopleImportPreview(ctx: Ctx, bytes: Uint8Array): Promise<PeopleImportPreviewDto> {
  requireImportPeople(ctx)
  const file = readPeopleCsv(bytes)
  return previewOf(await judgePeopleFile(prisma, file), file.unknown)
}

/**
 * 적용 — 트랜잭션 하나(03-flows 14-1 "기록"). 같은 파일을 다시 판정해 지문이 미리보기와 다르면 아무것도 바꾸지 않고 새 미리보기를
 * 돌려준다. 오류 줄은 뺀다. 줄마다 `PERSON_CREATE` · `PERSON_UPDATE`, `after.via = "import"`. 조직이 바뀐 사람이 조직장이면
 * 임직원 수정과 같이 그 조직의 조직장을 비운다. 직무가 바뀐 사람의 보유 자산 등급은 임직원 수정과 같이 트랜잭션 뒤에 따라간다.
 */
export async function applyPeopleImport(ctx: Ctx, input: { bytes: Uint8Array; fingerprint: string }): Promise<PeopleImportApplyDto> {
  requireImportPeople(ctx)
  const file = readPeopleCsv(input.bytes)
  const roleMoved: { id: string; jobRoleId: string }[] = []

  try {
    const out = await prisma.$transaction(async (tx): Promise<PeopleImportApplyDto> => {
      const rows = await judgePeopleFile(tx, file)
      if (fingerprintOf(rows) !== input.fingerprint) return { applied: false, preview: previewOf(rows, file.unknown) }
      const now = new Date()
      for (const r of rows) {
        if (r.kind === 'NEW') {
          const row = await tx.person.create({
            data: {
              email: r.email, name: r.set.name, orgId: r.set.orgId, jobRoleId: r.set.jobRoleId, title: r.set.title,
              employment: r.set.employment, vendor: r.set.vendor, endsOn: r.set.endsOn ? dayToDate(r.set.endsOn) : null,
              jobAssignedAt: now,
            },
          })
          await writeChangeLog(tx, ctx, {
            entity: 'person', entityId: row.id,
            type: 'PERSON_CREATE', label: `${row.name} <${row.email}>`,
            action: 'CREATE', after: { ...row, via: 'import' },
          })
        } else if (r.kind === 'UPDATE') {
          const before = await tx.person.findUniqueOrThrow({ where: { id: r.personId } })
          const { count } = await tx.person.updateMany({
            where: { id: r.personId, version: r.version },
            data: {
              ...r.set,
              ...(r.set.endsOn !== undefined ? { endsOn: r.set.endsOn ? dayToDate(r.set.endsOn) : null } : {}),
              ...(r.set.jobRoleId ? { jobAssignedAt: now } : {}), version: { increment: 1 },
            },
          })
          if (count === 0) throw new Conflict(ko.stale)
          const after = await tx.person.findUniqueOrThrow({ where: { id: r.personId } })
          await writeChangeLog(tx, ctx, {
            entity: 'person', entityId: r.personId,
            type: 'PERSON_UPDATE', label: `${after.name} <${after.email}>`,
            action: 'UPDATE', before, after: { ...after, via: 'import' },
          })
          if (after.name !== before.name) await renameLoginOfPerson(tx, after)
          if (r.set.orgId) await clearHeadOf(tx, ctx, r.personId, 'PERSON_MOVED', r.set.orgId)
          if (r.set.jobRoleId) roleMoved.push({ id: r.personId, jobRoleId: r.set.jobRoleId })
        }
      }
      return { applied: true, counts: countJudged(rows) }
    }, { timeout: 120_000, maxWait: 10_000 })

    // 직무를 옮긴 사람의 보유 자산 등급 — 임직원 수정(updatePerson)과 같이 사람 저장 뒤 따로 돌린다
    for (const m of roleMoved) await regradeHolderAssets(ctx, m.id, await gradeOf(m.jobRoleId))
    return out
  } catch (e) {
    // 그 사이 같은 이메일을 다른 사람이 등록했다 — 메시지에 이메일을 넣지 않는다(룰북 03)
    if (isUnique(e)) throw new Conflict(ko.stale)
    throw e
  }
}

/** 예시 CSV(07-permissions "내려받기 지점") — 열 다섯 개 + 선택 열 셋(리뷰 R-254) · 예시 두 줄. 원장 값은 담지 않는다 */
export async function getPeopleImportTemplate(ctx: Ctx): Promise<{ filename: string; body: string }> {
  if (!canManageDirectory(ctx)) throw new NotFound()
  return {
    filename: peopleTemplateFilename(kstToday()),
    body: toCsv([...PEOPLE_IMPORT_COLUMNS, ...PEOPLE_IMPORT_OPTIONAL], PEOPLE_TEMPLATE_ROWS.map((r) => [...r])),
  }
}

function isUnique(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: string }).code === 'P2002'
}

// ── 보관 기간 알림 (매일 02:00) ─────────────────────────

/**
 * 보유기간(`retainUntil`)이 지난 사람을 알린다 — **지우지 않는다**(05-operations "보관 기간 정리 작업").
 * 진행 중인 사안이 있을 수 있고 파기는 되돌릴 수 없어, 확인한 사람이 손으로 파기하고
 * `person_disposal` 에 남긴다. 파기 기록이 생길 때까지 하루에 한 통 알린다.
 *
 * **인원수만 적는다.** 알림 본문은 1년 남는다 — 파기할 사람의 이름을 거기에 다시 남기지 않는다.
 * 같은 날 다시 돌면 `dedupeKey` 가 막는다.
 */
/**
 * 보유기간이 지나고 아직 파기하지 않은 사람(05-operations "보유기간 경과"). retainUntil 은 날짜 칸(UTC 자정)이다 —
 * "지났다" 는 오늘보다 이른 것, 그날까지는 보유기간 안이다. 알림 작업과 파기가 같은 조건으로 센다.
 */
function retentionOverdue(today: string): Prisma.PersonWhereInput {
  return { retainUntil: { lt: dayToDate(today) }, disposals: { none: {} } }
}

export async function runPersonRetentionReminder(
  now = new Date(),
): Promise<{ overdue: number; notified: boolean }> {
  const today = kstToday(now)
  const overdue = await prisma.person.count({ where: retentionOverdue(today) })
  if (overdue === 0) {
    // 남은 사람이 없다 — 다른 길(퇴사 되돌리기 등)로 0이 된 날도 지난 알림을 처리 완료로 바꾼다(03-flows 17)
    await prisma.$transaction((tx) => resolveNotices(tx, 'PERSON_RETENTION', null, now))
    return { overdue: 0, notified: false }
  }
  const id = await notify({
    kind: 'PERSON_RETENTION',
    href: '/people?status=LEFT',
    dedupeKey: `PERSON_RETENTION:${today}`,
    title: ko.retentionTitle(overdue),
    body: ko.retentionBody(showDate(today), overdue),
  })
  return { overdue, notified: id !== null }
}

// ── 임직원 상세 · CIA 점수 기준 문구 (단계 U-8) ──────────────────

/**
 * 임직원 상세의 머리(screens.md "임직원 상세"). 누구나 연다(07-permissions — 임직원 조회는 전사 공개, 05-questions U8-4 (가)).
 * 이메일 · 직무 · 보안 등급은 정보 공개 범위를 따른다 — 숨김이면 칸째 뺀다. 본인 상세는 늘 보인다. 없으면 404.
 */
export async function getPersonDetail(ctx: Ctx, personId: string): Promise<PersonDetailDto> {
  requireRead(ctx)
  const p = await prisma.person.findUnique({
    where: { id: personId },
    include: {
      org: { select: { name: true } },
      jobRole: { select: { id: true, name: true, ciaC: true, ciaI: true, ciaA: true } },
      workLocation: { select: { id: true, name: true } },
      _count: { select: { disposals: true } },
      syncCheck: { select: { reason: true } },
      syncHidden: { select: { reason: true } },
    },
  })
  if (!p) throw new NotFound(personId)
  // 근무지 — 접속 위치를 볼 수 있고 켜져 있을 때만 칸이 있다(13-257 ④ ⑤)
  const place = canSeeAccessLocation(ctx) && (await accessLocationMode()).on
  const own = { holderId: p.id }
  const job = p.jobRole
  const disposed = p._count.disposals > 0
  return {
    id: p.id, version: p.version, name: p.name, status: p.status as PersonStatus,
    orgId: p.orgId, orgName: p.org?.name ?? null, title: p.title,
    ...employmentOfRow(p),
    endsDays: externalDaysLeft(employmentOfRow(p), kstToday()),
    ...(canSeeField(ctx, fields.email, own) ? { email: p.email } : {}),
    ...(canSeeField(ctx, fields.job, own)
      ? { job: job ? { id: job.id, name: job.name, grade: securityGrade(job.ciaC, job.ciaI, job.ciaA) as Grade } : null }
      : {}),
    disposed,
    disposable: isDisposable(p.status as PersonStatus, p.retainUntil, disposed, dayToDate(kstToday())),
    ...(place ? { workLocation: p.workLocation } : {}),
    ...(canManageDirectory(ctx) ? { security: await securityOf(p.id) } : {}),
    // "자동" 태그(03-flows 14-3 · 리뷰 R-300) — 기능이 꺼지면 없다
    ...(p.syncCreatedAt && !disposed && isFeatureOn(ctx.features, PEOPLE_SYNC) ? { syncCreatedDay: kstToday(p.syncCreatedAt) } : {}),
    // 상세 ⋯ [대상 아님] — 확인 필요 줄이 있는 사람만(13-357 ⑦)
    ...(() => { const r = !disposed && isFeatureOn(ctx.features, PEOPLE_SYNC) ? syncReasonOf(p) : null; return r ? { syncCheck: r } : {} })(),
  }
}

/** 직무 화면 머리의 "보안 등급이란" 기준 문구(03-decisions 7-7). 비어 있으면 기본 문구다. 직무 화면과 같이 `job_grade` 조회(13-171 ①) */
export async function getCiaCriteria(ctx: Ctx): Promise<CriteriaDto> {
  requireReadJobGrade(ctx)
  const raw = await readCiaCriteria()
  return { criteria: criteriaOf(raw), custom: raw !== null }
}

/**
 * 기준 문구를 고친다 — `job_grade` 수정(07-permissions). 칸마다 120자, 빈 칸은 막는다. 기본 문구와 같으면 저장값을 비운다
 * ("기본 문구로 되돌리기"). **직무의 점수는 건드리지 않는다.** 저장과 `SETTING_UPDATE` 는 core 설정 저장소가 한 트랜잭션으로 한다.
 */
export async function updateCiaCriteria(ctx: Ctx, input: CiaCriteria): Promise<{ changed: boolean }> {
  requireJobGrade(ctx)
  const bad = checkCriteria(input)
  if (bad) throw new Invalid(bad)
  const clean = criteriaOf(input)
  return { changed: await saveCiaCriteria(ctx, isDefaultCriteria(clean) ? null : clean) }
}

// ── 근무지 목록(02-data-model `work_location`, 03-flows 30, 03-decisions 13-257 · 리뷰 R-195) ─────────
// 기록 › "접속 위치 설정" 아래 목록. 바꿀 때마다 `SETTING_UPDATE`(entity `work_location`) 한 줄을 같은 트랜잭션에.

function requireManageWorkLocation(ctx: Ctx) {
  if (!canManageAccessLocation(ctx)) throw new NotFound()
}

/** 최고 관리자 목록 — 숨긴 것도 꼬리표와 함께. 쓰는 사람 수(재직 · 휴직 · 퇴사 모두)를 함께 센다 */
export async function listWorkLocations(ctx: Ctx): Promise<WorkLocationDto[]> {
  requireManageWorkLocation(ctx)
  const rows = await prisma.workLocation.findMany({
    orderBy: [{ archivedAt: { sort: 'asc', nulls: 'first' } }, { name: 'asc' }],
    include: { _count: { select: { people: true } } },
  })
  return rows.map((r) => ({
    id: r.id, name: r.name, country: r.country, city: r.city, archived: r.archivedAt !== null, people: r._count.people,
  }))
}

function workLocationInput(input: { name: string; country: string; city?: string | null }) {
  const name = input.name.trim()
  const bad = workLocationError({ name, country: input.country, city: input.city ?? null })
  if (bad) throw new Invalid(ko.workLocationErrors[bad])
  const city = input.city?.trim() || null
  return { name, country: input.country.trim().toUpperCase(), city }
}

export async function createWorkLocation(ctx: Ctx, input: { name: string; country: string; city?: string | null }): Promise<{ id: string }> {
  requireManageWorkLocation(ctx)
  const data = workLocationInput(input)
  try {
    return await prisma.$transaction(async (tx) => {
      const row = await tx.workLocation.create({ data })
      await writeChangeLog(tx, ctx, {
        entity: 'work_location', entityId: row.id, type: 'SETTING_UPDATE', label: row.name, action: 'CREATE', after: data,
      })
      return { id: row.id }
    })
  } catch (e) {
    if (isUnique(e)) throw new Conflict(ko.workLocationErrors.duplicate)
    throw e
  }
}

export async function updateWorkLocation(
  ctx: Ctx, input: { id: string; name: string; country: string; city?: string | null },
): Promise<void> {
  requireManageWorkLocation(ctx)
  const data = workLocationInput(input)
  try {
    await prisma.$transaction(async (tx) => {
      const before = await tx.workLocation.findUnique({ where: { id: input.id } })
      if (!before) throw new NotFound(input.id)
      await tx.workLocation.update({ where: { id: input.id }, data })
      await writeChangeLog(tx, ctx, {
        entity: 'work_location', entityId: input.id, type: 'SETTING_UPDATE', label: data.name, action: 'UPDATE',
        before: { name: before.name, country: before.country, city: before.city }, after: data,
      })
    })
  } catch (e) {
    if (isUnique(e)) throw new Conflict(ko.workLocationErrors.duplicate)
    throw e
  }
}

/**
 * 지우기 — **쓰는 사람이 있으면 지우지 않고 숨긴다**(03-flows 30 "근무지"). 숨긴 근무지는 새로 고를 수 없고, 이미 고른 사람은 그대로 둔다.
 * 돌려주는 값으로 화면이 무엇을 했는지 안다.
 */
export async function deleteWorkLocation(ctx: Ctx, id: string): Promise<{ archived: boolean }> {
  requireManageWorkLocation(ctx)
  return prisma.$transaction(async (tx) => {
    const row = await tx.workLocation.findUnique({ where: { id }, include: { _count: { select: { people: true } } } })
    if (!row) throw new NotFound(id)
    const before = { name: row.name, country: row.country, city: row.city }
    if (row._count.people > 0) {
      if (row.archivedAt) return { archived: true }
      await tx.workLocation.update({ where: { id }, data: { archivedAt: new Date() } })
      await writeChangeLog(tx, ctx, {
        entity: 'work_location', entityId: id, type: 'SETTING_UPDATE', label: row.name, action: 'UPDATE',
        before: { ...before, archived: false }, after: { ...before, archived: true },
      })
      return { archived: true }
    }
    await tx.workLocation.delete({ where: { id } })
    await writeChangeLog(tx, ctx, {
      entity: 'work_location', entityId: id, type: 'SETTING_UPDATE', label: row.name, action: 'DELETE', before,
    })
    return { archived: false }
  })
}

/** 임직원 "정보 수정" 의 근무지 고르기 — 숨기지 않은 것만. 접속 위치를 볼 수 있을 때만 */
export async function listWorkLocationOptions(ctx: Ctx): Promise<{ id: string; name: string }[]> {
  if (!canSeeAccessLocation(ctx)) throw new NotFound()
  return prisma.workLocation.findMany({ where: { archivedAt: null }, orderBy: { name: 'asc' }, select: { id: true, name: true } })
}

// ── 보안 서약 · 교육 이수(03-flows 34, 03-decisions 13-284 · 리뷰 R-238 — ISMS-P 2.2.3 · 2.2.4) ─────────
// 보기 · 기록 · 내려받기 · 가져오기는 모두 `directory` 수정이다(07-permissions). 아니면 없는 것과 같다(404).

function requireSecurity(ctx: Ctx) {
  if (!canManageDirectory(ctx)) throw new NotFound()
}

/** 목록 "보안" 필터의 조건 — 퇴사자는 두 값 모두에서 빠진다 */
function securityWhere(f: SecurityFilter, today: string): Prisma.PersonWhereInput {
  const y = yearRange(today)
  return f === 'pledge'
    ? { status: { not: 'LEFT' }, pledges: { none: {} } }
    : { status: { not: 'LEFT' }, trainings: { none: { completedOn: { gte: dayToDate(y.from), lte: dayToDate(y.to) } } } }
}

/** 임직원 상세 머리의 두 칸 — 서약일이 가장 늦은 줄 · 이수일이 가장 늦은 줄 */
async function securityOf(personId: string): Promise<NonNullable<PersonDetailDto['security']>> {
  const [pledge, training] = await Promise.all([
    prisma.securityPledge.findFirst({
      where: { personId }, orderBy: [{ signedOn: 'desc' }, { createdAt: 'desc' }],
      select: { id: true, signedOn: true, fileKey: true, filename: true, source: true, provider: true, createdAt: true },
    }),
    prisma.trainingCompletion.findFirst({
      where: { personId }, orderBy: { completedOn: 'desc' }, select: { completedOn: true, source: true, provider: true, createdAt: true },
    }),
  ])
  const trainedOn = training ? dayOf(training.completedOn) : null
  return {
    pledge: pledge
      ? {
        id: pledge.id, day: dayOf(pledge.signedOn)!, hasFile: pledge.fileKey !== null,
        // 출처는 날짜의 title 에만(13-290 ③) — 자동 수집 · 첨부. 첨부가 없는 직접 기록은 title 없음
        origin: { source: pledge.source, provider: pledge.provider, at: pledge.createdAt.toISOString(), filename: pledge.filename },
      }
      : null,
    trainedOn,
    trainedOrigin: training ? { source: training.source, provider: training.provider, at: training.createdAt.toISOString(), filename: null } : null,
    trainedThisYear: isThisYear(trainedOn, kstToday()),
  }
}

async function deletePledgeFiles(personId: string, keys: readonly string[]): Promise<void> {
  for (const k of keys) {
    await fileStore().delete(k).catch((e) => {
      log.warn({ personId, ...errFields(e) }, '서약 줄은 삭제했으나 서약서 파일을 삭제하지 못했다')
    })
  }
}

/**
 * 보안 서약 기록(03-flows 34 "서약 입력") — 새 줄 하나. 파일이 있으면 저장소에 먼저 두고 줄을 만든다(못 만들면 파일을 지운다 — 첨부와 같다).
 * 퇴사자 · 파기한 사람은 받지 않는다. 미래 날짜 · 빈 파일 · 10MB 초과는 거절. 저장과 `PERSON_PLEDGE` 가 한 트랜잭션.
 */
export async function recordPledge(
  ctx: Ctx, input: { personId: string; signedOn: string; file?: { name: string; bytes: Uint8Array } }, now: Date = new Date(),
): Promise<{ id: string }> {
  requireSecurity(ctx)
  const bad = pledgeDayError(input.signedOn, kstToday(now))
  if (bad) throw new Invalid(bad === 'future' ? ko.pledgeFuture : ko.pledgeDayShape)
  const file = input.file
  if (file && file.bytes.byteLength === 0) throw new Invalid(ko.pledgeEmptyFile)
  if (file && file.bytes.byteLength > PLEDGE_FILE_MAX_BYTES) throw new Invalid(ko.pledgeTooBig)
  const person = await prisma.person.findUnique({
    where: { id: input.personId }, select: { id: true, name: true, email: true, status: true, _count: { select: { disposals: true } } },
  })
  if (!person) throw new NotFound()
  if (person.status === 'LEFT' || person._count.disposals > 0) throw new Conflict(ko.pledgeLeft)
  const id = crypto.randomUUID()
  const fileKey = file ? `pledges/${id}` : null
  const filename = file ? cleanFileName(file.name) : null
  if (file && fileKey) await fileStore().put(fileKey, file.bytes, 'application/octet-stream')
  try {
    await prisma.$transaction(async (tx) => {
      await tx.securityPledge.create({
        data: {
          id, personId: person.id, signedOn: dayToDate(input.signedOn), fileKey, filename, size: file?.bytes.byteLength ?? null,
          createdBy: ctx.userId, createdAt: now,
        },
      })
      await writeChangeLog(tx, ctx, {
        entity: 'person', entityId: person.id, type: 'PERSON_PLEDGE', label: `${person.name} <${person.email}>`, action: 'CREATE',
        after: { signedOn: input.signedOn, filename, size: file?.bytes.byteLength ?? null },
      })
    })
  } catch (e) {
    if (fileKey) await fileStore().delete(fileKey).catch(() => {})
    throw e
  }
  return { id }
}

/**
 * 서약서 내려받기 — 절대 규칙 7 의 "첨부 다운로드" 지점(07-permissions "내려받기 지점"). 정책을 먼저 묻고, 서약 행이 주소의 사람 것인지
 * 확인한 뒤에 파일을 읽는다. 아니면 없는 것과 같다.
 */
export async function getPledgeFile(ctx: Ctx, personId: string, pledgeId: string): Promise<{ filename: string; bytes: Uint8Array }> {
  if (!canManageDirectory(ctx)) throw new NotFound()
  const row = await prisma.securityPledge.findUnique({ where: { id: pledgeId }, select: { personId: true, fileKey: true, filename: true } })
  if (!row || row.personId !== personId || !row.fileKey) throw new NotFound()
  const bytes = await fileStore().get(row.fileKey)
  if (!bytes) throw new NotFound()
  return { filename: row.filename ?? 'file', bytes }
}

/**
 * 배정 창 한 줄(03-flows 34 "배정") — 고른 사람들 가운데 서약 줄이 없는 사람 id. 배정하는 사람에게 기록 유무만 알린다(날짜 · 파일은 싣지 않는다).
 * 이 판정은 배정 창을 그리는 모듈이 자기 권한으로 이미 막았다 — 여기서는 사람 목록 조회(`directory` 조회)만 본다.
 */
export async function listPledgelessIds(ctx: Ctx, ids: readonly string[]): Promise<string[]> {
  // 안내 줄일 뿐이다 — 임직원 조회가 없으면 막지 않고 아무도 표시하지 않는다(배정 화면이 404 가 되지 않게)
  if (!canReadDirectory(ctx) || ids.length === 0) return []
  const rows = await prisma.person.findMany({ where: { id: { in: [...ids] }, pledges: { none: {} } }, select: { id: true } })
  return rows.map((r) => r.id)
}

/** 정기 점검 "교육 이수 확인" 건수(04-architecture `checkCounts`) — 받은 `tx` 로만. 재직자(ACTIVE)의 올해 이수 · 미이수 */
export async function countTrainingReviewTx(tx: Prisma.TransactionClient): Promise<{ completed: number; missing: number }> {
  const y = yearRange(kstToday())
  const range = { gte: dayToDate(y.from), lte: dayToDate(y.to) }
  const [all, completed] = await Promise.all([
    tx.person.count({ where: { status: 'ACTIVE' } }),
    tx.person.count({ where: { status: 'ACTIVE', trainings: { some: { completedOn: range } } } }),
  ])
  return { completed, missing: all - completed }
}

// 교육 이수 가져오기 — 임직원 가져오기(14-1)와 같은 크기 · 행 수 상한, 같은 네 단계. 묶음 · 이력 · 되돌리기 없음

function readTrainingCsv(bytes: Uint8Array): { at: Record<TrainingImportColumn, number>; rows: string[][]; unknown: UnknownColumn[] } {
  if (bytes.byteLength > PEOPLE_IMPORT_MAX_BYTES) throw new Invalid(ko.importTooBig)
  let table: string[][]
  try {
    table = parseCsv(decodeCsv(bytes))
  } catch (e) {
    if (e instanceof CsvError) throw new Invalid(e.message)
    throw e
  }
  if (table.length < 2) throw new Invalid(ko.importNeedRows)
  if (table.length - 1 > PEOPLE_IMPORT_MAX_ROWS) throw new Invalid(ko.importTooManyRows)
  const head = readTrainingHeader(table[0]!, table.slice(1))
  if ('missing' in head) throw new Invalid(ko.importMissingCols(head.missing.join(', ')))
  return { at: head.at, rows: table.slice(1), unknown: head.unknown }
}

async function judgeTrainingFile(tx: Prisma.TransactionClient, file: ReturnType<typeof readTrainingCsv>, today: string): Promise<JudgedTrainingRow[]> {
  const people = await tx.person.findMany({ select: { id: true, email: true, status: true } })
  const existing = await tx.trainingCompletion.findMany({ select: { personId: true, completedOn: true } })
  return judgeTrainingRows(file.at, file.rows, {
    people: people.map((p) => ({ ...p, status: p.status as PersonStatus })),
    existing: new Set(existing.map((e) => `${e.personId}|${dayOf(e.completedOn)}`)),
    today,
  })
}

function trainingPreviewOf(rows: readonly JudgedTrainingRow[], columns: UnknownColumn[]): TrainingImportPreviewDto {
  const { done, unknown, error } = countTraining(rows)
  return {
    counts: { done, unknown, error },
    errors: rows.flatMap((r) => (r.kind === 'ERROR' ? [{ rowNo: r.rowNo, reasons: r.reasons }] : [])),
    unknown: columns,
    fingerprint: createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
  }
}

/** 미리보기 — 저장하지 않는다. 파일 원문도 남기지 않는다 */
export async function getTrainingImportPreview(ctx: Ctx, bytes: Uint8Array): Promise<TrainingImportPreviewDto> {
  requireSecurity(ctx)
  const file = readTrainingCsv(bytes)
  return trainingPreviewOf(await judgeTrainingFile(prisma, file, kstToday()), file.unknown)
}

/**
 * 적용 — 트랜잭션 하나(03-flows 34). 같은 파일을 다시 판정해 지문이 다르면 아무것도 바꾸지 않고 새 미리보기를 돌려준다. 이수 줄만 넣고
 * (이미 있는 줄은 건너뜀), `TRAINING_IMPORT` 한 줄(건수만)을 남긴 뒤 정기 점검 "교육 이수 확인" 올해 줄이 비었으면 완료한다(같은 트랜잭션).
 */
export async function applyTrainingImport(
  ctx: Ctx, input: { bytes: Uint8Array; fingerprint: string }, now: Date = new Date(),
): Promise<TrainingImportApplyDto> {
  requireSecurity(ctx)
  const file = readTrainingCsv(input.bytes)
  return prisma.$transaction(async (tx): Promise<TrainingImportApplyDto> => {
    const rows = await judgeTrainingFile(tx, file, kstToday(now))
    const preview = trainingPreviewOf(rows, file.unknown)
    if (preview.fingerprint !== input.fingerprint) return { applied: false, preview }
    const add = new Map<string, { personId: string; day: string }>()
    for (const r of rows) if (r.kind === 'DONE' && !r.exists) add.set(`${r.personId}|${r.day}`, { personId: r.personId, day: r.day })
    if (add.size > 0) {
      await tx.trainingCompletion.createMany({
        data: [...add.values()].map((a) => ({ personId: a.personId, completedOn: dayToDate(a.day), createdBy: ctx.userId, createdAt: now })),
        skipDuplicates: true,
      })
    }
    const counts = countTraining(rows)
    await writeChangeLog(tx, ctx, {
      entity: 'training_completion', entityId: crypto.randomUUID(), type: 'TRAINING_IMPORT',
      label: ko.trainingImportTitle, action: 'CREATE',
      after: { done: counts.done, added: counts.added, unknown: counts.unknown, error: counts.error },
    })
    const checked = await completeCheckAutoIn(tx, ctx, 'TRAINING_IMPORT', now)
    return { applied: true, counts: { done: counts.done, unknown: counts.unknown, error: counts.error }, checked }
  }, { timeout: 120_000, maxWait: 10_000 })
}

/** 예시 CSV(07-permissions "내려받기 지점") — 열 둘 · 예시 두 줄. 원장 값은 담지 않는다 */
export async function getTrainingImportTemplate(ctx: Ctx): Promise<{ filename: string; body: string }> {
  if (!canManageDirectory(ctx)) throw new NotFound()
  return {
    filename: trainingTemplateFilename(kstToday()),
    body: toCsv([...TRAINING_IMPORT_COLUMNS], TRAINING_TEMPLATE_ROWS.map((r) => [...r])),
  }
}

// ── 보안 교육 이수 · 서약 자동 수집(03-flows 34 "자동 수집", 03-decisions 13-290 · 리뷰 R-244) ─────────────────

/** 종류 하나의 결과 — 공급자가 없으면 건너뜀, 실패는 까닭 코드만 */
export type TrainingSyncOutcome =
  | { skipped: 'no-provider' }
  | { ok: true; received: number; matched: number; added: number; unknown: number }
  | { ok: false; reason: SyncFailReason }

async function defaultSyncAlert(text: string): Promise<void> {
  const { postMessenger } = await import('@/core/app/notify')
  await postMessenger(text)
}

/** 원장에 없는 이메일 목록을 다시 쓴다 — 다시 보인 이메일은 처음 보인 시각을 두고, 보이지 않은 이메일은 지운다(02-data-model) */
async function rewriteUnknownTx(tx: Prisma.TransactionClient, kind: SyncKind, unknown: ReadonlyMap<string, number>, now: Date): Promise<void> {
  const emails = [...unknown.keys()]
  await tx.trainingSyncUnknown.deleteMany({ where: { kind, ...(emails.length ? { email: { notIn: emails } } : {}) } })
  for (const [email, count] of unknown) {
    await tx.trainingSyncUnknown.upsert({
      where: { kind_email: { kind, email } }, create: { kind, email, firstSeenAt: now, count }, update: { count },
    })
  }
}

/**
 * 매일 작업 `training-sync`(05:40). 종류(교육 · 서약)마다 따로 — 한쪽이 실패해도 다른 쪽은 돈다. 공급자가 없으면 그 종류는 아무것도 하지 않는다.
 * 받은 기록을 이메일로 사람에 맞춰 **한 트랜잭션에서** 줄 넣기 · 변경 이력(수행자 "자동 수집", 건수만) · 실행 기록 · 원장에 없는 이메일 목록을
 * 함께 쓴다(절대 규칙 6). 실패하면 실행 기록만 남기고 운영 경보 한 줄 — 까닭 코드뿐(절대 규칙 9).
 */
export async function runTrainingSync(
  fetchFn: SyncFetch = realSyncFetch, alert: (text: string) => Promise<void> = defaultSyncAlert, now: Date = new Date(),
  env: SyncEnv = process.env,
): Promise<Record<SyncKind, TrainingSyncOutcome>> {
  return {
    TRAINING: await syncOne('TRAINING', fetchFn, alert, now, env),
    PLEDGE: await syncOne('PLEDGE', fetchFn, alert, now, env),
  }
}

async function syncOne(
  kind: SyncKind, f: SyncFetch, alert: (text: string) => Promise<void>, now: Date, env: SyncEnv,
): Promise<TrainingSyncOutcome> {
  const provider = syncProvider(kind, env)
  if (!provider) return { skipped: 'no-provider' }
  const fail = async (e: unknown): Promise<TrainingSyncOutcome> => {
    const reason = reasonOf(e)
    // 실행 기록 행 자체가 기록이다(03-service "이력을 따로 남기지 않는 자리")
    await prisma.$transaction((tx) => tx.trainingSyncRun.create({ data: { kind, provider, startedAt: now, ok: false, failReason: reason } }))
    log.warn({ kind, provider, reason }, '보안 교육 · 서약 자동 수집 실패')
    await alert(`[K-ITAM] ${kind === 'TRAINING' ? '보안 교육 이수' : '보안 서약'} 자동 수집 실패 — ${provider} · ${reason} · ${kstToday(now)}`).catch(() => {
      log.warn({ kind, provider }, '자동 수집 실패 경보를 보내지 못했다')
    })
    return { ok: false, reason }
  }
  let got: { records: SyncRecord[]; received: number }
  let session: DocusignSession | null = null
  try {
    if (kind === 'TRAINING') got = await fetchXapi(f, now, env)
    else {
      session = await docusignSession(f, now, env)
      got = await fetchDocusign(f, session, now, env)
    }
  } catch (e) {
    return fail(e)
  }

  const people = await prisma.person.findMany({ select: { id: true, email: true, status: true } })
  const m = matchRecords(got.records, people)

  // 서약: 이미 넣은 서명은 건너뛰고, 새 서명의 서명본을 트랜잭션 앞에 저장한다(실패하면 지운다 — 직접 기록과 같다)
  type NewPledge = { id: string; personId: string; day: string; externalId: string; fileKey: string | null; size: number | null }
  const pledges: NewPledge[] = []
  if (kind === 'PLEDGE') {
    const ids = [...new Set(m.toAdd.map((r) => r.externalId!).filter(Boolean))]
    const have = new Set((await prisma.securityPledge.findMany({
      where: { provider: 'DOCUSIGN', externalId: { in: ids } }, select: { externalId: true },
    })).map((r) => r.externalId))
    const seen = new Set<string>()
    for (const r of m.toAdd) {
      if (!r.externalId || have.has(r.externalId) || seen.has(r.externalId)) continue
      seen.add(r.externalId)
      const id = crypto.randomUUID()
      const bytes = session && r.envelopeId ? await fetchDocusignFile(f, session, r.envelopeId) : null
      // 10MB 를 넘거나 받지 못한 서명본은 날짜만 남긴다(02-data-model `security_pledge.fileKey`)
      const keep = bytes && bytes.byteLength > 0 && bytes.byteLength <= PLEDGE_FILE_MAX_BYTES ? bytes : null
      const fileKey = keep ? `pledges/${id}` : null
      if (keep && fileKey) await fileStore().put(fileKey, keep, 'application/octet-stream')
      pledges.push({ id, personId: r.personId, day: r.day, externalId: r.externalId, fileKey, size: keep?.byteLength ?? null })
    }
  }

  try {
    const added = await prisma.$transaction(async (tx) => {
      let added = 0
      if (kind === 'TRAINING') {
        const rows = new Map<string, { personId: string; day: string }>()
        for (const r of m.toAdd) rows.set(`${r.personId}|${r.day}`, { personId: r.personId, day: r.day })
        if (rows.size > 0) {
          // 이미 있는 (사람, 이수일) 줄은 그대로 — 먼저 넣은 출처가 남는다
          const res = await tx.trainingCompletion.createMany({
            data: [...rows.values()].map((r) => ({
              personId: r.personId, completedOn: dayToDate(r.day), source: 'SYNC' as const, provider, createdBy: 'system', createdAt: now,
            })),
            skipDuplicates: true,
          })
          added = res.count
        }
      } else if (pledges.length > 0) {
        const res = await tx.securityPledge.createMany({
          data: pledges.map((p) => ({
            id: p.id, personId: p.personId, signedOn: dayToDate(p.day), fileKey: p.fileKey,
            filename: p.fileKey ? `${p.day}.pdf` : null, size: p.size,
            source: 'SYNC' as const, provider, externalId: p.externalId, createdBy: 'system', createdAt: now,
          })),
          skipDuplicates: true,
        })
        added = res.count
      }
      const counts = { received: got.received, matched: m.matched, added, unknown: m.unknown.size }
      if (added > 0) {
        // 건수만 — 이메일 · 이름을 적지 않는다(03-flows 34 "맞춤 · 저장")
        await writeCollectChangeLog(tx, {
          entity: kind === 'TRAINING' ? 'training_completion' : 'security_pledge', entityId: crypto.randomUUID(),
          type: kind === 'TRAINING' ? 'TRAINING_SYNC' : 'PLEDGE_SYNC',
          label: kind === 'TRAINING' ? ko.syncTrainingTitle : ko.syncPledgeTitle, action: 'CREATE', after: counts,
        })
      }
      await tx.trainingSyncRun.create({ data: { kind, provider, startedAt: now, ok: true, ...counts } })
      await rewriteUnknownTx(tx, kind, m.unknown, now)
      return added
    }, { timeout: 120_000, maxWait: 10_000 })
    return { ok: true, received: got.received, matched: m.matched, added, unknown: m.unknown.size }
  } catch (e) {
    for (const p of pledges) if (p.fileKey) await fileStore().delete(p.fileKey).catch(() => {})
    throw e
  }
}

/** 수집 실행 기록의 보관 기간(05-operations "보관 기간 정리 작업") */
const SYNC_RUN_RETAIN_YEARS = 1

/** `training-sync-run-cleanup` — 1년 지난 실행 기록을 지운다. 건수 · 까닭 코드뿐이라 지운 사실은 남기지 않는다 */
export async function runTrainingSyncCleanup(now: Date = new Date()): Promise<{ deleted: number }> {
  const before = kstDayStart(shiftDayYears(kstToday(now), -SYNC_RUN_RETAIN_YEARS))
  const r = await prisma.$transaction((tx) => tx.trainingSyncRun.deleteMany({ where: { startedAt: { lt: before } } }))
  return { deleted: r.count }
}

/** 외부 연동 줄 하나(03-flows 34 "외부 연동 줄") — 최고 관리자만. 화면이 기능 켜짐을 먼저 본다 */
async function syncLine(kind: SyncKind, now: Date, env: SyncEnv): Promise<TrainingSyncLineDto> {
  const provider = syncProvider(kind, env)
  if (!provider) return { kind, state: 'NONE' }
  const [lastOk, last] = await Promise.all([
    prisma.trainingSyncRun.findFirst({ where: { kind, provider, ok: true }, orderBy: { startedAt: 'desc' }, select: { startedAt: true } }),
    prisma.trainingSyncRun.findFirst({ where: { kind, provider }, orderBy: { startedAt: 'desc' }, select: { ok: true, startedAt: true } }),
  ])
  if (!last) return { kind, state: 'NO_RUN', provider }
  const unknownRows = lastOk
    ? await prisma.trainingSyncUnknown.findMany({ where: { kind }, orderBy: [{ firstSeenAt: 'asc' }, { email: 'asc' }] })
    : []
  const unknown = unknownRows.map((u) => ({ email: u.email, masked: maskLogin(u.email) ?? '', firstSeenDay: kstToday(u.firstSeenAt), count: u.count }))
  if (last.ok) return { kind, state: 'OK', provider, lastOkAt: last.startedAt.toISOString(), days: 0, warn: false, unknown }
  const firstFail = await prisma.trainingSyncRun.findFirst({
    where: { kind, provider, ok: false, ...(lastOk ? { startedAt: { gt: lastOk.startedAt } } : {}) },
    orderBy: { startedAt: 'asc' }, select: { startedAt: true },
  })
  const days = daysBetween(kstToday(firstFail?.startedAt ?? last.startedAt), kstToday(now))
  return { kind, state: 'FAILING', provider, lastOkAt: lastOk?.startedAt.toISOString() ?? null, days, warn: integrationWarn(days), unknown }
}

/** 관리자 설정 › 외부 연동 "보안 교육 이수" · "보안 서약" 두 줄 — 최고 관리자 · 기능이 켜졌을 때만. 아니면 null(그리지 않는다) */
export async function getTrainingSyncLines(ctx: Ctx, now: Date = new Date(), env: SyncEnv = process.env): Promise<TrainingSyncLineDto[] | null> {
  if (!isSuperadmin(ctx) || !isFeatureOn(ctx.features, 'training-sync')) return null
  return [await syncLine('TRAINING', now, env), await syncLine('PLEDGE', now, env)]
}

/** 정기 점검 "로그 점검" 줄 덧붙임(04-architecture `checkNotes`, 13-290 ④) — 처음 보인 지 30일 넘은 원장에 없는 이메일 수(두 종류 합). 없으면 null */
export async function countStaleUnknownEmails(ctx: Ctx, now: Date = new Date()): Promise<{ unknownEmails: number } | null> {
  if (!isFeatureOn(ctx.features, 'training-sync')) return null
  const before = new Date(now.getTime() - UNKNOWN_STALE_DAYS * 86_400_000)
  const n = await prisma.trainingSyncUnknown.count({ where: { firstSeenAt: { lt: before } } })
  return n > 0 ? { unknownEmails: n } : null
}

// ── 주요 직무자(03-flows 6 · 26 "주요 직무자 재검토 줄", 03-decisions 13-301 · 리뷰 R-255 — ISMS-P 2.2.1) ─────────────

/** 보안 등급 필터 · 직무 값 뒤 등급 — `person.job` 이 보이고 기능 "주요 직무자" 가 켜졌을 때만(03-flows 6) */
export const canFilterGrade = (ctx: Ctx) => canSeeField(ctx, fields.job) && isFeatureOn(ctx.features, 'key-roles')

/** 그 등급의 직무 id — 등급은 저장하지 않고 점수에서 계산한다(7-2). 직무는 수십 개라 다 읽는다 */
async function jobRoleIdsOfGrade(db: Pick<Prisma.TransactionClient, 'jobRole'>, grade: Grade): Promise<string[]> {
  const roles = await db.jobRole.findMany({ select: { id: true, ciaC: true, ciaI: true, ciaA: true } })
  return roles.filter((r) => securityGrade(r.ciaC, r.ciaI, r.ciaA) === grade).map((r) => r.id)
}

/** 주요 직무자의 범위 — 1등급 직무의 재직 · 휴직자(퇴사 제외, 13-53 과 같은 범위) */
const keyRoleWhere = (ids: string[]): Prisma.PersonWhereInput => ({ jobRoleId: { in: ids }, status: { not: 'LEFT' } })

/** 정기 점검 "주요 직무자 재검토" 완료 때 남길 건수 — 주요 직무자 수 · 1등급 직무 수(사람이 없는 직무도 센다). 받은 tx 로만 */
export async function countKeyRolesTx(tx: Prisma.TransactionClient): Promise<{ people: number; roles: number }> {
  const ids = await jobRoleIdsOfGrade(tx, 1)
  const people = ids.length === 0 ? 0 : await tx.person.count({ where: keyRoleWhere(ids) })
  return { people, roles: ids.length }
}

/**
 * 주요 직무자(1등급 직무의 재직 · 휴직자) id — 인터넷 접속 통제 대상자(03-flows 26 "인터넷 접속 통제 확인 줄", 13-322 ③ · 리뷰 R-274)가
 * 13-301 과 같은 범위를 쓴다. 판정 근거가 되는 이름 · 직무는 싣지 않는다. 받은 `tx` 로만 읽는다(정기 점검 완료 트랜잭션 안에서도 부른다)
 */
export async function listKeyRolePersonIdsTx(tx: Pick<Prisma.TransactionClient, 'jobRole' | 'person'>): Promise<string[]> {
  const ids = await jobRoleIdsOfGrade(tx, 1)
  if (ids.length === 0) return []
  return (await tx.person.findMany({ where: keyRoleWhere(ids), select: { id: true } })).map((p) => p.id)
}

/**
 * 사람 이름 · 조직 이름(정기 점검 완료 창 펼침 목록, 13-358 · 리뷰 R-274) — 조직 순(조직 없음은 끝) → 같은 조직 안 이름 순.
 * 권한 판정 없음(정기 점검이 최고 관리자로 부른다). **받은 tx 로만 읽는다**
 */
export async function listPersonBriefsTx(
  tx: Pick<Prisma.TransactionClient, 'person'>, ids: readonly string[],
): Promise<{ id: string; name: string; org: string | null }[]> {
  if (ids.length === 0) return []
  const rows = await tx.person.findMany({ where: { id: { in: [...ids] } }, select: { id: true, name: true, org: { select: { name: true } } } })
  const ko = (a: string, b: string) => a.localeCompare(b, 'ko')
  return rows
    .map((r) => ({ id: r.id, name: r.name, org: r.org?.name ?? null }))
    .sort((a, b) => (a.org === b.org ? 0 : a.org === null ? 1 : b.org === null ? -1 : ko(a.org, b.org)) || ko(a.name, b.name))
}

/** 주요 직무자 수 — 정기 점검 "주요 직무자 재검토" 의 대상 판정(04-architecture `checkTargets`)이 쓴다. 있고 없음만 보므로 하나까지 센다 */
export async function countKeyRolePeople(): Promise<number> {
  const ids = await jobRoleIdsOfGrade(prisma, 1)
  if (ids.length === 0) return 0
  return prisma.person.count({ where: keyRoleWhere(ids), take: 1 })
}

/**
 * 주요 직무자 명단 CSV(03-flows 26 "명단", 07-permissions "내려받기 지점"). 정기 점검 줄과 같은 판정(`canReadKeyRoleList`) — 아니면 404.
 * 이메일은 싣지 않는다. 내려받을 때마다 개인정보 접속기록 한 줄(목록 열람, 범위 "주요 직무자 명단 다운로드").
 */
export async function getKeyRoleListFile(ctx: Ctx): Promise<{ filename: string; body: string }> {
  if (!canReadKeyRoleList(ctx)) throw new NotFound()
  const ids = await jobRoleIdsOfGrade(prisma, 1)
  const rows = ids.length === 0 ? [] : await prisma.person.findMany({
    where: keyRoleWhere(ids),
    select: { name: true, title: true, status: true, org: { select: { name: true } }, jobRole: { select: { name: true } } },
    orderBy: [{ name: 'asc' }],
  })
  const body = toCsv([...ko.keyRoleColumns], rows.map((p) => [
    p.name, p.org?.name ?? '', p.title ?? '', p.jobRole?.name ?? '', ko.gradeWord(1), ko.personStatus[p.status as PersonStatus],
  ]))
  await recordPiView(ctx, { kind: 'PEOPLE_LIST', scope: ko.keyRoleListScope })
  return { filename: keyRoleListFilename(kstToday()), body }
}

/**
 * 보안 위반 수집(03-flows 46 "서약 · 교육 미이수", 03-decisions 13-325 · 리뷰 R-277)이 읽는 사람 쪽 위반 — 받은 `tx` 로만. 권한 판정 없음.
 * 재직자(ACTIVE) 가운데 서약 기록이 없거나(`pledge`), 등록한 지 1년이 넘었는데 1년(365일) 안 이수가 없는(`training`) 사람
 */
export async function listPersonViolationsTx(
  tx: Pick<Prisma.TransactionClient, 'person'>, today: string,
): Promise<{ personId: string; pledge: boolean; training: boolean }[]> {
  const yearAgo = dayToDate(shiftDays(today, -365))
  const rows = await tx.person.findMany({
    where: {
      status: 'ACTIVE',
      OR: [{ pledges: { none: {} } }, { createdAt: { lt: yearAgo }, trainings: { none: { completedOn: { gte: yearAgo } } } }],
    },
    select: { id: true, createdAt: true, _count: { select: { pledges: true, trainings: { where: { completedOn: { gte: yearAgo } } } } } },
  })
  return rows.map((r) => ({
    personId: r.id,
    pledge: r._count.pledges === 0,
    training: r.createdAt < yearAgo && r._count.trainings === 0,
  }))
}

// ── 검색형 사람 선택(03-decisions 13-362 · 리뷰 R-280) ──

/** 후보 최대 수 — 대상이 이 수 이하면 입력 전에도 전원을 보인다(13-362 ⑤) */
export const PICK_LIMIT = 20

/**
 * 사람 선택 칸의 대상 범위 — 칸마다 지금 범위를 그대로 따른다(13-362 ④).
 * - `assignable` 자산 · 계정을 줄 수 있는 사람(퇴사 제외 — `listAssignablePeople` 과 같은 범위)
 * - `manager` 관리 책임자 · 공용 계정 책임자로 고를 수 있는 사람(로그인 계정이 이어진 재직 · 휴직자 — `listManagerCandidateIds`,
 *   05-questions U5-1 (다)). 누가 로그인 계정을 가졌는지가 드러나므로 그 칸을 쓰는 사람(관리 책임자 지정 · 공용 계정 등록)만 읽는다
 */
export const PICK_SCOPES = ['assignable', 'manager', 'orgHead'] as const
export type PickScope = (typeof PICK_SCOPES)[number]

async function pickWhere(ctx: Ctx, scope: PickScope, orgId: string | undefined): Promise<Prisma.PersonWhereInput> {
  switch (scope) {
    case 'assignable': return { status: { not: 'LEFT' } }
    case 'manager': {
      if (!canAssignManager(ctx) && !canManageAccount(ctx)) throw new NotFound()
      return { id: { in: [...(await listManagerCandidateIds())] } }
    }
    // 조직장 후보 — 그 조직에 바로 속한 재직자(03-flows 6, 13-367 ③). 휴직한 지금 조직장도 남긴다(그대로 저장할 수 있게)
    case 'orgHead': {
      if (!orgId) throw new Invalid('조직을 정해야 합니다.')
      return { orgId, OR: [{ status: 'ACTIVE' }, { headOf: { some: { id: orgId } } }] }
    }
  }
}

const PICK_SELECT = { id: true, name: true, status: true, org: { select: { name: true } }, _count: { select: { pledges: true } } } satisfies Prisma.PersonSelect

/**
 * 서약 기록 유무는 배정하는 사람에게만 알린다(07-permissions 120행 · 03-flows 34 "배정", 리뷰 396) —
 * 서약 보기 권한(`directory` 수정)이나 배정 권한(`asset` 수정)이 없으면 모두 false 로 둔다.
 */
const canSeePledgeHint = (ctx: Ctx) => canManageDirectory(ctx) || canRegisterAsset(ctx)

function toPick(p: Prisma.PersonGetPayload<{ select: typeof PICK_SELECT }>, pledgeHint: boolean): PersonPickDto {
  return { id: p.id, name: p.name, orgName: p.org?.name ?? null, status: p.status as PersonStatus, noPledge: pledgeHint && p._count.pledges === 0 }
}

/**
 * 검색형 사람 선택의 후보(13-362 ⑤). 임직원 목록과 같은 조회 권한이다. 이름 또는 조직 이름의 앞부분 · 중간 글자로 찾고 최대 20명.
 * 검색어가 없으면 대상이 20명 이하일 때만 전원(`all`), 넘으면 빈 목록 — 입력 전에는 검색 입력만 보인다.
 * 순서는 상태(재직 → 휴직 → 퇴사) → 이름 → id.
 * 서약 기록 유무는 `canSeePledgeHint` 이거나, 부르는 쪽이 그 자산을 배정할 수 있다고 확인해 `pledgeHint` 를 켰을 때만 싣는다.
 */
export async function listPeopleToPick(
  ctx: Ctx, scope: PickScope, q: string | null, opts: { pledgeHint?: boolean; orgId?: string } = {},
): Promise<PersonPickListDto> {
  requireRead(ctx)
  // `pledgeHint` 는 위 층이 그 자산의 배정 권한(관리 책임자)을 확인한 뒤에만 켠다(13-364 ②)
  const hint = canSeePledgeHint(ctx) || opts.pledgeHint === true
  const base = await pickWhere(ctx, scope, opts.orgId)
  const term = q?.trim() ?? ''
  if (!term) {
    const rows = await prisma.person.findMany({ where: base, select: PICK_SELECT, orderBy: PEOPLE_ORDER, take: PICK_LIMIT + 1 })
    return rows.length <= PICK_LIMIT ? { rows: rows.map((r) => toPick(r, hint)), all: true } : { rows: [], all: false }
  }
  const ci = partText(term)
  const rows = await prisma.person.findMany({
    where: { AND: [base, { OR: [{ name: ci }, { org: { name: ci } }] }] },
    select: PICK_SELECT, orderBy: PEOPLE_ORDER, take: PICK_LIMIT,
  })
  return { rows: rows.map((r) => toPick(r, hint)), all: false }
}

/** 이미 고른 사람의 이름 · 조직(칩 · 칸 자리 표시) — 화면이 처음 그릴 때 쓴다. 범위 밖이어도 이름은 보인다(예전 값) */
export async function listPeopleByIds(ctx: Ctx, ids: readonly string[]): Promise<PersonPickDto[]> {
  requireRead(ctx)
  if (ids.length === 0) return []
  const rows = await prisma.person.findMany({ where: { id: { in: [...ids] } }, select: PICK_SELECT })
  const hint = canSeePledgeHint(ctx)
  const byId = new Map(rows.map((r) => [r.id, toPick(r, hint)]))
  return ids.map((id) => byId.get(id)).filter((p): p is PersonPickDto => Boolean(p))
}

// ── 임직원 자동 반영(03-flows 14-3, 03-decisions 13-357 · 리뷰 R-300) ────────

const SYNC_PROVIDERS: readonly SeatProvider[] = ['GOOGLE', 'MICROSOFT']

export type PeopleSyncRunResult = { ok: boolean; failReason?: SeatFailReason; users?: number; created?: number; flagged?: number }

type FetchedLists = { lists: Map<SeatProvider, ProviderUser[]>; failed: Map<SeatProvider, SeatFailReason> }

/** 연결 정보가 있는 공급자마다 목록을 끝까지 읽는다 — 실패한 공급자는 `failed` 로만 */
async function fetchPeopleLists(f: SeatFetch, now: Date): Promise<FetchedLists> {
  const lists = new Map<SeatProvider, ProviderUser[]>()
  const failed = new Map<SeatProvider, SeatFailReason>()
  for (const p of SYNC_PROVIDERS) {
    if (!(await hasWorkspaceConn(p))) continue
    const conn = await openWorkspaceConn(p)
    if (!conn) { failed.set(p, 'CONFIG'); continue }
    try {
      lists.set(p, await fetchPeople(f, conn, now))
    } catch (e) {
      failed.set(p, seatReasonOf(e))
    }
  }
  return { lists, failed }
}

/** 판정에 넣을 원장 · 기억 — 트랜잭션 안에서 읽는다 */
async function judgeInputTx(tx: Prisma.TransactionClient, lists: ReadonlyMap<SeatProvider, readonly ProviderUser[]>) {
  const [people, seen, excluded, orgs] = await Promise.all([
    tx.person.findMany({ select: { id: true, email: true, status: true, _count: { select: { disposals: true } } } }),
    tx.peopleSyncSeen.findMany({ where: { provider: { in: [...lists.keys()] } }, select: { provider: true, email: true } }),
    tx.peopleSyncExcluded.findMany({ select: { email: true } }),
    tx.org.findMany({ select: { id: true, name: true } }),
  ])
  return judgePeople({
    lists,
    people: people.map((p): SyncPerson => ({ id: p.id, email: p.email, status: p.status as SyncPerson['status'], disposed: p._count.disposals > 0 })),
    seen: new Set(seen.map((s) => `${s.provider}|${s.email}`)),
    excluded: new Set(excluded.map((e) => e.email)),
    orgs,
  })
}

/**
 * 받은 목록을 한 트랜잭션에 반영한다 — 등록 · 확인 필요 줄 다시 쓰기 · 보인 시각 · 실행 기록(절대 규칙 6).
 * 목록을 받지 못한 공급자의 확인 필요 줄 · 보인 시각은 그대로 둔다(그날 판정에서 뺀다).
 */
async function applyPeopleSyncTx(
  tx: Prisma.TransactionClient, fetched: FetchedLists, startedAt: Date, now: Date,
): Promise<Partial<Record<SeatProvider, PeopleSyncRunResult>>> {
  const out: Partial<Record<SeatProvider, PeopleSyncRunResult>> = {}
  for (const [provider, failReason] of fetched.failed) {
    await tx.peopleSyncRun.create({ data: { provider, startedAt, finishedAt: now, ok: false, failReason } })
    out[provider] = { ok: false, failReason }
  }
  const received = [...fetched.lists.keys()]
  if (received.length === 0) return out
  const judged = await judgeInputTx(tx, fetched.lists)
  // 등록 — 재직 · 임직원 · 직무 비움. 이력은 사람마다(수행자 "자동 수집", via sync)
  const created = new Map<SeatProvider, number>()
  for (const c of judged.create) {
    const row = await tx.person.create({
      data: { email: c.email, name: c.name, title: c.title, orgId: c.orgId, status: 'ACTIVE', employment: 'EMPLOYEE', syncCreatedAt: now },
    })
    await writeCollectChangeLog(tx, {
      entity: 'person', entityId: row.id, type: 'PERSON_CREATE', label: `${row.name} <${row.email}>`, action: 'CREATE',
      after: { ...row, via: 'sync' },
    })
    created.set(c.provider, (created.get(c.provider) ?? 0) + 1)
  }
  // 확인 필요 줄 — 받은 공급자 몫만 다시 쓴다
  await tx.peopleSyncCheck.deleteMany({ where: { provider: { in: received } } })
  const kept = new Set((await tx.peopleSyncCheck.findMany({ select: { personId: true } })).map((k) => k.personId))
  // [대상 아님] 으로 숨긴 (사람 · 이유)는 다시 띄우지 않는다(13-357 ⑦)
  const hidden = new Set((await tx.peopleSyncHidden.findMany({ select: { personId: true, reason: true } })).map((h) => `${h.personId}|${h.reason}`))
  const flagged = new Map<SeatProvider, number>()
  for (const ch of judged.checks) {
    if (kept.has(ch.personId) || hidden.has(`${ch.personId}|${ch.reason}`)) continue
    await tx.peopleSyncCheck.create({ data: { personId: ch.personId, reason: ch.reason, provider: ch.provider, since: now } })
    flagged.set(ch.provider, (flagged.get(ch.provider) ?? 0) + 1)
  }
  // 보인 시각 — 공급자 · 주소마다
  for (const s of judged.seen) {
    await tx.peopleSyncSeen.upsert({
      where: { provider_email: { provider: s.provider, email: s.email } },
      create: { provider: s.provider, email: s.email, active: s.active, firstSeenAt: now, lastSeenAt: now },
      update: { active: s.active, lastSeenAt: now },
    })
  }
  for (const p of received) {
    const r = { users: fetched.lists.get(p)!.length, created: created.get(p) ?? 0, flagged: flagged.get(p) ?? 0 }
    await tx.peopleSyncRun.create({ data: { provider: p, startedAt, finishedAt: now, ok: true, ...r } })
    out[p] = { ok: true, ...r }
  }
  return out
}

async function alertPeopleSyncFails(failed: ReadonlyMap<SeatProvider, SeatFailReason>, alert: (text: string) => Promise<void>, now: Date) {
  for (const [provider, reason] of failed) {
    log.warn({ provider, reason }, '임직원 자동 반영 실패')
    await alert(`[K-ITAM] 임직원 자동 반영 실패 — ${ko.peopleSync.provider[provider]} · ${reason} · ${kstToday(now)}`).catch(() => {
      log.warn({ provider }, '임직원 자동 반영 실패 경보를 보내지 못했다')
    })
  }
}

/**
 * 매일 작업 `people-sync`(05:45). 기능이 꺼졌거나(등록 슬롯이 거른다) 처음 켤 때의 확인을 하지 않았으면 아무것도 하지 않는다.
 * 연결 정보가 없는 공급자는 건너뛴다. 실패는 실행 기록 · 운영 경보 한 줄 — 이유 코드뿐(절대 규칙 9).
 */
export async function runPeopleSync(
  f: SeatFetch = realSeatFetch, alert: (text: string) => Promise<void> = defaultSyncAlert, now: Date = new Date(),
): Promise<Partial<Record<SeatProvider, PeopleSyncRunResult>> | null> {
  if (!(await peopleSyncConfirmedAt())) return null
  const startedAt = now
  const fetched = await fetchPeopleLists(f, now)
  if (fetched.lists.size === 0 && fetched.failed.size === 0) return {}
  const out = await prisma.$transaction((tx) => applyPeopleSyncTx(tx, fetched, startedAt, new Date(Math.max(now.getTime(), Date.now()))), { timeout: 60_000 })
  await alertPeopleSyncFails(fetched.failed, alert, now)
  return out
}

/** 실행 기록 1년(05-operations "보관 기간 정리 작업") — 기능이 꺼져 있어도 돈다(13-345) */
export async function runPeopleSyncCleanup(now: Date = new Date()): Promise<{ deleted: number }> {
  const before = kstDayStart(shiftDayYears(kstToday(now), -SYNC_RUN_RETAIN_YEARS))
  const r = await prisma.$transaction((tx) => tx.peopleSyncRun.deleteMany({ where: { startedAt: { lt: before } } }))
  return { deleted: r.count }
}

/** 처음 켤 때의 확인 창 · 목록 다운로드가 쓰는 판정 — 저장하지 않는다. 최고 관리자만, 아니면 404 */
async function previewJudged(ctx: Ctx, f: SeatFetch, now: Date) {
  if (!isSuperadmin(ctx)) throw new NotFound()
  if (!(await hasWorkspaceConn())) return { state: 'NO_CONN' as const }
  const fetched = await fetchPeopleLists(f, now)
  if (fetched.failed.size > 0 || fetched.lists.size === 0) return { state: 'FAILED' as const }
  const judged = await prisma.$transaction((tx) => judgeInputTx(tx, fetched.lists))
  const orgs = new Map((await prisma.org.findMany({ select: { id: true, name: true } })).map((o) => [o.id, o.name]))
  const rows = judged.create
    .map((c) => ({ name: c.name, email: c.email, orgName: c.orgId ? orgs.get(c.orgId) ?? null : null }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko') || a.email.localeCompare(b.email))
  return { state: 'OK' as const, rows, fetched }
}

const PREVIEW_NAMES = 5

/** 처음 켤 때의 확인 창(screens 관리자 설정 기능 예외) — "등록 예정 n명 · 조직 없음 m명" · 이름 다섯 줄 · 외 n명 */
export async function getPeopleSyncPreview(ctx: Ctx, f: SeatFetch = realSeatFetch, now: Date = new Date()): Promise<PeopleSyncPreviewDto> {
  const r = await previewJudged(ctx, f, now)
  if (r.state !== 'OK') return { state: r.state }
  return {
    state: 'OK', create: r.rows.length, noOrg: r.rows.filter((x) => x.orgName === null).length,
    names: r.rows.slice(0, PREVIEW_NAMES).map((x) => ({ name: x.name, orgName: x.orgName })),
    more: Math.max(0, r.rows.length - PREVIEW_NAMES),
  }
}

/** [목록 다운로드] — 이름 · 이메일 · 조직 CSV. 최고 관리자만 */
export async function getPeopleSyncPreviewFile(ctx: Ctx, f: SeatFetch = realSeatFetch, now: Date = new Date()): Promise<{ filename: string; body: string }> {
  if (!isSuperadmin(ctx)) throw new NotFound()
  const r = await previewJudged(ctx, f, now)
  if (r.state !== 'OK') throw new Invalid(r.state === 'NO_CONN' ? ko.peopleSync.noConn : ko.peopleSync.failed)
  const body = toCsv([...ko.peopleSync.csvHead], r.rows.map((x) => [x.name, x.email, x.orgName ?? '']))
  await recordPiView(ctx, { kind: 'PEOPLE_LIST', scope: ko.peopleSync.csvScope })
  return { filename: `등록 예정 임직원_${kstToday(now).replaceAll('-', '')}.csv`, body }
}

/**
 * [등록] — 기능을 켜고(변경 사유와 함께 `SETTING_UPDATE`) 확인 시각을 적고 같은 판정을 저장까지 **한 트랜잭션에서** 한다(절대 규칙 6).
 * 연결 정보가 없거나 읽지 못하면 400 — 켜지 않는다.
 */
export async function confirmPeopleSync(
  ctx: Ctx, input: { reason: string }, f: SeatFetch = realSeatFetch, now: Date = new Date(),
): Promise<{ created: number }> {
  const r = await previewJudged(ctx, f, now)
  if (r.state !== 'OK') throw new Invalid(r.state === 'NO_CONN' ? ko.peopleSync.noConn : ko.peopleSync.failed)
  const out = await prisma.$transaction(async (tx) => {
    const { changed } = await saveFeatureTx(tx, ctx, { id: PEOPLE_SYNC, on: true, reason: input.reason }, { confirmPeopleSync: now })
    if (changed === 0) throw new Conflict(ko.peopleSync.alreadyOn)
    return applyPeopleSyncTx(tx, r.fetched, now, now)
  }, { timeout: 60_000 })
  return { created: Object.values(out).reduce((s, x) => s + (x?.created ?? 0), 0) }
}

function requirePeopleSync(ctx: Ctx) {
  if (!isFeatureOn(ctx.features, PEOPLE_SYNC)) throw new NotFound()
}

/**
 * [대상 아님] — 확인 창 없이 바로 처리한다(13-357 ⑦). `directory` 수정.
 * 자동 수집이 등록했고 기록이 하나도 없는 사람 → 원장에서 지우고 이메일을 기억(`PERSON_DELETE`, 사유 "대상 아님").
 * 그 밖의 사람 → 지금 보이는 이유의 확인 줄만 숨긴다(`people_sync_hidden`, `SETTING_UPDATE`). 확인 필요 줄이 없으면 400.
 * 계정(account 층의 표)은 세지 않는다 — 지워 보고 DB 가 막으면(P2003) 저장점으로 그 지우기만 되돌려 숨김으로 간다(한 트랜잭션).
 */
export async function deleteSyncPerson(ctx: Ctx, input: { id: string }, now: Date = new Date()): Promise<'DELETED' | 'HIDDEN'> {
  requirePeopleSync(ctx)
  requireManage(ctx)
  return prisma.$transaction(async (tx) => {
    const p = await tx.person.findUnique({
      where: { id: input.id },
      select: {
        id: true, email: true, name: true, status: true, orgId: true, syncCreatedAt: true,
        syncCheck: { select: { reason: true } }, syncHidden: { select: { reason: true } },
        _count: { select: { assets: true, pledges: true, trainings: true, disposals: true } },
      },
    })
    if (!p) throw new NotFound(input.id)
    const c = p._count
    if (c.disposals > 0) throw new Conflict('이미 파기한 사람입니다.')
    const reason = syncReasonOf(p)
    if (!reason) throw new Invalid(ko.peopleSync.noCheck)
    if (p.syncCreatedAt && c.assets + c.pledges + c.trainings === 0 && (await tryDeletePersonTx(tx, p.id))) {
      await tx.peopleSyncExcluded.upsert({
        where: { email: p.email }, create: { email: p.email, name: p.name, excludedAt: now, excludedBy: ctx.userId }, update: { excludedAt: now, excludedBy: ctx.userId },
      })
      await writeChangeLog(tx, ctx, {
        entity: 'person', entityId: p.id, type: 'PERSON_DELETE', label: `${p.name} <${p.email}>`, action: 'DELETE',
        before: { name: p.name, email: p.email }, after: { reason: ko.peopleSync.excludeReason },
      })
      return 'DELETED'
    }
    await tx.peopleSyncHidden.upsert({
      where: { personId_reason: { personId: p.id, reason } },
      create: { personId: p.id, reason, hiddenAt: now, hiddenBy: ctx.userId }, update: { hiddenAt: now, hiddenBy: ctx.userId },
    })
    await tx.peopleSyncCheck.deleteMany({ where: { personId: p.id, reason } })
    await writeChangeLog(tx, ctx, {
      entity: 'app_setting', entityId: 'peopleSync.excluded', type: 'SETTING_UPDATE', label: ko.peopleSync.hideLabel, action: 'UPDATE',
      before: { excluded: null }, after: { excluded: `${p.name} · ${ko.peopleSync.reasonOf(reason)}` },
    })
    return 'HIDDEN'
  })
}

/** 지워 본다 — 다른 표가 가리켜 DB 가 막으면(P2003) 저장점까지 되돌리고 false. 트랜잭션은 이어 쓸 수 있다 */
async function tryDeletePersonTx(tx: Prisma.TransactionClient, personId: string): Promise<boolean> {
  await tx.$executeRaw`SAVEPOINT people_sync_exclude`
  try {
    await tx.peopleSyncCheck.deleteMany({ where: { personId } })
    await tx.person.delete({ where: { id: personId } })
    await tx.$executeRaw`RELEASE SAVEPOINT people_sync_exclude`
    return true
  } catch (e) {
    if (typeof e === 'object' && e !== null && (e as { code?: string }).code === 'P2003') {
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT people_sync_exclude`
      return false
    }
    throw e
  }
}

/** "대상 아님 n개" 창의 줄 — 지운 사람(이메일 기억)과 숨긴 확인 줄. 이메일은 가려 적고 원문은 화면 `title` 에(최고 관리자뿐) */
async function listSyncExcludedRows(): Promise<PeopleSyncExcludedDto[]> {
  const [deleted, hidden] = await Promise.all([
    prisma.peopleSyncExcluded.findMany({ orderBy: [{ excludedAt: 'desc' }, { email: 'asc' }] }),
    prisma.peopleSyncHidden.findMany({
      where: { person: { disposals: { none: {} } } },
      orderBy: [{ hiddenAt: 'desc' }, { personId: 'asc' }],
      select: { personId: true, reason: true, hiddenAt: true, person: { select: { name: true, email: true } } },
    }),
  ])
  const rows: (PeopleSyncExcludedDto & { at: Date })[] = [
    ...deleted.map((r) => ({ kind: 'DELETED' as const, key: r.email, email: r.email, masked: maskLogin(r.email) ?? '', name: r.name, excludedDay: kstToday(r.excludedAt), at: r.excludedAt })),
    ...hidden.map((h) => ({
      kind: 'HIDDEN' as const, key: `${h.personId}|${h.reason}`, personId: h.personId, reason: h.reason as PeopleSyncReason,
      email: h.person.email, masked: maskLogin(h.person.email) ?? '', name: h.person.name, excludedDay: kstToday(h.hiddenAt), at: h.hiddenAt,
    })),
  ]
  return rows.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 500).map(({ at: _at, ...r }) => r)
}

/** [복원] — 지운 사람은 이메일 기억을 지워 다음 수집이 다시 등록하고, 숨긴 줄은 숨김을 지워 다시 띄운다. `directory` 수정 */
export async function deleteSyncExcluded(
  ctx: Ctx, input: { email: string } | { personId: string; reason: PeopleSyncReason },
): Promise<void> {
  requirePeopleSync(ctx)
  requireManage(ctx)
  await prisma.$transaction(async (tx) => {
    if ('email' in input) {
      const row = await tx.peopleSyncExcluded.findUnique({ where: { email: input.email.trim().toLowerCase() } })
      if (!row) throw new NotFound()
      await tx.peopleSyncExcluded.delete({ where: { email: row.email } })
      await writeChangeLog(tx, ctx, {
        entity: 'app_setting', entityId: 'peopleSync.excluded', type: 'SETTING_UPDATE', label: ko.peopleSync.restoreLabel, action: 'UPDATE',
        before: { excluded: maskLogin(row.email) }, after: { excluded: null },
      })
      return
    }
    const row = await tx.peopleSyncHidden.findUnique({
      where: { personId_reason: { personId: input.personId, reason: input.reason } }, select: { reason: true, person: { select: { name: true } } },
    })
    if (!row) throw new NotFound()
    await tx.peopleSyncHidden.delete({ where: { personId_reason: { personId: input.personId, reason: input.reason } } })
    await writeChangeLog(tx, ctx, {
      entity: 'app_setting', entityId: 'peopleSync.excluded', type: 'SETTING_UPDATE', label: ko.peopleSync.restoreLabel, action: 'UPDATE',
      before: { excluded: `${row.person.name} · ${ko.peopleSync.reasonOf(row.reason as PeopleSyncReason)}` }, after: { excluded: null },
    })
  })
}

/** 외부 연동 업무 도구 줄 아래 "임직원 수집 · …" 한 줄과 "대상 아님 n개"(screens 외부 연동) — 최고 관리자 · 기능 켜짐. 아니면 null */
export async function getPeopleSyncLine(
  ctx: Ctx, now: Date = new Date(), opts: { provider?: SeatProvider; excluded?: boolean } = {},
): Promise<PeopleSyncLineDto | null> {
  if (!isSuperadmin(ctx) || !isFeatureOn(ctx.features, PEOPLE_SYNC)) return null
  // 공급자를 주면 그 공급자의 실행 기록만 — "Microsoft" 줄 갈래 · Google 줄 아래 한 줄(screens 외부 연동 · 리뷰 R-316)
  const by = opts.provider ? { provider: opts.provider } : {}
  const [lastOk, last, excluded] = await Promise.all([
    prisma.peopleSyncRun.findFirst({ where: { ...by, ok: true }, orderBy: { startedAt: 'desc' }, select: { startedAt: true } }),
    prisma.peopleSyncRun.findFirst({ where: by, orderBy: { startedAt: 'desc' }, select: { ok: true, startedAt: true } }),
    opts.excluded === false ? Promise.resolve([]) : listSyncExcludedRows(),
  ])
  if (!last) return { state: 'NO_RUN', excluded }
  // 마지막 성공한 날의 등록 수 — 공급자 둘이면 합친다
  const day = lastOk ? kstToday(lastOk.startedAt) : null
  const created = day
    ? (await prisma.peopleSyncRun.aggregate({ where: { ...by, ok: true, startedAt: { gte: kstDayStart(day), lt: kstDayStart(shiftDays(day, 1)) } }, _sum: { created: true } }))._sum.created ?? 0
    : 0
  if (last.ok) return { state: 'OK', lastOkAt: lastOk!.startedAt.toISOString(), created, excluded }
  const firstFail = await prisma.peopleSyncRun.findFirst({
    where: { ...by, ok: false, ...(lastOk ? { startedAt: { gt: lastOk.startedAt } } : {}) }, orderBy: { startedAt: 'asc' }, select: { startedAt: true },
  })
  const days = daysBetween(kstToday(firstFail?.startedAt ?? last.startedAt), kstToday(now))
  return { state: 'FAILING', days, warn: integrationWarn(days), excluded }
}

/**
 * 대시보드 시작 순서 "조직 · 직무" · "임직원" 단계의 완료 여부(flows/core-common 49, 리뷰 R-342) — **있는지만** 읽는다(건수를 세지 않는다).
 * 조직은 있고 직무가 없으면 버튼을 "직무 추가" 로 바꾼다. 임직원은 2명부터 완료 — 최고 관리자는 첫 로그인 직후 본인을 등록하므로(4절)
 */
export async function findStartStepState(step: 'org-role' | 'people'): Promise<{ done: boolean; action?: { button: string; href: string } }> {
  if (step === 'people') return { done: (await prisma.person.count({ take: 2 })) >= 2 }
  const [org, role] = await Promise.all([
    prisma.org.findFirst({ select: { id: true } }),
    prisma.jobRole.findFirst({ select: { id: true } }),
  ])
  if (org && !role) return { done: false, action: { button: ko.startStep.roleAdd, href: '/settings/job-roles?new=1' } }
  return { done: org !== null && role !== null }
}
