import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { deleteWorkLocation, updateWorkLocation } from '../service'

const Id = z.string().uuid()

const Update = z.object({
  name: z.string().max(200),
  country: z.string().max(8),
  city: z.string().max(200).nullable().optional(),
})

type Params = { params: Promise<{ id: string }> }

export const PATCH = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  await updateWorkLocation(ctx, { id: Id.parse((await params).id), ...Update.parse(await req.json()) })
  return new Response(null, { status: 204 })
})

/** 쓰는 사람이 있으면 지우지 않고 숨긴다 — `{ archived }` 로 무엇을 했는지 돌려준다(03-flows 30) */
export const DELETE = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  return Response.json(await deleteWorkLocation(ctx, Id.parse((await params).id)))
})
