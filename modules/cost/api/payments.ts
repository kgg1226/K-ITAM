import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zCurrency, zDay, zFxRate, zUuid, zWon } from '@/core/http/zod'
import { createPayment, listPayments } from '../service'

// 환불은 음수 금액으로 적는다 — 전표와 줄이 1:1 로 맞는다. 그래서 음수를 허용한다.
// 외화는 소수 두 자리까지(Decimal(14,2)), 원화는 정수만(Decimal(14,0)) 받는다.
const SignedForeign = z.string().regex(
  /^-?\d{1,12}(\.\d{1,2})?$/,
  '외화 금액은 소수점 두 자리까지 입력하십시오. 환불은 앞에 - 를 붙이십시오.',
)

const CreateInput = z.object({
  contractId: zUuid,
  paidAt: zDay,
  amountForeign: SignedForeign.nullable(),
  currency: zCurrency.nullable(),
  fxRate: zFxRate.nullable(),
  fxSource: z.string().trim().max(120).nullable(),
  amountKrw: zWon,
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

export { SignedForeign }
