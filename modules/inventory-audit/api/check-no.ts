import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { checkAuditByAssetNo } from '../service'

// 자산번호 · 바코드 리더가 친 글자. 길이만 막고 모양은 보지 않는다 — 대상인지는 서버가 회차 항목으로 판정한다.
const Input = z.object({ assetNo: z.string().trim().min(1).max(100) })

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await checkAuditByAssetNo(ctx, Input.parse(await req.json())))
})
