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
  // 검토자(13-318 ② · 리뷰 R-270) — 직무 분리 보완 검토만
  reviewerId: z.string().uuid().optional(),
  // 보안시스템 정책 검토(13-314 · 리뷰 R-266)만 — 자산마다의 결과. 서버가 대상 자산을 다시 읽어 맞춘다
  items: z.array(z.object({
    assetId: z.string().uuid(),
    result: z.enum(['OK', 'ISSUE']),
    memo: z.string().max(CHECK_MEMO_MAX + 200).default(''),
  })).max(2000).optional(),
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await createPeriodicCheck(ctx, Create.parse(await req.json()))
  return new Response(null, { status: 201 })
})
