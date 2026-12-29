// 앱이 참여한 Slack 채널 목록 — 최고 관리자만, 아니면 404(03-flows 17 "발송 채널", 03-decisions 13-389 · 리뷰 R-326).
// 토큰이 주소 · 접속 기록에 남지 않게 본문으로 받는다(POST). 비우면 저장된 토큰으로 묻는다. 아무것도 저장하지 않는다.
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { listSlackChannels } from '@/core/app/notify/slack-channel'

const Input = z.object({ token: z.string().max(300).optional() })

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await listSlackChannels(ctx, Input.parse(await req.json())))
})
