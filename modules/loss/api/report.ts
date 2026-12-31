import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { reportLoss } from '../service'
import type { IncidentKind } from '@/core/domain/asset/types'

import { INCIDENT_KINDS } from '../rules'

// 종류는 03-flows 8 의 다섯. 빠지면 분실(13-286 이전 화면 · 호출과 같다)
const Input = z.object({
  assetId: zUuid,
  kind: z.enum(INCIDENT_KINDS as [string, ...string[]]).optional(),
  reason: z.string().trim().min(1, '사유를 입력해야 합니다.').max(200),
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const input = Input.parse(await req.json())
  await reportLoss(ctx, { ...input, kind: input.kind as IncidentKind | undefined })
  return new Response(null, { status: 204 })
})
