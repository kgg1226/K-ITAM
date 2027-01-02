import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { confirmedOf, handler } from '@/core/http/respond'
import { deleteJobRole, updateJobRole } from '../service'

const Id = z.string().uuid()
const Grade = z.union([z.literal(1), z.literal(2), z.literal(3)])

const UpdateInput = z.object({
  version: z.number().int().min(0),
  name: z.string().trim().min(1).max(60).optional(),
  cia: z.object({ c: Grade, i: Grade, a: Grade }).optional(),
  order: z.number().int().min(0).optional(),
})

type Params = { params: Promise<{ id: string }> }

export const PATCH = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Id.parse((await params).id)
  // 등급이 바뀌면 함께 갱신한 자산 수를 돌려준다. 화면이 그 수를 보여준다.
  const result = await updateJobRole(ctx, { id, ...UpdateInput.parse(await req.json()) })
  return Response.json(result)
})

export const DELETE = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  await deleteJobRole(ctx, Id.parse((await params).id), { confirmed: confirmedOf(req) })
  return new Response(null, { status: 204 })
})
