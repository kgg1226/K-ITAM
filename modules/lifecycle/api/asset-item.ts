import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { getAsset, updateAsset } from '../service'
import { AssetInput } from './assets'

const Id = z.string().uuid()
const UpdateInput = AssetInput.extend({ version: z.number().int().min(0) })

type Params = { params: Promise<{ id: string }> }

export const GET = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  return Response.json(await getAsset(ctx, Id.parse((await params).id)))
})

export const PATCH = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Id.parse((await params).id)
  await updateAsset(ctx, { id, ...UpdateInput.parse(await req.json()) })
  return new Response(null, { status: 204 })
})
