import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { createClass, listClassTree } from '../service'

const CreateInput = z.object({
  parentId: z.string().uuid().nullable(),
  name: z.string().min(1).max(60),
  code: z.string().min(2).max(4),
})

export const GET = handler(async () => {
  const ctx = await requireCtx()
  return Response.json(await listClassTree(ctx))
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const input = CreateInput.parse(await req.json())
  return Response.json(await createClass(ctx, input), { status: 201 })
})
