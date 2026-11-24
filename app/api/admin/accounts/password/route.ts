// 임시 비밀번호 다시 발급 — 최고 관리자만(05-questions U3-3). 그 사람의 세션을 끊고 다음 로그인 때 바꾸게 한다.
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { reissuePassword } from '@/core/app/access/admin'

const Input = z.object({ userId: z.string().min(1).max(64) })

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const out = await reissuePassword(ctx, Input.parse(await req.json()))
  return Response.json(out, { headers: { 'cache-control': 'no-store' } })
})
