import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import {
  canManageDirectory, canMarkPersonLeft, canReadDirectory,
} from '@/core/domain/auth/policy'
import { Conflict, Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import { writeChangeLog } from '@/core/app/record/change-log'
import { countInheritedAssets, regradeInheritedAssets } from '@/core/app/asset/regrade'
import type {
  Cia, GradeImpactDto, JobRoleDto, OrgNodeDto, PersonDto, PersonStatus,
} from './dto'
import { canChangeStatus, canMarkLeft, isCia, retainUntilFrom } from './rules'

/** 퇴사자 자료 보유기간. 설계에 적힌 기본값이며 화면에서 바꿀 수 있다. */
const RETAIN_MONTHS = 12
const MAX_ORG_DEPTH = 5

function requireRead(ctx: Ctx) {
  if (!canReadDirectory(ctx)) throw new NotFound()
}

function requireManage(ctx: Ctx) {
  if (!canManageDirectory(ctx)) throw new Forbidden()
}

// ── 임직원 ────────────────────────────────────────────

export async function listPeople(
  ctx: Ctx,
  filter: { status?: PersonStatus; orgId?: string } = {},
): Promise<PersonDto[]> {
  requireRead(ctx)
  const rows = await prisma.person.findMany({
    where: {
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.orgId ? { orgId: filter.orgId } : {}),
    },
    include: {
      org: { select: { name: true } },
      jobRole: { select: { name: true } },
      // 보유 중인 자산만 센다. 폐기된 것은 보유로 보지 않는다.
      _count: { select: { assets: { where: { opStatus: { not: 'DISPOSED' } } } } },
    },
    orderBy: [{ status: 'asc' }, { name: 'asc' }],
  })
  return rows.map((p) => ({
    id: p.id, version: p.version, email: p.email, name: p.name,
    orgId: p.orgId, orgName: p.org?.name ?? null,
    jobRoleId: p.jobRoleId, jobRoleName: p.jobRole?.name ?? null,
    status: p.status as PersonStatus,
    retainUntil: p.retainUntil ? p.retainUntil.toISOString().slice(0, 10) : null,
    assetCount: p._count.assets,
  }))
}

export async function createPerson(
  ctx: Ctx,
  input: { email: string; name: string; orgId: string | null; jobRoleId: string | null },
): Promise<PersonDto> {
  requireManage(ctx)
  const name = input.name.trim()
  if (!name) throw new Invalid('이름을 입력해야 합니다.')

  try {
    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.person.create({
        data: {
          email: input.email.trim().toLowerCase(), name,
          orgId: input.orgId, jobRoleId: input.jobRoleId,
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
    if (isUnique(e)) throw new Conflict(`${input.email} 은 이미 등록된 메일입니다.`)
    throw e
  }
}

export async function updatePerson(
  ctx: Ctx,
  input: {
    id: string; version: number
    name?: string; orgId?: string | null; jobRoleId?: string | null
  },
): Promise<void> {
  requireManage(ctx)
  const name = input.name?.trim()
  if (input.name !== undefined && !name) throw new Invalid('이름을 입력해야 합니다.')

  await prisma.$transaction(async (tx) => {
    const before = await tx.person.findUnique({ where: { id: input.id } })
    if (!before) throw new NotFound(input.id)

    const { count } = await tx.person.updateMany({
      where: { id: input.id, version: input.version },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(input.orgId !== undefined ? { orgId: input.orgId } : {}),
        ...(input.jobRoleId !== undefined ? { jobRoleId: input.jobRoleId } : {}),
        version: { increment: 1 },
      },
    })
    if (count === 0) throw new Conflict('다른 사람이 먼저 고쳤습니다. 새로 불러온 뒤 다시 저장하세요.')

    const after = await tx.person.findUnique({ where: { id: input.id } })
    await writeChangeLog(tx, ctx, {
      entity: 'person', entityId: input.id,
      type: 'PERSON_UPDATE', label: `${after!.name} <${after!.email}>`,
      action: 'UPDATE', before, after,
    })
  })
}

/**
 * 상태 변경. 퇴사는 최고관리자만 하고, 보유 자산이 남아 있으면 막는다.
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

  await prisma.$transaction(async (tx) => {
    const before = await tx.person.findUnique({
      where: { id: input.id },
      include: { _count: { select: { assets: { where: { opStatus: { not: 'DISPOSED' } } } } } },
    })
    if (!before) throw new NotFound(input.id)

    if (!canChangeStatus(before.status as PersonStatus, input.status)) {
      throw new Conflict(`${before.status} 에서 ${input.status} 로는 바꿀 수 없습니다.`)
    }
    if (input.status === 'LEFT' && !canMarkLeft(before._count.assets)) {
      throw new Conflict(
        `보유 자산이 ${before._count.assets}건 남아 있어 퇴사 처리할 수 없습니다. 회수를 먼저 끝내세요.`,
      )
    }

    const retainUntil =
      input.status === 'LEFT'
        ? new Date(input.retainUntil ?? retainUntilFrom(new Date(), RETAIN_MONTHS))
        : null

    const { count } = await tx.person.updateMany({
      where: { id: input.id, version: input.version },
      data: { status: input.status, retainUntil, version: { increment: 1 } },
    })
    if (count === 0) throw new Conflict('다른 사람이 먼저 고쳤습니다. 새로 불러온 뒤 다시 저장하세요.')

    const after = await tx.person.findUnique({ where: { id: input.id } })
    await writeChangeLog(tx, ctx, {
      entity: 'person', entityId: input.id,
      type: input.status === 'LEFT' ? 'PERSON_LEAVE' : 'PERSON_STATUS',
      label: `${before.name} → ${input.status}`,
      action: 'UPDATE', before, after,
    })
  })
}

// ── 조직 ──────────────────────────────────────────────

export async function listOrgTree(ctx: Ctx): Promise<OrgNodeDto[]> {
  requireRead(ctx)
  const rows = await prisma.org.findMany({
    include: { _count: { select: { people: true } } },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
  })
  const nodes = new Map<string, OrgNodeDto>()
  for (const o of rows) {
    nodes.set(o.id, {
      id: o.id, version: o.version, parentId: o.parentId, name: o.name,
      sortOrder: o.sortOrder, peopleCount: o._count.people, children: [],
    })
  }
  const roots: OrgNodeDto[] = []
  for (const o of rows) {
    const node = nodes.get(o.id)!
    if (o.parentId && nodes.has(o.parentId)) nodes.get(o.parentId)!.children.push(node)
    else roots.push(node)
  }
  return roots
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

export async function createOrg(
  ctx: Ctx,
  input: { parentId: string | null; name: string },
): Promise<void> {
  requireManage(ctx)
  const name = input.name.trim()
  if (!name) throw new Invalid('이름을 입력해야 합니다.')

  await prisma.$transaction(async (tx) => {
    if (input.parentId) {
      const parent = await tx.org.findUnique({ where: { id: input.parentId } })
      if (!parent) throw new NotFound(input.parentId)
      if ((await depthOf(tx, input.parentId)) >= MAX_ORG_DEPTH) {
        throw new Conflict(`조직은 ${MAX_ORG_DEPTH}단계까지만 만듭니다.`)
      }
    }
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
  })
}

export async function updateOrg(
  ctx: Ctx,
  input: { id: string; version: number; name?: string; sortOrder?: number; parentId?: string | null },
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
    if (input.parentId) {
      let cur = await tx.org.findUnique({ where: { id: input.parentId } })
      let hops = 0
      while (cur) {
        if (cur.id === input.id) throw new Conflict('하위 조직을 상위로 둘 수 없습니다.')
        if (++hops > MAX_ORG_DEPTH) break
        cur = cur.parentId ? await tx.org.findUnique({ where: { id: cur.parentId } }) : null
      }
    }

    const { count } = await tx.org.updateMany({
      where: { id: input.id, version: input.version },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
        version: { increment: 1 },
      },
    })
    if (count === 0) throw new Conflict('다른 사람이 먼저 고쳤습니다. 새로 불러온 뒤 다시 저장하세요.')

    const after = await tx.org.findUnique({ where: { id: input.id } })
    await writeChangeLog(tx, ctx, {
      entity: 'org', entityId: input.id, type: 'ORG_UPDATE',
      label: after!.name, action: 'UPDATE', before, after,
    })
  })
}

/** 소속 임직원이나 하위 조직이 있으면 막는다 — docs/screens.md. */
export async function deleteOrg(ctx: Ctx, id: string): Promise<void> {
  requireManage(ctx)
  await prisma.$transaction(async (tx) => {
    const row = await tx.org.findUnique({ where: { id } })
    if (!row) throw new NotFound(id)

    const children = await tx.org.count({ where: { parentId: id } })
    if (children > 0) throw new Conflict('하위 조직이 있어 지울 수 없습니다. 아래부터 지우세요.')

    const people = await tx.person.count({ where: { orgId: id } })
    if (people > 0) throw new Conflict(`소속 임직원이 ${people}명 있어 지울 수 없습니다.`)

    await tx.org.delete({ where: { id } })
    await writeChangeLog(tx, ctx, {
      entity: 'org', entityId: id, type: 'ORG_DELETE',
      label: row.name, action: 'DELETE', before: row,
    })
  })
}

// ── 직무와 등급 ───────────────────────────────────────

export async function listJobRoles(ctx: Ctx): Promise<JobRoleDto[]> {
  requireRead(ctx)
  const rows = await prisma.jobRole.findMany({
    include: { _count: { select: { people: true } } },
    orderBy: [{ order: 'asc' }, { name: 'asc' }],
  })
  return rows.map((r) => ({
    id: r.id, version: r.version, name: r.name,
    cia: { c: r.ciaC as 1 | 2 | 3, i: r.ciaI as 1 | 2 | 3, a: r.ciaA as 1 | 2 | 3 },
    order: r.order, peopleCount: r._count.people,
  }))
}

export async function createJobRole(
  ctx: Ctx,
  input: { name: string; cia: Cia },
): Promise<void> {
  requireManage(ctx)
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
    })
  } catch (e) {
    if (isUnique(e)) throw new Conflict(`${name} 은 이미 있는 직무입니다.`)
    throw e
  }
}

/** 등급을 바꾸기 전에 영향받는 자산 수를 보여준다 — docs/design/03-flows.md 1단계. */
export async function getGradeImpact(ctx: Ctx, jobRoleId: string): Promise<GradeImpactDto> {
  requireRead(ctx)
  return { jobRoleId, affected: await countInheritedAssets(jobRoleId) }
}

/**
 * 직무 수정. 등급이 바뀌면 물려받은 자산을 100건씩 끊어 갱신한다.
 * 자산 갱신은 직무 저장 트랜잭션 밖이다 — 수백 건 동안 잠금을 끌지 않기 위해서다.
 */
export async function updateJobRole(
  ctx: Ctx,
  input: { id: string; version: number; name?: string; cia?: Cia; order?: number },
): Promise<{ regraded: number }> {
  requireManage(ctx)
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
      if (count === 0) throw new Conflict('다른 사람이 먼저 고쳤습니다. 새로 불러온 뒤 다시 저장하세요.')

      const after = await tx.jobRole.findUnique({ where: { id: input.id } })
      await writeChangeLog(tx, ctx, {
        entity: 'job_role', entityId: input.id, type: 'ROLE_UPDATE',
        label: `${after!.name} (${after!.ciaC}/${after!.ciaI}/${after!.ciaA})`,
        action: 'UPDATE', before, after,
      })
    })
  } catch (e) {
    if (isUnique(e)) throw new Conflict(`${name} 은 이미 있는 직무입니다.`)
    throw e
  }

  if (!gradeChanged || !input.cia) return { regraded: 0 }
  const { updated } = await regradeInheritedAssets(ctx, input.id, input.cia)
  return { regraded: updated }
}

export async function deleteJobRole(ctx: Ctx, id: string): Promise<void> {
  requireManage(ctx)
  await prisma.$transaction(async (tx) => {
    const row = await tx.jobRole.findUnique({ where: { id } })
    if (!row) throw new NotFound(id)

    const people = await tx.person.count({ where: { jobRoleId: id } })
    if (people > 0) throw new Conflict(`이 직무인 임직원이 ${people}명 있어 지울 수 없습니다.`)

    await tx.jobRole.delete({ where: { id } })
    await writeChangeLog(tx, ctx, {
      entity: 'job_role', entityId: id, type: 'ROLE_DELETE',
      label: row.name, action: 'DELETE', before: row,
    })
  })
}

function isUnique(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: string }).code === 'P2002'
}
