import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { checkAuditItem } from '../service'

const Input = z.object({ itemId: zUuid })

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await checkAuditItem(ctx, Input.parse(await req.json()))
  return new Response(null, { status: 204 })
})
