import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { getFeedbackBundle } from '../service'

type Params = { params: Promise<{ id: string }> }

/** 이어진 이슈의 묶음 현황(13-131 ② · 리뷰 R-55) — 없거나 GitHub 조회가 실패하면 null. 최고 관리자만(아니면 404) */
export const GET = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  return Response.json(await getFeedbackBundle(ctx, zUuid.parse((await params).id)))
})
