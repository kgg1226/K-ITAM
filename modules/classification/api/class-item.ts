import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { confirmedOf, handler } from '@/core/http/respond'
import { deleteClass, updateClass } from '../service'

const Id = z.string().uuid()

const UpdateInput = z.object({
  version: z.number().int().min(0),
  name: z.string().trim().min(1).max(60).optional(),
  code: z.string().regex(/^[A-Z]{2,4}$/, '코드는 영문 대문자 2~4자').optional(),
  order: z.number().int().min(0).optional(),
  /** 내용연수(년) — null 이면 비움(상위를 물려받음), 빠지면 그대로(리뷰 R-99) */
  usefulLifeYears: z.number().int().min(1).max(20).nullable().optional(),
  /** 보조저장매체 표시(13-255) — 빠지면 그대로 */
  removableMedia: z.boolean().optional(),
  securitySystem: z.boolean().optional(),
})

type Params = { params: Promise<{ id: string }> }

export const PATCH = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  // 경로 인자도 검증한다. uuid 가 아닌 값이 Prisma 까지 가면 500 으로 샌다.
  const id = Id.parse((await params).id)
  const input = UpdateInput.parse(await req.json())
  return Response.json(await updateClass(ctx, { id, ...input }))
})

export const DELETE = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Id.parse((await params).id)
  await deleteClass(ctx, id, { confirmed: confirmedOf(req) })
  return new Response(null, { status: 204 })
})
