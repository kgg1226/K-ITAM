import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { changePersonStatus, updatePerson } from '../service'

const Id = z.string().uuid()

// 상태 변경과 그 밖의 수정은 권한이 다르므로 입력도 갈라 받는다.
const UpdateInput = z.union([
  z.object({
    version: z.number().int().min(0),
    status: z.enum(['ACTIVE', 'LEAVE', 'LEFT']),
    retainUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  }),
  z.object({
    version: z.number().int().min(0),
    name: z.string().trim().min(1).max(60).optional(),
    orgId: z.string().uuid().nullable().optional(),
    jobRoleId: z.string().uuid().nullable().optional(),
  }),
])

type Params = { params: Promise<{ id: string }> }

export const PATCH = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Id.parse((await params).id)
  const input = UpdateInput.parse(await req.json())

  if ('status' in input) {
    await changePersonStatus(ctx, { id, ...input })
  } else {
    await updatePerson(ctx, { id, ...input })
  }
  return new Response(null, { status: 204 })
})
