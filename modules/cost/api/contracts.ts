import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zCurrency, zDay, zFlag, zFxRate, zMoney, zUuid } from '@/core/http/zod'
import { createContract, listContracts } from '../service'
import { queryRecord } from '@/core/domain/multi-filter'

const Cycle = z.enum(['ANNUAL', 'MONTHLY', 'ONETIME'])

const CreateInput = z.object({
  name: z.string().trim().min(1).max(120),
  vendor: z.string().trim().max(120).nullable(),
  cycle: Cycle,
  amount: zMoney,
  currency: zCurrency,
  startDate: zDay,
  endDate: zDay,
  // 계약 개월 수(03-decisions 13-1). 비우면 날짜로 센 자동값. 상한(날짜가 걸친 달 수 · 1,200개월)은 service 가 본다 —
  // 1,200 을 넘으면 칸 이름 문구가 아니라 "계약 기간은 100년 이하로 입력하십시오." 로 알린다(13-425 ③ · 리뷰 R-382)
  months: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).optional(),
  renewDate: zDay.nullable(),
  autoRenew: z.boolean(),
  // 켜면 저장할 때 고시 환율을 찾아 채운다. 끄면 fxRate 를 직접 적는다.
  fxAuto: z.boolean().optional(),
  fxRate: zFxRate.nullable().optional(),
  fxSource: z.string().trim().max(120).nullable().optional(),
  assetIds: z.array(zUuid).max(500).optional(),
  softwareIds: z.array(zUuid).max(500).optional(),
  // 소프트웨어 id → 그 소프트웨어의 한 플랜. 없는 소프트웨어는 전체를 덮는다(03-flows 13 "플랜별 갱신일").
  planBySoftware: z.record(zUuid, zUuid).optional(),
  // 갱신 — 앞 계약(03-decisions 13-166, 리뷰 R-72). 같은 대상 · 고리 없음은 service 가 본다(409)
  previousId: zUuid.nullable().optional(),
  // 연동 계정(03-flows 38 · 13-344 · 리뷰 R-288) — AWS 계정 ID 12자리. 월 단위만 · 한 계정은 한 계약에만은 service 가 본다
  cloudAccountId: z.string().regex(/^[0-9]{12}$/).nullable().optional(),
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
  // 같은 이름이 여럿이면 첫 값, 널 문자 제거, 빈 값은 "고르지 않음"(13-425 ④ · 리뷰 R-382)
  const raw = queryRecord(p)
  return Response.json(await listContracts(ctx, Query.parse(raw)))
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await createContract(ctx, CreateInput.parse(await req.json())), {
    status: 201,
  })
})

export { Cycle }
