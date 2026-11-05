import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { regradeHolderRemaining } from '../service'

const Id = z.string().uuid()

type Params = { params: Promise<{ id: string }> }

/** 직무 이동 뒤 남은 보유 자산의 등급을 이어 갱신한다. */
export const POST = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  return Response.json(await regradeHolderRemaining(ctx, Id.parse((await params).id)))
})
