// 권한 부여 — 임직원의 로그인 계정을 만든다(03-flows 22). 임시 비밀번호는 이 응답에 한 번만 실린다 — 저장하지 않는다.
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { grantAccount } from '@/core/app/access/admin'

const Input = z.object({ personId: zUuid })

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const out = await grantAccount(ctx, Input.parse(await req.json()))
  // 임시 비밀번호가 실린 응답은 어디에도 남지 않게
  return Response.json(out, { headers: { 'cache-control': 'no-store' } })
})
