import { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import { unitOfWork } from '@/core/infra/prisma/asset-repo'
import type { Ctx } from '@/core/domain/auth/ctx'
import {
  canDisposeAsset, canReadAsset, canSeeFullAssetHistory, canWriteAsset,
} from '@/core/domain/auth/policy'
import { Conflict, Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import {
  acceptReturn as ruleAcceptReturn, assign as ruleAssign, completeWipe as ruleCompleteWipe,
  dispose as ruleDispose, repairIn as ruleRepairIn, repairOut as ruleRepairOut,
  STOCK_CIA,
} from '@/core/domain/asset/rules'
import { dayOf, dayToDate, kstToday } from '@/core/domain/day'
import { assertLeafClass, getClassCode, getClassPath, listResolvedAttrDefs, validateAttrs } from '@/modules/classification/reads'
import { getAssignTarget } from '@/modules/directory/reads'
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

/** 날짜 필터의 뜻. month = 이번 달 안에 만료, past = 이미 지남. */
export type DateWindow = 'month' | 'past'

export type AssetFilter = {
  classId?: string
  opStatus?: OpStatus
  incidentStatus?: IncidentStatus
  holderId?: string
  orgId?: string
  auditFlag?: boolean
  warranty?: DateWindow
  eol?: DateWindow
  q?: string
}

/** 이번 달 1일부터 말일까지. 한국 달력 기준이다. */
function monthRange(): { start: Date; end: Date } {
  const [y, m] = kstToday().split('-').map(Number)
  return { start: new Date(Date.UTC(y, m - 1, 1)), end: new Date(Date.UTC(y, m, 0)) }
}

function dateFilter(w: DateWindow | undefined): Prisma.DateTimeNullableFilter | undefined {
  if (!w) return undefined
  if (w === 'past') return { lt: dayToDate(kstToday()) }
  const { start, end } = monthRange()
  return { gte: start, lte: end }
}

function where(f: AssetFilter): Prisma.AssetWhereInput {
  const warranty = dateFilter(f.warranty)
  const eol = dateFilter(f.eol)
  return {
    ...(f.classId ? { classId: f.classId } : {}),
    ...(f.opStatus ? { opStatus: f.opStatus } : {}),
    ...(f.incidentStatus ? { incidentStatus: f.incidentStatus } : {}),
    ...(f.holderId ? { holderId: f.holderId } : {}),
    ...(f.orgId ? { holder: { orgId: f.orgId } } : {}),
    ...(f.auditFlag ? { auditFlag: true } : {}),
    ...(warranty ? { warrantyUntil: warranty } : {}),
    ...(eol ? { eolUntil: eol } : {}),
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
    const warrantyUntil = dayOf(r.warrantyUntil)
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
  // 07-permissions.md 의 dto 표: USER 는 최근 5건, ADMIN 이상은 전체.
  const historyTake = canSeeFullAssetHistory(ctx) ? 50 : 5
  const r = await prisma.asset.findUnique({
    where: { id },
    include: {
      holder: { select: { name: true } },
      events: { orderBy: { occurredAt: 'desc' }, take: historyTake },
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
    warrantyUntil: dayOf(r.warrantyUntil),
    eolUntil: dayOf(r.eolUntil),
    model: r.model, osProduct: r.osProduct, osRelease: r.osRelease, osEdition: r.osEdition,
    allowed: [
      ...actionsFor(
        r.opStatus as OpStatus,
        Boolean(r.holderId),
        r.incidentStatus as IncidentStatus,
      ),
    ],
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

async function assertClassAndAttrs(
  ctx: Ctx,
  classId: string | null,
  attrs: Record<string, unknown>,
) {
  if (!classId) return
  await assertLeafClass(ctx, classId)
  const errors = await validateAttrs(ctx, classId, attrs)
  if (errors.length > 0) throw new Invalid(errors.join(' '))
}

/** 등록. 자산번호는 양식에서 뽑아 붙인다. */
export async function registerAsset(ctx: Ctx, input: AssetInput): Promise<{ id: string }> {
  requireWrite(ctx)
  const name = input.name.trim()
  if (!name) throw new Invalid('이름을 입력해야 합니다.')
  await assertClassAndAttrs(ctx, input.classId, input.attrs)

  // 분류는 classification 의 창구로만 읽는다 — `prisma.classification` 을 직접 쓰면
  // 층 방향은 맞아도 모듈 경계가 뚫린다(절대 규칙 3, 07-pitfalls 45).
  const classCode = input.classId ? await getClassCode(ctx, input.classId) : null

  // 자산번호 발급·자산 생성·이력 기록이 한 트랜잭션이다 — 절대 규칙 6.
  return unitOfWork.run(async ({ asset, event, assetNo }) => {
    // 시리얼이 같은 자산이 이미 있으면 막는다 — 부분 유니크 인덱스가 DB 에서도 막는다.
    if (input.serial) {
      const dup = await asset.findBySerial(input.serial)
      if (dup) throw new Conflict(`시리얼 ${input.serial} 은 이미 ${dup.assetNo} 에 등록되어 있습니다.`)
    }

    const created = await asset.create({
      assetNo: await assetNo.issue(classCode),
      serial: input.serial,
      name,
      classId: input.classId,
      attrs: input.attrs,
      // 등록 직후는 보유자 없는 재고다. 배정에서 비로소 등급을 물려받는다.
      opStatus: 'IN_STOCK',
      incidentStatus: 'NONE',
      auditFlag: false,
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
    })

    await event.append({
      assetId: created.id, type: 'REGISTER',
      before: null, after: created,
      actorId: ctx.userId, source: 'ui',
    })
    return { id: created.id }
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
  await assertClassAndAttrs(ctx, input.classId, input.attrs)

  await unitOfWork.run(async ({ asset, event }) => {
    const before = await asset.findById(input.id)
    if (!before) throw new NotFound(input.id)
    if (before.opStatus === 'DISPOSED') throw new Conflict('폐기된 자산은 고칠 수 없습니다.')

    if (input.serial && input.serial !== before.serial) {
      const dup = await asset.findBySerial(input.serial)
      if (dup) throw new Conflict(`시리얼 ${input.serial} 은 이미 ${dup.assetNo} 에 등록되어 있습니다.`)
    }

    // 화면이 들고 온 version 으로 저장한다. 어긋나면 repo 가 Conflict 를 던진다.
    const after = {
      ...before,
      version: input.version,
      name,
      serial: input.serial,
      classId: input.classId,
      attrs: input.attrs,
      model: input.model,
      osProduct: input.osProduct,
      osRelease: input.osRelease,
      osEdition: input.osEdition,
      warrantyUntil: input.warrantyUntil,
      eolUntil: input.eolUntil,
    }
    await asset.save(after)

    // 속성이 바뀌었는지에 따라 이름을 가른다 — 03-flows 의 이벤트 목록.
    const attrChanged = JSON.stringify(before.attrs) !== JSON.stringify(after.attrs)
    await event.append({
      assetId: input.id,
      type: attrChanged ? 'ATTR_CHANGE' : 'FIELD_CHANGE',
      before,
      after: { ...after, version: input.version + 1 },
      actorId: ctx.userId, source: 'ui',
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

  // 배정은 보유자의 상태와 직무 등급을 읽어야 한다. 트랜잭션 밖에서 먼저 읽는다.
  let grade: { cia: { c: 1 | 2 | 3; i: 1 | 2 | 3; a: 1 | 2 | 3 }; jobRoleId: string } | null = null
  if (input.action === 'ASSIGN' && input.holderId) {
    const target = await getAssignTarget(ctx, input.holderId)
    // 화면 목록이 퇴사자를 걸러도 api 를 직접 부르면 통과한다. 여기서 막는다.
    if (target.status === 'LEFT') {
      throw new Conflict('퇴사한 임직원에게는 자산을 배정하지 않습니다.')
    }
    grade = target.grade
  }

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
  // 이번 달은 한국 달력 기준이다 — UTC 로 세면 월말 오전에 다음 달이 걸린다.
  const { start: monthStart, end: monthEnd } = monthRange()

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
