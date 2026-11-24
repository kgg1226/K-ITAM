// 세션에서 Ctx 를 만든다. core/domain 밖이므로 라이브러리를 쓸 수 있다.
import { cache } from 'react'
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Forbidden } from '@/core/domain/errors'
import { ctxOfUser } from '@/core/app/access/perms'

/**
 * 세션 → 실제 권한 · IP 제한 대상 · 사람 잇기까지 실은 ctx. **한 요청 안에서는 한 번만 읽는다**(React `cache`,
 * 05-questions U3-2). 요청 사이에는 캐시를 두지 않는다 — 바꾼 권한은 다음 요청부터 적용된다(03-flows 22).
 */
const sessionCtx = cache(async (): Promise<Ctx | null> => {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) return null
  const u = session.user as { id: string; email: string; role?: string; personId?: string | null }
  return ctxOfUser(prisma, { id: u.id, email: u.email, role: u.role ?? 'USER', personId: u.personId ?? null })
})

export async function requireCtx(): Promise<Ctx> {
  const ctx = await sessionCtx()
  if (!ctx) throw new Forbidden()
  return ctx
}

/**
 * 로그인하지 않았으면 `null`. **레이아웃처럼 로그인 화면도 지나는 자리**에서 쓴다 —
 * 거기서 `requireCtx()` 를 부르면 로그인 화면 자체가 500 이 된다.
 * 화면 본문은 `requireCtx()` 를 그대로 쓴다.
 */
export async function optionalCtx(): Promise<Ctx | null> {
  return sessionCtx()
}
