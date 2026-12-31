import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { listDrillAssets } from '../service'
import { queryText } from '@/core/domain/multi-filter'

/** 훈련 신고의 자산 후보(검색형 칸) — 검색어는 남기지 않는다. 응답은 개인 캐시에만 */
export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const q = (queryText(new URL(req.url).searchParams.get('q')) ?? '').slice(0, 100)
  return Response.json({ rows: await listDrillAssets(ctx, q) }, { headers: { 'cache-control': 'private, no-store' } })
})
