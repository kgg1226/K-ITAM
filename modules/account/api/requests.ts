// 할당 · 해제 요청(03-flows 21, 단계 U-5). 만들기는 자기 것만, 처리는 그 소프트웨어의 관리 책임자 또는 `software` 수정 권한자.
// 판정은 service 가 한다 — 이 파일은 모양만 거른다.
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { cancelAccountRequest, createAccountRequest, handleAccountRequest } from '../service'

const Id = z.string().uuid()

const Create = z.object({
  softwareId: Id,
  kind: z.enum(['ASSIGN', 'RELEASE']),
  planId: Id.nullable().optional(),
  accountId: Id.nullable().optional(),
  reason: z.string().max(200).nullable().optional(),
})

const Handle = z.object({
  action: z.enum(['APPROVE', 'REJECT']),
  planId: Id.nullable().optional(),
  loginId: z.string().trim().max(120).nullable().optional(),
  consumesSeat: z.boolean().optional(),
  isAdmin: z.boolean().optional(),
  note: z.string().max(200).nullable().optional(),
})

type Params = { params: Promise<{ id: string }> }

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await createAccountRequest(ctx, Create.parse(await req.json())), { status: 201 })
})

/** 자기 대기 요청 취소(05-questions U5-6 · U5-8) — 남의 요청 · 끝난 요청은 404 */
export const DELETE = handler(async (_req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  await cancelAccountRequest(ctx, { id: Id.parse((await params).id) })
  return new Response(null, { status: 204 })
})

/** 처리 — 할당 · 해제(요청의 종류대로) 또는 거절 */
export const HANDLE = handler(async (req: Request, { params }: Params) => {
  const ctx = await requireCtx()
  const out = await handleAccountRequest(ctx, { id: Id.parse((await params).id), ...Handle.parse(await req.json()) })
  return Response.json(out ?? { ok: true })
})
