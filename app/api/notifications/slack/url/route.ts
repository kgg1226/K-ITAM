// "Slack 주소" 칸 저장 — `notify` 수정(03-decisions 13-147, 03-flows 17, 리뷰 R-62). 빈 값은 지우기.
// 돌려주는 값은 연결 상태(어디서 온 주소인지 · 끝 네 자리)뿐이다 — 주소는 싣지 않는다(절대 규칙 2).
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { saveSlackUrl } from '@/core/app/notify/settings'

const Input = z.object({ url: z.string().max(500) })

export const PUT = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await saveSlackUrl(ctx, Input.parse(await req.json()).url))
})
