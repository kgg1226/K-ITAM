// 등록 기기 보기 · 해제(03-flows 1 "등록 기기 · 해제", 13-348 ⑤ · 리뷰 R-292). 본인 기기는 본인, 다른 사람 기기는 최고 관리자 — 아니면 404
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { clientIp } from '@/core/http/client-ip'
import { listDevicesOf, revokeDevice } from '@/core/app/access/multi-device'
import { queryText } from '@/core/domain/multi-filter'

const Revoke = z.object({ id: z.string().min(1).max(64) })

export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const user = queryText(new URL(req.url).searchParams.get('user')) ?? ctx.userId
  return Response.json(await listDevicesOf(ctx, user.slice(0, 64)))
})

export const DELETE = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const { id } = Revoke.parse(await req.json())
  return Response.json(await revokeDevice(ctx, id, clientIp(req.headers)))
})
