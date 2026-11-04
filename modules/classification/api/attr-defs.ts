import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { createAttrDef, listAttrDefs } from '../service'

const CreateInput = z.object({
  classId: z.string().uuid(),
  key: z.string().min(1).max(30),
  label: z.string().min(1).max(60),
  type: z.enum(['text', 'number', 'select', 'date', 'boolean']),
  required: z.boolean(),
  options: z.array(z.string().min(1)).nullable(),
})

export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const classId = new URL(req.url).searchParams.get('classId')
  if (!classId) return Response.json({ message: 'classId 가 필요합니다.' }, { status: 400 })
  return Response.json(await listAttrDefs(ctx, classId))
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const input = CreateInput.parse(await req.json())
  return Response.json(await createAttrDef(ctx, input), { status: 201 })
})
