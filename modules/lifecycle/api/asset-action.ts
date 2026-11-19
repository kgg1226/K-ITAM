import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { runAction } from '../service'

const Id = z.string().uuid()

// 동작마다 필요한 값이 다르므로 갈라 받는다.
const ActionInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('ASSIGN'), holderId: z.string().uuid() }),
  z.object({ action: z.literal('RETURN') }),
  z.object({ action: z.literal('WIPE_DONE') }),
  z.object({ action: z.literal('REPAIR_IN') }),
  z.object({ action: z.literal('REPAIR_OUT'), repairTo: z.enum(['IN_USE', 'WIPE_REQUIRED']) }),
  z.object({ action: z.literal('DISPOSE') }),
])

type Params = { params: Promise<{ id: string }> }

export const POST = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Id.parse((await params).id)
  const input = ActionInput.parse(await req.json())
  await runAction(ctx, { id, ...input })
  return new Response(null, { status: 204 })
})
