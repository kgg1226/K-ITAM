// 다른 모듈에 공개하는 읽기 전용 창구. 쓰기는 공개하지 않는다.
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canReadAsset } from '@/core/domain/auth/policy'
import { NotFound } from '@/core/domain/errors'

// 공개 함수가 돌려주는 타입도 여기서 내보낸다.
export type { AssetRowDto, DashboardDto, OpStatus } from './dto'

function requireRead(ctx: Ctx) {
  if (!canReadAsset(ctx)) throw new NotFound()
}

/** 어느 사람이 들고 있는 자산 수. 퇴사 처리와 실사에서 쓴다. */
export async function countHeldByPerson(ctx: Ctx, personId: string): Promise<number> {
  requireRead(ctx)
  return prisma.asset.count({
    where: { holderId: personId, opStatus: { not: 'DISPOSED' } },
  })
}

/** 어느 분류를 쓰는 자산 수. 분류 삭제를 막는 근거가 된다. */
export async function countByClass(ctx: Ctx, classId: string): Promise<number> {
  requireRead(ctx)
  return prisma.asset.count({ where: { classId } })
}
