import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zPriceCurrency, zMoney, zUuid } from '@/core/http/zod'
import { createPlan } from '../service'

// 좌석 상한은 null 을 허용한다. 뷰어처럼 상한이 없는 플랜이 있다 — 03-flows 10.
// 0 과 null 은 뜻이 다르므로 빈 값을 0 으로 바꾸지 않는다.
// 금액·uuid 는 cost 도 같은 규칙을 쓴다. core/http/zod.ts 한 곳에서 받는다. 통화는 단가 칸이라 KRW 와 고시 통화만
// (`zPriceCurrency`, 03-decisions 13-176 ③) — 환율을 직접 적는 계약 · 결제는 세 자리 대문자(`zCurrency`) 그대로다.
const CreateInput = z.object({
  softwareId: zUuid,
  name: z.string().trim().min(1).max(60),
  seatTotal: z.number().int().min(0).max(1_000_000).nullable(),
  unitPrice: zMoney.nullable(),
  // 단가 기준(개월 수) — 고를 수 있는 값인지는 service 가 본다(core/domain/plan-price.ts). 비우면 월
  unitPriceMonths: z.number().int().min(1).max(120).nullable().optional(),
  currency: zPriceCurrency.nullable(),
  order: z.number().int().min(0).max(9999).optional(),
  // 기본 플랜의 계정을 이 플랜으로 옮긴다(리뷰 R-38, 03-decisions 13-123) — 화면이 "옮길까요?" 를 물은 뒤
  moveDefaultAccounts: z.boolean().optional(),
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await createPlan(ctx, CreateInput.parse(await req.json())), { status: 201 })
})
