// 반입 기록(03-flows 29, 03-decisions 13-256, 리뷰 R-194) — POST /api/lifecycle/assets/{id}/carry-in
// 권한은 자산 수정 — service 가 `requireWriteOf` 로 본다(화면 · api 두 지점).
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { recordCarryIn } from '../service'

const Id = z.string().uuid()

const Input = z.object({ inAt: z.string().max(10) })

type Params = { params: Promise<{ id: string }> }

export const POST = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Id.parse((await params).id)
  const input = Input.parse(await req.json())
  await recordCarryIn(ctx, { id, ...input })
  return new Response(null, { status: 204 })
})
