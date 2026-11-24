// 공용계정 책임자 지정 · 이관 확인(03-flows 21 · 11, 03-decisions 8-3, 05-questions U5-9 (ㄱ), 단계 U-5b).
// 지정 · 취소는 최고 관리자, 확인 · 거절은 지정된 본인 — 확인에는 접근자 명단이 함께 와야 한다. 판정은 service 가 한다.
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import {
  assignSharedResponsible, cancelSharedResponsibleTransfer, confirmSharedResponsible, rejectSharedResponsible,
} from '../service'
import { Uuid } from './accounts'

const Assign = z.object({ personId: Uuid, reason: z.string().max(200) })
const Cancel = z.object({ reason: z.string().max(200) })
const Accept = z.object({ access: z.array(Uuid).min(1).max(200) })
const Reject = z.object({ note: z.string().max(200).nullable().optional() })

type Params = { params: Promise<{ id: string }> }

/** 지정(이관 대기에 넣는다) */
export const POST = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  await assignSharedResponsible(ctx, { accountId: Uuid.parse((await params).id), ...Assign.parse(await req.json()) })
  return new Response(null, { status: 204 })
})

/** 대기 중인 지정 취소 */
export const DELETE = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  await cancelSharedResponsibleTransfer(ctx, { accountId: Uuid.parse((await params).id), ...Cancel.parse(await req.json()) })
  return new Response(null, { status: 204 })
})

/** 이관 확인 — 접근자 명단과 함께 */
export const ACCEPT = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  await confirmSharedResponsible(ctx, { accountId: Uuid.parse((await params).id), ...Accept.parse(await req.json()) })
  return new Response(null, { status: 204 })
})

/** 이관 거절 */
export const REJECT = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  await rejectSharedResponsible(ctx, { accountId: Uuid.parse((await params).id), ...Reject.parse(await req.json()) })
  return new Response(null, { status: 204 })
})
