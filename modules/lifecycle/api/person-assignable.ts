// 임직원 상세 [자산 할당] 의 후보(03-decisions 13-394 ① · 리뷰 R-339). 읽기 api 하나 — 조건 · 권한 판정은 service 가 한다.
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { listAssignableAssets } from '../service'
import { queryText } from '@/core/domain/multi-filter'

type Params = { params: Promise<{ id: string }> }

/** ?q=<검색어> — 자산번호 순 최대 20줄과 전체 건수. 권한이 없거나 퇴사한 사람이면 0건 */
export const GET = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const q = z.string().max(60).nullable().parse(queryText(new URL(req.url).searchParams.get('q')) ?? null)
  return Response.json(await listAssignableAssets(ctx, z.string().uuid().parse((await params).id), q))
})
