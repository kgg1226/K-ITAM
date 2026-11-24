// 화면 안내 — 닫기("다시 보지 않기")와 모두 다시 보기(03-decisions U-23, rulebook 04-ui, 단계 U-6). 늘 자기 설정만 고친다.
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { dismissGuide, resetGuides } from '@/core/app/settings/prefs'

const Input = z.object({ key: z.string().min(1).max(40) })

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await dismissGuide(ctx, Input.parse(await req.json()))
  return new Response(null, { status: 204 })
})

export const DELETE = handler(async () => {
  const ctx = await requireCtx()
  return Response.json(await resetGuides(ctx))
})
