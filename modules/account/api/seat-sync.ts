// 업무 도구 시트 자동 반영(03-flows 41, 03-decisions 13-349 · 리뷰 R-293). 기능이 꺼져 있으면 요청 입구(proxy)가 404 로 돌린다.
//
// - 연결 정보: 최고 관리자만(아니면 404). 저장은 확인 뒤에만(실패하면 400 · 저장 안 함). 응답에는 끝 4자리와 빠진 권한뿐 —
//   서비스 계정 키 · 클라이언트 암호는 응답 · 로그 어디에도 돌려주지 않는다.
// - Intune 다른 앱 등록(13-383 ③ · 리뷰 R-316): 같은 주소에 `part: 'intune'`(공급자는 MICROSOFT). Intune 을 쓰고 `.env` 가 비었을 때만(아니면 404).
// - 확인 필요 · 사람 연결: 계정 관리(`account` 수정). 플랜 연동 라이선스: 계정 관리(플랜 수정과 같음).
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import {
  deleteSeatConnection, deleteIntuneConnection, upsertIntuneConnection, assignSeatEmail, listSeatChecks, listSeatConnections, upsertSeatConnection, listSeatSkuChoices, updatePlanSeatSku,
} from '../service'

const Provider = z.enum(['GOOGLE', 'MICROSOFT'])
const Part = z.literal('intune').optional()
const Save = z.object({
  provider: Provider,
  part: Part,
  values: z.record(z.string(), z.string().max(16_384)),
  reason: z.string().max(1000),
})
const Remove = z.object({ provider: Provider, part: Part, reason: z.string().max(1000) })
const Link = z.object({ email: z.string().max(320), personId: zUuid })
const PlanSku = z.object({ planId: zUuid, provider: Provider.nullable(), skuKey: z.string().max(128).nullable() })

export const connectionsGET = handler(async () => {
  const ctx = await requireCtx()
  return Response.json(await listSeatConnections(ctx))
})

export const connectionsPUT = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const body = Save.parse(await req.json())
  if (body.part === 'intune') {
    if (body.provider !== 'MICROSOFT') return new Response(null, { status: 404 })
    return Response.json(await upsertIntuneConnection(ctx, body))
  }
  return Response.json(await upsertSeatConnection(ctx, body))
})

export const connectionsDELETE = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const body = Remove.parse(await req.json())
  if (body.part === 'intune') {
    if (body.provider !== 'MICROSOFT') return new Response(null, { status: 404 })
    await deleteIntuneConnection(ctx, body)
  } else {
    await deleteSeatConnection(ctx, body)
  }
  return new Response(null, { status: 204 })
})

export const checksGET = handler(async () => {
  const ctx = await requireCtx()
  return Response.json(await listSeatChecks(ctx))
})

export const checksPOST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await assignSeatEmail(ctx, Link.parse(await req.json())))
})

export const planSkuGET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const planId = zUuid.parse(new URL(req.url).searchParams.get('planId'))
  const out = await listSeatSkuChoices(ctx, planId)
  return out ? Response.json(out) : new Response(null, { status: 404 })
})

export const planSkuPUT = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await updatePlanSeatSku(ctx, PlanSku.parse(await req.json()))
  return new Response(null, { status: 204 })
})
