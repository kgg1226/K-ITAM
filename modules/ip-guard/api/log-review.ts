import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { createLogReview, getLogReview } from '../service'
import { LOG_REVIEW_MEMO_MAX } from '../rules'

/** 로그 점검 기록(03-flows 25, 리뷰 R-177). 대상 달 · 점검일 · 점검자는 서버가 정한다 — 본문은 결과와 메모뿐이다. */
const Create = z.object({
  result: z.enum(['OK', 'ISSUE']),
  memo: z.string().max(LOG_REVIEW_MEMO_MAX + 200).default(''),
})

export const GET = handler(async () => {
  const ctx = await requireCtx()
  return Response.json(await getLogReview(ctx))
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await createLogReview(ctx, Create.parse(await req.json()))
  return new Response(null, { status: 201 })
})
