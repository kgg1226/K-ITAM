import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zCurrency, zDay, zUuid } from '@/core/http/zod'
import { createPayment, listPayments } from '../service'

// 환불은 음수 금액으로 적는다 — 전표와 줄이 1:1 로 맞는다. 그래서 음수를 허용한다.
const Signed = z.string().regex(
  /^-?\d{1,12}(\.\d{1,2})?$/,
  '금액은 숫자로 적습니다. 환불은 앞에 - 를 붙입니다.',
)

const CreateInput = z.object({
  contractId: zUuid,
  paidAt: zDay,
  amountForeign: Signed.nullable(),
  currency: zCurrency.nullable(),
  fxRate: z.string().regex(/^\d{1,8}(\.\d{1,6})?$/).nullable(),
  fxSource: z.string().trim().max(120).nullable(),
  amountKrw: Signed,
  note: z.string().trim().max(500).nullable(),
  /** 이 결제와 묶을 월 환산의 달. */
  period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).nullable().optional(),
})

export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const contractId = zUuid.parse(new URL(req.url).searchParams.get('contractId'))
  return Response.json(await listPayments(ctx, contractId))
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await createPayment(ctx, CreateInput.parse(await req.json())), {
    status: 201,
  })
})

export { Signed }
