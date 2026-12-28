import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zPriceCurrency, zMoney, zUuid } from '@/core/http/zod'
import { deletePlan, updatePlan } from '../service'

const Id = zUuid

const UpdateInput = z
  .object({
    version: z.number().int().min(0),
    name: z.string().trim().min(1).max(60).optional(),
    seatTotal: z.number().int().min(0).max(1_000_000).nullable().optional(),
    unitPrice: zMoney.nullable().optional(),
    unitPriceMonths: z.number().int().min(1).max(120).nullable().optional(),
    currency: zPriceCurrency.nullable().optional(),
    order: z.number().int().min(0).max(9999).optional(),
  })
  .refine(
    (v) =>
      v.name !== undefined || v.seatTotal !== undefined || v.unitPrice !== undefined ||
      v.unitPriceMonths !== undefined || v.currency !== undefined || v.order !== undefined,
    '수정할 내용이 없습니다.',
  )

type Params = { params: Promise<{ id: string }> }

export const PATCH = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Id.parse((await params).id)
  await updatePlan(ctx, { id, ...UpdateInput.parse(await req.json()) })
  return new Response(null, { status: 204 })
})

export const DELETE = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  await deletePlan(ctx, Id.parse((await params).id))
  return new Response(null, { status: 204 })
})
