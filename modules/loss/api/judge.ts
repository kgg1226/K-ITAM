import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { confirmLoss, dismissLoss } from '../service'

const Input = z.object({
  assetId: zUuid,
  action: z.enum(['CONFIRM', 'DISMISS']),
  reason: z.string().trim().min(1, '사유를 입력해야 합니다.').max(200),
  version: z.number().int().min(0),
})

/** 판정 — 확정 또는 종결(되찾음 포함). 둘 다 사유를 받는다(03-flows 8). */
export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const { action, ...rest } = Input.parse(await req.json())
  if (action === 'CONFIRM') await confirmLoss(ctx, rest)
  else await dismissLoss(ctx, rest)
  return new Response(null, { status: 204 })
})
