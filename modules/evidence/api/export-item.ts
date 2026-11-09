import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { fileResponse } from '@/core/http/download'
import { getExportFile } from '../service'

const Id = z.string().uuid()

type Params = { params: Promise<{ id: string }> }

/** 묶음 내려받기 — 절대 규칙 7 의 "내보내기" 지점(07-permissions "내려받기 지점"). */
export const GET = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const f = await getExportFile(ctx, Id.parse((await params).id))
  return fileResponse(f.bytes, f.filename, 'application/zip')
})
