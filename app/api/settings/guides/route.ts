// 화면 안내 — 닫기("다시 보지 않기") · 하나 다시 켜기(IP 제한 안내 스위치) · 모두 다시 보기(03-decisions U-23 · ⑩ S-14,
// rulebook 04-ui, 단계 U-6 · U-12b). 늘 자기 설정만 고친다.
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { dismissGuide, resetGuides, restoreGuide } from '@/core/app/settings/prefs'

/** `dismissed` 를 빼면 닫는다(예전 몸통 그대로). `false` 면 그 안내 하나를 다시 켠다. */
const Input = z.object({ key: z.string().min(1).max(40), dismissed: z.boolean().optional() })

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const { key, dismissed } = Input.parse(await req.json())
  if (dismissed === false) await restoreGuide(ctx, { key })
  else await dismissGuide(ctx, { key })
  return new Response(null, { status: 204 })
})

export const DELETE = handler(async () => {
  const ctx = await requireCtx()
  return Response.json(await resetGuides(ctx))
})
