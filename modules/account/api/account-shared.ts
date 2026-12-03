import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { listAccessRecords, recordAccess } from '../service'
import { Uuid } from './accounts'

// 책임자를 바꾸는 길은 shared-responsible.ts 하나다 — 최고 관리자 지정 · 받는 사람의 이관 확인(명단과 함께, 단계 U-5b).

const AccessInput = z.object({
  personIds: z.array(Uuid).min(1).max(200),
})

type Params = { params: Promise<{ id: string }> }

/**
 * 시점별 접근자 기록. 현재 명단을 덮어쓰지 않으므로 같은 사람이 여러 번 나온다. 명단이 이 사람에게 숨김이면 `null` —
 * 빈 배열은 볼 수 있고 기록이 없을 때만이다(03-decisions 13-171 ②, 리뷰 R-76 다).
 */
export const GET = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  return Response.json(await listAccessRecords(ctx, Uuid.parse((await params).id)))
})

export const POST = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const accountId = Uuid.parse((await params).id)
  return Response.json(
    await recordAccess(ctx, { accountId, ...AccessInput.parse(await req.json()) }),
  )
})
