import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { fileResponse } from '@/core/http/download'
import { getAccessImportTemplate } from '../service'

/**
 * 원격 접속 기록 가져오기의 예시 CSV(03-flows 30 "가져오기", 리뷰 R-235) — 자산 가져오기 예시 파일과 같은 꼴. 권한은 service 가 본다(없으면 404).
 * 지어낸 값뿐이고 저장하지 않는다.
 */
export const GET = handler(async () => {
  const ctx = await requireCtx()
  const file = getAccessImportTemplate(ctx)
  return fileResponse(file.body, file.filename, 'text/csv; charset=utf-8')
})
