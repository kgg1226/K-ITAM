import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { recordViolationAction } from '../service'

type Params = { params: Promise<{ id: string }> }

// 값 검사(종류 · 날짜 · 해당 없음 사유)는 service 가 rules 의 `violationActionProblem` 으로 한다 — 화면 창과 같은 판정
const Input = z.object({
  action: z.string().max(40),
  actionOn: z.string().max(20),
  memo: z.string().max(400).nullish(),
})

/** 보안 위반 조치 기록(03-flows 46 "조치 기록", 리뷰 R-277) — 권한(`loss` 수정) · 기능은 service 가 본다 */
export const POST = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = zUuid.parse((await params).id)
  await recordViolationAction(ctx, id, Input.parse(await req.json()))
  return new Response(null, { status: 204 })
})
