import { z } from 'zod'
import { headers } from 'next/headers'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { clientIp } from '@/core/http/client-ip'
import { confirmIpGuard, getIpGuard, updateIpGuard } from '../service'

// 현재 IP 는 서버가 요청 헤더에서 읽는다. 본문으로 받지 않는다 — 화면이 보낸 IP 를 믿으면
// "저장 전 검증" 을 아무 값으로 통과시킬 수 있다(03-flows 2).
const current = async () => clientIp(await headers())

const Update = z.object({ enabled: z.boolean(), version: z.number().int().min(0) })
const Confirm = z.object({ version: z.number().int().min(0) })

export const GET = handler(async () => {
  const ctx = await requireCtx()
  return Response.json(await getIpGuard(ctx, await current()))
})

/** 켜기·끄기. */
export const PATCH = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await updateIpGuard(ctx, Update.parse(await req.json()), await current())
  return new Response(null, { status: 204 })
})

/** 유예 중인 설정을 확인. */
export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await confirmIpGuard(ctx, Confirm.parse(await req.json()), await current())
  return new Response(null, { status: 204 })
})
