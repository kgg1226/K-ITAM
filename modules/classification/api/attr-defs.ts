import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { createAttrDef, listAttrDefs } from '../service'
import { ko } from '../locales/ko'

const ClassId = z.string().uuid()

// select 일 때만 선택지를 요구한다. 빈 배열은 받지 않는다 —
// 선택지가 없는 select 는 그 분류의 자산을 저장할 수 없게 만든다.
const CreateInput = z.discriminatedUnion('type', [
  z.object({
    classId: ClassId,
    key: z.string().regex(/^[a-z][a-z0-9_]{0,29}$/, ko.attrKeyRule),
    label: z.string().trim().min(1).max(60),
    type: z.literal('select'),
    required: z.boolean(),
    options: z.array(z.string().trim().min(1).max(60)).min(1).max(50),
  }),
  z.object({
    classId: ClassId,
    key: z.string().regex(/^[a-z][a-z0-9_]{0,29}$/, ko.attrKeyRule),
    label: z.string().trim().min(1).max(60),
    type: z.enum(['text', 'number', 'date', 'boolean']),
    required: z.boolean(),
    options: z.null().optional(),
  }),
])

export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const classId = ClassId.parse(new URL(req.url).searchParams.get('classId'))
  return Response.json(await listAttrDefs(ctx, classId))
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const input = CreateInput.parse(await req.json())
  return Response.json(
    await createAttrDef(ctx, { ...input, options: input.options ?? null }),
    { status: 201 },
  )
})
