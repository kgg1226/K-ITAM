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
export async function withJobLock<T>(
  job: string,
  fn: () => Promise<T>,
): Promise<{ ran: true; value: T } | { ran: false }> {
  // 잠금만 트랜잭션 안에서 잡고, 작업 자체는 그 트랜잭션 **안에서** 돈다.
  // 밖에서 돌리면 트랜잭션이 끝나며 잠금이 먼저 풀린다.
  return prisma.$transaction(
    async (tx) => {
      const [{ locked }] = await tx.$queryRaw<{ locked: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(hashtext(${`job:${job}`})) AS locked
      `
      if (!locked) return { ran: false as const }
      return { ran: true as const, value: await fn() }
    },
    // 만료 알림이 자산·계약을 모두 훑으므로 기본 5초로는 모자란다.
    { timeout: 120_000, maxWait: 5_000 },
  )
}
