// 기기 등록 코드 발급(03-flows 1 "새 기기 등록", 13-348 ④ · 리뷰 R-292) — 최고 관리자만. 아니면 404. 원문은 이 응답에만 실린다
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { issueDeviceCode } from '@/core/app/access/multi-device'

const Input = z.object({ userId: z.string().min(1).max(64) })

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await issueDeviceCode(ctx, Input.parse(await req.json()).userId))
})
