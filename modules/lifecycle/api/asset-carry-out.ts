// 반출 기록(03-flows 29, 03-decisions 13-256, 리뷰 R-194) — POST /api/lifecycle/assets/{id}/carry-out
// 권한은 자산 수정 — service 가 `requireWriteOf` 로 본다(화면 · api 두 지점).
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { LOAN_REASON_MAX } from '@/core/domain/asset/rules'
import { recordCarryOut } from '../service'

const Id = z.string().uuid()

// 본문 크기만 막는다 — 칸 판정과 한국어 까닭은 service 의 carryProblem 이 낸다
const Input = z.object({
  outAt: z.string().max(10),
  reason: z.string().max(10),
  memo: z.string().max(LOAN_REASON_MAX * 5).nullish(),
  approverId: z.string().max(40),
  dueAt: z.string().max(10),
})

type Params = { params: Promise<{ id: string }> }

export const POST = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Id.parse((await params).id)
  const input = Input.parse(await req.json())
  await recordCarryOut(ctx, { id, ...input })
  return new Response(null, { status: 204 })
})
