// 반입 연장(03-flows 29, 03-decisions 13-256, 리뷰 R-194) — POST /api/lifecycle/assets/{id}/carry-extend
// 권한은 반출 기록과 같다 — service 가 `requireWriteOf` 로 본다(화면 · api 두 지점).
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { LOAN_REASON_MAX } from '@/core/domain/asset/rules'
import { extendAssetCarry } from '../service'

const Id = z.string().uuid()

const Input = z.object({
  dueAt: z.string().max(10),
  // 본문 크기만 막는다 — 길이 판정과 한국어 까닭은 service 의 loanProblem(같은 판정) 이 낸다
  reason: z.string().max(LOAN_REASON_MAX * 5),
})

type Params = { params: Promise<{ id: string }> }

export const POST = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Id.parse((await params).id)
  const input = Input.parse(await req.json())
  await extendAssetCarry(ctx, { id, ...input })
  return new Response(null, { status: 204 })
})
