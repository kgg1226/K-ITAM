// 서버 · 네트워크 작업 기록(03-flows 45, 03-decisions 13-324 · 리뷰 R-276) — POST /api/lifecycle/site-work
// 자산 상세 ⋯ 와 목록 일괄이 같은 곳에 보낸다(자산 id 여럿). 권한은 자산마다 수정 — service 가 `requireWriteOf` 로 본다.
// 기능 `site-work` 가 꺼지면 요청 입구가 404 로 돌린다(core/domain/features).
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { SITE_WORK_CONTENT_MAX, SITE_WORK_MAX_ASSETS, SITE_WORK_VENDOR_MAX } from '../rules'
import { recordSiteWork } from '../service'

// 본문 크기만 막는다 — 칸 판정과 한국어 까닭은 service 의 siteWorkProblem 이 낸다
const Input = z.object({
  ids: z.array(z.string().uuid()).min(1).max(SITE_WORK_MAX_ASSETS),
  workedOn: z.string().max(10),
  kind: z.string().max(10),
  workerType: z.string().max(10),
  workerId: z.string().uuid().nullish(),
  vendor: z.string().max(SITE_WORK_VENDOR_MAX * 5).nullish(),
  approverId: z.string().uuid(),
  content: z.string().max(SITE_WORK_CONTENT_MAX * 5).nullish(),
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const input = Input.parse(await req.json())
  return Response.json(await recordSiteWork(ctx, input))
})
