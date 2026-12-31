import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { closeAuditRound, createAuditRound } from '../service'

const Open = z.object({ name: z.string().trim().min(1, '회차 이름을 입력해야 합니다.').max(60) })
const Close = z.object({ roundId: zUuid, version: z.number().int().min(0) })

/** 회차 열기. */
export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await createAuditRound(ctx, Open.parse(await req.json())), { status: 201 })
})

/** 회차 마감. */
export const PATCH = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await closeAuditRound(ctx, Close.parse(await req.json())))
})
