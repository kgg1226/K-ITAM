// 관리자 설정 › 알림 · Slack 의 "저장" 한 번 — 받는 계정 · Slack 발송을 여러 종류 함께(`notify` 수정, 03-decisions ⑩ S-13,
// 03-flows 17, 단계 U-12h). 판정 · 따지기 · 한 트랜잭션은 service 가 한다.
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { saveNotifySettings } from '@/core/app/notify/settings'

// 알림 종류는 13가지다 — 한 번에 그보다 많이 올 일이 없어 넉넉히 막는다.
const Input = z.object({
  receivers: z
    .array(
      z.object({
        kind: z.string().min(1).max(40),
        // user.id 는 Better Auth 가 만든 문자열이라 uuid 로 묶지 않는다.
        userIds: z.array(z.string().min(1).max(64)).max(100),
      }),
    )
    .max(40),
  slack: z.array(z.object({ kind: z.string().min(1).max(40), slack: z.boolean() })).max(40),
})

export const PUT = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await saveNotifySettings(ctx, Input.parse(await req.json()))
  return new Response(null, { status: 204 })
})
