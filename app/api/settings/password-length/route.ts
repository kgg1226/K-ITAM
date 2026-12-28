// 비밀번호 최소 길이 저장(03-decisions 13-338, 리뷰 R-285) — 접속 보안 수정 권한만. 아니면 404. 범위 · 사유는 service 가 본다
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { updatePasswordMinLength } from '@/core/app/settings/password-length'

const Input = z.object({ length: z.number(), reason: z.string().max(1000) })

export const PUT = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await updatePasswordMinLength(ctx, Input.parse(await req.json())))
})
