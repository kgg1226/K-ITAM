import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { getAsset, updateAsset } from '../service'
import { AssetInput } from './assets'

const Id = z.string().uuid()
// 자산번호는 수정에서만 받는다 — 직접 고치거나(assetNo) 분류를 바꿀 때 새로 받는다(reissueAssetNo).
// 길이·빈 값·둘을 함께 보낸 것은 service 가 다시 본다(03-flows "자산번호를 바꿀 때").
const UpdateInput = AssetInput.extend({
  version: z.number().int().min(0),
  assetNo: z.string().max(120).optional(),
  reissueAssetNo: z.boolean().optional(),
  noReplace: z.boolean().optional(),
})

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
