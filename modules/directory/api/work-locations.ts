import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { createWorkLocation, listWorkLocations } from '../service'

/** 근무지 목록 · 추가(03-flows 30 "근무지", 리뷰 R-195) — 최고 관리자만. 칸 검사는 service 가 한다 */
const Create = z.object({
  name: z.string().max(200),
  country: z.string().max(8),
  city: z.string().max(200).nullable().optional(),
})

export const GET = handler(async () => {
  const ctx = await requireCtx()
  return Response.json(await listWorkLocations(ctx))
})

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await createWorkLocation(ctx, Create.parse(await req.json())), { status: 201 })
})
