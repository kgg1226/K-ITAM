// 정보 공개 범위 저장(screens.md "정보 공개 범위", 07-permissions, 단계 U-4). 최고 관리자만. 바뀐 줄만 받고 사유는 필수다.
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { REASON_MAX } from '@/core/app/access/admin'
import { saveVisibility } from '@/core/app/access/visibility'

const Value = z.object({ general: z.boolean(), manager: z.boolean() }).strict()

const Save = z.object({
  changes: z.record(z.string().regex(/^[a-zA-Z]+\.[a-zA-Z]+$/).max(64), Value),
  reason: z.string().max(REASON_MAX),
  confirmPii: z.boolean().optional(),
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await saveVisibility(ctx, Save.parse(await req.json())))
})
