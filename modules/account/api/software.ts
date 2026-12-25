import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zPriceCurrency, zMoney } from '@/core/http/zod'
import { createSoftware, listSoftware } from '../service'

const SwType = z.enum(['SAAS', 'INTERNAL', 'PACKAGE'])

const CreateInput = z.object({
  name: z.string().trim().min(1).max(120),
  vendor: z.string().trim().max(120).nullable(),
  type: SwType,
  note: z.string().trim().max(2000).nullable(),
  companyWide: z.boolean().optional(),
  // 기본 플랜의 좌석 상한 · 단가(리뷰 R-38, 03-decisions 13-123) — 칸 규칙은 플랜 추가와 같다(plans.ts)
  defaultPlan: z.object({
    seatTotal: z.number().int().min(0).max(1_000_000).nullable(),
    unitPrice: zMoney.nullable(),
    unitPriceMonths: z.number().int().min(1).max(120).nullable().optional(),
    currency: zPriceCurrency.nullable(),
  }).optional(),
  // 원장에 없는 앱의 "새로 등록"(03-flows 47 · 리뷰 R-301) — 같은 트랜잭션에서 잇는다
  unlistedApp: z.object({ provider: z.literal('MICROSOFT'), appKey: z.string().min(1).max(64) }).optional(),
})

// 질의도 검증한다. 걸러내지 않으면 엉뚱한 값이 Prisma 까지 내려가 500 이 된다.
const Query = z.object({
  type: SwType.optional(),
  q: z.string().trim().min(1).max(120).optional(),
})

export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const p = new URL(req.url).searchParams
  const raw = Object.fromEntries([...p.entries()].filter(([, v]) => v !== ''))
  return Response.json(await listSoftware(ctx, Query.parse(raw)))
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await createSoftware(ctx, CreateInput.parse(await req.json())), {
    status: 201,
  })
})

export { CreateInput as SoftwareCreateInput, SwType }
