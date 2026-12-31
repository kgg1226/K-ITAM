import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { recordDrillJudgment, recordDrillToReal, recordRealToDrill, reportDrill } from '../service'
import type { IncidentKind } from '@/core/domain/asset/types'
import { INCIDENT_KINDS } from '../rules'

type Params = { params: Promise<{ id: string }> }

// 사고 대응 모의훈련(03-flows 8 "훈련 신고의 자리와 규칙" · 리뷰 R-289). 기능 `incident-drill` · 권한은 service 가 본다(꺼지면 404)

const ReportInput = z.object({
  assetId: zUuid.nullish(),
  kind: z.enum(INCIDENT_KINDS as [string, ...string[]]).optional(),
  reason: z.string().trim().min(1, '사유를 입력해야 합니다.').max(200),
})

/** 훈련 신고 — 자산은 비워도 된다 */
export const POST_REPORT = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const input = ReportInput.parse(await req.json())
  await reportDrill(ctx, { ...input, kind: input.kind as IncidentKind | undefined })
  return new Response(null, { status: 204 })
})

const JudgeInput = z.object({
  result: z.enum(['CONFIRMED', 'DISMISSED']),
  reason: z.string().trim().min(1, '사유를 입력해야 합니다.').max(200),
  version: z.number().int().min(0),
  checksDone: z.number().int().min(0).max(50),
})

/** 훈련 판정 — 확정 · 종결, 체크한 확인 항목 수 */
export const POST_JUDGE = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = zUuid.parse((await params).id)
  await recordDrillJudgment(ctx, { id, ...JudgeInput.parse(await req.json()) })
  return new Response(null, { status: 204 })
})

// 훈련 ↔ 실제 변경(03-flows 8 "훈련 ↔ 실제 변경의 처리", 13-368 ⑤) — 판정 대기 행 ⋯ 메뉴. `loss` 수정 · 기능은 service 가 본다

const ToRealInput = z.object({
  version: z.number().int().min(0),
  reason: z.string().trim().max(200).nullish(),
})

/** 훈련 → 실제 — 사유는 고를 수 있다 */
export const POST_TO_REAL = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const id = zUuid.parse((await params).id)
  await recordDrillToReal(ctx, { id, ...ToRealInput.parse(await req.json()) })
  return new Response(null, { status: 204 })
})

const FromRealInput = z.object({
  assetId: zUuid,
  version: z.number().int().min(0),
  reason: z.string().trim().min(1, '사유를 입력해야 합니다.').max(200),
})

/** 실제 → 훈련 — 사유 필수 */
export const POST_FROM_REAL = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await recordRealToDrill(ctx, FromRealInput.parse(await req.json()))
  return new Response(null, { status: 204 })
})
