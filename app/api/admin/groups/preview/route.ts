// 그룹 구성을 바꾸기 전 확인 — 소속 인원마다 실제 권한 전 → 후(03-flows 22 "그룹 구성 변경"). 저장하지 않는다.
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { AREAS } from '@/core/domain/auth/ctx'
import { previewGroupChange } from '@/core/app/access/admin'

const Level = z.number().int().min(0).max(3)

const Input = z.object({
  id: zUuid.nullable(),
  levels: z.object(Object.fromEntries(AREAS.map((a) => [a, Level.optional()]))).strict(),
  memberIds: z.array(z.string().min(1).max(64)).max(500),
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await previewGroupChange(ctx, Input.parse(await req.json())))
})
