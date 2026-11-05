// 다른 모듈에 공개하는 읽기 전용 창구. 쓰기는 공개하지 않는다.
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canReadDirectory } from '@/core/domain/auth/policy'
import { NotFound } from '@/core/domain/errors'
import type { Cia, PersonDto } from './dto'

// 공개 함수가 돌려주는 타입도 여기서 내보낸다. 상대 모듈은 dto.ts 를 직접 보지 않는다.
export type { Cia, Grade, PersonDto, PersonStatus } from './dto'
import { listPeople } from './service'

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

/** 자산 목록·상세에서 보유자 이름을 보여줄 때 쓴다. */
export async function getPersonName(ctx: Ctx, personId: string): Promise<string> {
  requireRead(ctx)
  const p = await prisma.person.findUnique({ where: { id: personId }, select: { name: true } })
  if (!p) throw new NotFound(personId)
  return p.name
}
