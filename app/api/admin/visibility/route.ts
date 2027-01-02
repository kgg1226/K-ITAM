// 정보 공개 범위 저장(screens.md "정보 공개 범위", 07-permissions, 단계 U-4). 최고 관리자만. 바뀐 줄만 받고 사유는 필수다.
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { REASON_MAX } from '@/core/app/access/admin'
import { saveVisibility } from '@/core/app/access/visibility'

// `reader` 는 조회 권한이 있는 사람에게도 숨길 수 있는 줄만 보낸다(07-permissions). 다른 줄이 보내면 service 가 저장하지 않는다
const Value = z.object({ general: z.boolean(), manager: z.boolean(), reader: z.boolean().optional() }).strict()

const Save = z.object({
  changes: z.record(z.string().regex(/^[a-zA-Z]+\.[a-zA-Z]+$/).max(64), Value),
  reason: z.string().max(REASON_MAX),
  confirmPii: z.boolean().optional(),
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await saveVisibility(ctx, Save.parse(await req.json())))
})
