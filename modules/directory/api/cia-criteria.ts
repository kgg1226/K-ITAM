import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { updateCiaCriteria } from '../service'
import { CRITERIA_MAX } from '../rules'

// 칸 길이 · 빈 칸은 service 가 칸 이름과 함께 다시 본다(rules.checkCriteria). 여기서는 모양과 상한만 막는다.
const Cell = z.string().max(CRITERIA_MAX * 2)
const Col = z.object({ meaning: Cell, '3': Cell, '2': Cell, '1': Cell })
const Input = z.object({ criteria: z.object({ c: Col, i: Col, a: Col }) })

/** CIA 점수 기준 문구 저장(03-decisions 7-7, 단계 U-8) — `job_grade` 수정. 바뀐 것이 없으면 `changed: false` */
export const PUT = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await updateCiaCriteria(ctx, Input.parse(await req.json()).criteria))
})
