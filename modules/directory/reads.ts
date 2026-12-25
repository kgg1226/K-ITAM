// 다른 모듈에 공개하는 읽기 전용 창구. 쓰기는 공개하지 않는다.
import { prisma } from '@/core/infra/db'
import type { Prisma } from '@prisma/client'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canReadDirectory, canSeeField } from '@/core/domain/auth/policy'
import { NotFound } from '@/core/domain/errors'
import { actorLabeler, actorNameLabeler } from '@/core/app/account/names'
import { kstToday } from '@/core/domain/day'
import { fields } from './visibility'
import type { Cia, PersonDto, PersonStatus as PersonStatusValue } from './dto'

// 공개 함수가 돌려주는 타입도 여기서 내보낸다. 상대 모듈은 dto.ts 를 직접 보지 않는다.
export type { Cia, Grade, PersonDto, PersonStatus } from './dto'
import { listOrgTree, listPeople, listSubtreeOrgIds } from './service'
// 최고 관리자 설정 "접속 위치" 의 근무지 목록(ip-guard 화면이 그린다, 리뷰 R-195) — 권한은 service 가 본다
export { listWorkLocations } from './service'
export type { WorkLocationDto } from './dto'
// 배정 창의 "보안 서약 기록이 없는 사람입니다"(03-flows 34, 리뷰 R-238) — 기록 유무만. 권한은 service 가 본다
export { listPledgelessIds } from './service'
// 대시보드 곧 만료의 외부 인력 줄(03-flows 39, 리뷰 R-254) — `directory` 수정이 아니면 빈 목록. 권한은 service 가 본다
export { listExternalDue } from './service'
// 외부 연동 넷째 · 다섯째 줄(03-flows 34 · 리뷰 R-244) — 최고 관리자 · 기능이 켜졌을 때만 값, 아니면 null
export { getTrainingSyncLines } from './service'
export type { TrainingSyncLineDto } from './dto'
// 업무 도구 줄 아래 "임직원 수집" 한 줄(03-flows 14-3 · 리뷰 R-300) — 최고 관리자 · 기능이 켜졌을 때만 값, 아니면 null
export { getPeopleSyncLine } from './service'
export type { PeopleSyncLineDto } from './dto'
// 인터넷 접속 통제 대상자의 1등급 직무 기준(03-flows 26, 13-322 ③ · 리뷰 R-274) — 주요 직무자 id 만. 권한 판정 없음(정기 점검 · 자산 목록이 자기 권한으로 부른다)
export { listKeyRolePersonIdsTx } from './service'
// 정기 점검 완료 창 펼침 목록의 이름 · 조직(13-358 · 리뷰 R-274) — 권한 판정 없음(정기 점검이 최고 관리자로 부른다)
export { listPersonBriefsTx } from './service'
// 보안 위반 수집(03-flows 46 · 리뷰 R-277)의 사람 쪽 위반(서약 없음 · 교육 1년 지남) — 받은 tx 로만, 권한 판정 없음
export { listPersonViolationsTx } from './service'
// 검색형 사람 선택(03-decisions 13-362 · 리뷰 R-280) — 고른 사람의 이름 · 조직, 칸의 대상 범위
export { listPeopleByIds, listPeopleToPick, PICK_LIMIT } from './service'
export type { PickScope } from './service'
/** 검색형 사람 선택 조각(`core/ui/person-pick.tsx`)의 후보 주소 — 자산 · 계정을 줄 수 있는 사람(퇴사 제외) */
export const PICK_ASSIGNABLE = '/api/directory/people?pick=assignable'
/** 관리 책임자 · 공용 계정 책임자 후보 주소 — 로그인 계정이 이어진 재직 · 휴직자(관리 책임자 지정 · 공용 계정 등록 권한만) */
export const PICK_MANAGER = '/api/directory/people?pick=manager'
export type { PersonPickDto, PersonPickListDto } from './dto'

function requireRead(ctx: Ctx) {
  if (!canReadDirectory(ctx)) throw new NotFound()
}

/** 자산을 배정할 수 있는 사람. 퇴사자는 고를 수 없다. */
export async function listAssignablePeople(ctx: Ctx): Promise<PersonDto[]> {
  const people = await listPeople(ctx, {})
  return people.filter((p) => p.status !== 'LEFT')
}

/**
 * 배정할 때 자산에 복사할 등급과 그 출처.
 * 직무가 없으면 등급을 물려줄 것이 없으므로 null 을 돌려준다 — 그때는 재고 등급을 유지한다.
 */
export async function getPersonGrade(
  ctx: Ctx,
  personId: string,
): Promise<{ cia: Cia; jobRoleId: string } | null> {
  requireRead(ctx)
  const p = await prisma.person.findUnique({
    where: { id: personId },
    include: { jobRole: true },
  })
  if (!p) throw new NotFound(personId)
  if (!p.jobRole) return null
  return {
    cia: {
      c: p.jobRole.ciaC as 1 | 2 | 3,
      i: p.jobRole.ciaI as 1 | 2 | 3,
      a: p.jobRole.ciaA as 1 | 2 | 3,
    },
    jobRoleId: p.jobRole.id,
  }
}

/** 자산 목록의 조직 필터용. 트리를 "본사 > 개발팀" 한 줄로 펴서 돌려준다. */
export async function listOrgOptions(ctx: Ctx): Promise<{ id: string; path: string }[]> {
  const tree = await listOrgTree(ctx)
  const out: { id: string; path: string }[] = []
  const walk = (nodes: typeof tree, prefix: string) => {
    for (const n of nodes) {
      const path = prefix ? `${prefix} > ${n.name}` : n.name
      out.push({ id: n.id, path })
      walk(n.children, path)
    }
  }
  walk(tree, '')
  return out
}

/**
 * 고른 조직과 그 **하위 조직 전체**의 id(03-decisions 13-44). 자산 목록 · 임직원 목록을 조직으로 거를 때 조직도의 숫자와 건수가
 * 같도록 하위까지 함께 거른다. 없는 id 는 빠진다.
 */
export async function listOrgSubtreeIds(ctx: Ctx, ids: string[]): Promise<string[]> {
  return listSubtreeOrgIds(ctx, ids)
}

/**
 * 배정 대상의 상태와 물려줄 등급. 화면이 퇴사자를 걸러도 api 로 직접 부르면 통과하므로
 * service 가 저장 직전에 다시 본다 — 룰북 03: 화면의 필터는 인가가 아니다.
 */
export async function getAssignTarget(
  ctx: Ctx,
  personId: string,
): Promise<{ status: PersonStatusValue; grade: { cia: Cia; jobRoleId: string } | null }> {
  requireRead(ctx)
  const p = await prisma.person.findUnique({
    where: { id: personId },
    include: { jobRole: true },
  })
  if (!p) throw new NotFound(personId)
  return {
    status: p.status as PersonStatusValue,
    grade: p.jobRole
      ? {
          cia: {
            c: p.jobRole.ciaC as 1 | 2 | 3,
            i: p.jobRole.ciaI as 1 | 2 | 3,
            a: p.jobRole.ciaA as 1 | 2 | 3,
          },
          jobRoleId: p.jobRole.id,
        }
      : null,
  }
}

/**
 * 사람의 상태. 계정을 줄 수 있는 사람인지 판단하는 데 쓴다.
 * 이름을 함께 읽는 조인과 달리 **판단에 쓰는 값은 reads 를 거친다** — 절대 규칙 3.
 * directory 가 LEFT 의 뜻을 바꾸면 여기 한 곳만 보면 된다.
 */
export async function getPersonStatus(
  ctx: Ctx,
  personId: string,
): Promise<PersonStatusValue> {
  requireRead(ctx)
  const p = await prisma.person.findUnique({
    where: { id: personId },
    select: { status: true },
  })
  if (!p) throw new NotFound(personId)
  return p.status as PersonStatusValue
}

/** 여러 사람의 이름을 한 번에. 목록에서 건마다 부르지 않게 둔다. */
export async function listPersonNames(
  ctx: Ctx,
  ids: string[],
): Promise<Map<string, string>> {
  requireRead(ctx)
  if (ids.length === 0) return new Map()
  const rows = await prisma.person.findMany({
    where: { id: { in: [...new Set(ids)] } },
    select: { id: true, name: true },
  })
  return new Map(rows.map((r) => [r.id, r.name]))
}

/** 자산 목록·상세에서 사용자 이름을 보여줄 때 쓴다. */
export async function getPersonName(ctx: Ctx, personId: string): Promise<string> {
  requireRead(ctx)
  const p = await prisma.person.findUnique({ where: { id: personId }, select: { name: true } })
  if (!p) throw new NotFound(personId)
  return p.name
}

/** 이메일로 임직원을 찾는다. CSV 가져오기의 사용자 칸이 쓴다(03-flows 14). 없으면 null. */
export async function findPersonByEmail(
  ctx: Ctx,
  email: string,
): Promise<{ id: string; status: PersonStatusValue } | null> {
  requireRead(ctx)
  const p = await prisma.person.findFirst({
    where: { email: { equals: email.trim(), mode: 'insensitive' } },
    select: { id: true, status: true },
  })
  return p ? { id: p.id, status: p.status as PersonStatusValue } : null
}

/**
 * 여러 사람의 이름과 조직 경로. 월간 내보내기가 사용자 칸에 쓴다(03-flows 15) —
 * **이메일은 돌려주지 않는다.** 5년 보관하는 파일에 넣지 않기로 했다(2026-11-08).
 */
export async function listPeopleBriefs(
  ctx: Ctx,
  ids: string[],
): Promise<Map<string, { name: string; orgPath: string | null; title: string | null }>> {
  requireRead(ctx)
  if (ids.length === 0) return new Map()
  const [rows, orgs] = await Promise.all([
    // 직책(리뷰 R-54) — 내보내기의 "사용자 직책"(13-134)
    prisma.person.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true, orgId: true, title: true } }),
    listOrgOptions(ctx),
  ])
  const path = new Map(orgs.map((o) => [o.id, o.path]))
  return new Map(rows.map((r) => [r.id, { name: r.name, orgPath: r.orgId ? (path.get(r.orgId) ?? null) : null, title: r.title }]))
}

/**
 * 이력의 수행자 칸에 적을 말을 고르는 함수 — **이메일(`person.email`)이 이 사람에게 숨김이면 이름만** 적는다
 * (07-permissions "바뀌는 앞선 규칙", 단계 U-4). 이메일을 가진 이 모듈이 판정한다 — 받은 모듈은 다시 거르지 않는다(U4-4).
 * 자산 상세의 최근 이력이 쓴다.
 */
export async function actorLabelerFor(
  ctx: Ctx,
  ids: (string | null | undefined)[],
): Promise<(id: string | null) => string> {
  requireRead(ctx)
  return canSeeField(ctx, fields.email) ? actorLabeler(ids) : actorNameLabeler(ids)
}

/**
 * 한 사람의 이메일 — **값을 정하는 데만** 쓴다. 할당 · 해제 요청을 처리할 때 로그인 아이디의 기본값이 그 사람의 이메일이다
 * (05-questions U5-5 — 처리하는 사람이 고칠 수 있다). 화면에 이메일을 보이는 길이 아니므로 정보 공개 범위로 거르지 않는다 —
 * 화면에 보이는 이메일은 `listPeople` 이 거른다. 없으면 404.
 */
export async function getPersonEmail(ctx: Ctx, personId: string): Promise<string> {
  requireRead(ctx)
  const p = await prisma.person.findUnique({ where: { id: personId }, select: { email: true } })
  if (!p) throw new NotFound(personId)
  return p.email
}

// ── 대시보드 비용 · 조직 비용 (단계 U-7) ──────────────────────

/**
 * 비용을 팀 · 직무 · 사용자로 묶는 재료(03-flows 13 5번, 05-questions U7-1). 사람 전부(퇴사자 포함 — "퇴사자 (회수 대기)" 를
 * 가른다)와 조직 · 직무의 이름. 이름 · 소속 조직은 목록 그 자체라 숨기지 않는다(07-permissions). **직무는 `person.job` 이
 * 숨김이면 비워서 낸다**(이 모듈이 거른다 — 05-questions U4-4) — 그때 `cost` 는 직무별 탭을 그리지 않는다.
 * 이메일은 담지 않는다.
 */
export type CostPeopleDto = {
  people: { id: string; name: string; orgId: string | null; jobRoleId: string | null; left: boolean }[]
  orgs: { id: string; name: string; parentId: string | null }[]
  jobs: { id: string; name: string }[]
  show: { job: boolean }
}

export async function listCostPeople(ctx: Ctx): Promise<CostPeopleDto> {
  requireRead(ctx)
  const job = canSeeField(ctx, fields.job)
  const [people, orgs, jobs] = await Promise.all([
    prisma.person.findMany({ select: { id: true, name: true, orgId: true, jobRoleId: true, status: true } }),
    prisma.org.findMany({ select: { id: true, name: true, parentId: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
    job ? prisma.jobRole.findMany({ select: { id: true, name: true }, orderBy: [{ order: 'asc' }, { name: 'asc' }] }) : [],
  ])
  return {
    people: people.map((p) => ({
      id: p.id, name: p.name, orgId: p.orgId, jobRoleId: job ? p.jobRoleId : null, left: p.status === 'LEFT',
    })),
    orgs,
    jobs,
    show: { job },
  }
}

// ── 직무 기본 라이선스 요청 · 임직원 상세 (단계 U-8) ──────────────────

/**
 * 직무 기본 라이선스 요청의 대상(03-flows 21) — 재직(`ACTIVE` · `ON_LEAVE`)이고 직무가 있으며 직무를 정한 시각이 `since` 이후인 사람.
 * `account` 의 스케줄 작업이 시스템 ctx 로 부른다. **판단에 쓰는 값이라 정보 공개 범위로 거르지 않는다** — 화면에 보이지 않는다.
 * `directory` 는 `account` 를 모른다 — 입사 · 직무 변경을 알리지 않고 위 층이 이것을 읽는다(04-architecture).
 */
export async function listJobAssignedSince(
  ctx: Ctx,
  since: Date,
): Promise<{ personId: string; jobRoleId: string; jobAssignedAt: Date }[]> {
  requireRead(ctx)
  const rows = await prisma.person.findMany({
    where: { status: { in: ['ACTIVE', 'ON_LEAVE'] }, jobRoleId: { not: null }, jobAssignedAt: { gte: since } },
    select: { id: true, jobRoleId: true, jobAssignedAt: true },
    orderBy: { jobAssignedAt: 'asc' },
  })
  return rows.map((r) => ({ personId: r.id, jobRoleId: r.jobRoleId!, jobAssignedAt: r.jobAssignedAt! }))
}

/**
 * 여러 사람의 재직 상태 · 지금 직무 — 직무 기본 요청을 정리할 때(퇴사했나 · 직무가 바뀌었나)와 부여 근거를 계산할 때 쓴다
 * (03-flows 21, 05-questions U8-1). **판단에 쓰는 값이라 거르지 않는다** — 직무 이름을 보일 때는 `listPersonJobLabels` 를 쓴다.
 */
export async function listPersonJobs(
  ctx: Ctx,
  ids: string[],
): Promise<Map<string, { status: PersonStatusValue; jobRoleId: string | null }>> {
  requireRead(ctx)
  if (ids.length === 0) return new Map()
  const rows = await prisma.person.findMany({
    where: { id: { in: [...new Set(ids)] } },
    select: { id: true, status: true, jobRoleId: true },
  })
  return new Map(rows.map((r) => [r.id, { status: r.status as PersonStatusValue, jobRoleId: r.jobRoleId }]))
}

/**
 * 화면에 보일 직무 이름과 직무를 정한 날(YYYY-MM-DD, KST) — `person.job` 이 그 사람에 대해 숨김이면 그 사람은 지도에 없다
 * (본인은 늘 보인다). 소프트웨어 상세 처리 대기 상자의 "직무 기본 · 자동 — {직무} · 직무 지정 {날}"(05-questions U8-3) ·
 * 임직원 상세의 부여 근거가 쓴다.
 */
export async function listPersonJobLabels(
  ctx: Ctx,
  ids: string[],
): Promise<Map<string, { jobRoleName: string | null; jobAssignedOn: string | null }>> {
  requireRead(ctx)
  const shown = [...new Set(ids)].filter((id) => canSeeField(ctx, fields.job, { holderId: id }))
  if (shown.length === 0) return new Map()
  const rows = await prisma.person.findMany({
    where: { id: { in: shown } },
    select: { id: true, jobAssignedAt: true, jobRole: { select: { name: true } } },
  })
  return new Map(rows.map((r) => [r.id, {
    jobRoleName: r.jobRole?.name ?? null,
    jobAssignedOn: r.jobAssignedAt ? kstToday(r.jobAssignedAt) : null,
  }]))
}

/**
 * 화면에 보일 이메일 — `person.email` 이 그 사람에 대해 숨김이면 그 사람은 지도에 없다(본인은 늘 보인다, 07-permissions).
 * 소프트웨어 상세 계정 표의 사용자 칸 "이름 · 이메일" 이 쓴다(03-decisions 13-36). 받은 모듈은 다시 거르지 않는다(U4-4).
 */
export async function listPersonEmails(ctx: Ctx, ids: string[]): Promise<Map<string, string>> {
  requireRead(ctx)
  const shown = [...new Set(ids)].filter((id) => canSeeField(ctx, fields.email, { holderId: id }))
  if (shown.length === 0) return new Map()
  const rows = await prisma.person.findMany({ where: { id: { in: shown } }, select: { id: true, email: true } })
  return new Map(rows.map((r) => [r.id, r.email]))
}

/**
 * 자산이 등급을 물려받은 직무의 이름 — 자산 상세의 "직무 {이름}에서 물려받음"(리뷰 R-33). 직무 이름과 자산 사용자를 함께
 * 보이면 그 사람의 직무가 드러나므로 사용자 기준 `person.job` 공개 범위로 거른다(본인 자산은 늘 보인다). 숨김이거나 직무가
 * 없으면 null. 이름만 낸다 — 직무 id 는 화면에 쓰지 않는다.
 */
export async function getInheritedJobName(ctx: Ctx, jobRoleId: string, holderId: string | null): Promise<string | null> {
  requireRead(ctx)
  if (!canSeeField(ctx, fields.job, { holderId })) return null
  const r = await prisma.jobRole.findUnique({ where: { id: jobRoleId }, select: { name: true } })
  return r?.name ?? null
}

/** 직무 이름들 — 직무 화면의 기본 라이선스 조각이 머리에 쓴다. 직무 이름은 목록 그 자체라 거르지 않는다 */
/**
 * 직무 이름 하나를 **부른 쪽의 트랜잭션에서** 읽는다(03-decisions 13-93). 직무를 만든 같은 트랜잭션에서 잇는 갈고리(`onCreate.job_role`)가
 * 이력 이름을 적을 때 쓴다 — 아직 커밋되지 않은 새 직무는 트랜잭션 밖에서 보이지 않는다. 없으면 `null`.
 */
export async function findJobRoleNameTx(tx: Prisma.TransactionClient, ctx: Ctx, id: string): Promise<string | null> {
  requireRead(ctx)
  return (await tx.jobRole.findUnique({ where: { id }, select: { name: true } }))?.name ?? null
}

export async function listJobRoleNames(ctx: Ctx): Promise<{ id: string; name: string }[]> {
  requireRead(ctx)
  return prisma.jobRole.findMany({ select: { id: true, name: true }, orderBy: [{ order: 'asc' }, { name: 'asc' }] })
}

// ── 같은 이름의 사람 가르기(03-decisions 13-99 · 13-135 · 리뷰 R-54) ──────────────
// 판정은 core 의 한 함수다 — 변경 이력(core)도 같은 함수를 써야 해서 core 에 두고 여기서 다시 연다(모듈 화면은 이 창구로)
// `sameNameSubsAll` 은 보는 사람이 없는 자리(매일 작업의 알림)가 원장 전체에서 셀 때만 쓴다(03-flows 17, 리뷰 R-57)
export { sameNameSubs, sameNameSubsAll, type PersonSubParts } from '@/core/app/person/same-name'

// ── 접속 위치 기록(03-flows 30, 리뷰 R-195) — ip-guard 가 쓴다 ──

/**
 * 이메일로 사람과 그 사람의 지금 근무지를 한 번에 찾는다(접속 위치 가져오기 — 03-flows 30 "사람은 이메일로"). 대소문자는 가리지 않는다.
 * 돌려주는 열쇠는 소문자 이메일. **값은 부르는 쪽이 로그에 남기지 않는다**(절대 규칙 9).
 */
export async function findPeopleForAccess(
  ctx: Ctx, emails: string[],
): Promise<Map<string, { id: string; workLocationId: string | null }>> {
  requireRead(ctx)
  const keys = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))]
  if (keys.length === 0) return new Map()
  const out = new Map<string, { id: string; workLocationId: string | null }>()
  for (let i = 0; i < keys.length; i += 1000) {
    const rows = await prisma.person.findMany({
      where: { OR: keys.slice(i, i + 1000).map((k) => ({ email: { equals: k, mode: 'insensitive' as const } })) },
      select: { id: true, email: true, workLocationId: true },
    })
    for (const r of rows) out.set(r.email.toLowerCase(), { id: r.id, workLocationId: r.workLocationId })
  }
  return out
}

/** 근무지 이름 · 국가 · 도시 — 접속 위치 판정과 표의 "근무지" 칸 */
export async function listWorkLocationBriefs(
  ctx: Ctx, ids?: string[],
): Promise<Map<string, { name: string; country: string; city: string | null }>> {
  requireRead(ctx)
  if (ids && ids.length === 0) return new Map()
  const rows = await prisma.workLocation.findMany({
    where: ids ? { id: { in: [...new Set(ids)] } } : undefined,
    select: { id: true, name: true, country: true, city: true },
  })
  return new Map(rows.map((r) => [r.id, { name: r.name, country: r.country, city: r.city }]))
}

/**
 * 업무 도구 시트 자동 반영의 사람 찾기(03-flows 41 "대조" · 리뷰 R-293) — 이메일(대소문자 무시) 또는 id 로 찾은 사람의 id · 이메일 · 상태와
 * 파기되었는가. account 의 하루 수집 · 확인 필요 연결이 부른다. 이메일은 받은 그대로 돌려 대조에만 쓰고 화면으로 보내지 않는다
 */
export async function listPeopleForSeats(
  ctx: Ctx,
  q: { emails: string[]; ids: string[] },
): Promise<{ id: string; email: string; status: PersonStatusValue; disposed: boolean }[]> {
  requireRead(ctx)
  if (q.emails.length === 0 && q.ids.length === 0) return []
  const rows = await prisma.person.findMany({
    where: {
      OR: [
        ...(q.emails.length ? [{ email: { in: [...new Set(q.emails)], mode: 'insensitive' as const } }] : []),
        ...(q.ids.length ? [{ id: { in: [...new Set(q.ids)] } }] : []),
      ],
    },
    select: { id: true, email: true, status: true, _count: { select: { disposals: true } } },
  })
  return rows.map((r) => ({ id: r.id, email: r.email, status: r.status as PersonStatusValue, disposed: r._count.disposals > 0 }))
}
