// 권한 그룹 만들기 · 고치기 · 지우기(screens.md "권한 그룹"). 최고 관리자만. 사유는 필수다.
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { AREAS } from '@/core/domain/auth/ctx'
import { REASON_MAX, deleteGroup, saveGroup } from '@/core/app/access/admin'

const Level = z.number().int().min(0).max(3)
const Levels = z.object(Object.fromEntries(AREAS.map((a) => [a, Level.optional()]))).strict()

const Save = z.object({
  id: zUuid.nullable(),
  version: z.number().int().min(0).optional(),
  name: z.string().max(40),
  description: z.string().max(200).nullable().optional(),
  levels: Levels,
  memberIds: z.array(z.string().min(1).max(64)).max(500),
  reason: z.string().max(REASON_MAX),
})

const Remove = z.object({ id: zUuid, reason: z.string().max(REASON_MAX) })

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await saveGroup(ctx, Save.parse(await req.json())))
})

export const DELETE = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await deleteGroup(ctx, Remove.parse(await req.json()))
  return new Response(null, { status: 204 })
})
