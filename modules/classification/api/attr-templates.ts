import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { createAttrDefsFromTemplate } from '../service'

const Input = z.object({
  classId: z.string().uuid(),
  template: z.string().trim().min(1).max(60),
  keys: z.array(z.string().regex(/^[a-z][a-z0-9_]{0,29}$/)).min(1).max(30),
})

/** 기본 속성 템플릿에서 고른 줄을 지금 분류의 속성으로 만든다(03-flows 23). 한 트랜잭션이다. */
export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const input = Input.parse(await req.json())
  return Response.json(await createAttrDefsFromTemplate(ctx, input), { status: 201 })
})
