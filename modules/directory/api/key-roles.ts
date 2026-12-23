import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { fileResponse } from '@/core/http/download'
import { getKeyRoleListFile } from '../service'

/** 주요 직무자 명단 CSV(03-flows 26 "주요 직무자 재검토 줄", 07-permissions "내려받기 지점"). 저장하지 않고 요청할 때마다 만든다. */
export const GET = handler(async () => {
  const ctx = await requireCtx()
  const file = await getKeyRoleListFile(ctx)
  return fileResponse(file.body, file.filename, 'text/csv; charset=utf-8')
})
