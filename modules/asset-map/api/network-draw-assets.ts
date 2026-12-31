import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { listNetworkDrawAssets } from '../service'
import { queryText } from '@/core/domain/multi-filter'

// 길이는 service 가 자른다. 여기서는 글자인지만 본다
const Query = z.object({ q: z.string().max(200) })

/**
 * 구성도 그리기의 자산 후보 검색(03-flows 48 · 리뷰 R-328) — 후보가 상한을 넘을 때 화면의 검색 칸이 부른다. `?q=`.
 * 권한은 그리기 화면과 같은 `canManageNetworkMap`(service).
 */
export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const { q } = Query.parse({ q: queryText(new URL(req.url).searchParams.get('q')) ?? '' })
  return Response.json(await listNetworkDrawAssets(ctx, q))
})
