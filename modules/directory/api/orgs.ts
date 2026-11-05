import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { createOrg, listOrgTree } from '../service'

const CreateInput = z.object({
  parentId: z.string().uuid().nullable(),
  name: z.string().trim().min(1).max(60),
})

export const GET = handler(async () => {
  const ctx = await requireCtx()
  return Response.json(await listOrgTree(ctx))
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await createOrg(ctx, CreateInput.parse(await req.json()))
  return new Response(null, { status: 201 })
})
