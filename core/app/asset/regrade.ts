// 직무 등급이 바뀌거나 사람의 직무가 바뀔 때 그 등급을 물려받은 자산을 갱신한다.
// asset 은 코어 테이블이므로 자산을 건드리는 로직은 코어에 둔다. 모듈은 이 함수를 부른다.
import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import type { Cia } from '@/core/domain/asset/types'

/** 한 트랜잭션에 몰지 않는다 — docs/design/03-flows.md 는 100건씩 끊으라고 적었다. */
const BATCH = 100

const PICK = {
  id: true, ciaC: true, ciaI: true, ciaA: true, inheritedFrom: true, version: true,
} as const

type Snapshot = Prisma.AssetGetPayload<{ select: typeof PICK }>

/** 등급을 물려줄 직무. null 이면 물려줄 것이 없다는 뜻이다. */
export type GradeSource = { cia: Cia; jobRoleId: string } | null

/**
 * 묶음마다 트랜잭션 하나. 자산 갱신과 GRADE_CHANGE 이력을 같은 경계에 둔다.
 *
 * `where` 에는 **아직 처리되지 않은 것** 만 들어와야 한다. 조건을 `take` 뒤에서
 * 걸러내면 1회차에 갱신한 100건을 2회차에도 다시 읽어 101건째부터 영원히 손대지
 * 못한다. 조건을 질의에 두면 묶음을 처리할수록 대상이 줄어드는 것이 보장되고,
 * 중간에 끊겨도 같은 조건으로 재실행하면 이어진다 — 룰북 07 의 25번.
 */
async function regradeInBatches(
  ctx: Ctx,
  where: Prisma.AssetWhereInput,
  patch: Prisma.AssetUpdateInput,
  afterOf: (a: Snapshot) => Prisma.InputJsonValue,
): Promise<{ updated: number; skipped: number }> {
  let updated = 0
  let skipped = 0

  for (;;) {
    const batch = await prisma.asset.findMany({
      where, select: PICK, take: BATCH, orderBy: { id: 'asc' },
    })
    if (batch.length === 0) break

    let done = 0
    let missed = 0
    await prisma.$transaction(async (tx) => {
      for (const a of batch) {
        const { count } = await tx.asset.updateMany({
          where: { id: a.id, version: a.version },
          data: { ...patch, version: { increment: 1 } },
        })
        // 그 사이 남이 고친 건은 건너뛴다. 다음 실행에서 다시 집힌다.
        if (count === 0) { missed += 1; continue }

        await tx.assetEvent.create({
          data: {
            assetId: a.id,
            type: 'GRADE_CHANGE',
            before: {
              cia: { c: a.ciaC, i: a.ciaI, a: a.ciaA },
              inheritedFrom: a.inheritedFrom,
            },
            after: afterOf(a),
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

// ── 직무 등급이 바뀔 때 ────────────────────────────────

/** 그 직무에서 등급을 물려받은 자산 중 아직 `cia` 가 아닌 것. */
function pendingByRole(jobRoleId: string, cia: Cia): Prisma.AssetWhereInput {
  return {
    ciaSource: 'INHERITED',
    inheritedFrom: jobRoleId,
    NOT: { AND: [{ ciaC: cia.c }, { ciaI: cia.i }, { ciaA: cia.a }] },
  }
}

/**
 * 직무마다 등급을 물려받은 자산 수 — 직무 및 보안 등급 표의 "보안 등급 적용 자산" 열(screens.md, U-12e).
 * 한 번에 센다 — 직무마다 따로 세지 않는다.
 */
export async function countInheritedByRole(): Promise<Map<string, number>> {
  const rows = await prisma.asset.groupBy({
    by: ['inheritedFrom'],
    where: { ciaSource: 'INHERITED', inheritedFrom: { not: null } },
    _count: { _all: true },
  })
  return new Map(rows.map((r) => [r.inheritedFrom!, r._count._all]))
}

/** 갱신 대상 수. 등급을 바꾸기 전에, 그리고 남은 건이 있는지 볼 때 쓴다. */
export async function countInheritedAssets(jobRoleId: string, cia?: Cia): Promise<number> {
  return prisma.asset.count({
    where: cia
      ? pendingByRole(jobRoleId, cia)
      : { ciaSource: 'INHERITED', inheritedFrom: jobRoleId },
  })
}

export async function regradeInheritedAssets(
  ctx: Ctx,
  jobRoleId: string,
  cia: Cia,
): Promise<{ updated: number; skipped: number }> {
  return regradeInBatches(
    ctx,
    pendingByRole(jobRoleId, cia),
    { ciaC: cia.c, ciaI: cia.i, ciaA: cia.a },
    () => ({ cia: { ...cia }, inheritedFrom: jobRoleId }),
  )
}

// ── 사람의 직무가 바뀔 때 ──────────────────────────────

/**
 * 그 사람이 들고 있는 자산 중 아직 새 직무의 등급이 아닌 것.
 *
 * 직무를 비우면(`to === null`) 물려받을 등급이 없다. 등급은 그대로 두고 출처만
 * `MANUAL` 로 돌린다 — 등급을 조용히 1/1/1 로 떨어뜨리면 기기에 남은 데이터보다
 * 낮은 등급이 붙고, `inheritedFrom` 을 그대로 두면 없어질 직무를 가리킨다.
 *
 * 이때 대상은 **물려준 직무가 있는** `INHERITED` 자산뿐이다(03-decisions 13-172 ①). 직무 없는
 * 사람에게 배정한 자산은 `INHERITED` · `inheritedFrom: null` 로 남는데, 물려받은 등급이 처음부터
 * 없으므로 "남은 건" 이 아니다 — 세거나 `MANUAL` 로 돌리면 뒤에 직무를 주어도 등급이 따라가지 않는다.
 * 남은 건 줄의 수 · "남은 건 이어 갱신" · 직무를 비울 때의 갱신이 모두 이 조건 하나를 쓴다.
 */
function pendingByHolder(holderId: string, to: GradeSource): Prisma.AssetWhereInput {
  if (!to) return { ciaSource: 'INHERITED', holderId, inheritedFrom: { not: null } }
  return {
    ciaSource: 'INHERITED',
    holderId,
    NOT: {
      AND: [
        { ciaC: to.cia.c }, { ciaI: to.cia.i }, { ciaA: to.cia.a },
        { inheritedFrom: to.jobRoleId },
      ],
    },
  }
}

/** 사용자의 직무를 바꿀 때 함께 갱신될 자산 수. */
export async function countHolderAssets(holderId: string, to?: GradeSource): Promise<number> {
  return prisma.asset.count({
    where: to === undefined
      ? { ciaSource: 'INHERITED', holderId }
      : pendingByHolder(holderId, to),
  })
}

export async function regradeHolderAssets(
  ctx: Ctx,
  holderId: string,
  to: GradeSource,
): Promise<{ updated: number; skipped: number }> {
  const patch: Prisma.AssetUpdateInput = to
    ? { ciaC: to.cia.c, ciaI: to.cia.i, ciaA: to.cia.a, inheritedFrom: to.jobRoleId }
    : { ciaSource: 'MANUAL', inheritedFrom: null }

  return regradeInBatches(ctx, pendingByHolder(holderId, to), patch, (a) =>
    to
      ? { cia: { ...to.cia }, inheritedFrom: to.jobRoleId }
      : { cia: { c: a.ciaC, i: a.ciaI, a: a.ciaA }, ciaSource: 'MANUAL', inheritedFrom: null },
  )
}
