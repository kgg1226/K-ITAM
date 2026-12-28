// 설치 위치 목록(03-flows 26 "설치 위치 목록", 03-decisions 13-316 · 리뷰 R-268) — POST /api/lifecycle/locations
// 권한은 `classification` 수정 — service 가 본다(화면 · api 두 지점)
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { createInstallLocation } from '../service'

const Create = z.object({ name: z.string().max(200), protectedZone: z.boolean() })

export const POST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  return Response.json(await createInstallLocation(ctx, Create.parse(await req.json())), { status: 201 })
})
