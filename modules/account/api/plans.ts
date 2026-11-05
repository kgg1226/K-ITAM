import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { createPlan } from '../service'

// 좌석 상한은 null 을 허용한다. 뷰어처럼 상한이 없는 플랜이 있다 — 03-flows 10.
// 0 과 null 은 뜻이 다르므로 빈 값을 0 으로 바꾸지 않는다.
const Money = z.string().regex(/^\d+(\.\d{1,2})?$/, '금액은 숫자로 적습니다.')

const CreateInput = z.object({
  softwareId: z.string().uuid(),
  name: z.string().trim().min(1).max(60),
  seatTotal: z.number().int().min(0).max(1_000_000).nullable(),
  unitPrice: Money.nullable(),
  currency: z.string().regex(/^[A-Z]{3}$/).nullable(),
  order: z.number().int().min(0).max(9999).optional(),
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await createPlan(ctx, CreateInput.parse(await req.json())), { status: 201 })
})

export { Money }
