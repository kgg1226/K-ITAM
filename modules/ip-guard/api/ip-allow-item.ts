import { headers } from 'next/headers'
import { requireCtx } from '@/core/auth/require-ctx'
import { confirmedOf, handler } from '@/core/http/respond'
import { clientIp } from '@/core/http/client-ip'
import { zUuid } from '@/core/http/zod'
import { deleteIpAllow } from '../service'

type Params = { params: Promise<{ id: string }> }

export const DELETE = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  await deleteIpAllow(ctx, zUuid.parse((await params).id), clientIp(await headers()), { confirmed: confirmedOf(req) })
  return new Response(null, { status: 204 })
})
