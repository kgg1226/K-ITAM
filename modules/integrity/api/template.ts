import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { fileResponse } from '@/core/http/download'
import { getImportTemplate } from '../service'

/**
 * 예시 CSV 받기(03-flows 14 "예시 파일", 07-permissions "내려받기 지점"). `?class=<분류 id>` 를 고른 순서대로 여럿 받는다.
 * 파일은 저장하지 않고 요청할 때마다 만든다.
 */
export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const file = await getImportTemplate(ctx, new URL(req.url).searchParams.getAll('class'))
  return fileResponse(file.body, file.filename, 'text/csv; charset=utf-8')
})
