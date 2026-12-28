// 복구 테스트 기록(03-flows 40, 03-decisions 13-302, 리뷰 R-256) — POST /api/lifecycle/assets/{id}/recovery/tests
// 권한은 복구 계획 수정과 같다. 목표 밖이면 개선 사항 필수 — service 가 화면과 같은 recoveryTestProblem 으로 다시 본다
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { RECOVERY_TEXT_MAX } from '../rules'
import { createRecoveryTest } from '../service'

const Id = z.string().uuid()

const Input = z.object({
  testedOn: z.string().max(10),
  hours: z.number().int(),
  minutes: z.number().int(),
  note: z.string().max(RECOVERY_TEXT_MAX * 5).nullable().optional(),
})

type Params = { params: Promise<{ id: string }> }

export const POST = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Id.parse((await params).id)
  const input = Input.parse(await req.json())
  await createRecoveryTest(ctx, { id, ...input })
  return new Response(null, { status: 204 })
})
