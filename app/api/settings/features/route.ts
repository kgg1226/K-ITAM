// 기능 켜고 끄기 저장(03-flows 37, 03-decisions 13-341 · 리뷰 R-287) — 최고 관리자만. 아니면 404. 기능 · 의존 · 사유는 service 가 본다
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { saveFeature } from '@/core/app/settings/features'

const Input = z.object({ id: z.string().max(64), on: z.boolean(), reason: z.string().max(1000) })

export const PUT = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await saveFeature(ctx, Input.parse(await req.json())))
})
