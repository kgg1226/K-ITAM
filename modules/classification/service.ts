import { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canManageClassification } from '@/core/domain/auth/policy'
import { Conflict, Forbidden, NotFound } from '@/core/domain/errors'
import type { AttrDefDto, AttrType, ClassDto, ClassNodeDto } from './dto'
import { ATTR_TYPES, childLevel, isValidCode, isValidKey, mergeAttrDefs } from './rules'

type Row = {
  id: string; parentId: string | null; level: number
  name: string; code: string; order: number; version: number
}

function toDto(r: Row): ClassDto {
  return {
    id: r.id, parentId: r.parentId, level: r.level as 1 | 2 | 3,
    name: r.name, code: r.code, order: r.order,
  }
}

function requireManage(ctx: Ctx) {
  if (!canManageClassification(ctx)) throw new Forbidden()
}

/** 대 > 중 > 소 순서로 조상 체인을 만든다. 자신을 마지막에 포함한다. */
async function chainTopDown(classId: string): Promise<Row[]> {
  const chain: Row[] = []
  let cur = await prisma.classification.findUnique({ where: { id: classId } })
  if (!cur) throw new NotFound(classId)
  while (cur) {
    chain.unshift(cur)
    if (!cur.parentId) break
    cur = await prisma.classification.findUnique({ where: { id: cur.parentId } })
  }
  return chain
}

// ── 조회 ──────────────────────────────────────────────
// 읽기만 하는 조회는 트랜잭션에 넣지 않는다. 잠금이 길어진다.

export async function listClassTree(_ctx: Ctx): Promise<ClassNodeDto[]> {
  const rows = await prisma.classification.findMany({
    orderBy: [{ level: 'asc' }, { order: 'asc' }, { name: 'asc' }],
  })
  const nodes = new Map<string, ClassNodeDto>()
  for (const r of rows) nodes.set(r.id, { ...toDto(r), children: [] })

  const roots: ClassNodeDto[] = []
  for (const r of rows) {
    const node = nodes.get(r.id)!
    if (r.parentId && nodes.has(r.parentId)) nodes.get(r.parentId)!.children.push(node)
    else roots.push(node)
  }
  return roots
}

export async function getClass(_ctx: Ctx, id: string): Promise<ClassDto> {
  const row = await prisma.classification.findUnique({ where: { id } })
  if (!row) throw new NotFound(id)
  return toDto(row)
}

/** 상속을 적용한 속성 정의. 등록 화면·목록 열·내보내기·검증이 모두 이걸 쓴다. */
export async function listAttrDefs(_ctx: Ctx, classId: string): Promise<AttrDefDto[]> {
  const chain = await chainTopDown(classId)
  const defs = await prisma.attrDef.findMany({
    where: { classId: { in: chain.map((c) => c.id) } },
    orderBy: [{ order: 'asc' }, { key: 'asc' }],
  })

  const perClass = chain.map((c) =>
    defs
      .filter((d) => d.classId === c.id)
      .map((d): AttrDefDto => ({
        id: d.id, classId: d.classId, key: d.key, label: d.label,
        type: d.type as AttrType, required: d.required,
        options: Array.isArray(d.options) ? (d.options as string[]) : null,
        order: d.order, inherited: false,
      })),
  )
  return mergeAttrDefs(perClass, classId)
}

// ── 변경 ──────────────────────────────────────────────

export async function createClass(
  ctx: Ctx,
  input: { parentId: string | null; name: string; code: string },
): Promise<ClassDto> {
  requireManage(ctx)
  if (!isValidCode(input.code)) throw new Conflict('코드는 영문 대문자 2~4자여야 합니다.')

  const parent = input.parentId
    ? await prisma.classification.findUnique({ where: { id: input.parentId } })
    : null
  if (input.parentId && !parent) throw new NotFound(input.parentId)

  const level = childLevel(parent ? parent.level : null)

  const last = await prisma.classification.findFirst({
    where: { parentId: input.parentId },
    orderBy: { order: 'desc' },
  })

  try {
    const row = await prisma.classification.create({
      data: {
        parentId: input.parentId, level, name: input.name.trim(),
        code: input.code, order: (last?.order ?? -1) + 1,
      },
    })
    return toDto(row)
  } catch (e) {
    if (isUniqueViolation(e)) throw new Conflict(`코드 ${input.code} 는 이미 쓰고 있습니다.`)
    throw e
  }
}

export async function updateClass(
  ctx: Ctx,
  input: { id: string; version: number; name?: string; code?: string; order?: number },
): Promise<ClassDto> {
  requireManage(ctx)
  if (input.code !== undefined && !isValidCode(input.code)) {
    throw new Conflict('코드는 영문 대문자 2~4자여야 합니다.')
  }

  // 낙관적 잠금 — version 이 맞는 행만 바꾼다. 0건이면 그 사이 남이 고쳤다.
  try {
    const { count } = await prisma.classification.updateMany({
      where: { id: input.id, version: input.version },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.code !== undefined ? { code: input.code } : {}),
        ...(input.order !== undefined ? { order: input.order } : {}),
        version: { increment: 1 },
      },
    })
    if (count === 0) {
      const exists = await prisma.classification.findUnique({ where: { id: input.id } })
      if (!exists) throw new NotFound(input.id)
      throw new Conflict('다른 사람이 먼저 고쳤습니다. 새로 불러온 뒤 다시 저장하세요.')
    }
  } catch (e) {
    if (isUniqueViolation(e)) throw new Conflict(`코드 ${input.code} 는 이미 쓰고 있습니다.`)
    throw e
  }

  return getClass(ctx, input.id)
}

/**
 * 분류 삭제. 자식이나 이 분류를 쓰는 자산이 있으면 막는다 — docs/screens.md.
 * 속성 정의는 분류에 딸린 것이므로 같은 트랜잭션에서 함께 지운다.
 */
export async function deleteClass(ctx: Ctx, id: string): Promise<void> {
  requireManage(ctx)

  await prisma.$transaction(async (tx) => {
    const row = await tx.classification.findUnique({ where: { id } })
    if (!row) throw new NotFound(id)

    const children = await tx.classification.count({ where: { parentId: id } })
    if (children > 0) throw new Conflict('하위 분류가 있어 지울 수 없습니다. 아래부터 지우세요.')

    const assets = await tx.asset.count({ where: { classId: id } })
    if (assets > 0) throw new Conflict(`이 분류를 쓰는 자산이 ${assets}건 있어 지울 수 없습니다.`)

    await tx.attrDef.deleteMany({ where: { classId: id } })
    await tx.classification.delete({ where: { id } })
  })
}

export async function createAttrDef(
  ctx: Ctx,
  input: {
    classId: string; key: string; label: string; type: AttrType
    required: boolean; options: string[] | null
  },
): Promise<AttrDefDto> {
  requireManage(ctx)
  if (!isValidKey(input.key)) throw new Conflict('키는 영소문자로 시작하는 snake_case 여야 합니다.')
  if (!ATTR_TYPES.includes(input.type)) throw new Conflict('허용되지 않은 타입입니다.')
  if (input.type === 'select' && (!input.options || input.options.length === 0)) {
    throw new Conflict('select 타입은 선택지를 하나 이상 적어야 합니다.')
  }

  const cls = await prisma.classification.findUnique({ where: { id: input.classId } })
  if (!cls) throw new NotFound(input.classId)

  const last = await prisma.attrDef.findFirst({
    where: { classId: input.classId },
    orderBy: { order: 'desc' },
  })

  try {
    const d = await prisma.attrDef.create({
      data: {
        classId: input.classId, key: input.key, label: input.label.trim(),
        type: input.type, required: input.required,
        // nullable Json 에 null 을 그대로 넣을 수 없다. SQL NULL 은 Prisma.DbNull 이다.
        options: input.type === 'select' && input.options ? input.options : Prisma.DbNull,
        order: (last?.order ?? -1) + 1,
      },
    })
    return {
      id: d.id, classId: d.classId, key: d.key, label: d.label,
      type: d.type as AttrType, required: d.required,
      options: Array.isArray(d.options) ? (d.options as string[]) : null,
      order: d.order, inherited: false,
    }
  } catch (e) {
    if (isUniqueViolation(e)) throw new Conflict(`키 ${input.key} 는 이 분류에 이미 있습니다.`)
    throw e
  }
}

export async function updateAttrDef(
  ctx: Ctx,
  input: {
    id: string; version: number; label?: string; required?: boolean
    options?: string[] | null; order?: number
  },
): Promise<void> {
  requireManage(ctx)

  // 키와 타입은 바꾸지 않는다. 이미 들어간 asset.attrs 의 값이 의미를 잃는다.
  const { count } = await prisma.attrDef.updateMany({
    where: { id: input.id, version: input.version },
    data: {
      ...(input.label !== undefined ? { label: input.label.trim() } : {}),
      ...(input.required !== undefined ? { required: input.required } : {}),
      ...(input.options !== undefined ? { options: input.options ?? Prisma.DbNull } : {}),
      ...(input.order !== undefined ? { order: input.order } : {}),
      version: { increment: 1 },
    },
  })
  if (count === 0) {
    const exists = await prisma.attrDef.findUnique({ where: { id: input.id } })
    if (!exists) throw new NotFound(input.id)
    throw new Conflict('다른 사람이 먼저 고쳤습니다. 새로 불러온 뒤 다시 저장하세요.')
  }
}

/**
 * 속성 정의 삭제. 이미 들어간 asset.attrs 의 값은 지우지 않는다 —
 * 고아 키로 남겨 두면 분류를 되돌렸을 때 살아난다.
 */
export async function deleteAttrDef(ctx: Ctx, id: string): Promise<void> {
  requireManage(ctx)
  const d = await prisma.attrDef.findUnique({ where: { id } })
  if (!d) throw new NotFound(id)
  await prisma.attrDef.delete({ where: { id } })
}

function isUniqueViolation(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: string }).code === 'P2002'
}
