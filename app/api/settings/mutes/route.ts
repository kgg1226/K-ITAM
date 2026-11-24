// 일반 설정 › 받을 알림 — 끄기 · 켜기(screens.md, 03-decisions 7-4, 단계 U-6). 늘 자기 설정만 고친다.
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { setNotificationMute } from '@/core/app/settings/prefs'

const Input = z.object({ kind: z.string().min(1).max(40), muted: z.boolean() })

export const PUT = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await setNotificationMute(ctx, Input.parse(await req.json()))
  return new Response(null, { status: 204 })
})
