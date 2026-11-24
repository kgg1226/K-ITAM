// 관리자 설정 › 회사 정보 — 회사명 · 자산번호 양식 저장(`company` 수정, 05-questions U6-3, 단계 U-6).
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { updateCompany } from '@/core/app/settings/company'

const Input = z.object({ companyName: z.string().max(200), assetNoFormat: z.string().max(200) })

export const PUT = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await updateCompany(ctx, Input.parse(await req.json())))
})
