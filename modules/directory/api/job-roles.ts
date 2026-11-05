import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { createJobRole, getGradeImpact, listJobRoles } from '../service'

const Grade = z.union([z.literal(1), z.literal(2), z.literal(3)])
const Cia = z.object({ c: Grade, i: Grade, a: Grade })

const CreateInput = z.object({
  name: z.string().trim().min(1).max(60),
  cia: Cia,
})

export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  // ?impact=<직무 id> 로 부르면 등급을 바꾸기 전 영향 범위를 돌려준다.
  const impact = new URL(req.url).searchParams.get('impact')
  if (impact) {
    return Response.json(await getGradeImpact(ctx, z.string().uuid().parse(impact)))
  }
  return Response.json(await listJobRoles(ctx))
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await createJobRole(ctx, CreateInput.parse(await req.json()))
  return new Response(null, { status: 201 })
})
