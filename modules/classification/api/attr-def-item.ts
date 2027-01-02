import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { confirmedOf, handler } from '@/core/http/respond'
import { deleteAttrDef, updateAttrDef } from '../service'

const Id = z.string().uuid()

// 키는 바꾸지 않는다 — 가져오기 · 내보내기의 열 이름이다. 타입은 값이 있는 자산이 없을 때만 바뀐다(service 가 적용 범위를 보고 막는다,
// 02-data-model "attr_def" — 정의를 고칠 때, 리뷰 R-43). 선택지의 빈 값 · 겹침도 service 가 본다.
const UpdateInput = z.object({
  version: z.number().int().min(0),
  label: z.string().trim().min(1).max(60).optional(),
  required: z.boolean().optional(),
  type: z.enum(['text', 'number', 'select', 'date', 'boolean']).optional(),
  options: z.array(z.string().max(60)).max(50).nullable().optional(),
  order: z.number().int().min(0).optional(),
})

type Params = { params: Promise<{ id: string }> }

export const PATCH = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Id.parse((await params).id)
  const input = UpdateInput.parse(await req.json())
  await updateAttrDef(ctx, { id, ...input })
  return new Response(null, { status: 204 })
})

export const DELETE = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Id.parse((await params).id)
  await deleteAttrDef(ctx, id, { confirmed: confirmedOf(req) })
  return new Response(null, { status: 204 })
})
