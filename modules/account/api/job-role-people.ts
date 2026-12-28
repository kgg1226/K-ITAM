// 할당 칸 "직무로 선택" 의 그 직무 재직자(03-decisions 13-367 ⑤). 권한은 할당 묶음과 같다 — 판정은 service 가 한다.
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { listJobRolePeople } from '../service'

const Id = z.string().uuid()

export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const p = new URL(req.url).searchParams
  const sw = p.get('softwareId')
  return Response.json(await listJobRolePeople(ctx, Id.parse(p.get('jobRoleId')), sw ? Id.parse(sw) : undefined))
})
