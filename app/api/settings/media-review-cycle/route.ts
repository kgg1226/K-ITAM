// 보조저장매체 실태 점검 주기 저장(03-decisions 13-255, 리뷰 R-193) — 최고 관리자만. 아니면 404
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { MEDIA_REVIEW_CYCLES } from '@/core/domain/periodic-check'
import { updateMediaReviewCycle } from '@/core/app/settings/media-cycle'

const Input = z.object({ cycle: z.enum(MEDIA_REVIEW_CYCLES) })

export const PUT = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await updateMediaReviewCycle(ctx, Input.parse(await req.json()).cycle))
})
