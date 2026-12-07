import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { updateAssetNoReplace } from '../service'

const Id = z.string().uuid()
// 자산 상세 "끝나는 날" 의 교체 안 함 체크(리뷰 R-99) — 고친 자산의 version 과 새 값만 받는다
const Input = z.object({ version: z.number().int().min(0), noReplace: z.boolean() })

type Params = { params: Promise<{ id: string }> }

export const PUT = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Id.parse((await params).id)
  await updateAssetNoReplace(ctx, { id, ...Input.parse(await req.json()) })
  return new Response(null, { status: 204 })
})
