import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { confirmAccessLocation } from '../service'
import { LOG_REVIEW_MEMO_MAX } from '../rules'

const Id = z.string().uuid()

/** 미확인 줄 확인(03-flows 30 "확인") — 로그 점검과 같은 창이 결과 · 메모를 보낸다. 확인일 · 확인자는 서버가 정한다 */
const Review = z.object({
  result: z.enum(['OK', 'ISSUE']),
  memo: z.string().max(LOG_REVIEW_MEMO_MAX + 200).default(''),
})

type Params = { params: Promise<{ id: string }> }

export const POST = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  await confirmAccessLocation(ctx, { id: Id.parse((await params).id), ...Review.parse(await req.json()) })
  return new Response(null, { status: 204 })
})
