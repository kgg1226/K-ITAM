import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { confirmEol } from '../service'

const Input = z.object({
  assetId: zUuid,
  note: z.string().trim().max(500).nullable().optional(),
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await confirmEol(ctx, Input.parse(await req.json())), { status: 201 })
})
