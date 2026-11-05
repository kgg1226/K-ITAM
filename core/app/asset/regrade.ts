// 직무 등급이 바뀔 때 그 등급을 물려받은 자산을 갱신한다.
// asset 은 코어 테이블이므로 자산을 건드리는 로직은 코어에 둔다. 모듈은 이 함수를 부른다.
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import type { Cia } from '@/core/domain/asset/types'

/** 한 트랜잭션에 몰지 않는다 — docs/design/03-flows.md 는 100건씩 끊으라고 적었다. */
const BATCH = 100

/** 아직 그 등급이 아닌 자산만 고른다. 조건을 질의에 두는 것이 전진을 보장한다. */
function pending(jobRoleId: string, cia: Cia) {
  return {
    ciaSource: 'INHERITED' as const,
    inheritedFrom: jobRoleId,
    NOT: { AND: [{ ciaC: cia.c }, { ciaI: cia.i }, { ciaA: cia.a }] },
  }
}

/** 갱신 대상 수. 등급을 바꾸기 전에, 그리고 남은 건이 있는지 볼 때 쓴다. */
export async function countInheritedAssets(jobRoleId: string, cia?: Cia): Promise<number> {
  return prisma.asset.count({
    where: cia
      ? pending(jobRoleId, cia)
      : { ciaSource: 'INHERITED', inheritedFrom: jobRoleId },
  })
}

/**
 * 묶음마다 트랜잭션 하나. 자산 갱신과 GRADE_CHANGE 이력을 같은 경계에 둔다.
 *
 * 조건을 `take` 뒤에서 걸러내면 1회차에 갱신된 100건을 2회차에도 다시 읽어
 * 101건째부터 영원히 손대지 못한다. 그래서 "아직 그 등급이 아닌 것" 을
 * 질의 조건에 넣는다 — 묶음을 처리할수록 대상이 줄어드는 것이 보장된다.
 */
export async function regradeInheritedAssets(
  ctx: Ctx,
  jobRoleId: string,
  cia: Cia,
): Promise<{ updated: number; skipped: number }> {
  let updated = 0
  let skipped = 0

  for (;;) {
    const batch = await prisma.asset.findMany({
      where: pending(jobRoleId, cia),
      select: { id: true, ciaC: true, ciaI: true, ciaA: true, version: true },
      take: BATCH,
      orderBy: { id: 'asc' },
    })
    if (batch.length === 0) break

    let done = 0
    let missed = 0
    await prisma.$transaction(async (tx) => {
      for (const a of batch) {
        const { count } = await tx.asset.updateMany({
          where: { id: a.id, version: a.version },
          data: { ciaC: cia.c, ciaI: cia.i, ciaA: cia.a, version: { increment: 1 } },
        })
        // 그 사이 남이 고친 건은 건너뛴다. 다음 실행에서 다시 집힌다.
        if (count === 0) { missed += 1; continue }

        await tx.assetEvent.create({
          data: {
            assetId: a.id,
            type: 'GRADE_CHANGE',
            before: { cia: { c: a.ciaC, i: a.ciaI, a: a.ciaA } },
            after: { cia },
            actorId: ctx.userId,
            // 사람이 화면에서 누른 변경이다. 스케줄 작업이 아니다.
            source: 'ui',
          },
        })
        done += 1
      }
    })

    updated += done
    skipped += missed
    // 한 건도 못 바꿨다면 전부 충돌한 것이다. 같은 묶음을 다시 읽어도 같다.
    if (done === 0) break
  }

  return { updated, skipped }
}
