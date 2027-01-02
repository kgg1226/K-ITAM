// 자산 밖의 모든 변경을 남긴다. 자산 자체는 asset_event 에 남는다.
// 쓰기는 반드시 호출한 service 의 트랜잭션 안에서 일어나야 한다 — 절대 규칙 6.
import { FOLD_TYPES, collectFoldDay } from '@/core/domain/change-fold'
import { Prisma } from '@prisma/client'
import { sameNameSubs, type PersonSubParts } from '@/core/app/person/same-name'
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canReadChangeLog } from '@/core/domain/auth/policy'
import { Forbidden, Invalid } from '@/core/domain/errors'
import { COLLECT_ACTOR, DEPLOY_ACTOR, SEED_ACTOR, actorLabeler, actorPersonIds } from '@/core/app/account/names'
import { kstDayRange, kstDayStart, kstStamp, kstToday, shiftDayYears } from '@/core/domain/day'
import { changeEntityWord, changeTypeDetail, changeTypeWord } from '@/core/domain/change-words'
import { viewChange, type ChangeItem, type ChangeSummary } from '@/core/domain/change-diff'
import { deployMarkOf, type DeployMark } from '@/core/domain/deploy-record'
import { CHANGE_WORKS, type ChangeWork } from '@/core/domain/segregation'
import { selfHandledIn } from '@/core/app/record/segregation'

export type ChangeAction = 'CREATE' | 'UPDATE' | 'DELETE'

export type ChangeLogInput = {
  entity: string
  entityId: string
  /** docs/design/03-flows.md 의 목록에서만 고른다. */
  type: string
  /** 목록에 보여줄 최소 식별 정보. 자산번호, 분류 이름(코드) 등. */
  label: string | null
  action: ChangeAction
  before?: unknown
  after?: unknown
  source?: 'ui' | 'csv' | 'api' | 'system'
}

/** 시드가 남긴 줄의 `source` — 화면의 수행자는 "시스템(초기 자료)"(02-data-model `change_log.source`, 03-decisions 13-26) */
export const SEED_SOURCE = 'seed'
/** 운영 배포가 남긴 줄의 `source` — 화면 · 내보내기의 수행자는 "자동 배포"(03-flows 6 `DEPLOY`, 03-decisions 13-304 · 리뷰 R-258) */
export const DEPLOY_SOURCE = 'deploy'
/** 클라우드 사용료 자동 수집이 남긴 줄의 `source` — 수행자는 "자동 수집"(03-flows 38 · 03-decisions 13-342 · 리뷰 R-288) */
export const COLLECT_SOURCE = 'collect'

/** 목록용 — 전후 값을 담지 않는다. */
export type ChangeRowDto = {
  id: string
  at: string
  type: string
  entity: string
  label: string | null
  action: ChangeAction
  /** 수행자 표시 — "이름 (이메일)" · "알 수 없음 (앞 8자)" · "시스템"(screens.md "수행자 표시"). 계정 id 는 보내지 않는다. */
  actor: string
  /** 수행자 계정에 이어진 사람 — 이름이 임직원 상세로 가는 링크(03-decisions 13-51). 이어진 사람이 없거나 시드 · 시스템이면 없다 */
  actorPersonId?: string
  /** 수행자의 "조직 · 직책" — 이어진 임직원이 같은 이름일 때만(03-decisions 13-135 · 리뷰 R-54) */
  actorSub?: PersonSubParts
  source: string
  hasDetail: boolean
  /**
   * 대상으로 가는 링크의 id(step-U 연결 이동 표 "변경 이력의 대상"). 상세 화면이 있는 대상 종류이고 그 대상이 지워지지 않았을 때만
   * — 지운 기록(`action: DELETE`)이 있으면 글자로 둔다. 행을 펼치면 보이는 `entityId` 와 같은 값이다
   */
  targetId?: string
  /**
   * 대상이 사람이고 링크가 걸릴 때(`targetId`)의 **지금** "조직 · 직책" — 같은 이름의 사람이 둘 이상일 때만(screens "사람 이름 옆 보조 글",
   * 리뷰 R-57). 대상 이름(`label`)은 그때 적은 글 그대로다
   */
  targetSub?: PersonSubParts
  /** 관리 책임자 자격으로 한 일인가 — `after.byManager`(03-flows 21 "기록", 단계 U-5). 화면이 "관리 책임자" 꼬리표를 붙인다 */
  byManager: boolean
  /** 어느 화면에서 했나 — `after.path`(예: "소프트웨어 상세 › 할당·해제 요청"). 없으면 null */
  path: string | null
  /** 변경 내용 한 줄 — core 가 전 · 후를 견줘 만든다(03-decisions 13-25). 바뀐 것이 없으면 null */
  summary: ChangeSummary | null
  /**
   * 운영 배포 줄(`DEPLOY`)일 때만 — 화면이 변경 내용 칸을 "PR #n · 성공" · 붉은 "실패" · 주황 "이전 판으로 복귀" 로 그린다
   * (screens "변경 이력" 운영 배포 줄, 13-304). 다른 줄에는 없다
   */
  deploy?: DeployMark
}

/** 상세용 — 전후 값을 담는다. */
/**
 * 펼친 행. 화면은 항목별 표만 그린다 — 전 · 후 jsonb 원값은 싣지 않는다(절대 규칙 2. 원값은 즉시 내보내기에서 가림을 끈 파일에만).
 */
export type ChangeDetailDto = ChangeRowDto & {
  entityId: string
  /** 항목별 변경 전 · 후 표 — 기술 칸은 빼고 바뀐 칸만, 항목 이름은 06-glossary(03-decisions 13-25) */
  items: ChangeItem[]
}

/** Date 가 섞인 Prisma 행을 Json 칸에 그대로 넣을 수 없다. 한 번 직렬화해 넣는다. */
function toJson(v: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull {
  if (v === undefined || v === null) return Prisma.DbNull
  return JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue
}

export async function writeChangeLog(
  tx: Prisma.TransactionClient,
  ctx: Ctx,
  input: ChangeLogInput,
): Promise<string> {
  // 만든 줄의 id 를 돌려준다 — 그 줄로 가는 알림(가림 해제 내보내기, 13-311)이 쓴다. 쓰지 않는 쪽은 버린다
  const row = await tx.changeLog.create({
    data: {
      entity: input.entity,
      entityId: input.entityId,
      type: input.type,
      label: input.label,
      action: input.action,
      before: toJson(input.before),
      after: toJson(input.after),
      actorId: ctx.userId,
      source: input.source ?? 'ui',
    },
    select: { id: true },
  })
  return row.id
}

/**
 * 사람이 누른 것이 아닌 변경 — IP 유예 만료 자동 원복, SSH 복구 스크립트. 수행자가 없고
 * `source` 가 `system` 이다. **누가 언제 보호를 풀었는지 모르는 상태를 남기지 않는다**(03-flows 2).
 */
export async function writeSystemChangeLog(
  tx: Prisma.TransactionClient,
  input: Omit<ChangeLogInput, 'source'>,
): Promise<void> {
  await tx.changeLog.create({
    data: {
      entity: input.entity,
      entityId: input.entityId,
      type: input.type,
      label: input.label,
      action: input.action,
      before: toJson(input.before),
      after: toJson(input.after),
      actorId: null,
      source: 'system',
    },
  })
}

/**
 * 시드가 남기는 줄(`prisma/seed.ts` — 최초 설치의 기본 계정 만들기, 03-decisions 13-26). 수행자가 없고 `source` 가 `seed` 다.
 * 화면은 수행자를 "시스템(초기 자료)" 로 보인다. 이름 · 이메일 · 비밀번호는 적지 않는다(03-flows 6 "로그인 계정").
 */
export async function writeSeedChangeLog(
  tx: Prisma.TransactionClient,
  input: Omit<ChangeLogInput, 'source'>,
): Promise<void> {
  await tx.changeLog.create({
    data: {
      entity: input.entity,
      entityId: input.entityId,
      type: input.type,
      label: input.label,
      action: input.action,
      before: toJson(input.before),
      after: toJson(input.after),
      actorId: null,
      source: SEED_SOURCE,
    },
  })
}

/**
 * 운영 배포가 남기는 줄(03-flows 6 `DEPLOY`, 03-decisions 13-304 · 리뷰 R-258) — 서버 명령 `deploy:record` 만 부른다. 수행자가 없고
 * `source` 가 `deploy` 다. 화면 · 내보내기의 수행자는 "자동 배포". 배포 기록 표(`deploy_record`)와 같은 트랜잭션이다(절대 규칙 6).
 */
export async function writeDeployChangeLog(
  tx: Prisma.TransactionClient,
  input: Omit<ChangeLogInput, 'source'>,
): Promise<void> {
  await tx.changeLog.create({
    data: {
      entity: input.entity,
      entityId: input.entityId,
      type: input.type,
      label: input.label,
      action: input.action,
      before: toJson(input.before),
      after: toJson(input.after),
      actorId: null,
      source: DEPLOY_SOURCE,
    },
  })
}

/**
 * 자동 수집이 남기는 줄(03-flows 38 "반영", 리뷰 R-288) — 예약 작업만 부른다. 수행자가 없고 `source` 가 `collect` 다.
 * 화면 · 내보내기의 수행자는 "자동 수집". 금액을 넣은 같은 트랜잭션이다(절대 규칙 6).
 */
export async function writeCollectChangeLog(
  tx: Prisma.TransactionClient,
  input: Omit<ChangeLogInput, 'source'>,
): Promise<void> {
  await tx.changeLog.create({
    data: {
      entity: input.entity,
      entityId: input.entityId,
      type: input.type,
      label: input.label,
      action: input.action,
      before: toJson(input.before),
      after: toJson(input.after),
      actorId: null,
      source: COLLECT_SOURCE,
    },
  })
}

/** 수행자 표시 — 시드 줄은 "시스템(초기 자료)", 운영 배포 줄은 "자동 배포", 그 밖은 계정 이름 · 이메일(screens "수행자 표시") */
function actorOf(actor: (id: string | null) => string, r: { actorId: string | null; source: string }): string {
  if (r.source === SEED_SOURCE) return SEED_ACTOR
  if (r.source === DEPLOY_SOURCE) return DEPLOY_ACTOR
  if (r.source === COLLECT_SOURCE) return COLLECT_ACTOR
  return actor(r.actorId)
}

/** 운영 배포 줄의 표시 — `DEPLOY` 이고 `after` 가 그 모양일 때만 */
function deployOf(r: { type: string; after: unknown }): { deploy?: DeployMark } {
  const mark = r.type === 'DEPLOY' ? deployMarkOf(r.after) : null
  return mark ? { deploy: mark } : {}
}

/** 수행자 이름 링크의 사람 id(13-51) — 시드 줄 · 수행자 없음 · 이어진 사람이 없는 계정은 칸이 없다 */
function actorPersonOf(persons: Map<string, string>, r: { actorId: string | null; source: string }): { actorPersonId?: string } {
  const pid = r.source !== SEED_SOURCE && r.actorId ? persons.get(r.actorId) : undefined
  return pid ? { actorPersonId: pid } : {}
}

/** 수행자의 "조직 · 직책" — 이어진 임직원이 같은 이름일 때만(03-decisions 13-135 · 리뷰 R-54). 이름 링크와 같은 판정으로 */
function actorSubOf(
  persons: Map<string, string>, subs: Map<string, PersonSubParts>, r: { actorId: string | null; source: string },
): { actorSub?: PersonSubParts } {
  const pid = actorPersonOf(persons, r).actorPersonId
  return pid && subs.has(pid) ? { actorSub: subs.get(pid)! } : {}
}

export type ChangeFilter = {
  /** 대상 종류 — 하나 또는 여럿(R-36 — 한 기록은 대상 종류가 하나라 늘 OR) */
  entity?: string | readonly string[]
  /**
   * 대상 하나(03-decisions 13-24 — 임직원 상세 "변경 이력 보기"). **대상 종류가 하나일 때만** 쓴다 — id 는 종류 안에서만 뜻이 있다.
   * 거를 수 있는 종류 · id 모양은 부르는 쪽(`targetFilter`)이 먼저 거른다
   */
  entityId?: string
  actorId?: string
  from?: string
  to?: string
  /** 작업 조건(13-356 · 리뷰 R-270) — 직무 분리 보완 검토 "보기 →" 가 주소에만 거는 조건. 화면 필터 칸은 없다 */
  work?: ChangeWork
  /**
   * 작업 기록 조건(03-flows 45 "변경 이력" · 리뷰 R-276) — 보호구역 작업 기록 검토 "보기 →" 가 주소에만 거는 조건. 대상 종류가 `site_work` 하나일 때만.
   * `kind` 는 작업 종류, `from` · `to` 는 **작업일**(`after.workedOn`, 한국 날짜) — 기록한 시각이 아니다
   */
  site?: { kind?: string; from?: string; to?: string }
  limit?: number
}

/**
 * 작업 조건을 더한 거르기(13-356 ①). 자기 요청 처리는 그 기간에 자기 요청을 처리한 요청의 기록 — 승인은 `after.requestId`,
 * 거절은 요청 자체(`account_request` · `ACCOUNT_REQUEST_REJECT`)에 남는다(modules/account `markOf`)
 */
async function whereOf(f: ChangeFilter): Promise<Prisma.ChangeLogWhereInput> {
  const base = where(f)
  if (!f.work) return base
  const w = CHANGE_WORKS[f.work]
  if (w.types) return { AND: [base, { type: { in: [...w.types] } }] }
  const ids = (await selfHandledIn(prisma, kstDayRange(f.from, f.to) ?? {})).map((r) => r.id)
  if (ids.length === 0) return { AND: [base, { id: { in: [] } }] }
  return {
    AND: [base, {
      OR: [
        { entity: 'account_request', type: 'ACCOUNT_REQUEST_REJECT', entityId: { in: ids } },
        ...ids.map((id) => ({ after: { path: ['requestId'], equals: id } })),
      ],
    }],
  }
}

/** 작업 조건을 건 변경 이력의 건수 — 결과 문장 "퇴사 처리만 · 2026년 하반기 · n건"(13-356 ③) */
export async function countChanges(ctx: Ctx, f: Omit<ChangeFilter, 'limit'>): Promise<number> {
  if (!canReadChangeLog(ctx)) throw new Forbidden()
  return prisma.changeLog.count({ where: await whereOf(f) })
}

/**
 * 목록 · 건수 · 즉시 내보내기의 변경 이력이 함께 쓰는 거르기. 기간은 **한국 날짜**로 자른다(05-operations "시각과 날짜", 리뷰 R-32) —
 * 화면에서 고른 `2026-11-26` 은 그날 00:00 ~ 23:59:59.999(KST)다.
 */
function where(f: ChangeFilter): Prisma.ChangeLogWhereInput {
  const at = kstDayRange(f.from, f.to)
  const one = typeof f.entity === 'string' ? f.entity : f.entity?.length === 1 ? f.entity[0] : undefined
  return {
    ...(typeof f.entity === 'string' ? { entity: f.entity } : f.entity?.length ? { entity: { in: [...f.entity] } } : {}),
    ...(f.entityId && one ? { entityId: f.entityId } : {}),
    ...(f.actorId ? { actorId: f.actorId } : {}),
    ...(at ? { at } : {}),
    ...(f.site && one === 'site_work' ? siteWhere(f.site) : {}),
  }
}

/** 작업 기록 조건 → `after` 의 작업 종류 · 작업일(`YYYY-MM-DD` 글자라 글자 순서가 날짜 순서다) */
function siteWhere(s: NonNullable<ChangeFilter['site']>): Prisma.ChangeLogWhereInput {
  const and: Prisma.ChangeLogWhereInput[] = []
  if (s.kind) and.push({ after: { path: ['kind'], equals: s.kind } })
  if (s.from) and.push({ after: { path: ['workedOn'], gte: s.from } })
  if (s.to) and.push({ after: { path: ['workedOn'], lte: s.to } })
  return and.length > 0 ? { AND: and } : {}
}

/** 모듈이 자기 이력을 읽을 때 받는 한 줄 — 전 · 후 값을 그대로 준다. 화면으로 가지 않는다. */
export type OwnChangeRow = {
  id: string
  at: Date
  type: string
  entityId: string
  label: string | null
  before: unknown
  after: unknown
  actorId: string | null
}

/**
 * **이력을 가진 모듈이 자기 종류만** 최근 순으로 읽는 창구(단계 U-7b — 대시보드 "최근 변경" 의 소프트웨어 할당 · 해제).
 * 변경 이력 화면의 조회 권한(`change_log`)을 보지 않는다 — 부르는 모듈이 자기 정보 공개 범위로 걸러 낸다(04-architecture
 * "정보를 가진 모듈 밖에서 같은 정보를 보일 때"). 종류를 비우면 아무것도 돌려주지 않는다.
 */
export async function listOwnChanges(entity: string, types: readonly string[], limit: number): Promise<OwnChangeRow[]> {
  if (types.length === 0) return []
  const rows = await prisma.changeLog.findMany({
    where: { entity, type: { in: [...types] } },
    orderBy: { at: 'desc' },
    take: Math.min(limit, 200),
    select: { id: true, at: true, type: true, entityId: true, label: true, before: true, after: true, actorId: true },
  })
  return rows
}

/**
 * 대상 종류별 건수 — 변경 이력의 필터 버튼(03-decisions S-1 · 13-5)이 쓴다. 기간 · 수행자 조건은 목록과 같고 종류 조건만 뺀다.
 * 권한은 목록과 같다(`change_log` 조회).
 */
export async function countChangesByEntity(
  ctx: Ctx, f: Omit<ChangeFilter, 'entity' | 'limit'> = {},
): Promise<{ total: number; byEntity: Record<string, number> }> {
  if (!canReadChangeLog(ctx)) throw new Forbidden()
  // 작업 조건(`work`)도 목록과 같게 건다 — 대상 종류 버튼이 그 조건을 들고 가므로 버튼의 수가 클릭한 결과와 같아야 한다(13-439 · 리뷰 R-400)
  const base = await whereOf(f)
  const [rows, folded] = await Promise.all([
    prisma.changeLog.groupBy({ by: ['entity'], where: base, _count: { _all: true } }),
    // 자동 수집 할당 · 해제는 화면에서 하루 한 줄로 접는다 — 건수도 접은 줄 하나로 센다(screens 변경 이력, 13-349 ⑥)
    prisma.changeLog.findMany({
      where: { AND: [base, { source: 'collect', type: { in: [...FOLD_TYPES] } }] }, select: { entity: true, at: true, source: true, type: true },
    }),
  ])
  const byEntity: Record<string, number> = Object.fromEntries(rows.map((r) => [r.entity, r._count._all]))
  const days = new Map<string, Set<string>>()
  for (const r of folded) {
    byEntity[r.entity] = (byEntity[r.entity] ?? 0) - 1
    const set = days.get(r.entity) ?? new Set<string>()
    set.add(collectFoldDay(r) ?? '')
    days.set(r.entity, set)
  }
  for (const [entity, set] of days) byEntity[entity] = (byEntity[entity] ?? 0) + set.size
  return { total: Object.values(byEntity).reduce((s, n) => s + n, 0), byEntity }
}

/** 목록. 전후 값은 담지 않는다 — 목록에서 jsonb 를 눈으로 비교하게 만들지 않는다. */
export async function listChanges(ctx: Ctx, f: ChangeFilter = {}): Promise<ChangeRowDto[]> {
  if (!canReadChangeLog(ctx)) throw new Forbidden()
  const rows = await prisma.changeLog.findMany({
    where: await whereOf(f),
    orderBy: { at: 'desc' },
    take: Math.min(f.limit ?? 100, 500),
  })
  const [actor, persons] = await Promise.all([actorLabeler(rows.map((r) => r.actorId)), actorPersonIds(rows.map((r) => r.actorId))])
  // 수행자 — 같은 이름일 때만 "조직 · 직책"(03-decisions 13-135 · 리뷰 R-54). 이어진 임직원이 있는 수행자만.
  // 대상이 사람인 줄(리뷰 R-57) — 링크가 걸리는 줄(지운 기록이 없는 대상)에만 아래에서 붙인다
  const people = rows.filter((r) => r.entity === 'person').map((r) => r.entityId)
  const [live, subs] = await Promise.all([liveTargets(rows), sameNameSubs(ctx, [...persons.values(), ...people])])
  return rows.map((r) => ({
    id: r.id,
    at: r.at.toISOString(),
    type: r.type,
    entity: r.entity,
    label: r.label,
    action: r.action as ChangeAction,
    actor: actorOf(actor, r),
    ...actorPersonOf(persons, r),
    ...actorSubOf(persons, subs, r),
    source: r.source,
    hasDetail: r.before !== null || r.after !== null,
    ...managerMark(r.after),
    summary: viewChange(r.entity, r.before, r.after).summary,
    ...deployOf(r),
    ...(live.has(`${r.entity}:${r.entityId}`) ? { targetId: r.entityId } : {}),
    ...(r.entity === 'person' && r.label && live.has(`person:${r.entityId}`) && subs.has(r.entityId) ? { targetSub: subs.get(r.entityId)! } : {}),
  }))
}

/** 상세 화면이 있는 대상 종류 — rulebook 04-ui 주소 함수 표 "변경 이력의 대상"(`changeTargetHref`)과 같은 목록 */
const LINKABLE_ENTITIES = ['person', 'software', 'contract', 'org', 'job_role', 'classification']

/** 이 행들 가운데 링크를 걸 대상 — 상세가 있는 종류이고 지운 기록이 없는 것(`entity:entityId`) */
async function liveTargets(rows: { entity: string; entityId: string }[]): Promise<Set<string>> {
  const want = rows.filter((r) => LINKABLE_ENTITIES.includes(r.entity))
  if (want.length === 0) return new Set()
  const gone = await prisma.changeLog.findMany({
    where: { action: 'DELETE', entity: { in: LINKABLE_ENTITIES }, entityId: { in: [...new Set(want.map((r) => r.entityId))] } },
    select: { entity: true, entityId: true },
  })
  const dead = new Set(gone.map((g) => `${g.entity}:${g.entityId}`))
  return new Set(want.map((r) => `${r.entity}:${r.entityId}`).filter((k) => !dead.has(k)))
}

/** `after` 에 적힌 관리 책임자 표시와 경로(03-flows 21). 다른 모양이면 없는 것으로 본다. */
function managerMark(after: unknown): { byManager: boolean; path: string | null } {
  const a = typeof after === 'object' && after !== null ? (after as Record<string, unknown>) : {}
  return { byManager: a.byManager === true, path: typeof a.path === 'string' ? a.path : null }
}

/** 상세 한 건. 관리자가 펼쳤을 때만 전후 값을 준다. */
export async function getChange(ctx: Ctx, id: string): Promise<ChangeDetailDto | null> {
  if (!canReadChangeLog(ctx)) throw new Forbidden()
  const r = await prisma.changeLog.findUnique({ where: { id } })
  if (!r) return null
  const [actor, persons] = await Promise.all([actorLabeler([r.actorId]), actorPersonIds([r.actorId])])
  return {
    id: r.id,
    at: r.at.toISOString(),
    type: r.type,
    entity: r.entity,
    entityId: r.entityId,
    label: r.label,
    action: r.action as ChangeAction,
    actor: actorOf(actor, r),
    ...actorPersonOf(persons, r),
    source: r.source,
    hasDetail: r.before !== null || r.after !== null,
    ...managerMark(r.after),
    ...viewChange(r.entity, r.before, r.after),
    ...deployOf(r),
  }
}

// ── 즉시 내보내기의 변경 이력 파일(03-flows 15 "즉시 내보내기", 03-decisions 13-31) ──────────

/**
 * 변경 이력 파일의 칸. 작업명은 화면과 같은 열 가지(06-glossary "변경 이력의 작업명", 13-100), **내용**은 이벤트의 고유한 말(해지 · 퇴사 처리 …,
 * 없으면 빈 칸 — 증적 2.9.4 에서 무엇을 했는지 잃지 않게), 코드 칸은 감사용 영문 코드 그대로 — 셋 다 남긴다. 내용은 정해진 말이라 가림과 상관없다.
 * 가림을 켜면 `MASK_DROPPED` 세 칸을 통째로 뺀다 — 라벨과 전 · 후 값에는 이름 · 이메일이 정해진 자리 없이 들어 있어 가릴 수 없다.
 */
export const CHANGE_EXPORT_HEADER = ['시각', '작업명', '내용', '코드', '대상 종류', '대상', '동작', '수행자', '출처', '변경 전', '변경 후'] as const
const MASK_DROPPED: ReadonlySet<string> = new Set(['대상', '변경 전', '변경 후'])

export type ChangeExportFile = {
  header: string[]
  rows: (string | null)[][]
  /** 가림으로 뺀 칸 — `목록.txt` 에 적는다. 가림을 끄면 빈 목록 */
  dropped: string[]
}

/** 전후 값(jsonb)은 글자로 펼친다. 감싸기와 수식 차단은 toCsv 가 한다. */
function text(v: unknown): string | null {
  return v === null || v === undefined ? null : typeof v === 'string' ? v : JSON.stringify(v)
}

/**
 * 즉시 내보내기(evidence)가 쓰는 변경 이력 — 화면과 같은 거르기(`where`)로 최근 순, `limit` 줄까지. 권한은 화면과 같은 `change_log` 조회.
 * 시각은 한국 시각 `YYYY-MM-DD HH:mm`. 수행자는 화면과 같은 말("이름 (이메일)")이고 `mask` 면 둘 다 가린다.
 * **가림을 켜면 대상 · 변경 전 · 변경 후 칸이 없다** — 가린 값도 남기지 않는다(13-31). 끄면 원값.
 * 파일 모양(CSV · 이름 · 행 상한)은 부르는 쪽이 정한다 — 이 함수는 칸과 줄만 돌려준다.
 */
export async function listChangesForExport(
  ctx: Ctx, f: ChangeFilter & { limit: number }, opts: { mask: boolean },
): Promise<ChangeExportFile> {
  if (!canReadChangeLog(ctx)) throw new Forbidden()
  // 기간은 두 끝이 다 있어야 한다 — 틀린 기간이면 `where` 가 기간 없이 전부를 읽는다(리뷰 63). 화면의 목록과 달리 여기서는 거부한다
  const at = kstDayRange(f.from, f.to)
  if (!at?.gte || !at.lte) throw new Invalid('변경 이력을 내보내려면 기간의 시작일과 종료일이 모두 있어야 합니다.')
  const rows = await prisma.changeLog.findMany({ where: where(f), orderBy: { at: 'desc' }, take: f.limit })
  const actor = await actorLabeler(rows.map((r) => r.actorId), { mask: opts.mask })
  const keep = CHANGE_EXPORT_HEADER.map((h) => !(opts.mask && MASK_DROPPED.has(h)))
  const pick = <T,>(cells: readonly T[]) => cells.filter((_, k) => keep[k])
  return {
    header: pick(CHANGE_EXPORT_HEADER),
    rows: rows.map((r) => pick([
      kstStamp(r.at), changeTypeWord(r.type), changeTypeDetail(r.type), r.type, changeEntityWord(r.entity), text(r.label),
      r.action, actorOf(actor, r), r.source, text(r.before), text(r.after),
    ])),
    dropped: opts.mask ? CHANGE_EXPORT_HEADER.filter((h) => MASK_DROPPED.has(h)) : [],
  }
}

/** 보관 기간 정리 함수가 받는 기록 표 — 마이그레이션 `log_purge_function` 의 허용 목록과 같다. */
export type PurgeLogTable = 'asset_event' | 'change_log' | 'login_log' | 'deploy_record' | 'pi_access_log'

/**
 * 기록 표에서 `before` 보다 이른 줄을 지우고 지운 건수를 돌려준다(03-decisions 13-268, 리뷰 R-218).
 * 앱 역할은 기록 표 셋을 UPDATE · DELETE 할 수 없다 — 소유 역할이 만든 `ledger_purge_log`(SECURITY DEFINER)만 지운다.
 * change_log 의 정리 기록(`*_PURGE`)은 함수가 남긴다. 시각 칸은 UTC 의 timestamp 라 ISO 문자열을 UTC 로 풀어 넘긴다 —
 * Date 를 그대로 넘기면 세션 시간대에 따라 어긋날 수 있다.
 */
export async function purgeLogBefore(tx: Prisma.TransactionClient, table: PurgeLogTable, before: Date): Promise<number> {
  const [row] = await tx.$queryRaw<{ n: bigint }[]>`
    SELECT ledger_purge_log(${table}, (${before.toISOString()}::timestamptz AT TIME ZONE 'UTC')::timestamp(3)) AS n`
  return Number(row?.n ?? 0)
}

/** `change_log` 의 보관 기간(02-data-model "보관 3년", 05-operations "보관 기간 정리 작업"). */
const CHANGE_LOG_RETAIN_YEARS = 3
// 지우지 않는 줄 — 보관 기간 정리 기록(type 이 `_PURGE` 로 끝남). "언제 무엇을 지웠는가" 를 남긴다(03-decisions 5-4 (다)).
// 이 규칙은 정리 함수 `ledger_purge_log` 안에 있다(마이그레이션 log_purge_function, 리뷰 R-218).

/**
 * 보관 기간 정리 — 만든 지 3년이 지난 변경 이력을 한 번에 지운다. **정리 기록(`*_PURGE`)은 남긴다.**
 * 지운 뒤 `CHANGE_LOG_PURGE` 한 줄(지운 건수 · 기준일)을 남기고, 이 줄도 `_PURGE` 라 다음 정리에서 남는다.
 *
 * 퇴사자의 이름 · 이메일이 라벨과 전 · 후 값에 남아도 늦어도 3년 안에 사라진다(5-3 (가)).
 * 운영 배포 기록(`deploy_record`)도 같은 기준으로 함께 지운다 — 보관이 변경 이력과 같다(02-data-model, 13-304 ②). 지운 건수는 정리 기록에 함께 적는다.
 * 기준은 다른 정리 작업과 같다 — 오늘(한국 날짜)에서 3년 전 같은 날의 00:00. 그날 다시 돌면 지울 것이 없다.
 */
export async function purgeChangeLog(now = new Date()): Promise<{ deleted: number; before: string }> {
  const before = shiftDayYears(kstToday(now), -CHANGE_LOG_RETAIN_YEARS)
  const deleted = await prisma.$transaction(async (tx) => {
    // 정리 기록(type 이 `_PURGE` 로 끝나는 줄)은 함수가 남긴다
    const r = { count: await purgeLogBefore(tx, 'change_log', kstDayStart(before)) }
    const deploys = await purgeLogBefore(tx, 'deploy_record', kstDayStart(before))
    if (r.count === 0 && deploys === 0) return 0
    await writeSystemChangeLog(tx, {
      entity: 'change_log', entityId: before, type: 'CHANGE_LOG_PURGE',
      label: `변경 이력 ${r.count}건${deploys > 0 ? ` · 배포 기록 ${deploys}건` : ''} 삭제 — ${before} 이전(보관 ${CHANGE_LOG_RETAIN_YEARS}년, 정리 기록은 남김)`,
      action: 'DELETE', before: { count: r.count, before, ...(deploys > 0 ? { deploys } : {}) },
    })
    return r.count
  })
  return { deleted, before }
}

