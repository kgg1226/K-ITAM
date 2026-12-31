import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zCurrency, zDay, zFxRate, zMoney, zUuid } from '@/core/http/zod'
import { deleteContract, getContract, updateContract } from '../service'
import { Cycle } from './contracts'

const UpdateInput = z
  .object({
    version: z.number().int().min(0),
    name: z.string().trim().min(1).max(120).optional(),
    vendor: z.string().trim().max(120).nullable().optional(),
    cycle: Cycle.optional(),
    amount: zMoney.optional(),
    currency: zCurrency.optional(),
    startDate: zDay.optional(),
    endDate: zDay.optional(),
    months: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).optional(),
    renewDate: zDay.nullable().optional(),
    autoRenew: z.boolean().optional(),
    fxAuto: z.boolean().optional(),
    fxRate: zFxRate.nullable().optional(),
    fxSource: z.string().trim().max(120).nullable().optional(),
    assetIds: z.array(zUuid).max(500).optional(),
    softwareIds: z.array(zUuid).max(500).optional(),
    // 소프트웨어 id → 그 소프트웨어의 한 플랜. 없는 소프트웨어는 전체를 덮는다(03-flows 13 "플랜별 갱신일").
    planBySoftware: z.record(zUuid, zUuid).optional(),
    // 이전 계약(R-72) — null 이면 사슬에서 뺀다. 보내지 않으면 그대로
    previousId: zUuid.nullable().optional(),
    // 연동 계정(리뷰 R-288) — null 이면 연동을 끊는다. 보내지 않으면 그대로
    cloudAccountId: z.string().regex(/^[0-9]{12}$/).nullable().optional(),
  })
  .refine(
    (v) => Object.keys(v).some((k) => k !== 'version'),
    '수정할 내용이 없습니다.',
  )

type Params = { params: Promise<{ id: string }> }

export const GET = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  return Response.json(await getContract(ctx, zUuid.parse((await params).id)))
})

export const PATCH = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = zUuid.parse((await params).id)
  await updateContract(ctx, { id, ...UpdateInput.parse(await req.json()) })
  return new Response(null, { status: 204 })
})

export const DELETE = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  // 결제가 있으면 막힌다. 그때는 해지를 쓴다 — 03-flows 12.
  await deleteContract(ctx, zUuid.parse((await params).id))
  return new Response(null, { status: 204 })
})
