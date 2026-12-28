import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zCurrency, zDay } from '@/core/http/zod'
import { getFxPreview } from '../service'

/** 계약 등록 · 수정 화면의 환율 태그 "기준일 · 값"(리뷰 R-305) — `?currency=USD&on=YYYY-MM-DD`. 저장 때와 같은 고시 찾기 */
export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const q = new URL(req.url).searchParams
  return Response.json(await getFxPreview(ctx, zCurrency.parse(q.get('currency')), zDay.parse(q.get('on'))))
})
