// 로그인이 차단된 계정(퇴사 · 파기 · 삭제)의 조회 — 한 곳에서 읽는다(docs/flows/core-login.md 22 "차단된 계정", 03-decisions 13-467 · 리뷰 R-433).
//
// 권한 그룹의 인원 · 알림의 수신 계정 · 최고 관리자 수 · 후보 목록이 같은 판정을 쓴다. 차단 사유를 가려야 하는 곳
// (삭제한 계정만 — `deletedAccountIds`)은 lock.ts 에 남는다. 다른 파일에서 `login_lock` 의 계정 id 목록을 직접 읽지 않는다
// (tests/arch/login-lock.test.ts).

import type { Prisma } from '@prisma/client'

type Reader = Pick<Prisma.TransactionClient, 'loginLock'>

/** 로그인이 차단된 계정의 id. `ids` 를 주면 그 가운데 차단된 것만 읽는다 */
export async function lockedUserIds(db: Reader, ids?: readonly string[]): Promise<Set<string>> {
  if (ids && ids.length === 0) return new Set()
  const rows = await db.loginLock.findMany({
    where: ids ? { userId: { in: [...new Set(ids)] } } : undefined,
    select: { userId: true },
  })
  return new Set(rows.map((r) => r.userId))
}
