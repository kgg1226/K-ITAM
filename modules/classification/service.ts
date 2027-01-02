import { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import {
  canDeleteClassification, canManageClassification, canReadClassification,
} from '@/core/domain/auth/policy'
import { Conflict, Forbidden, Invalid, NotFound, requireConfirm } from '@/core/domain/errors'
import { FEATURE_ATTR_KEYS } from '@/core/domain/feature-attr-keys'
import { isFeatureOn } from '@/core/domain/features'
import { writeChangeLog, writeSystemChangeLog } from '@/core/app/record/change-log'
import { cloudProviderOf } from '@/core/domain/cloud/parse'
import {
  countAssetsByClass, countAssetsOfClass, listAssetAttrsInClasses, listAssetValuesInClasses,
} from '@/core/app/asset/by-class'
import { peekAssetNo } from '@/core/app/settings/company'
import type {
  AssetNoPreviewDto, AttrDefDto, AttrEditDto, AttrTemplatePanelDto, AttrType, ClassDto, ClassMoveImpactDto, ClassNodeDto, MovedAttrDto,
  UseCountDto,
} from './dto'
import { ATTR_TEMPLATES } from './templates'
import {
  ATTR_TYPES, attrScopeIds, childLevel, cleanOptions, countByValue, countValued, diffAttrDefs, emptyLiveRows, isEmptyAttrValue,
  isValidCode, isValidKey, matchTemplate, mergeAttrDefs, planClassMove, removedOptionInUse, requiredBlockGroups, reservedAttrError,
} from './rules'
import { ko } from './locales/ko'

/** 분류 트리는 3단계다. 체인을 따라갈 때 이 횟수를 넘으면 데이터가 깨진 것이다. */
const MAX_DEPTH = 3

type Row = {
  id: string; parentId: string | null; level: number
  name: string; code: string; order: number; version: number; usefulLifeYears: number | null; removableMedia: boolean; securitySystem: boolean
}

function toDto(r: Row): ClassDto {
  return {
    id: r.id, version: r.version, parentId: r.parentId, level: r.level as 1 | 2 | 3,
    name: r.name, code: r.code, order: r.order, usefulLifeYears: r.usefulLifeYears, removableMedia: r.removableMedia, securitySystem: r.securitySystem,
  }
}

function toAttrDto(d: {
  id: string; classId: string; version: number; key: string; label: string
  type: string; required: boolean; options: Prisma.JsonValue; order: number
}): AttrDefDto {
  return {
    id: d.id, classId: d.classId, version: d.version, key: d.key, label: d.label,
    type: d.type as AttrType, required: d.required,
    options: Array.isArray(d.options) ? (d.options as string[]) : null,
    order: d.order, inherited: false,
  }
}

function requireManage(ctx: Ctx) {
  if (!canManageClassification(ctx)) throw new Forbidden()
}

/** 분류 · 속성 정의 지우기는 `classification` 삭제다(05-questions U3-9). */
function requireDelete(ctx: Ctx) {
  if (!canDeleteClassification(ctx)) throw new Forbidden()
}

/**
 * 조회 인가. 지금은 늘 true 지만 호출을 생략하지 않는다 —
 * docs/design/07-permissions.md 가 정책이 바뀔 때 한 곳만 고치도록 요구한다.
 */
function requireRead(ctx: Ctx) {
  if (!canReadClassification(ctx)) throw new NotFound()
}

/** 대 > 중 > 소 순서로 조상 체인을 만든다. 자신을 마지막에 포함한다. */
async function chainTopDown(classId: string, tx: Prisma.TransactionClient = prisma): Promise<Row[]> {
  const chain: Row[] = []
  let cur = await tx.classification.findUnique({ where: { id: classId } })
  if (!cur) throw new NotFound(classId)
  while (cur) {
    chain.unshift(cur)
    if (!cur.parentId) break
    // parentId 순환이 생기면 여기서 멈춘다. 상한이 없으면 요청이 끝나지 않는다.
    if (chain.length > MAX_DEPTH) throw new Conflict(`분류 ${classId} 의 상위 관계가 끊어져 있습니다.`)
    cur = await tx.classification.findUnique({ where: { id: cur.parentId } })
  }
  return chain
}

function assertCode(code: string) {
  if (!isValidCode(code)) throw new Invalid('코드는 영문 대문자 2~4자여야 합니다.')
}

/** 내용연수(년) — 1 ~ 20 정수 또는 비움(02-data-model `classification.usefulLifeYears`). DB 도 같은 범위를 막는다. */
function assertLifeYears(v: number | null | undefined) {
  if (v === null || v === undefined) return
  if (!Number.isInteger(v) || v < 1 || v > 20) throw new Invalid(ko.lifeRange)
}

function assertSelectOptions(type: AttrType, options: string[] | null | undefined) {
  if (type !== 'select') return
  if (!options || options.length === 0) {
    throw new Invalid('select 타입은 선택지를 하나 이상 입력해야 합니다.')
  }
}

// ── 조회 ──────────────────────────────────────────────
// 읽기만 하는 조회는 트랜잭션에 넣지 않는다. 잠금이 길어진다.

/**
 * 분류 트리. 숫자(`assetCount`)는 그 분류와 하위 분류 전체의 자산 수이고 폐기는 뺀다(03-decisions 13-45) — 자산은 말단에만 붙으므로
 * 분류마다 한 번에 세고(core 창구 — 자산 표는 위 층의 것이다) 트리를 아래에서 위로 더한다.
 * `ownAssets` 는 그 분류에 직접 붙은 수(폐기 포함)다 — 분류 추가 칸이 상위를 고른 즉시 안내한다(리뷰 R-425).
 */
export async function listClassTree(ctx: Ctx): Promise<ClassNodeDto[]> {
  requireRead(ctx)
  const [rows, direct] = await Promise.all([
    prisma.classification.findMany({ orderBy: [{ level: 'asc' }, { order: 'asc' }, { name: 'asc' }] }),
    countAssetsByClass(prisma),
  ])
  const nodes = new Map<string, ClassNodeDto>()
  for (const r of rows) {
    nodes.set(r.id, { ...toDto(r), children: [], assetCount: 0, ownAssets: direct.get(r.id) ?? { total: 0, disposed: 0 } })
  }

  const roots: ClassNodeDto[] = []
  for (const r of rows) {
    const node = nodes.get(r.id)!
    if (r.parentId && nodes.has(r.parentId)) nodes.get(r.parentId)!.children.push(node)
    else roots.push(node)
  }
  // 뿌리에서 내려가며 더한다 — 상위 관계가 끊겨 뿌리에서 닿지 않는 분류는 화면에도 없다(지금과 같다)
  const total = (n: ClassNodeDto): number =>
    (n.assetCount = n.ownAssets.total - n.ownAssets.disposed + n.children.reduce((sum, c) => sum + total(c), 0))
  roots.forEach(total)
  return roots
}

/**
 * 수정 칸의 "다음 번호 미리보기" 재료(U-12e, 05-questions 18절 — 지금 규칙대로 전역 양식에 이 분류 코드를 넣는다).
 * 분류를 읽을 수 있는 사람에게만 준다 — 양식과 일련번호는 회사 정보(관리자 설정)의 값이지만 미리보기는 분류 화면의 일이다.
 */
export async function getAssetNoPreview(ctx: Ctx): Promise<AssetNoPreviewDto> {
  requireRead(ctx)
  return peekAssetNo()
}

export async function getClass(ctx: Ctx, id: string): Promise<ClassDto> {
  requireRead(ctx)
  const row = await prisma.classification.findUnique({ where: { id } })
  if (!row) throw new NotFound(id)
  return toDto(row)
}

/** 상속을 적용한 속성 정의. 등록 화면·목록 열·내보내기·검증이 모두 이걸 쓴다. */
export async function listAttrDefs(ctx: Ctx, classId: string): Promise<AttrDefDto[]> {
  requireRead(ctx)
  const chain = await chainTopDown(classId)
  const defs = await prisma.attrDef.findMany({
    where: { classId: { in: chain.map((c) => c.id) } },
    orderBy: [{ order: 'asc' }, { key: 'asc' }],
  })

  const perClass = chain.map((c) => defs.filter((d) => d.classId === c.id).map(toAttrDto))
  return mergeAttrDefs(perClass, classId)
}

// ── 변경 ──────────────────────────────────────────────

export async function createClass(
  ctx: Ctx,
  input: { parentId: string | null; name: string; code: string; usefulLifeYears?: number | null },
): Promise<ClassDto> {
  requireManage(ctx)
  assertCode(input.code)
  assertLifeYears(input.usefulLifeYears)

  const name = input.name.trim()
  if (!name) throw new Invalid('이름을 입력해야 합니다.')

  try {
    // 순번 계산과 insert 를 한 경계에 둔다. 밖에서 세면 동시 추가에서 order 가 겹친다.
    const row = await prisma.$transaction(async (tx) => {
      const parent = input.parentId
        ? await tx.classification.findUnique({ where: { id: input.parentId } })
        : null
      if (input.parentId && !parent) throw new NotFound(input.parentId)
      if (parent && parent.level >= MAX_DEPTH) {
        throw new Conflict(`분류는 ${MAX_DEPTH}단계까지만 만듭니다.`)
      }
      // 자산이 있는 분류 아래에는 추가하지 않는다 — 그 분류가 최하위가 아니게 되어 자산을 수정할 수 없다(03-flows 20 "하위 분류를 추가할 때").
      // 폐기한 자산도 센다. 화면이 먼저 안내하지만 동시에 등록된 자산은 이 트랜잭션이 확인한다.
      if (parent) {
        const held = await countAssetsOfClass(tx, parent.id)
        if (held.total > 0) throw new Conflict(ko.classHasAssets('add', parent.name, held))
      }

      const last = await tx.classification.findFirst({
        where: { parentId: input.parentId },
        orderBy: { order: 'desc' },
      })

      const created = await tx.classification.create({
        data: {
          parentId: input.parentId,
          level: childLevel(parent ? parent.level : null),
          name,
          code: input.code,
          order: (last?.order ?? -1) + 1,
          usefulLifeYears: input.usefulLifeYears ?? null,
        },
      })
      await writeChangeLog(tx, ctx, {
        entity: 'classification', entityId: created.id,
        type: 'CLASS_CREATE', label: `${created.name} (${created.code})`,
        action: 'CREATE', after: created,
      })
      return created
    })
    return toDto(row)
  } catch (e) {
    if (isUniqueViolation(e)) throw new Conflict(`코드 ${input.code} 는 이미 쓰고 있습니다.`)
    throw e
  }
}

export async function updateClass(
  ctx: Ctx,
  input: {
    id: string; version: number; name?: string; code?: string; order?: number; usefulLifeYears?: number | null
    /** 보조저장매체 표시(13-255) — 빠지면 그대로 */
    removableMedia?: boolean
    /** 보안시스템 표시(13-314 · 리뷰 R-266) — 빠지면 그대로. 기능 `security-systems` 가 꺼져 있으면 받지 않는다 */
    securitySystem?: boolean
  },
): Promise<ClassDto> {
  requireManage(ctx)
  if (input.securitySystem !== undefined && !isFeatureOn(ctx.features, 'security-systems')) throw new NotFound()
  if (input.code !== undefined) assertCode(input.code)
  assertLifeYears(input.usefulLifeYears)

  const name = input.name?.trim()
  if (input.name !== undefined && !name) throw new Invalid('이름을 입력해야 합니다.')

  // 낙관적 잠금 — version 이 맞는 행만 바꾼다. 0건이면 그 사이 남이 고쳤다.
  // 변경과 이력을 한 경계에 둔다 — 절대 규칙 6.
  try {
    await prisma.$transaction(async (tx) => {
      const before = await tx.classification.findUnique({ where: { id: input.id } })
      if (!before) throw new NotFound(input.id)

      const { count } = await tx.classification.updateMany({
        where: { id: input.id, version: input.version },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(input.code !== undefined ? { code: input.code } : {}),
          ...(input.order !== undefined ? { order: input.order } : {}),
          ...(input.usefulLifeYears !== undefined ? { usefulLifeYears: input.usefulLifeYears } : {}),
          ...(input.removableMedia !== undefined ? { removableMedia: input.removableMedia } : {}),
          ...(input.securitySystem !== undefined ? { securitySystem: input.securitySystem } : {}),
          version: { increment: 1 },
        },
      })
      if (count === 0) {
        throw new Conflict(ko.stale)
      }

      const after = await tx.classification.findUnique({ where: { id: input.id } })
      await writeChangeLog(tx, ctx, {
        entity: 'classification', entityId: input.id,
        type: 'CLASS_UPDATE', label: `${after!.name} (${after!.code})`,
        action: 'UPDATE', before, after,
      })
    })
  } catch (e) {
    if (isUniqueViolation(e) && input.code !== undefined) {
      throw new Conflict(`코드 ${input.code} 는 이미 쓰고 있습니다.`)
    }
    throw e
  }

  return getClass(ctx, input.id)
}

/**
 * 분류 삭제. 자식이나 이 분류를 쓰는 자산이 있으면 막는다 — docs/screens.md.
 * 속성 정의는 분류에 딸린 것이므로 같은 트랜잭션에서 함께 지운다.
 * 검사와 삭제 사이에 자산이 생기는 경우는 DB 의 외래키가 막고, 그 오류는 409 로 나간다.
 */
export async function deleteClass(ctx: Ctx, id: string, opts: { confirmed?: boolean } = {}): Promise<void> {
  requireDelete(ctx)

  await prisma.$transaction(async (tx) => {
    const row = await tx.classification.findUnique({ where: { id } })
    if (!row) throw new NotFound(id)

    const children = await tx.classification.count({ where: { parentId: id } })
    if (children > 0) throw new Conflict('하위 분류가 있어 삭제할 수 없습니다. 아래부터 삭제하십시오.')

    // 자산 표는 층 1(lifecycle)의 것이다. 직접 세지 않고 공통 창구를 거친다 — 분류 옮기기와 같다(01-structure R-24).
    // 폐기한 자산도 막는다 — 폐기 기록의 분류다. 분류 트리의 수는 폐기를 빼므로 폐기 대수를 문장에 적는다(R-424)
    const held = await countAssetsOfClass(tx, id)
    if (held.total > 0) throw new Conflict(ko.classDeleteHeld(held))

    const defs = await tx.attrDef.findMany({ where: { classId: id } })
    // 속성 정의를 함께 삭제한다 — 정의가 있으면 확인(confirm-0101, 리뷰 R-389)
    requireConfirm(opts.confirmed ?? false, [defs.length > 0 && ko.classDeleteDefs(defs.length)])
    await tx.attrDef.deleteMany({ where: { classId: id } })
    await tx.classification.delete({ where: { id } })

    await writeChangeLog(tx, ctx, {
      entity: 'classification', entityId: id,
      type: 'CLASS_DELETE', label: `${row.name} (${row.code})`,
      action: 'DELETE', before: { ...row, attrDefs: defs },
    })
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
  if (!isValidKey(input.key)) throw new Invalid(ko.attrKeyRule)
  if (!ATTR_TYPES.includes(input.type)) throw new Invalid('허용되지 않은 타입입니다.')
  assertSelectOptions(input.type, input.options)

  const label = input.label.trim()
  if (!label) throw new Invalid('라벨을 입력해야 합니다.')
  // 자산의 고정 칸과 겹치는 키 · 라벨(02-data-model "attr_def", 05-questions U9-1 (가))
  const reserved = reservedAttrError({ key: input.key, label })
  if (reserved) throw new Invalid(reserved)

  try {
    const d = await prisma.$transaction(async (tx) => {
      const cls = await tx.classification.findUnique({ where: { id: input.classId } })
      if (!cls) throw new NotFound(input.classId)

      const last = await tx.attrDef.findFirst({
        where: { classId: input.classId },
        orderBy: { order: 'desc' },
      })

      const created = await tx.attrDef.create({
        data: {
          classId: input.classId, key: input.key, label,
          type: input.type, required: input.required,
          // nullable Json 에 null 을 그대로 넣을 수 없다. SQL NULL 은 Prisma.DbNull 이다.
          options: input.type === 'select' && input.options ? input.options : Prisma.DbNull,
          order: (last?.order ?? -1) + 1,
        },
      })
      await writeChangeLog(tx, ctx, {
        entity: 'attr_def', entityId: created.id,
        type: 'ATTR_CREATE', label: `${cls.name} · ${created.label} (${created.key})`,
        action: 'CREATE', after: created,
      })
      return created
    })
    return toAttrDto(d)
  } catch (e) {
    if (isUniqueViolation(e)) throw new Conflict(`키 ${input.key} 는 이 분류에 이미 있습니다.`)
    throw e
  }
}

/**
 * 속성 정의 고치기(02-data-model "attr_def" — 정의를 고칠 때, 03-decisions 13-60 · 13-69 · 13-95, 리뷰 R-43). 키는 바꾸지 않는다 —
 * 가져오기 · 내보내기의 열 이름이다. 타입 · 선택지 · 필수는 **적용 범위**의 자산을 보고 막는다(`readAttrScope`) — 타입 · 선택지는
 * 폐기를 넣어 세고 필수는 뺀다. 검사와 고치기 · 이력이 한 트랜잭션이다.
 */
export async function updateAttrDef(
  ctx: Ctx,
  input: {
    id: string; version: number; label?: string; required?: boolean; type?: AttrType
    options?: string[] | null; order?: number
  },
): Promise<void> {
  requireManage(ctx)
  if (input.type !== undefined && !ATTR_TYPES.includes(input.type)) throw new Invalid('허용되지 않은 타입입니다.')

  const current = await prisma.attrDef.findUnique({ where: { id: input.id } })
  if (!current) throw new NotFound(input.id)

  const type = input.type ?? (current.type as AttrType)
  const typeChanged = type !== current.type
  const before = Array.isArray(current.options) ? (current.options as string[]) : []
  // 선택지 — 선택 목록이면 받은 것을 다듬어 쓰고(빈 값 · 겹침 없이 하나 이상), 선택 목록으로 바꾸면 반드시 받는다.
  // 다른 타입이면 비운다 — 선택 목록에서 바꿀 때 남은 선택지가 등록 화면에 끼지 않게.
  let options: string[] | null | undefined
  if (type === 'select') {
    if (input.options === undefined || input.options === null) {
      if (typeChanged || input.options === null) throw new Invalid(ko.attrOptionNone)
    } else {
      const cleaned = cleanOptions(input.options)
      if (!cleaned.ok) {
        throw new Invalid(cleaned.reason === 'duplicate' ? ko.attrOptionDup(cleaned.value) : cleaned.reason === 'blank' ? ko.attrOptionBlank : ko.attrOptionNone)
      }
      options = cleaned.options
    }
  } else if (typeChanged || input.options !== undefined) {
    options = null
  }

  const label = input.label?.trim()
  if (input.label !== undefined && !label) throw new Invalid('라벨을 입력해야 합니다.')
  // 라벨을 바꿀 때만 본다 — 이미 저장된 정의는 라벨을 고치기 전까지 그대로 쓴다(02-data-model "attr_def")
  if (label !== undefined && label !== current.label) {
    const reserved = reservedAttrError({ label })
    if (reserved) throw new Invalid(reserved)
  }
  const toRequired = input.required === true && !current.required
  const dropsOption = current.type === 'select' && type === 'select' && options != null && before.some((v) => !options!.includes(v))

  await prisma.$transaction(async (tx) => {
    if (typeChanged || dropsOption || toRequired) {
      const { rows, nameOf } = await readAttrScope(tx, current)
      if (typeChanged) {
        const valued = countValued(rows, current.key)
        if (valued.total > 0) throw new Invalid(ko.attrTypeBlocked(ko.attrCount(valued.total, valued.disposed)))
      }
      if (dropsOption) {
        const used = removedOptionInUse(before, options!, countByValue(rows, current.key))
        if (used) throw new Invalid(ko.attrOptionInUse(used.value, ko.attrCount(used.count.total, used.count.disposed)))
      }
      if (toRequired) {
        const empty = emptyLiveRows(rows, current.key)
        if (empty.length > 0) {
          const { groups, rest } = requiredBlockGroups(empty, nameOf)
          throw new Invalid(ko.attrRequiredBlocked(groups, rest))
        }
      }
    }

    const { count } = await tx.attrDef.updateMany({
      where: { id: input.id, version: input.version },
      data: {
        ...(label !== undefined ? { label } : {}),
        ...(input.required !== undefined ? { required: input.required } : {}),
        ...(typeChanged ? { type } : {}),
        // nullable Json 에 null 을 그대로 넣을 수 없다. SQL NULL 은 Prisma.DbNull 이다.
        ...(options !== undefined ? { options: options ?? Prisma.DbNull } : {}),
        ...(input.order !== undefined ? { order: input.order } : {}),
        version: { increment: 1 },
      },
    })
    if (count === 0) throw new Conflict(ko.stale)

    const after = await tx.attrDef.findUnique({ where: { id: input.id } })
    await writeChangeLog(tx, ctx, {
      entity: 'attr_def', entityId: input.id,
      type: 'ATTR_UPDATE', label: `${after!.label} (${after!.key})`,
      action: 'UPDATE', before: current, after,
    })
  })
}

// ── 적용 범위(02-data-model "attr_def" — 정의를 고칠 때, 리뷰 R-43) ──────────────────

/**
 * 정의의 **적용 범위**와 그 자산 — 수정 칸 · 고치기 · 자산 목록의 "값이 빈 자산" 거르기가 이 하나를 읽는다. 정의가 놓인 분류와
 * 그 하위 분류이고, 같은 키를 따로 정의한 하위는 빠진다. 자산 값은 core 창구로 읽는다(자산 표는 위 층의 것이다). 폐기 자산도 온다 —
 * 무엇을 셀지는 규칙 함수(`emptyLiveRows` · `countValued` · `countByValue`)가 정한다.
 */
async function readAttrScope(tx: Prisma.TransactionClient, def: { id: string; classId: string; key: string }) {
  const [classes, sameKey] = await Promise.all([
    tx.classification.findMany({
      select: { id: true, parentId: true, name: true },
      orderBy: [{ level: 'asc' }, { order: 'asc' }, { name: 'asc' }],
    }),
    tx.attrDef.findMany({ where: { key: def.key, NOT: { id: def.id } }, select: { classId: true } }),
  ])
  const elsewhere = new Set(sameKey.map((d) => d.classId))
  const ids = attrScopeIds(classes, def.classId, elsewhere)
  const names = new Map(classes.map((c) => [c.id, c.name]))
  const nameOf = (id: string) => names.get(id) ?? ''
  const rows = await listAssetValuesInClasses(tx, ids)
  return { ids, rows, nameOf, others: classes.filter((c) => elsewhere.has(c.id)).map((c) => c.name) }
}

/** 속성 수정 칸(기준 그림 U5) — `classification` 수정 권한이 있을 때만. 숫자는 모두 적용 범위의 자산이다. */
export async function getAttrEditPanel(ctx: Ctx, id: string): Promise<AttrEditDto> {
  requireManage(ctx)
  const def = await prisma.attrDef.findUnique({ where: { id } })
  if (!def) throw new NotFound(id)
  const { ids, rows, nameOf, others } = await readAttrScope(prisma, def)
  const empty = emptyLiveRows(rows, def.key)
  const use = countByValue(rows, def.key)
  const dto = toAttrDto(def)
  const zero: UseCountDto = { total: 0, disposed: 0 }
  const blocked = empty.length > 0 ? requiredBlockGroups(empty, nameOf) : null
  return {
    def: dto,
    definedAt: { id: def.classId, name: nameOf(def.classId) },
    scopeNames: ids.slice(1).map(nameOf),
    liveCount: rows.filter((r) => !r.disposed).length,
    others,
    valued: countValued(rows, def.key),
    optionUse: dto.type === 'select' ? (dto.options ?? []).map((value) => ({ value, ...(use.get(value) ?? zero) })) : [],
    emptyCount: empty.length,
    requiredBlock: blocked ? ko.attrRequiredBlocked(blocked.groups, blocked.rest) : null,
  }
}

/**
 * 그 정의의 적용 범위에서 **값이 빈 자산**(폐기 제외)의 id — 자산 목록 `?attrEmpty=` 가 `reads` 로 받는다(13-69 · 13-95).
 * 수정 칸의 막는 문구 · "빈 자산 n대 보기" 와 같은 판정(`emptyLiveRows`)이다. 없는 정의면 NotFound — 부르는 쪽이 빈 목록과 까닭을 보인다.
 */
export async function listAttrEmptyAssets(ctx: Ctx, id: string): Promise<{ label: string; ids: string[] }> {
  requireRead(ctx)
  const def = await prisma.attrDef.findUnique({ where: { id } })
  if (!def) throw new NotFound(id)
  const { rows } = await readAttrScope(prisma, def)
  return { label: def.label, ids: emptyLiveRows(rows, def.key).map((r) => r.id) }
}

/**
 * 속성 정의 삭제. 이미 들어간 asset.attrs 의 값은 지우지 않는다 —
 * 고아 키로 남겨 두면 분류를 되돌렸을 때 살아난다.
 */
export async function deleteAttrDef(ctx: Ctx, id: string, opts: { confirmed?: boolean } = {}): Promise<void> {
  requireDelete(ctx)
  await prisma.$transaction(async (tx) => {
    const d = await tx.attrDef.findUnique({ where: { id } })
    if (!d) throw new NotFound(id)
    requireConfirm(opts.confirmed ?? false, await attrDeleteImpact(tx, d))
    await tx.attrDef.delete({ where: { id } })
    await writeChangeLog(tx, ctx, {
      entity: 'attr_def', entityId: id,
      type: 'ATTR_DELETE', label: `${d.label} (${d.key})`,
      action: 'DELETE', before: d,
    })
  })
}

/**
 * 속성 정의를 삭제하면 달라지는 것(confirm-0101 "영향의 집계", 리뷰 R-389) — 적용 범위(`readAttrScope`)에서 값을 입력한 자산 수. 상위 분류에
 * 같은 키의 정의가 있으면 값이 계속 표시되므로 영향은 없다. 기능이 쓰는 키(`FEATURE_ATTR_KEYS`)면 알림 · 점검에서 빠진다는 줄을 더한다.
 */
async function attrDeleteImpact(tx: Prisma.TransactionClient, d: { id: string; classId: string; key: string }): Promise<string[]> {
  const chain = await chainTopDown(d.classId, tx)
  const above = chain.slice(0, -1).map((c) => c.id)
  if (above.length > 0 && (await tx.attrDef.count({ where: { key: d.key, classId: { in: above } } })) > 0) return []
  const { rows } = await readAttrScope(tx, d)
  const n = countValued(rows, d.key).total
  if (n === 0) return []
  return [ko.attrDeleteLost(n), ...(FEATURE_ATTR_KEYS.includes(d.key) ? [ko.attrDeleteFeature] : [])]
}

// ── 기본 속성 템플릿(03-flows 23, 단계 U-11) ────────────────────────────

/**
 * 지금 분류에서 고를 수 없는 키 — 이 분류나 상위 분류에 같은 키가 있다. 값이 null 이면 이 분류에 있고, 글자면 그 상위의 이름이다.
 * 같은 키가 둘 다에 있으면 이 분류의 것이 이긴다(상속 병합과 같다).
 */
async function existingKeys(tx: Prisma.TransactionClient, classId: string): Promise<{ chain: Row[]; existing: Record<string, string | null> }> {
  const chain = await chainTopDown(classId, tx)
  const defs = await tx.attrDef.findMany({ where: { classId: { in: chain.map((c) => c.id) } }, select: { key: true, classId: true } })
  const nameOf = new Map(chain.map((c) => [c.id, c.name]))
  const existing: Record<string, string | null> = {}
  for (const d of defs) {
    if (d.classId === classId) existing[d.key] = null
    else if (!(d.key in existing)) existing[d.key] = nameOf.get(d.classId) ?? ''
  }
  return { chain, existing }
}

/** 속성 정의 화면의 템플릿 패널. `classification` 수정 권한이 있을 때만 — 없으면 단추와 패널이 없다(03-flows 23 "권한"). */
export async function getAttrTemplatePanel(ctx: Ctx, classId: string): Promise<AttrTemplatePanelDto> {
  requireManage(ctx)
  const { chain, existing } = await existingKeys(prisma, classId)
  const className = chain.at(-1)!.name
  // chain 은 맨 위부터 — 가까운 상위부터 견주도록 뒤집는다
  const ancestors = chain.slice(0, -1).map((c) => c.name).reverse()
  const first = matchTemplate(className, ancestors, ATTR_TEMPLATES)
  return {
    classId, className,
    templates: ATTR_TEMPLATES.map((t) => ({ name: t.name, attrs: t.attrs.map((a) => ({ ...a, options: a.options ? [...a.options] : null })) })),
    initial: first ? ATTR_TEMPLATES.indexOf(first) : 0,
    existing,
  }
}

/**
 * 템플릿에서 고른 줄을 지금 분류의 속성으로 만든다(03-flows 23 "추가"). **한 트랜잭션** — 한 줄이라도 실패하면 하나도 남지 않는다.
 * 순서는 지금 분류의 마지막 뒤로 템플릿의 순서대로 붙는다. 줄마다 `change_log(ATTR_CREATE)` 를 남기고 `after` 에 템플릿 이름을 적는다.
 * 이 분류나 상위에 같은 키가 있으면 고를 수 없다 — 화면이 막지만 그 사이 바뀌었을 수 있어 여기서 다시 본다.
 */
export async function createAttrDefsFromTemplate(
  ctx: Ctx,
  input: { classId: string; template: string; keys: string[] },
): Promise<{ created: number }> {
  requireManage(ctx)
  const tpl = ATTR_TEMPLATES.find((t) => t.name === input.template)
  if (!tpl) throw new Invalid('없는 템플릿입니다. 화면을 새로고침한 뒤 다시 선택하십시오.')
  const wanted = new Set(input.keys)
  if (wanted.size === 0) throw new Invalid('추가할 항목을 하나 이상 선택하십시오.')
  const unknown = [...wanted].filter((k) => !tpl.attrs.some((a) => a.key === k))
  if (unknown.length > 0) throw new Invalid(`템플릿 "${tpl.name}" 에 없는 항목입니다: ${unknown.join(', ')}`)
  // 템플릿의 순서대로
  const rows = tpl.attrs.filter((a) => wanted.has(a.key))

  try {
    return await prisma.$transaction(async (tx) => {
      const { chain, existing } = await existingKeys(tx, input.classId)
      const cls = chain.at(-1)!
      const taken = rows.filter((a) => a.key in existing)
      if (taken.length > 0) {
        throw new Conflict(`이미 있는 키는 추가할 수 없습니다: ${taken.map((a) => a.key).join(', ')}. 화면을 새로고침한 뒤 다시 선택하십시오.`)
      }
      const last = await tx.attrDef.findFirst({ where: { classId: cls.id }, orderBy: { order: 'desc' } })
      let order = (last?.order ?? -1) + 1
      for (const a of rows) {
        // 템플릿 상수는 가드(tests/arch/attr-templates.test.ts)가 보지만, 만드는 길은 속성 추가와 같은 검사를 거친다
        const reserved = reservedAttrError({ key: a.key, label: a.label })
        if (reserved || !isValidKey(a.key)) throw new Invalid(reserved ?? `키 ${a.key} 가 규칙에 맞지 않습니다.`)
        assertSelectOptions(a.type, a.options)
        const created = await tx.attrDef.create({
          data: {
            classId: cls.id, key: a.key, label: a.label, type: a.type, required: a.required,
            options: a.type === 'select' && a.options ? a.options : Prisma.DbNull,
            order: order++,
          },
        })
        await writeChangeLog(tx, ctx, {
          entity: 'attr_def', entityId: created.id,
          type: 'ATTR_CREATE', label: `${cls.name} · ${created.label} (${created.key})`,
          action: 'CREATE', after: { ...created, template: tpl.name },
        })
      }
      return { created: rows.length }
    })
  } catch (e) {
    if (isUniqueViolation(e)) throw new Conflict('이미 있는 키가 있어 추가하지 못했습니다. 화면을 새로고침한 뒤 다시 선택하십시오.')
    throw e
  }
}

// ── 클라우드 분류의 자원 ID 속성(03-flows 31 "자원 ID 속성" · 03-decisions 13-313 ① · 리뷰 R-265) ─────────────

/** 클라우드 템플릿의 표식 — 분류 자신의 속성에 이 둘이 함께 있으면 클라우드 템플릿을 적용한 분류로 본다(03-flows 23 표) */
const CLOUD_TEMPLATE_MARK = ['provider', 'cloud_account'] as const
const CLOUD_RESOURCE_ID = 'resource_id'

/**
 * 매일 작업 `cloud-attr`(05:50, 대조 앞). 클라우드를 연동한 설치처(`CLOUD_PROVIDER`)에서, 클라우드 템플릿을 적용한 분류 중 그 분류와 상위에
 * `resource_id` 가 없는 분류에 자원 ID 속성을 맨 뒤 순서로 더한다. 분류마다 한 트랜잭션에 속성 · 변경 이력(`ATTR_CREATE`, 수행자 시스템)
 * (절대 규칙 6). 공급자가 없으면 아무것도 하지 않는다
 */
export async function runCloudResourceIdAttr(): Promise<{ added: number }> {
  if (!cloudProviderOf(process.env.CLOUD_PROVIDER)) return { added: 0 }
  const tpl = ATTR_TEMPLATES.find((t) => t.name === '클라우드')?.attrs.find((a) => a.key === CLOUD_RESOURCE_ID)
  if (!tpl) return { added: 0 }
  const marked = await prisma.attrDef.groupBy({
    by: ['classId'], where: { key: { in: [...CLOUD_TEMPLATE_MARK] } }, _count: { key: true },
  })
  let added = 0
  for (const m of marked) {
    if (m._count.key < CLOUD_TEMPLATE_MARK.length) continue
    try {
      const made = await prisma.$transaction(async (tx) => {
        const { chain, existing } = await existingKeys(tx, m.classId)
        if (CLOUD_RESOURCE_ID in existing) return false
        const cls = chain.at(-1)!
        const last = await tx.attrDef.findFirst({ where: { classId: cls.id }, orderBy: { order: 'desc' } })
        const created = await tx.attrDef.create({
          data: {
            classId: cls.id, key: tpl.key, label: tpl.label, type: tpl.type, required: false,
            options: Prisma.DbNull, order: (last?.order ?? -1) + 1,
          },
        })
        await writeSystemChangeLog(tx, {
          entity: 'attr_def', entityId: created.id,
          type: 'ATTR_CREATE', label: `${cls.name} · ${created.label} (${created.key})`,
          action: 'CREATE', after: { ...created, template: '클라우드' },
        })
        return true
      })
      if (made) added++
    } catch (e) {
      // 그 사이 사람이 같은 키를 더했다 — 다음 날 다시 본다
      if (!isUniqueViolation(e)) throw e
    }
  }
  return { added }
}

// ── 옮기기(03-flows 20, 03-decisions 6-3) ────────────────────────────

type Db = Prisma.TransactionClient

/**
 * 옮기기 계획과 미리보기를 한 번에 만든다. 미리보기(`getClassMoveImpact`)와 확정(`moveClass`)이 같은 계산을 쓴다 —
 * 확정은 자기 트랜잭션(`tx`) 안에서 다시 계산해, 미리보기 뒤에 바뀐 것(새로 붙은 자산 등)을 놓치지 않는다.
 * 분류와 속성 정의는 수백 줄을 넘지 않으므로 통째로 읽어 메모리에서 따진다.
 */
async function readMove(db: Db, id: string, newParentId: string | null) {
  const rows = await db.classification.findMany({
    select: { id: true, parentId: true, level: true, name: true, code: true, version: true },
  })
  const byId = new Map(rows.map((r) => [r.id, r]))
  const moving = byId.get(id)
  if (!moving) throw new NotFound(id)
  if (newParentId !== null && !byId.has(newParentId)) throw new NotFound(newParentId)

  /** 맨 위부터 `cid` 까지. 상위 관계가 끊겨 고리가 생겨도 단계 수를 넘으면 멈춘다. */
  const pathOf = (cid: string | null) => {
    const out: typeof rows = []
    let cur = cid ? byId.get(cid) : undefined
    while (cur && out.length <= MAX_DEPTH) {
      out.unshift(cur)
      cur = cur.parentId ? byId.get(cur.parentId) : undefined
    }
    return out
  }

  const plan = planClassMove(rows, id, newParentId)
  const base: ClassMoveImpactDto = {
    classId: id, version: moving.version,
    fromParentPath: pathOf(moving.parentId).map((c) => c.name),
    toParentPath: pathOf(newParentId).map((c) => c.name),
    fromLevel: moving.level,
    toLevel: newParentId === null ? 1 : byId.get(newParentId)!.level + 1,
    childClasses: 0, assets: 0, removed: [], newlyRequired: [], typeChanged: [], blocked: null, parentAssets: null,
  }
  if (!plan.ok) return { impact: { ...base, blocked: plan.reason }, plan: null, moving }

  // 새 상위가 자산이 붙은 말단이면 막는다 — 자산은 말단 분류에만 붙는다(02-data-model "classification").
  let blocked: ClassMoveImpactDto['blocked'] = null
  let parentAssets: ClassMoveImpactDto['parentAssets'] = null
  if (newParentId !== null && !rows.some((r) => r.parentId === newParentId)) {
    const held = await countAssetsOfClass(db, newParentId)
    if (held.total > 0) { blocked = 'PARENT_HAS_ASSETS'; parentAssets = { name: byId.get(newParentId)!.name, ...held } }
  }

  // 속성은 분류마다 비교한다 — 하위가 같은 키를 직접 정의했으면 상위가 바뀌어도 그대로다.
  const involved = new Set([...pathOf(moving.parentId), ...pathOf(newParentId)].map((c) => c.id).concat(plan.subtree))
  const defs = (await db.attrDef.findMany({
    where: { classId: { in: [...involved] } },
    orderBy: [{ order: 'asc' }, { key: 'asc' }],
  })).map(toAttrDto)
  const defsOf = (cid: string) => defs.filter((d) => d.classId === cid)
  const oldTop = pathOf(moving.parentId)
  const newTop = pathOf(newParentId)
  const diffs = new Map(plan.subtree.map((cid) => {
    const within = pathOf(cid).slice(pathOf(cid).findIndex((c) => c.id === id))
    const before = mergeAttrDefs([...oldTop, ...within].map((c) => defsOf(c.id)), cid)
    const after = mergeAttrDefs([...newTop, ...within].map((c) => defsOf(c.id)), cid)
    return [cid, diffAttrDefs(before, after)] as const
  }))

  const assets = await listAssetAttrsInClasses(db, plan.subtree)
  /** 키마다 한 줄로 모은다. `count` 가 참인 자산만 센다. 자산이 없어도 줄은 남는다 — 속성 차이는 보인다. */
  const collect = (
    pick: (d: ReturnType<typeof diffAttrDefs>) => AttrDefDto[],
    count: (value: unknown) => boolean,
  ): MovedAttrDto[] => {
    const out = new Map<string, MovedAttrDto>()
    for (const [cid, d] of diffs) {
      for (const def of pick(d)) {
        const row = out.get(def.key) ?? { key: def.key, label: def.label, assets: 0 }
        row.assets += assets.filter((a) => a.classId === cid && count(a.attrs[def.key])).length
        out.set(def.key, row)
      }
    }
    return [...out.values()]
  }
  const typeFrom = new Map<string, { from: AttrType; to: AttrType }>()
  for (const d of diffs.values()) for (const t of d.typeChanged) typeFrom.set(t.after.key, { from: t.before.type, to: t.after.type })

  const impact: ClassMoveImpactDto = {
    ...base,
    toLevel: plan.toLevel,
    childClasses: plan.subtree.length - 1,
    assets: assets.length,
    removed: collect((d) => d.removed, (v) => !isEmptyAttrValue(v)),
    newlyRequired: collect((d) => d.newlyRequired, (v) => isEmptyAttrValue(v)),
    typeChanged: collect((d) => d.typeChanged.map((t) => t.after), (v) => !isEmptyAttrValue(v))
      .map((r) => ({ ...r, ...typeFrom.get(r.key)! })),
    blocked,
    parentAssets,
  }
  return { impact, plan, moving }
}

/**
 * 옮기기 미리보기 — 옮기기 전에 보이고 확인받는 것(03-flows 20). 바꾸는 것이 없다.
 * `parentId` 가 null 이면 맨 위(대분류)로 옮길 때를 본다.
 */
export async function getClassMoveImpact(
  ctx: Ctx,
  input: { id: string; parentId: string | null },
): Promise<ClassMoveImpactDto> {
  requireManage(ctx)
  return (await readMove(prisma, input.id, input.parentId)).impact
}

/**
 * 분류를 다른 상위 아래로 옮긴다(03-flows 20). 하위 분류도 함께 옮겨지고 단계가 같은 만큼 바뀐다.
 * 상위 · 단계(하위 전체) · 순서 · 이력(`CLASS_MOVE`)이 한 트랜잭션이다(절대 규칙 6).
 * 분류 코드 · 자산번호 · 자산의 속성 값은 바꾸지 않는다 — 빠지는 속성의 값은 보관된다(6-3 ㄷ (가)).
 */
export async function moveClass(
  ctx: Ctx,
  input: { id: string; version: number; parentId: string | null },
): Promise<void> {
  requireManage(ctx)
  await prisma.$transaction(async (tx) => {
    const { impact, plan, moving } = await readMove(tx, input.id, input.parentId)
    if (impact.blocked || !plan) throw new Conflict(ko.moveBlockedText(impact))

    const last = await tx.classification.findFirst({
      where: { parentId: input.parentId, NOT: { id: input.id } },
      orderBy: { order: 'desc' },
    })
    const { count } = await tx.classification.updateMany({
      where: { id: input.id, version: input.version },
      data: {
        parentId: input.parentId, level: plan.toLevel, order: (last?.order ?? -1) + 1,
        version: { increment: 1 },
      },
    })
    if (count === 0) throw new Conflict('다른 사람이 먼저 수정했습니다. 새로 불러온 뒤 다시 이동하십시오.')

    // 하위 분류 전체의 단계를 같은 만큼 옮긴다. 단계가 그대로면 고칠 것이 없다.
    const delta = plan.toLevel - plan.fromLevel
    const below = plan.subtree.slice(1)
    const levelsBefore = await tx.classification.findMany({
      where: { id: { in: below } }, select: { id: true, code: true, level: true },
    })
    if (delta !== 0 && below.length > 0) {
      await tx.classification.updateMany({
        where: { id: { in: below } },
        data: { level: { increment: delta }, version: { increment: 1 } },
      })
    }

    await writeChangeLog(tx, ctx, {
      entity: 'classification', entityId: input.id, type: 'CLASS_MOVE',
      label: `${moving.name} (${moving.code})`,
      action: 'UPDATE',
      before: {
        parentId: moving.parentId, parentPath: impact.fromParentPath, level: plan.fromLevel,
        children: levelsBefore,
      },
      after: {
        parentId: input.parentId, parentPath: impact.toParentPath, level: plan.toLevel,
        children: levelsBefore.map((c) => ({ ...c, level: c.level + delta })),
        assets: impact.assets,
        removed: impact.removed.map((a) => a.key),
        newlyRequired: impact.newlyRequired.map((a) => a.key),
        typeChanged: impact.typeChanged.map((a) => a.key),
      },
    })
  })
}

function isUniqueViolation(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: string }).code === 'P2002'
}

/** 대시보드 시작 순서 "분류" 단계의 완료 여부(flows/core-common 49, 리뷰 R-342) — 분류가 **있는지만** 읽는다. 권한은 모음 함수(`startOrderOf`)가 먼저 본다 */
export async function findStartStepState(): Promise<{ done: boolean }> {
  return { done: (await prisma.classification.findFirst({ select: { id: true } })) !== null }
}
