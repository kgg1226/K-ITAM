import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { runAction } from '../service'
import { DISPOSE_REASON_MAX } from '../rules'
import { LOAN_REASON_MAX } from '@/core/domain/asset/rules'

const Id = z.string().uuid()

// 동작마다 필요한 값이 다르므로 갈라 받는다.
const ActionInput = z.discriminatedUnion('action', [
  // 보조저장매체 대여(03-flows 28, 리뷰 R-193) — 그 분류의 자산일 때만 service 가 읽고 확인한다(필수 · 날짜 · 승인자)
  z.object({
    // 사람(holderId) 또는 공용 사용 조직(sharedOrgId, 03-flows 6 "공용 배정" · R-273) 중 하나 — 둘 다 · 둘 다 없음은 service 가 거절한다
    action: z.literal('ASSIGN'), holderId: z.string().uuid().optional(), sharedOrgId: z.string().uuid().optional(),
    loan: z.object({
      approverId: z.string().uuid().nullable().optional(),
      // 본문 크기만 막는다 — 길이 판정과 한국어 까닭은 service 의 loanProblem 이 낸다
      reason: z.string().max(LOAN_REASON_MAX * 5).nullable().optional(),
      dueAt: z.string().max(10).nullable().optional(),
    }).optional(),
  }),
  z.object({ action: z.literal('RETURN') }),
  z.object({ action: z.literal('WIPE_DONE') }),
  z.object({ action: z.literal('REPAIR_IN') }),
  z.object({ action: z.literal('REPAIR_OUT'), repairTo: z.enum(['IN_USE', 'WIPE_REQUIRED']) }),
  // 폐기 확인(R-35) — 다시 적은 자산번호 · 시리얼과 사유. 맞대는 일은 service 가 한다(화면과 같은 판정)
  z.object({
    action: z.literal('DISPOSE'),
    confirmAssetNo: z.string().max(100),
    confirmSerial: z.string().max(200).nullable().optional(),
    // 본문 크기만 막는다 — 길이 판정(앞뒤 빈칸을 뺀 ${DISPOSE_REASON_MAX}자)과 한국어 까닭은 service 의 disposeMismatch 가 낸다
    reason: z.string().max(DISPOSE_REASON_MAX * 5),
  }),
])

type Params = { params: Promise<{ id: string }> }

export const POST = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = Id.parse((await params).id)
  const input = ActionInput.parse(await req.json())
  await runAction(ctx, { id, ...input })
  return new Response(null, { status: 204 })
})
