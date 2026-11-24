// Slack 시험 발송 — 고정 문구를 그 자리에서 보낸다(`notify` 수정, 03-flows 17, 05-questions U6-3). 이름 · 이메일 · IP 없음.
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { sendSlackTest } from '@/core/app/notify/settings'

export const POST = handler(async () => {
  const ctx = await requireCtx()
  await sendSlackTest(ctx)
  return new Response(null, { status: 204 })
})
