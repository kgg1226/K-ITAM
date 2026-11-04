import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { deleteClass, updateClass } from '../service'

const UpdateInput = z.object({
  version: z.number().int().min(0),
  name: z.string().min(1).max(60).optional(),
  code: z.string().min(2).max(4).optional(),
  order: z.number().int().min(0).optional(),
})

type Params = { params: Promise<{ id: string }> }

export const PATCH = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const { id } = await params
  const input = UpdateInput.parse(await req.json())
  return Response.json(await updateClass(ctx, { id, ...input }))
})

export const DELETE = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const { id } = await params
  await deleteClass(ctx, id)
  return new Response(null, { status: 204 })
})
