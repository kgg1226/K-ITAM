import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { createClass, listClassTree } from '../service'

// 형식은 여기서 막는다. 룰북 03 의 표에서 입력 오류는 400 이다.
const CreateInput = z.object({
  parentId: z.string().uuid().nullable(),
  name: z.string().trim().min(1).max(60),
  code: z.string().regex(/^[A-Z]{2,4}$/, '코드는 영문 대문자 2~4자'),
})

export const GET = handler(async () => {
  const ctx = await requireCtx()
  return Response.json(await listClassTree(ctx))
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const input = CreateInput.parse(await req.json())
  return Response.json(await createClass(ctx, input), { status: 201 })
})
