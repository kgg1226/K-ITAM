import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { disposePerson } from '../service'

const Id = z.string().uuid()
const Input = z.object({ version: z.number().int().min(0) })

type Params = { params: Promise<{ id: string }> }

/** 파기 — 보유기간이 지난 퇴사자의 이름 · 이메일을 가린다(03-flows 18). 시스템 운영자만. 되돌릴 수 없다. */
export const POST = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  await disposePerson(ctx, { id: Id.parse((await params).id), ...Input.parse(await req.json()) })
  return new Response(null, { status: 204 })
})
