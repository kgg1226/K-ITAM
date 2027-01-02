// 자산 배정 창의 받는 사람 후보(03-decisions 13-364 · 리뷰 R-280). 그 자산을 배정할 수 있는 사람만 — 판정은 service 가 한다.
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { queryText } from '@/core/domain/multi-filter'
import { handler } from '@/core/http/respond'
import { listAssignPeopleToPick } from '../service'

type Params = { params: Promise<{ id: string }> }

/** ?pick=assignable&q=<검색어> — 후보 최대 20명, 서약 기록 유무는 그 자산 기준 */
export const GET = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const p = new URL(req.url).searchParams
  z.literal('assignable').parse(p.get('pick'))
  return Response.json(await listAssignPeopleToPick(ctx, z.string().uuid().parse((await params).id), z.string().max(60).nullable().parse(queryText(p.get('q')) ?? null)))
})
