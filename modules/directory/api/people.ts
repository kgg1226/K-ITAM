import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { createPerson, listPeople } from '../service'

const STATUS = z.enum(['ACTIVE', 'LEAVE', 'LEFT'])

const CreateInput = z.object({
  email: z.string().trim().email().max(120),
  name: z.string().trim().min(1).max(60),
  orgId: z.string().uuid().nullable(),
  jobRoleId: z.string().uuid().nullable(),
})

export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const p = new URL(req.url).searchParams
  const status = p.get('status')
  return Response.json(
    await listPeople(ctx, {
      status: status ? STATUS.parse(status) : undefined,
      orgId: p.get('orgId') ? z.string().uuid().parse(p.get('orgId')) : undefined,
    }),
  )
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const input = CreateInput.parse(await req.json())
  return Response.json(await createPerson(ctx, input), { status: 201 })
})
