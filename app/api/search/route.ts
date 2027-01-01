import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { searchOf } from '@/core/slots'
import { queryText } from '@/core/domain/multi-filter'

/**
 * 전체 검색(screens "전체 검색", step-U U-10). 묶음마다 그 목록의 조회 권한 · 공개 범위로 거른다(`searchOf`). 두 글자에 못 미치면
 * 빈 목록. **검색어는 로그에도 저장소에도 남기지 않는다** — 응답도 개인 캐시에만.
 */
export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const groups = await searchOf(ctx, queryText(new URL(req.url).searchParams.get('q')))
  return Response.json(groups, { headers: { 'cache-control': 'private, no-store' } })
})
