// 원장에 없는 업무 도구의 판정 셋(03-flows 47, 03-decisions 13-359 · 리뷰 R-301). 기능이 꺼져 있으면 요청 입구(proxy)가 404 로 돌린다.
// [소프트웨어로 등록](기존 소프트웨어) · [대상 아님] · [복원] — 모두 `software` 수정(아니면 403). 공급자 쪽으로는 아무것도 보내지 않는다.
// "새로 등록" 은 소프트웨어 등록(`POST /api/account/software` 의 `unlistedApp`)이 같은 트랜잭션에서 잇는다.
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { zUuid } from '@/core/http/zod'
import { linkUnlistedApp, updateUnlistedApp } from '../service'

const Key = z.object({ provider: z.literal('MICROSOFT'), appKey: z.string().min(1).max(64) })
const Link = Key.extend({ softwareId: zUuid })

export const linkPOST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await linkUnlistedApp(ctx, Link.parse(await req.json())))
})

export const excludePOST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await updateUnlistedApp(ctx, { ...Key.parse(await req.json()), excluded: true }))
})

export const restorePOST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await updateUnlistedApp(ctx, { ...Key.parse(await req.json()), excluded: false }))
})
