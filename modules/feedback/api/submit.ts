import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { createFeedback } from '../service'
import { FEEDBACK_KINDS, LIMITS } from '../rules'

// 길이는 service 가 다듬은 뒤 다시 본다 — 여기서는 터무니없는 크기만 막는다(앞뒤 빈칸이 있을 수 있다)
const Input = z.object({
  kind: z.enum(FEEDBACK_KINDS),
  title: z.string().max(LIMITS.title * 2),
  happened: z.string().max(LIMITS.body * 2),
  expected: z.string().max(LIMITS.body * 2).nullable().optional(),
  screenPath: z.string().max(2000).nullable().optional(),
})

/** 의견 보내기 — 로그인한 누구나(03-flows 24). 본문은 로그에 남기지 않는다 */
export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const i = Input.parse(await req.json())
  return Response.json(
    await createFeedback(ctx, { kind: i.kind, title: i.title, happened: i.happened, expected: i.expected ?? null, screenPath: i.screenPath ?? null }),
    { status: 201 },
  )
})
