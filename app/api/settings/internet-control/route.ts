// 인터넷 접속 통제 대상 기준 저장(03-flows 26 · 03-decisions 13-322, 리뷰 R-274) — 접속 보안 수정 권한 · 기능 켜짐만. 아니면 404. 사유는 service 가 본다
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { updateInternetControl } from '@/core/app/settings/internet-control'

const Input = z.object({ keyRoles: z.boolean(), exporters: z.boolean(), reason: z.string().max(1000) })

export const PUT = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await updateInternetControl(ctx, Input.parse(await req.json())))
})
