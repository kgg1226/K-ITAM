import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { createExport, listExports } from '../service'

export const GET = handler(async () => {
  const ctx = await requireCtx()
  return Response.json(await listExports(ctx))
})

const Create = z.object({ period: z.string().regex(/^\d{4}-\d{2}$/, '기간은 YYYY-MM 으로 입력하십시오.') })

/** 수동 생성 — 아직 묶음이 없는 지난 달(03-flows 15). */
export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await createExport(ctx, Create.parse(await req.json())), { status: 201 })
})
