// 로그인 뒤 8시간이 지난 세션을 끊는다(07-permissions "세션 정책", 05-questions U6-4 (가), 단계 U-6a).
// proxy.ts 가 요청마다 판정(`isSessionTooOld`)하고 여기를 부른다. 세션 표는 Better Auth 의 것이라 행 하나만 지운다.

import { prisma } from '@/core/infra/db'
import { log } from '@/core/infra/log'
import { writeSystemChangeLog } from '@/core/app/record/change-log'
import { kstToday } from '@/core/domain/day'

/**
 * 그 세션 줄을 지운다. 지운 뒤에는 같은 쿠키로 들어와도 세션이 없으므로 다시 로그인해야 한다.
 * 로그에는 무엇이 일어났는지만 남긴다 — 세션 토큰 원문 · 이름 · 이메일을 남기지 않는다(절대 규칙 9).
 */
export async function endTooOldSession(token: string, userId: string): Promise<void> {
  const r = await prisma.session.deleteMany({ where: { token } })
  if (r.count > 0) log.info({ userId }, '로그인 뒤 8시간이 지나 세션을 끊었다')
}

/**
 * 보관 기간 정리 — 만료가 지난 세션 줄(03-decisions 13-275 ①, 리뷰 R-225, 05-operations "보관 기간 정리 작업").
 * Better Auth 는 만료된 쿠키를 들고 다시 온 요청에서만 그 줄을 지운다 — 브라우저를 닫고 돌아오지 않은 세션은 IP · User-Agent 를
 * 든 채 남는다. 세션은 기록이 아니라 상태라 보관 기간이 없다. 지운 건수만 `change_log` 에(지운 것이 없으면 남기지 않는다).
 */
export async function runSessionCleanup(now = new Date()): Promise<{ deleted: number }> {
  const deleted = await prisma.$transaction(async (tx) => {
    const r = await tx.session.deleteMany({ where: { expiresAt: { lt: now } } })
    if (r.count === 0) return 0
    const at = kstToday(now)
    await writeSystemChangeLog(tx, {
      entity: 'session', entityId: at, type: 'SESSION_PURGE',
      label: `로그인 세션 ${r.count}건 삭제 — 만료 지남(${at} 기준)`,
      action: 'DELETE', before: { count: r.count, before: at },
    })
    return r.count
  })
  return { deleted }
}
