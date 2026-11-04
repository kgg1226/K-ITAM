import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { deleteAttrDef, updateAttrDef } from '../service'

const UpdateInput = z.object({
  version: z.number().int().min(0),
  label: z.string().min(1).max(60).optional(),
  required: z.boolean().optional(),
  options: z.array(z.string().min(1)).nullable().optional(),
  order: z.number().int().min(0).optional(),
})

type Params = { params: Promise<{ id: string }> }

export const PATCH = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const { id } = await params
  const input = UpdateInput.parse(await req.json())
  await updateAttrDef(ctx, { id, ...input })
  return new Response(null, { status: 204 })
})

export const DELETE = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const { id } = await params
  await deleteAttrDef(ctx, id)
  return new Response(null, { status: 204 })
})
