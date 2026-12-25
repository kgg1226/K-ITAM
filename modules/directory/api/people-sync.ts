// 임직원 자동 반영(03-flows 14-3, 03-decisions 13-357 · 리뷰 R-300) — [대상 아님] · [복원] · "대상 아님 n개" 창.
// 기능이 꺼져 있으면 요청 입구가 404 다(기능 주소 `/api/directory/people-sync/…`). 권한은 service 가 본다
import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { NotFound } from '@/core/domain/errors'
import { deleteSyncPerson, listSyncExcluded, deleteSyncExcluded } from '../service'

const Exclude = z.object({ id: z.string().uuid() })
const Restore = z.object({ email: z.string().max(320) })

/** [대상 아님] — `directory` 수정. 확인 창 없이 지우고 다시 등록하지 않는다 */
export const excludePOST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await deleteSyncPerson(ctx, Exclude.parse(await req.json()))
  return new Response(null, { status: 204 })
})

/** [복원] — `directory` 수정. 기억만 지운다 */
export const restorePOST = handler(async (req: Request) => {
  const ctx = await requireCtx()
  await deleteSyncExcluded(ctx, Restore.parse(await req.json()))
  return new Response(null, { status: 204 })
})

/** "대상 아님 n개" 창의 표 — 최고 관리자 */
export const excludedGET = handler(async () => {
  const ctx = await requireCtx()
  const rows = await listSyncExcluded(ctx)
  if (rows === null) throw new NotFound()
  return Response.json(rows)
})
