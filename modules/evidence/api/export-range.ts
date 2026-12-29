import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { fileResponse } from '@/core/http/download'
import { getExportRangeFile } from '../service'

// 형식 · 순서 · 범위는 service 가 판정한다(rules `rangeProblem` — 화면과 같은 판정). 여기서는 글자인지만 본다
const Query = z.object({ from: z.string().max(7), to: z.string().max(7) })

/**
 * 월별 묶음의 기간 다운로드(03-flows 15, 13-390 ② · 리뷰 R-331) — 절대 규칙 7 의 "내보내기" 지점(07-permissions "내려받기 지점").
 * `?from=YYYY-MM&to=YYYY-MM`. 묶음 행마다 `canReadExport` 를 본 뒤 파일을 읽는다.
 */
export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const q = new URL(req.url).searchParams
  const f = await getExportRangeFile(ctx, Query.parse({ from: q.get('from') ?? '', to: q.get('to') ?? '' }))
  return fileResponse(f.bytes, f.filename, 'application/zip')
})
