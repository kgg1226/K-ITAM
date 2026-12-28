import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { dismissCloudAssetLink, linkCloudAsset } from '../service'

// 클라우드 목록 대조 결과의 연결 후보(03-flows 31 · 13-313 · 리뷰 R-265) — 자원 ID 와 자산만 받는다. 후보인지는 서버가 다시 본다.
// POST 는 [연결](자산 속성 `resource_id` 를 채움), DELETE 는 "다른 자원"(그 짝을 다시 후보로 보이지 않음)
const Input = z.object({
  resourceId: z.string().min(1).max(512),
  assetId: z.string().uuid(),
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await linkCloudAsset(ctx, Input.parse(await req.json()))
  return new Response(null, { status: 204 })
})

export const DELETE = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await dismissCloudAssetLink(ctx, Input.parse(await req.json()))
  return new Response(null, { status: 204 })
})
