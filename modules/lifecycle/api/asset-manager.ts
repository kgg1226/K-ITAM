// 하드웨어 자산의 관리 책임자 지정 · 이관 확인(03-flows 21 "관리 책임자 지정과 이관 확인", 03-decisions 8-3, 단계 U-5b).
// 지정 · 취소는 최고 관리자, 확인 · 거절은 지정된 본인 — 판정은 service 가 한다.
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { assignAssetManager, cancelAssetManagerTransfer, confirmAssetManager, rejectAssetManager } from '../service'

const Id = z.string().uuid()
const Assign = z.object({ personId: Id, reason: z.string().max(200) })
const Cancel = z.object({ reason: z.string().max(200) })
const Reject = z.object({ note: z.string().max(200).nullable().optional() })

type Params = { params: Promise<{ id: string }> }

/** 지정(이관 대기에 넣는다) */
export const POST = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  await assignAssetManager(ctx, { assetId: Id.parse((await params).id), ...Assign.parse(await req.json()) })
  return new Response(null, { status: 204 })
})

/** 대기 중인 지정 취소 */
export const DELETE = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  await cancelAssetManagerTransfer(ctx, { assetId: Id.parse((await params).id), ...Cancel.parse(await req.json()) })
  return new Response(null, { status: 204 })
})

/** 이관 확인 */
export const ACCEPT = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  await confirmAssetManager(ctx, { assetId: Id.parse((await params).id) })
  return new Response(null, { status: 204 })
})

/** 이관 거절 */
export const REJECT = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  await rejectAssetManager(ctx, { assetId: Id.parse((await params).id), ...Reject.parse(await req.json()) })
  return new Response(null, { status: 204 })
})
