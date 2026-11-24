// 로그인 뒤 8시간이 지난 세션을 끊는다(07-permissions "세션 정책", 05-questions U6-4 (가), 단계 U-6a).
// proxy.ts 가 요청마다 판정(`isSessionTooOld`)하고 여기를 부른다. 세션 표는 Better Auth 의 것이라 행 하나만 지운다.

import { prisma } from '@/core/infra/db'
import { log } from '@/core/infra/log'

/**
 * 그 세션 줄을 지운다. 지운 뒤에는 같은 쿠키로 들어와도 세션이 없으므로 다시 로그인해야 한다.
 * 로그에는 무엇이 일어났는지만 남긴다 — 세션 토큰 원문 · 이름 · 이메일을 남기지 않는다(절대 규칙 9).
 */
export async function endTooOldSession(token: string, userId: string): Promise<void> {
  const r = await prisma.session.deleteMany({ where: { token } })
  if (r.count > 0) log.info({ userId }, '로그인 뒤 8시간이 지나 세션을 끊었다')
}
