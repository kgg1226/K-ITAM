// 알림함의 읽음 표시(03-flows 17 "읽음"). 고른 줄 또는 안 읽은 내 줄 전부. 늘 자기 줄만 고친다(절대 규칙 7).
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { markInboxRead } from '@/core/app/notify/inbox'

const Input = z.union([
  z.object({ ids: z.array(zUuid).min(1).max(200) }),
  z.object({ all: z.literal(true) }),
])

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await markInboxRead(ctx, Input.parse(await req.json())))
})
