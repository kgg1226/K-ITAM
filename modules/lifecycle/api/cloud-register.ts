import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { CLOUD_REGISTER_MAX, registerCloudAssets } from '../service'

// 클라우드 목록 대조 결과의 "일괄 등록"(13-280 ① · 리뷰 R-233) — 분류와 고른 자원 ID 만 받는다. 자원 값은 서버가 마지막 목록에서 읽는다
const Input = z.object({
  classId: z.string().uuid(),
  resourceIds: z.array(z.string().min(1).max(512)).min(1).max(CLOUD_REGISTER_MAX),
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const r = await registerCloudAssets(ctx, Input.parse(await req.json()))
  return Response.json(r)
})
