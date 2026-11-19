// 알림 받는 계정 정하기 — 시스템 운영자만(03-decisions E-6). 한 종류를 한 번에 저장한다(03-flows 17).
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { setReceivers } from '@/core/app/notify/inbox'

const Input = z.object({
  kind: z.string().min(1).max(40),
  // user.id 는 Better Auth 가 만든 문자열이라 uuid 로 묶지 않는다.
  userIds: z.array(z.string().min(1).max(64)).max(100),
})

export const PUT = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await setReceivers(ctx, Input.parse(await req.json()))
  return new Response(null, { status: 204 })
})
