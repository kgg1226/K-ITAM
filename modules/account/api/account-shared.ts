import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { listAccessRecords, recordAccess, updateSharedAccountResponsible } from '../service'
import { Uuid } from './accounts'

// 책임자를 바꿀 때는 명단을 함께 받는다 — 03-flows 11. 명단 없이 저장되는 길을 두지 않는다.
const ResponsibleInput = z.object({
  version: z.number().int().min(0),
  sharedAccountResponsibleId: Uuid,
  access: z.array(Uuid).min(1).max(200),
})

const AccessInput = z.object({
  personIds: z.array(Uuid).min(1).max(200),
})

type Params = { params: Promise<{ id: string }> }

/** 시점별 접근자 기록. 현재 명단을 덮어쓰지 않으므로 같은 사람이 여러 번 나온다. */
export const GET = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  return Response.json(await listAccessRecords(ctx, Uuid.parse((await params).id)))
})

export const PATCH = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Uuid.parse((await params).id)
  await updateSharedAccountResponsible(ctx, { id, ...ResponsibleInput.parse(await req.json()) })
  return new Response(null, { status: 204 })
})

export const POST = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const accountId = Uuid.parse((await params).id)
  return Response.json(
    await recordAccess(ctx, { accountId, ...AccessInput.parse(await req.json()) }),
  )
})
