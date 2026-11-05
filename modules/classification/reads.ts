// 다른 모듈에 공개하는 읽기 전용 창구. 쓰기는 공개하지 않는다.
import type { Ctx } from '@/core/domain/auth/ctx'
import { canReadClassification } from '@/core/domain/auth/policy'
import { prisma } from '@/core/infra/db'
import { Conflict, NotFound } from '@/core/domain/errors'
import type { AttrDefDto, ClassDto, ClassPathDto } from './dto'

// 공개 함수가 돌려주는 타입도 여기서 내보낸다. 상대 모듈은 dto.ts 를 직접 보지 않는다.
export type { AttrDefDto, AttrType, ClassDto, ClassPathDto } from './dto'
import { listAttrDefs } from './service'
import { validateAttrValues } from './rules'

const MAX_DEPTH = 3

function requireRead(ctx: Ctx) {
  if (!canReadClassification(ctx)) throw new NotFound()
}

/** 자산 등록·수정 화면이 입력칸을 그릴 때 쓴다. 상속이 적용된 목록이다. */
export async function listResolvedAttrDefs(ctx: Ctx, classId: string): Promise<AttrDefDto[]> {
  return listAttrDefs(ctx, classId)
}

/** 자산 저장 전 검증. jsonb 는 DB 가 타입을 보지 않으므로 반드시 통과시킨다. */
export async function validateAttrs(
  ctx: Ctx,
  classId: string,
  attrs: Record<string, unknown>,
): Promise<string[]> {
  const defs = await listAttrDefs(ctx, classId)
  return validateAttrValues(defs, attrs)
}

/** 목록·상세에서 "노트북 > 맥북 > 14인치" 처럼 보여줄 때 쓴다. */
export async function getClassPath(ctx: Ctx, classId: string): Promise<ClassPathDto> {
  requireRead(ctx)
  const names: string[] = []
  const codes: string[] = []

  let cur = await prisma.classification.findUnique({ where: { id: classId } })
  // 없는 분류에 빈 경로를 돌려주면 끊어진 참조가 조용히 묻힌다.
  if (!cur) throw new NotFound(classId)

  while (cur) {
    names.unshift(cur.name)
    codes.unshift(cur.code)
    if (!cur.parentId) break
    if (names.length > MAX_DEPTH) throw new Conflict(`분류 ${classId} 의 상위 관계가 끊어져 있습니다.`)
    cur = await prisma.classification.findUnique({ where: { id: cur.parentId } })
  }
  return { id: classId, names, codes }
}

/** 자산에 붙일 수 있는 분류만. asset.classId 는 말단 분류만 가리킨다. */
export async function listLeafClasses(ctx: Ctx): Promise<ClassDto[]> {
  requireRead(ctx)
  const rows = await prisma.classification.findMany({
    orderBy: [{ level: 'asc' }, { order: 'asc' }],
    include: { _count: { select: { children: true } } },
  })
  return rows
    .filter((r) => r._count.children === 0)
    .map((r) => ({
      id: r.id, version: r.version, parentId: r.parentId, level: r.level as 1 | 2 | 3,
      name: r.name, code: r.code, order: r.order,
    }))
}
