import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { countReclaimPending, listReclaimPending } from '../service'

/**
 * 비어야 정상인 목록이다. 계정 관리 화면 맨 위에 둔다 — docs/screens.md.
 * 목록은 상한에 걸려 잘릴 수 있으므로 건수를 함께 보낸다.
 */
export const GET = handler(async () => {
  const ctx = await requireCtx()
  const [rows, total] = await Promise.all([listReclaimPending(ctx), countReclaimPending(ctx)])
  return Response.json({ total, rows })
})
