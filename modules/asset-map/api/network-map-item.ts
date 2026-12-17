import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { fileResponse, previewResponse } from '@/core/http/download'
import { getNetworkMapFile } from '../service'

const Id = z.string().uuid()

type Params = { params: Promise<{ id: string }> }

/**
 * 판 파일 — 절대 규칙 7 의 "첨부 다운로드" 지점(07-permissions "내려받기 지점"). `?view=1` 이면 PNG · PDF 를 화면 안 미리보기로
 * 준다. draw.io 는 늘 내려받기다(03-flows 27).
 */
export const GET = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const f = await getNetworkMapFile(ctx, Id.parse((await params).id))
  const view = new URL(req.url).searchParams.get('view') === '1'
  if (view && f.kind !== 'drawio') return previewResponse(f.bytes, f.kind)
  return fileResponse(f.bytes, f.filename)
})
