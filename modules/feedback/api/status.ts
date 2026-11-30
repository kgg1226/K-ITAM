import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { updateFeedbackStatus } from '../service'
import { FEEDBACK_STATUSES, LIMITS } from '../rules'

type Params = { params: Promise<{ id: string }> }

const Input = z.object({
  version: z.number().int().min(0),
  status: z.enum(FEEDBACK_STATUSES),
  rejectReason: z.string().max(LIMITS.rejectReason * 2).nullable().optional(),
})

/** 상태 바꾸기 — 최고 관리자만(아니면 404). 반려는 사유 필수(03-decisions 13-113) */
export const PATCH = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = zUuid.parse((await params).id)
  const i = Input.parse(await req.json())
  return Response.json(await updateFeedbackStatus(ctx, { id, version: i.version, status: i.status, rejectReason: i.rejectReason ?? null }))
})
