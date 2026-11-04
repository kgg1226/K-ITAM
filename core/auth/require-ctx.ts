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
