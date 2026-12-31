import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zFlag, zUuid } from '@/core/http/zod'
import { assignAccount, listAccounts } from '../service'
import { queryRecord } from '@/core/domain/multi-filter'

const Uuid = zUuid

const AssignInput = z.object({
  softwareId: Uuid,
  planId: Uuid.nullable(),
  personId: Uuid.nullable(),
  isAdmin: z.boolean(),
  consumesSeat: z.boolean(),
  isShared: z.boolean(),
  sharedAccountResponsibleId: Uuid.nullable(),
  loginId: z.string().trim().max(120).nullable(),
  /** 공용계정이면 접근 가능자 명단. 비어 있으면 service 가 거부한다. */
  access: z.array(Uuid).max(200).optional(),
})

const Query = z.object({
  softwareId: Uuid.optional(),
  personId: Uuid.optional(),
  planId: Uuid.optional(),
  // 공용계정 화면이 서버에서 공용계정만 받을 수 있게 둔다.
  isShared: zFlag.optional(),
  status: z.enum(['ACTIVE', 'SUSPENDED', 'RELEASED']).optional(),
  includeReleased: zFlag.optional(),
})

export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const p = new URL(req.url).searchParams
  // 같은 이름이 여럿이면 첫 값, 널 문자 제거, 빈 값은 "고르지 않음"(13-425 ④ · 리뷰 R-382)
  const raw = queryRecord(p)
  return Response.json(await listAccounts(ctx, Query.parse(raw)))
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  // 시트 상한을 넘게 되면 service 가 409 로 거절한다(03-flows 10 "넘는 할당은 막는다", 13-223)
  return Response.json(await assignAccount(ctx, AssignInput.parse(await req.json())), {
    status: 201,
  })
})

export { Uuid }
