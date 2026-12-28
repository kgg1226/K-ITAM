// 설치 위치 하나(03-flows 26 "설치 위치 목록", 리뷰 R-268) — PATCH · DELETE /api/lifecycle/locations/{id}
// 이름을 바꾸면 그 이름을 쓰는 자산의 값도 같은 트랜잭션에서 바뀐다. 자산이 남은 위치는 지우지 않는다(409)
// 다른 위치와 같은 이름이면 `merge: true`(확인 창을 거친 표시)가 있어야 합친다 — 없으면 409(13-353 ④, 리뷰 R-297)
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { deleteInstallLocation, updateInstallLocation } from '../service'

const Id = z.string().uuid()
const Update = z.object({ version: z.number().int(), name: z.string().max(200).optional(), protectedZone: z.boolean().optional(), merge: z.literal(true).optional() })

type Params = { params: Promise<{ id: string }> }

export const PATCH = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  await updateInstallLocation(ctx, { id: Id.parse((await params).id), ...Update.parse(await req.json()) })
  return new Response(null, { status: 204 })
})

export const DELETE = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  await deleteInstallLocation(ctx, { id: Id.parse((await params).id) })
  return new Response(null, { status: 204 })
})
