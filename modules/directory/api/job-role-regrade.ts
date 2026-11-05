import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { regradeRemaining } from '../service'

const Id = z.string().uuid()

type Params = { params: Promise<{ id: string }> }

/**
 * 남은 자산의 등급을 이어 갱신한다.
 * 일괄 갱신이 중간에 끊겨도 직무를 다시 저장하지 않고 이어갈 수 있어야 한다 — 03-flows 3단계.
 */
export const POST = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  return Response.json(await regradeRemaining(ctx, Id.parse((await params).id)))
})
