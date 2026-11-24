// 다른 모듈에 공개하는 읽기 전용 창구. 쓰기는 공개하지 않는다.
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canReadDirectory, canSeeField } from '@/core/domain/auth/policy'
import { NotFound } from '@/core/domain/errors'
import { actorLabeler, actorNameLabeler } from '@/core/app/account/names'
import { fields } from './visibility'
import type { Cia, PersonDto, PersonStatus as PersonStatusValue } from './dto'

// 공개 함수가 돌려주는 타입도 여기서 내보낸다. 상대 모듈은 dto.ts 를 직접 보지 않는다.
export type { Cia, Grade, PersonDto, PersonStatus } from './dto'
import { listOrgTree, listPeople } from './service'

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
): Promise<Map<string, { name: string; orgPath: string | null }>> {
  requireRead(ctx)
  if (ids.length === 0) return new Map()
  const [rows, orgs] = await Promise.all([
    prisma.person.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true, orgId: true } }),
    listOrgOptions(ctx),
  ])
  const path = new Map(orgs.map((o) => [o.id, o.path]))
  return new Map(rows.map((r) => [r.id, { name: r.name, orgPath: r.orgId ? (path.get(r.orgId) ?? null) : null }]))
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
