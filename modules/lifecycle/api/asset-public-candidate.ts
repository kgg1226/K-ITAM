// 외부 공개 후보 확인 · 아님(03-flows 42, 03-decisions 13-319 ② · 리뷰 R-271) — POST /api/lifecycle/assets/{id}/public-candidate
// 권한은 자산 수정(`asset` 수정 또는 그 자산의 관리 책임자) — service 가 `requireWriteOf` 로 본다(화면 · api 두 지점). 기능이 꺼지면 404
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { confirmPublicCandidate, dismissPublicCandidate } from '../service'

const Id = z.string().uuid()

const Input = z.object({
  ip: z.string().max(45),
  decision: z.enum(['CONFIRM', 'DISMISS']),
})

type Params = { params: Promise<{ id: string }> }

export const POST = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Id.parse((await params).id)
  const input = Input.parse(await req.json())
  await (input.decision === 'CONFIRM' ? confirmPublicCandidate : dismissPublicCandidate)(ctx, { id, ip: input.ip })
  return new Response(null, { status: 204 })
})
