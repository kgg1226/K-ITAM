import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { getRevertPlan, revertImport } from '../service'

type Params = { params: Promise<{ id: string }> }
const Input = z.object({ version: z.number().int().min(0) })

/** 확인 팝업에 보일 계획 — 되돌릴 자산과 건너뛸 자산. */
export const GET = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  return Response.json(await getRevertPlan(ctx, zUuid.parse((await params).id)))
})

export const POST = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  return Response.json(await revertImport(ctx, { batchId: zUuid.parse((await params).id), ...Input.parse(await req.json()) }))
})
