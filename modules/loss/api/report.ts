import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { reportLoss } from '../service'

const Input = z.object({ assetId: zUuid, reason: z.string().trim().min(1, '사유를 적어야 합니다.').max(200) })

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await reportLoss(ctx, Input.parse(await req.json()))
  return new Response(null, { status: 204 })
})
