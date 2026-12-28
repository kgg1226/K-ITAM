import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { fileResponse } from '@/core/http/download'
import { getContractSecurityFile } from '../service'

const Id = z.string().uuid()

type Params = { params: Promise<{ id: string; recordId: string }> }

/** 협약서 다운로드(07-permissions "내려받기 지점", 리뷰 R-275) — 늘 내려받기(`attachment`)로 준다 */
export const GET = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const p = await params
  const file = await getContractSecurityFile(ctx, Id.parse(p.id), Id.parse(p.recordId))
  return fileResponse(file.bytes, file.filename)
})
