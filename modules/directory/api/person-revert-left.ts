import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { revertPersonLeft } from '../service'
import { REVERT_REASON_MAX } from '../rules'

const Id = z.string().uuid()
const Input = z.object({
  version: z.number().int().min(0),
  reason: z.string().trim().min(1, '사유를 입력해야 합니다.').max(REVERT_REASON_MAX),
})

type Params = { params: Promise<{ id: string }> }

/** 퇴사 되돌리기 — 파기 전의 퇴사자를 재직으로 되돌리고 로그인 막음을 푼다(01-structure R-23). 시스템 운영자만. */
export const POST = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  await revertPersonLeft(ctx, { id: Id.parse((await params).id), ...Input.parse(await req.json()) })
  return new Response(null, { status: 204 })
})
