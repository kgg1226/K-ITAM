// 최고 관리자 이관 · 해제(03-flows 4 · 22). 최고 관리자만.
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { queryText } from '@/core/domain/multi-filter'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { REASON_MAX } from '@/core/app/access/admin'
import { listTransferPick, releaseSuperadmin, transferSuperadmin } from '@/core/app/access/superadmin'

// user.id 는 Better Auth 가 만든 문자열이라 uuid 로 묶지 않는다.
const UserId = z.string().min(1).max(64)
const Reason = z.string().max(REASON_MAX)

const Transfer = z.object({
  toUserId: UserId,
  mine: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('KEEP') }),
    z.object({ kind: z.literal('NONE') }),
    z.object({ kind: z.literal('GROUP'), groupId: zUuid }),
  ]),
  reason: Reason,
})
const Release = z.object({ userId: UserId, reason: Reason })

// ?pick=transfer&q=<검색어> 는 새 최고 관리자 후보 최대 20명
export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const p = new URL(req.url).searchParams
  z.literal('transfer').parse(p.get('pick'))
  return Response.json(await listTransferPick(ctx, z.string().max(60).nullable().parse(queryText(p.get('q')) ?? null)), { headers: { 'cache-control': 'no-store' } })
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  // 임시 비밀번호가 실릴 수 있는 응답이라 어디에도 남지 않게
  return Response.json(await transferSuperadmin(ctx, Transfer.parse(await req.json())), { headers: { 'cache-control': 'no-store' } })
})

export const DELETE = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await releaseSuperadmin(ctx, Release.parse(await req.json()))
  return new Response(null, { status: 204 })
})
