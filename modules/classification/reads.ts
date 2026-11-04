// 다른 모듈에 공개하는 읽기 전용 창구. 쓰기는 공개하지 않는다.
import type { Ctx } from '@/core/domain/auth/ctx'
import { prisma } from '@/core/infra/db'
import type { AttrDefDto, ClassDto, ClassPathDto } from './dto'
import { listAttrDefs } from './service'
import { validateAttrValues } from './rules'

/** 자산 등록·수정 화면이 입력칸을 그릴 때 쓴다. 상속이 적용된 목록이다. */
export async function getResolvedAttrDefs(ctx: Ctx, classId: string): Promise<AttrDefDto[]> {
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
export async function getClassPath(_ctx: Ctx, classId: string): Promise<ClassPathDto> {
  const names: string[] = []
  const codes: string[] = []
  let cur = await prisma.classification.findUnique({ where: { id: classId } })
  while (cur) {
    names.unshift(cur.name)
    codes.unshift(cur.code)
    cur = cur.parentId
      ? await prisma.classification.findUnique({ where: { id: cur.parentId } })
      : null
  }
  return { id: classId, names, codes }
}

/** 자산에 붙일 수 있는 분류만. asset.classId 는 말단 분류만 가리킨다. */
export async function listLeafClasses(_ctx: Ctx): Promise<ClassDto[]> {
  const rows = await prisma.classification.findMany({
    orderBy: [{ level: 'asc' }, { order: 'asc' }],
    include: { _count: { select: { children: true } } },
  })
  return rows
    .filter((r) => r._count.children === 0)
    .map((r) => ({
      id: r.id, parentId: r.parentId, level: r.level as 1 | 2 | 3,
      name: r.name, code: r.code, order: r.order,
    }))
}
