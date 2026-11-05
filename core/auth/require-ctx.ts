// 세션에서 Ctx 를 만든다. core/domain 밖이므로 라이브러리를 쓸 수 있다.
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import type { Ctx, Role } from '@/core/domain/auth/ctx'
import { Forbidden } from '@/core/domain/errors'

export async function requireCtx(): Promise<Ctx> {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) throw new Forbidden()

  const u = session.user as { id: string; role?: string; personId?: string | null }
  return {
    userId: u.id,
    role: (u.role ?? 'USER') as Role,
    personId: u.personId ?? null,
  }
}

/**
 * 로그인하지 않았으면 `null`. **레이아웃처럼 로그인 화면도 지나는 자리**에서 쓴다 —
 * 거기서 `requireCtx()` 를 부르면 로그인 화면 자체가 500 이 된다.
 * 화면 본문은 `requireCtx()` 를 그대로 쓴다.
 */
export async function optionalCtx(): Promise<Ctx | null> {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) return null
  const u = session.user as { id: string; role?: string; personId?: string | null }
  return { userId: u.id, role: (u.role ?? 'USER') as Role, personId: u.personId ?? null }
}
