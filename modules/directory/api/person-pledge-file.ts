import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { fileResponse } from '@/core/http/download'
import { getPledgeFile } from '../service'

const Id = z.string().uuid()

type Params = { params: Promise<{ id: string; pledgeId: string }> }

/** 서약서 내려받기(07-permissions "내려받기 지점", 리뷰 R-238) — 늘 내려받기(`attachment`)로 준다 */
export const GET = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const p = await params
  const file = await getPledgeFile(ctx, Id.parse(p.id), Id.parse(p.pledgeId))
  return fileResponse(file.bytes, file.filename)
})
