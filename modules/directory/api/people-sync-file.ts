import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { fileResponse } from '@/core/http/download'
import { getPeopleSyncPreviewFile } from '../service'

/** [목록 다운로드] — 이름 · 이메일 · 조직 CSV. 저장하지 않고 요청할 때마다 만든다 */
export const GET = handler(async () => {
  const ctx = await requireCtx()
  const file = await getPeopleSyncPreviewFile(ctx)
  return fileResponse(file.body, file.filename, 'text/csv; charset=utf-8')
})
