// 작업 잠금. 배포 중에는 구·신 컨테이너가 60초쯤 함께 떠 있어
// **인스턴스가 하나라는 가정이 깨진다**(05-operations).

import { prisma } from '@/core/infra/db'

/**
 * 그 작업의 잠금을 잡고 `fn` 을 돌린다. 이미 누가 잡고 있으면 **조용히 건너뛴다** —
 * 다음 주기에 다시 온다.
 *
 * `pg_try_advisory_lock` 은 **세션 잠금**이라 같은 커넥션에서 풀어야 한다.
 * Prisma 는 풀에서 커넥션을 골라 주므로 `$transaction` 안에서 쓰는
 * `pg_try_advisory_xact_lock` 을 쓴다 — 트랜잭션이 끝나면 저절로 풀린다.
 * 작업이 중간에 죽어도 잠금이 남지 않는다.
 */
/** 잠금 트랜잭션의 상한. 이것을 넘기면 잠금이 먼저 풀린다(step-9 실측 1-D). */
export const LOCK_LIMIT_MS = 120_000

export type JobLockResult<T> =
  | { ran: true; value: T; overran?: true }
  | { ran: false }

/**
 * `overran` — 작업은 끝났는데 잠금 트랜잭션이 상한(`LOCK_LIMIT_MS`)을 넘겨 커밋에서 거절됐다.
 * 일은 이미 끝났으므로 **실패가 아니다.** 다만 상한을 넘긴 동안 잠금이 풀려 있었으므로 다음 회차가
 * 겹쳐 돌았을 수 있다 — 작업이 이어서 두 번 돌아도 같은 결과를 내야 하는 이유다(step-9 Q7).
 */
export async function withJobLock<T>(
  job: string,
  fn: () => Promise<T>,
  opts: { limitMs?: number } = {},
): Promise<JobLockResult<T>> {
  // 잠금만 트랜잭션 안에서 잡고, 작업 자체는 그 트랜잭션 **안에서** 돈다.
  // 밖에서 돌리면 트랜잭션이 끝나며 잠금이 먼저 풀린다.
  let done: { value: T } | null = null
  try {
    return await prisma.$transaction(
      async (tx) => {
        const [{ locked }] = await tx.$queryRaw<{ locked: boolean }[]>`
          SELECT pg_try_advisory_xact_lock(hashtext(${`job:${job}`})) AS locked
        `
        if (!locked) return { ran: false as const }
        const value = await fn()
        done = { value }
        return { ran: true as const, value }
      },
      // 만료 알림이 자산·계약을 모두 훑으므로 기본 5초로는 모자란다.
      { timeout: opts.limitMs ?? LOCK_LIMIT_MS, maxWait: 5_000 },
    )
  } catch (e) {
    // 작업이 값을 돌려준 뒤에 트랜잭션이 거절됐다면 남은 일은 커밋뿐이었다 — 상한을 넘긴 것이다.
    // 작업이 스스로 던진 경우는 done 이 비어 있으므로 그대로 던진다.
    if (done) return { ran: true, value: (done as { value: T }).value, overran: true }
    throw e
  }
}
