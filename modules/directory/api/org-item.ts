import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { confirmedOf, handler } from '@/core/http/respond'
import { deleteOrg, updateOrg } from '../service'

const Id = z.string().uuid()

const UpdateInput = z.object({
  version: z.number().int().min(0),
  name: z.string().trim().min(1).max(60).optional(),
  sortOrder: z.number().int().min(0).optional(),
  parentId: z.string().uuid().nullable().optional(),
  // 조직장(03-decisions 13-43) — 그 조직에 바로 속한 재직자 · null 이면 비움. 막는 것은 service 가 한다
  headId: z.string().uuid().nullable().optional(),
})

type Params = { params: Promise<{ id: string }> }

export const PATCH = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Id.parse((await params).id)
  await updateOrg(ctx, { id, ...UpdateInput.parse(await req.json()) })
  return new Response(null, { status: 204 })
})

export const DELETE = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  await deleteOrg(ctx, Id.parse((await params).id), { confirmed: confirmedOf(req) })
  return new Response(null, { status: 204 })
})
