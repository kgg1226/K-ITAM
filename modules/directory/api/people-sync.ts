// 임직원 자동 반영(03-flows 14-3, 03-decisions 13-357 · 리뷰 R-300) — [대상 아님] · [복원].
// 기능이 꺼져 있으면 요청 입구가 404 다(기능 주소 `/api/directory/people-sync/…`). 권한은 service 가 본다
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { deleteSyncExcluded, deleteSyncPerson } from '../service'

const Exclude = z.object({ id: z.string().uuid() })
const Restore = z.union([
  z.object({ email: z.string().max(320) }),
  z.object({ personId: z.string().uuid(), reason: z.enum(['SUSPENDED', 'LEFT_ACTIVE', 'NO_ORG']) }),
])

/** [대상 아님] — `directory` 수정. 확인 창 없이 — 자동 등록 · 기록 없는 사람은 지우고, 그 밖은 확인 줄만 숨긴다(13-357 ⑦) */
export const excludePOST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const done = await deleteSyncPerson(ctx, Exclude.parse(await req.json()))
  return Response.json({ done })
})

/** [복원] — `directory` 수정. 이메일 기억 또는 숨김을 지운다 */
export const restorePOST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await deleteSyncExcluded(ctx, Restore.parse(await req.json()))
  return new Response(null, { status: 204 })
})
