import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { adjustAccrual, listAccruals } from '../service'

const Period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)

const Query = z.object({
  contractId: zUuid.optional(),
  from: Period.optional(),
  to: Period.optional(),
})

// 보정에는 이유를 반드시 받는다. 왜 다른 달과 다른지 알 수 없으면 쓸모가 없다.
const AdjustInput = z.object({
  id: zUuid,
  amountKrw: z.string().regex(/^-?\d{1,12}$/, '원화는 정수로 적습니다.'),
  note: z.string().trim().min(1).max(500),
})

export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const p = new URL(req.url).searchParams
  const raw = Object.fromEntries([...p.entries()].filter(([, v]) => v !== ''))
  return Response.json(await listAccruals(ctx, Query.parse(raw)))
})

export const PATCH = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await adjustAccrual(ctx, AdjustInput.parse(await req.json()))
  return new Response(null, { status: 204 })
})

export { Period }
