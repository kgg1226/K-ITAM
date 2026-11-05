// 직무 등급이 바뀔 때 그 등급을 물려받은 자산을 갱신한다.
// asset 은 코어 테이블이므로 자산을 건드리는 로직은 코어에 둔다. 모듈은 이 함수를 부른다.
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import type { Cia } from '@/core/domain/asset/types'

/** 한 트랜잭션에 몰지 않는다 — docs/design/03-flows.md 는 100건씩 끊으라고 적었다. */
const BATCH = 100

/** 갱신 대상 수. 등급을 바꾸기 전에 화면에 보여준다. */
export async function countInheritedAssets(jobRoleId: string): Promise<number> {
  return prisma.asset.count({
    where: { ciaSource: 'INHERITED', inheritedFrom: jobRoleId },
  })
}

/**
 * 묶음마다 트랜잭션 하나. 자산 갱신과 GRADE_CHANGE 이력을 같은 경계에 둔다.
 * 중간에 실패하면 처리된 묶음까지는 남고 나머지는 재실행으로 이어간다.
 */
export async function regradeInheritedAssets(
  ctx: Ctx,
  jobRoleId: string,
  cia: Cia,
): Promise<{ updated: number }> {
  let updated = 0

  for (;;) {
    const batch = await prisma.asset.findMany({
      where: { ciaSource: 'INHERITED', inheritedFrom: jobRoleId },
      select: { id: true, ciaC: true, ciaI: true, ciaA: true, version: true },
      take: BATCH,
      // 이미 그 등급인 건은 건너뛴다. 아니면 같은 묶음을 영원히 다시 집는다.
      orderBy: { id: 'asc' },
    })
    const targets = batch.filter((a) => a.ciaC !== cia.c || a.ciaI !== cia.i || a.ciaA !== cia.a)
    if (targets.length === 0) break

    await prisma.$transaction(async (tx) => {
      for (const a of targets) {
        const { count } = await tx.asset.updateMany({
          where: { id: a.id, version: a.version },
          data: { ciaC: cia.c, ciaI: cia.i, ciaA: cia.a, version: { increment: 1 } },
        })
        // 그 사이 남이 고친 건은 건너뛴다. 다음 실행에서 다시 집힌다.
        if (count === 0) continue

        await tx.assetEvent.create({
          data: {
            assetId: a.id,
            type: 'GRADE_CHANGE',
            before: { cia: { c: a.ciaC, i: a.ciaI, a: a.ciaA } },
            after: { cia },
            actorId: ctx.userId,
            source: 'system',
          },
        })
        updated += 1
      }
    })

    if (targets.length < BATCH) break
  }

  return { updated }
}
