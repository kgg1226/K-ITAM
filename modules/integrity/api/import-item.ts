import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { applyImport, discardImport, getImportPreview } from '../service'

type Params = { params: Promise<{ id: string }> }
const Input = z.object({ action: z.enum(['apply', 'discard']), version: z.number().int().min(0) })

export const GET = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  return Response.json(await getImportPreview(ctx, zUuid.parse((await params).id)))
})

/** 적용 또는 버리기. */
export const POST = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const batchId = zUuid.parse((await params).id)
  const { action, version } = Input.parse(await req.json())
  if (action === 'apply') return Response.json(await applyImport(ctx, { batchId, version }))
  await discardImport(ctx, { batchId, version })
  return new Response(null, { status: 204 })
})
