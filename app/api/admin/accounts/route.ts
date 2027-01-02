// 계정 생성 · 삭제 — 임직원의 로그인 계정을 만들고, 쓰지 않는 계정을 삭제한다(03-flows 22). 최고 관리자만. 임시 비밀번호는 이 응답에 한 번만 실린다 — 저장하지 않는다.
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { queryText } from '@/core/domain/multi-filter'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { REASON_MAX, grantAccount, listGrantPick } from '@/core/app/access/admin'
import { deleteAccount } from '@/core/app/access/delete-account'

const Input = z.object({ personId: zUuid })
// user.id 는 Better Auth 가 만든 문자열이라 uuid 로 묶지 않는다.
const Delete = z.object({ userId: z.string().min(1).max(64), reason: z.string().max(REASON_MAX) })

// ?pick=grant&q=<검색어> 는 권한 부여 칸의 임직원 후보 최대 20명(13-367 ① — 이 칸만 이메일로도 찾는다)
export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const p = new URL(req.url).searchParams
  z.literal('grant').parse(p.get('pick'))
  return Response.json(await listGrantPick(ctx, z.string().max(60).nullable().parse(queryText(p.get('q')) ?? null)), { headers: { 'cache-control': 'no-store' } })
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const out = await grantAccount(ctx, Input.parse(await req.json()))
  // 임시 비밀번호가 실린 응답은 어디에도 남지 않게
  return Response.json(out, { headers: { 'cache-control': 'no-store' } })
})

export const DELETE = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await deleteAccount(ctx, Delete.parse(await req.json()))
  return new Response(null, { status: 204 })
})
