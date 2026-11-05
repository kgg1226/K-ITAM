import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zCurrency, zDay, zUuid } from '@/core/http/zod'
import { deletePayment, updatePayment } from '../service'
import { Signed } from './payments'

const UpdateInput = z
  .object({
    paidAt: zDay.optional(),
    amountForeign: Signed.nullable().optional(),
    currency: zCurrency.nullable().optional(),
    fxRate: z.string().regex(/^\d{1,8}(\.\d{1,6})?$/).nullable().optional(),
    fxSource: z.string().trim().max(120).nullable().optional(),
    amountKrw: Signed.optional(),
    note: z.string().trim().max(500).nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, '고칠 내용이 없습니다.')

type Params = { params: Promise<{ id: string }> }

export const PATCH = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = zUuid.parse((await params).id)
  await updatePayment(ctx, { id, ...UpdateInput.parse(await req.json()) })
  return new Response(null, { status: 204 })
})

export const DELETE = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  await deletePayment(ctx, zUuid.parse((await params).id))
  return new Response(null, { status: 204 })
})
