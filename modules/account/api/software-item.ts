import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { deleteSoftware, getSoftware, updateSoftware } from '../service'
import { SwType } from './software'

const Id = z.string().uuid()

const UpdateInput = z
  .object({
    version: z.number().int().min(0),
    name: z.string().trim().min(1).max(120).optional(),
    vendor: z.string().trim().max(120).nullable().optional(),
    type: SwType.optional(),
    note: z.string().trim().max(2000).nullable().optional(),
    companyWide: z.boolean().optional(),
    // 내년 예상 인상률(%) — 글자로 받아 service 가 범위 · 자리수를 본다(−50 ~ 100, 소수 한 자리). null 이면 비움(자동)
    expectedRaisePct: z.string().trim().max(8, '내년 예상 인상률은 -50 ~ 100 사이의 숫자로 입력합니다.').nullable().optional(),
  })
  // 아무 칸도 없는 요청은 version 만 올리고 빈 이력을 남긴다.
  .refine(
    (v) => v.name !== undefined || v.vendor !== undefined || v.type !== undefined || v.note !== undefined ||
      v.companyWide !== undefined || v.expectedRaisePct !== undefined,
    '수정할 내용이 없습니다.',
  )

type Params = { params: Promise<{ id: string }> }

export const GET = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  return Response.json(await getSoftware(ctx, Id.parse((await params).id)))
})

export const PATCH = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Id.parse((await params).id)
  await updateSoftware(ctx, { id, ...UpdateInput.parse(await req.json()) })
  return new Response(null, { status: 204 })
})

export const DELETE = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  await deleteSoftware(ctx, Id.parse((await params).id))
  return new Response(null, { status: 204 })
})
