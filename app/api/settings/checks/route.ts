// 정기 점검 완료 기록(03-flows 26, 03-decisions 13-249, 리뷰 R-188). 점검일 · 점검자는 서버가 정하고, 기간은 서버가 오늘로 다시 정한 대상과
// 같아야 한다. 업무마다 권한을 서버가 본다(절대 규칙 7). 로그 점검은 `/api/ip-guard/log-review` 로 남긴다(같은 `log_review`).
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { createPeriodicCheck } from '@/core/app/record/periodic-check'
import { CHECK_MEMO_MAX } from '@/core/domain/periodic-check'

const Create = z.object({
  task: z.string().max(40),
  period: z.string().regex(/^\d{4}(-\d{2}|-Q[1-4]|-H[12])?$/),
  result: z.enum(['OK', 'ISSUE']),
  memo: z.string().max(CHECK_MEMO_MAX + 200).default(''),
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await createPeriodicCheck(ctx, Create.parse(await req.json()))
  return new Response(null, { status: 201 })
})
