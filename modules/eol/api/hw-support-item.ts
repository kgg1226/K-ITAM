import { requireCtx } from '@/core/auth/require-ctx'
import { confirmedOf, handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { deleteHwSupport } from '../service'

type Params = { params: Promise<{ id: string }> }

export const DELETE = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  await deleteHwSupport(ctx, zUuid.parse((await params).id), { confirmed: confirmedOf(req) })
  return new Response(null, { status: 204 })
})
