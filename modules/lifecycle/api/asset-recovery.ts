// 복구 계획 수정(03-flows 40, 03-decisions 13-302, 리뷰 R-256) — PUT /api/lifecycle/assets/{id}/recovery
// 권한은 자산 수정(`asset` 수정 또는 그 자산의 관리 책임자) — service 가 `requireWriteOf` 로 본다(화면 · api 두 지점). 기능이 꺼지면 404
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { RECOVERY_TEXT_MAX } from '../rules'
import { updateRecoveryPlan } from '../service'

const Id = z.string().uuid()

// 값 판정과 한국어 까닭은 service 의 recoveryPlanProblem(화면과 같은 판정)이 낸다 — 여기서는 모양 · 크기만
const Input = z.object({
  version: z.number().int().nullable(),
  rto: z.string().max(4),
  rpo: z.string().max(4).nullable().optional(),
  alternative: z.string().max(RECOVERY_TEXT_MAX * 5).nullable().optional(),
  ownerId: z.string().uuid().nullable().optional().or(z.literal('')),
  attachmentId: z.string().uuid().nullable().optional().or(z.literal('')),
})

type Params = { params: Promise<{ id: string }> }

export const PUT = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Id.parse((await params).id)
  const input = Input.parse(await req.json())
  await updateRecoveryPlan(ctx, { id, ...input })
  return new Response(null, { status: 204 })
})
