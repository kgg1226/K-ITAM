import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { fileResponse } from '@/core/http/download'
import { getPurchaseImportTemplate } from '../service'

/** 구매 정보 가져오기 예시 CSV(03-flows 14-2, 07-permissions "내려받기 지점"). 저장하지 않고 요청할 때마다 만든다. */
export const GET = handler(async () => {
  const ctx = await requireCtx()
  const file = await getPurchaseImportTemplate(ctx)
  return fileResponse(file.body, file.filename, 'text/csv; charset=utf-8')
})
