import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { getClassMoveImpact, moveClass } from '../service'

const Id = z.string().uuid()
// 새 상위. 빈 값이면 맨 위(대분류)로 옮긴다.
const ParentQuery = z.union([z.literal(''), z.string().uuid()]).transform((v) => (v === '' ? null : v))
const MoveInput = z.object({
  version: z.number().int().min(0),
  parentId: z.string().uuid().nullable(),
})

type Params = { params: Promise<{ id: string }> }

/** 옮기기 미리보기(03-flows 20). `?parentId=` 가 비면 맨 위로 옮길 때를 본다. 바꾸는 것이 없다. */
export const GET = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Id.parse((await params).id)
  const parentId = ParentQuery.parse(new URL(req.url).searchParams.get('parentId') ?? '')
  return Response.json(await getClassMoveImpact(ctx, { id, parentId }))
})

/** 옮기기 확정. 막는 경우면 409 와 이유. */
export const POST = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Id.parse((await params).id)
  await moveClass(ctx, { id, ...MoveInput.parse(await req.json()) })
  return new Response(null, { status: 204 })
})
