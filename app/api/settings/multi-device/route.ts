// 멀티 디바이스 켜고 끄기(03-flows 1 "켜고 끄기", 13-348 ② · 리뷰 R-292) — 접속 보안 수정 권한만. 아니면 404. 켜기 조건 · 사유는 service 가 본다
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { updateMultiDevice } from '@/core/app/access/multi-device'

const Input = z.object({ on: z.boolean(), reason: z.string().max(1000), deviceKeyId: z.string().max(64).nullable().optional() })

export const PUT = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await updateMultiDevice(ctx, Input.parse(await req.json())))
})
