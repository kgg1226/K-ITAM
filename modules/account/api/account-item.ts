import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { releaseAccount, updateAccount } from '../service'
import { Uuid } from './accounts'

const UpdateInput = z
  .object({
    version: z.number().int().min(0),
    planId: Uuid.nullable().optional(),
    isAdmin: z.boolean().optional(),
    consumesSeat: z.boolean().optional(),
    loginId: z.string().trim().max(120).nullable().optional(),
    // 해제는 DELETE 로 받는다. 여기서 RELEASED 를 쓰지 않는다.
    status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  })
  .refine(
    (v) =>
      v.planId !== undefined || v.isAdmin !== undefined || v.consumesSeat !== undefined ||
      v.loginId !== undefined || v.status !== undefined,
    '수정할 내용이 없습니다.',
  )

const Release = z.object({ version: z.number().int().min(0) })

type Params = { params: Promise<{ id: string }> }

export const PATCH = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Uuid.parse((await params).id)
  return Response.json(await updateAccount(ctx, { id, ...UpdateInput.parse(await req.json()) }))
})

export const DELETE = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Uuid.parse((await params).id)
  // 행을 지우지 않고 해제 상태로 둔다. 누가 언제 썼는지가 남아야 한다.
  await releaseAccount(ctx, { id, ...Release.parse(await req.json()) })
  return new Response(null, { status: 204 })
})
