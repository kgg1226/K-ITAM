import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { getFeedbackIssuePreview } from '../service'

type Params = { params: Promise<{ id: string }> }

/** Git 작업 미리보기 — 서버가 거른 제목 · 본문과 가린 곳의 수(03-decisions 13-111). 저장하지 않는다 */
export const POST = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  return Response.json(await getFeedbackIssuePreview(ctx, zUuid.parse((await params).id)))
})
