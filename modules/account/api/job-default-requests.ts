// 직무 기본 라이선스 자동 요청 켜기 · 끄기(관리자 설정 › 라이선스, 05-questions U8-2 (나)). `software` 수정 — 판정은 service 가 한다.
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { updateJobDefaultRequests } from '../service'

const Input = z.object({ on: z.boolean() })

export const PUT = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await updateJobDefaultRequests(ctx, Input.parse(await req.json()).on))
})
