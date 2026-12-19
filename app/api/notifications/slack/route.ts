// 관리자 설정 › 알림 · 메신저 — 종류마다 메신저 발송 켜기 · 끄기(`notify` 수정, 03-flows 17, 단계 U-6, 리뷰 R-234). 경로 · 값 이름 slack 은 메신저 선택 이전 그대로.
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { setSlackKind } from '@/core/app/notify/settings'

const Input = z.object({ kind: z.string().min(1).max(40), slack: z.boolean() })

export const PUT = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await setSlackKind(ctx, Input.parse(await req.json()))
  return new Response(null, { status: 204 })
})
