// Slack 발송 채널 저장 · 지우기 — 최고 관리자만, 아니면 404(03-flows 17 "발송 채널", 03-decisions 13-389 · 리뷰 R-326).
// 돌려주는 값은 연결 상태(채널 이름 · 토큰 끝 네 자리)뿐이다 — 토큰은 싣지 않는다(절대 규칙 2).
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { confirmedOf, handler } from '@/core/http/respond'
import { getMessengerStatus } from '@/core/app/notify/settings'
import { deleteSlackChannel, saveSlackChannel } from '@/core/app/notify/slack-channel'

const Input = z.object({ token: z.string().max(300).optional(), channelId: z.string().min(1).max(64) })

export const PUT = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await saveSlackChannel(ctx, Input.parse(await req.json()))
  return Response.json(await getMessengerStatus(ctx))
})

export const DELETE = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await deleteSlackChannel(ctx, { confirmed: confirmedOf(req) })
  return Response.json(await getMessengerStatus(ctx))
})
