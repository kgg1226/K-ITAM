// 메신저 칸 저장 — `notify` 수정(03-decisions 13-281, 03-flows 17, 리뷰 R-234). Slack · Microsoft Teams · Google Chat · 사용 안 함.
// 바꾸면 넣어 둔 웹훅 주소를 지운다. 돌려주는 값은 연결 상태뿐이다 — 주소는 싣지 않는다(절대 규칙 2).
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { confirmedOf, handler } from '@/core/http/respond'
import { saveMessenger } from '@/core/app/notify/settings'

const Input = z.object({ messenger: z.enum(['NONE', 'SLACK', 'TEAMS', 'GOOGLE_CHAT']) })

export const PUT = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await saveMessenger(ctx, Input.parse(await req.json()).messenger, { confirmed: confirmedOf(req) }))
})
