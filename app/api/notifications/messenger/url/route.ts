// "웹훅 주소" 칸 저장 — `notify` 수정(03-decisions 13-147 · 13-281, 03-flows 17, 리뷰 R-62 · R-234). 빈 값은 지우기.
// 받는 꼴은 선택한 메신저마다 다르다(core/domain/notify/messenger). Teams Workflows 주소는 서명이 붙어 길어 2000자까지 받는다.
// 돌려주는 값은 연결 상태(어디서 온 주소인지 · 끝 네 자리)뿐이다 — 주소는 싣지 않는다(절대 규칙 2).
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { confirmedOf, handler } from '@/core/http/respond'
import { saveWebhookUrl } from '@/core/app/notify/settings'

const Input = z.object({ url: z.string().max(2000) })

export const PUT = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await saveWebhookUrl(ctx, Input.parse(await req.json()).url, { confirmed: confirmedOf(req) }))
})
