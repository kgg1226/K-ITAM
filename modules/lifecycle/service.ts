import { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import { unitOfWork } from '@/core/infra/prisma/asset-repo'
import type { Ctx } from '@/core/domain/auth/ctx'
import {
  canDisposeAsset, canReadAsset, canWriteAsset,
} from '@/core/domain/auth/policy'
import { Conflict, Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import {
  acceptReturn as ruleAcceptReturn, assign as ruleAssign, completeWipe as ruleCompleteWipe,
  dispose as ruleDispose, repairIn as ruleRepairIn, repairOut as ruleRepairOut,
} from '@/core/domain/asset/rules'
import { issueAssetNo } from '@/core/app/asset/asset-no'
import { getClassPath, listResolvedAttrDefs, validateAttrs } from '@/modules/classification/reads'
import { getPersonGrade } from '@/modules/directory/reads'
import type {
  AssetDetailDto, AssetRowDto, DashboardDto, IncidentStatus, OpStatus,
} from './dto'
import { actionsFor, daysUntil } from './rules'

function requireRead(ctx: Ctx) {
  if (!canReadAsset(ctx)) throw new NotFound()
}

function requireWrite(ctx: Ctx) {
  if (!canWriteAsset(ctx)) throw new Forbidden()
}

export type AssetFilter = {
  classId?: string
  opStatus?: OpStatus
  incidentStatus?: IncidentStatus
  holderId?: string
  orgId?: string
  q?: string
}

function where(f: AssetFilter): Prisma.AssetWhereInput {
  return {
    ...(f.classId ? { classId: f.classId } : {}),
    ...(f.opStatus ? { opStatus: f.opStatus } : {}),
    ...(f.incidentStatus ? { incidentStatus: f.incidentStatus } : {}),
    ...(f.holderId ? { holderId: f.holderId } : {}),
    ...(f.orgId ? { holder: { orgId: f.orgId } } : {}),
    ...(f.q
      ? {
          OR: [
            { assetNo: { contains: f.q, mode: 'insensitive' } },
            { name: { contains: f.q, mode: 'insensitive' } },
            { serial: { contains: f.q, mode: 'insensitive' } },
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

export async function listAssets(ctx: Ctx, f: AssetFilter = {}): Promise<AssetRowDto[]> {
  requireRead(ctx)
  const rows = await prisma.asset.findMany({
    where: where(f),
    include: { holder: { select: { name: true } } },
    orderBy: { assetNo: 'asc' },
    take: 500,
  })
  const paths = await classPaths(ctx, rows.map((r) => r.classId))

  return rows.map((r) => {
    const warrantyUntil = r.warrantyUntil ? r.warrantyUntil.toISOString().slice(0, 10) : null
    return {
      id: r.id, assetNo: r.assetNo, name: r.name,
      classPath: r.classId ? (paths.get(r.classId) ?? '') : '',
      holderName: r.holder?.name ?? null,
      opStatus: r.opStatus as OpStatus,
      incidentStatus: r.incidentStatus as IncidentStatus,
      auditFlag: r.auditFlag,
      warrantyUntil,
      warrantyDays: daysUntil(warrantyUntil),
    }
  })
}

export async function getAsset(ctx: Ctx, id: string): Promise<AssetDetailDto> {
  requireRead(ctx)
  const r = await prisma.asset.findUnique({
    where: { id },
    include: {
      holder: { select: { name: true } },
      events: { orderBy: { occurredAt: 'desc' }, take: 50 },
    },
  })
  if (!r) throw new NotFound(id)

  const path = r.classId ? await classPaths(ctx, [r.classId]) : new Map<string, string>()
  const attrDefs = r.classId ? await listResolvedAttrDefs(ctx, r.classId).catch(() => []) : []

  return {
    id: r.id, version: r.version, assetNo: r.assetNo, serial: r.serial, name: r.name,
    classId: r.classId, classPath: r.classId ? (path.get(r.classId) ?? '') : '',
    attrs: (r.attrs ?? {}) as Record<string, unknown>,
    attrDefs,
    opStatus: r.opStatus as OpStatus,
    incidentStatus: r.incidentStatus as IncidentStatus,
    auditFlag: r.auditFlag,
    holderId: r.holderId, holderName: r.holder?.name ?? null,
    cia: { c: r.ciaC as 1 | 2 | 3, i: r.ciaI as 1 | 2 | 3, a: r.ciaA as 1 | 2 | 3 },
    ciaSource: r.ciaSource as 'INHERITED' | 'MANUAL',
    warrantyUntil: r.warrantyUntil ? r.warrantyUntil.toISOString().slice(0, 10) : null,
    eolUntil: r.eolUntil ? r.eolUntil.toISOString().slice(0, 10) : null,
    model: r.model, osProduct: r.osProduct, osRelease: r.osRelease, osEdition: r.osEdition,
    allowed: [...actionsFor(r.opStatus as OpStatus, Boolean(r.holderId))],
    events: r.events.map((e) => ({
      id: e.id, type: e.type, at: e.occurredAt.toISOString(),
      actorId: e.actorId, source: e.source,
    })),
  }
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
  warrantyUntil: string | null
  eolUntil: string | null
}

async function assertAttrs(ctx: Ctx, classId: string | null, attrs: Record<string, unknown>) {
  if (!classId) return
  const errors = await validateAttrs(ctx, classId, attrs)
  if (errors.length > 0) throw new Invalid(errors.join(' '))
}

/** 등록. 자산번호는 양식에서 뽑아 붙인다. */
export async function registerAsset(ctx: Ctx, input: AssetInput): Promise<{ id: string }> {
  requireWrite(ctx)
  const name = input.name.trim()
  if (!name) throw new Invalid('이름을 입력해야 합니다.')
  await assertAttrs(ctx, input.classId, input.attrs)

  // 시리얼이 같은 자산이 이미 있으면 막는다 — 부분 유니크 인덱스가 DB 에서도 막는다.
  if (input.serial) {
    const dup = await prisma.asset.findFirst({ where: { serial: input.serial } })
    if (dup) throw new Conflict(`시리얼 ${input.serial} 은 이미 ${dup.assetNo} 에 등록되어 있습니다.`)
  }

  const classCode = input.classId
    ? (await prisma.classification.findUnique({ where: { id: input.classId } }))?.code ?? null
    : null

  return prisma.$transaction(async (tx) => {
    const assetNo = await issueAssetNo(tx, classCode)
    const row = await tx.asset.create({
      data: {
        assetNo, name, serial: input.serial, classId: input.classId,
        attrs: input.attrs as Prisma.InputJsonValue,
        model: input.model, osProduct: input.osProduct,
        osRelease: input.osRelease, osEdition: input.osEdition,
        warrantyUntil: input.warrantyUntil ? new Date(input.warrantyUntil) : null,
        eolUntil: input.eolUntil ? new Date(input.eolUntil) : null,
      },
    })
    await tx.assetEvent.create({
      data: {
        assetId: row.id, type: 'REGISTER',
        before: Prisma.DbNull, after: row as unknown as Prisma.InputJsonValue,
        actorId: ctx.userId, source: 'ui',
      },
    })
    return { id: row.id }
  })
}

/** 수정. 상태와 보유자는 여기서 바꾸지 않는다 — 전이 함수만 바꾼다. */
export async function updateAsset(
  ctx: Ctx,
  input: AssetInput & { id: string; version: number },
): Promise<void> {
  requireWrite(ctx)
  const name = input.name.trim()
  if (!name) throw new Invalid('이름을 입력해야 합니다.')
  await assertAttrs(ctx, input.classId, input.attrs)

  await prisma.$transaction(async (tx) => {
    const before = await tx.asset.findUnique({ where: { id: input.id } })
    if (!before) throw new NotFound(input.id)
    if (before.opStatus === 'DISPOSED') throw new Conflict('폐기된 자산은 고칠 수 없습니다.')

    if (input.serial && input.serial !== before.serial) {
      const dup = await tx.asset.findFirst({ where: { serial: input.serial } })
      if (dup) throw new Conflict(`시리얼 ${input.serial} 은 이미 ${dup.assetNo} 에 등록되어 있습니다.`)
    }

    const { count } = await tx.asset.updateMany({
      where: { id: input.id, version: input.version },
      data: {
        name, serial: input.serial, classId: input.classId,
        attrs: input.attrs as Prisma.InputJsonValue,
        model: input.model, osProduct: input.osProduct,
        osRelease: input.osRelease, osEdition: input.osEdition,
        warrantyUntil: input.warrantyUntil ? new Date(input.warrantyUntil) : null,
        eolUntil: input.eolUntil ? new Date(input.eolUntil) : null,
        version: { increment: 1 },
      },
    })
    if (count === 0) throw new Conflict('다른 사람이 먼저 고쳤습니다. 새로 불러온 뒤 다시 저장하세요.')

    const after = await tx.asset.findUnique({ where: { id: input.id } })
    // 속성이 바뀌었는지에 따라 이름을 가른다 — 03-flows 의 이벤트 목록.
    const attrChanged = JSON.stringify(before.attrs) !== JSON.stringify(after!.attrs)
    await tx.assetEvent.create({
      data: {
        assetId: input.id, type: attrChanged ? 'ATTR_CHANGE' : 'FIELD_CHANGE',
        before: before as unknown as Prisma.InputJsonValue,
        after: after as unknown as Prisma.InputJsonValue,
        actorId: ctx.userId, source: 'ui',
      },
    })
  })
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
    repairTo?: 'IN_USE' | 'WIPE_PENDING'
  },
): Promise<void> {
  if (input.action === 'DISPOSE') {
    if (!canDisposeAsset(ctx)) throw new Forbidden()
  } else {
    requireWrite(ctx)
  }

  // 배정은 보유자의 직무 등급을 읽어야 한다. 트랜잭션 밖에서 먼저 읽는다.
  const grade =
    input.action === 'ASSIGN' && input.holderId
      ? await getPersonGrade(ctx, input.holderId)
      : null

  await unitOfWork.run(async ({ asset, event }) => {
    const before = await asset.findById(input.id)
    if (!before) throw new NotFound(input.id)

    let after
    switch (input.action) {
      case 'ASSIGN':
        if (!input.holderId) throw new Invalid('보유자를 골라야 합니다.')
        after = ruleAssign(before, input.holderId, grade)
        break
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
      case 'DISPOSE':
        after = ruleDispose(before)
        break
    }

    await asset.save(after)
    await event.append({
      assetId: after.id, type: EVENT_OF[input.action],
      before, after, actorId: ctx.userId, source: 'ui',
    })
  })
}

/** 대시보드. 숫자를 누르면 그 필터가 걸린 목록으로 간다 — docs/screens.md. */
export async function getDashboard(ctx: Ctx): Promise<DashboardDto> {
  requireRead(ctx)
  const now = new Date()
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
  const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0))

  const [total, grouped, warrantyThisMonth, wipePending, auditFlagged] = await Promise.all([
    prisma.asset.count(),
    prisma.asset.groupBy({ by: ['opStatus'], _count: { _all: true } }),
    prisma.asset.count({ where: { warrantyUntil: { gte: monthStart, lte: monthEnd } } }),
    prisma.asset.count({ where: { opStatus: 'WIPE_PENDING' } }),
    prisma.asset.count({ where: { auditFlag: true } }),
  ])

  return {
    total,
    byStatus: grouped.map((g) => ({ status: g.opStatus as OpStatus, count: g._count._all })),
    warrantyThisMonth, wipePending, auditFlagged,
  }
}
