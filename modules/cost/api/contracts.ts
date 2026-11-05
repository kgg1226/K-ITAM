import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zCurrency, zDay, zFlag, zFxRate, zMoney, zUuid } from '@/core/http/zod'
import { createContract, listContracts } from '../service'

const Cycle = z.enum(['ANNUAL', 'MONTHLY', 'ONETIME'])

const CreateInput = z.object({
  name: z.string().trim().min(1).max(120),
  vendor: z.string().trim().max(120).nullable(),
  cycle: Cycle,
  amount: zMoney,
  currency: zCurrency,
  startDate: zDay,
  endDate: zDay,
  renewDate: zDay.nullable(),
  autoRenew: z.boolean(),
  // 켜면 저장할 때 고시 환율을 찾아 채운다. 끄면 fxRate 를 직접 적는다.
  fxAuto: z.boolean().optional(),
  fxRate: zFxRate.nullable().optional(),
  fxSource: z.string().trim().max(120).nullable().optional(),
  assetIds: z.array(zUuid).max(500).optional(),
  softwareIds: z.array(zUuid).max(500).optional(),
})

const Query = z.object({
  includeArchived: zFlag.optional(),
  cycle: Cycle.optional(),
  targetId: zUuid.optional(),
  q: z.string().trim().min(1).max(120).optional(),
})


export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const p = new URL(req.url).searchParams
  const raw = Object.fromEntries([...p.entries()].filter(([, v]) => v !== ''))
  return Response.json(await listContracts(ctx, Query.parse(raw)))
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await createContract(ctx, CreateInput.parse(await req.json())), {
    status: 201,
  })
})

export { Cycle }
