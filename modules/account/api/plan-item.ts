import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { deletePlan, updatePlan } from '../service'
import { Money } from './plans'

const Id = z.string().uuid()

const UpdateInput = z
  .object({
    version: z.number().int().min(0),
    name: z.string().trim().min(1).max(60).optional(),
    seatTotal: z.number().int().min(0).max(1_000_000).nullable().optional(),
    unitPrice: Money.nullable().optional(),
    currency: z.string().regex(/^[A-Z]{3}$/).nullable().optional(),
    order: z.number().int().min(0).max(9999).optional(),
  })
  .refine(
    (v) =>
      v.name !== undefined || v.seatTotal !== undefined || v.unitPrice !== undefined ||
      v.currency !== undefined || v.order !== undefined,
    '고칠 내용이 없습니다.',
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
