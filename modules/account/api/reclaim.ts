import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { listReclaimPending } from '../service'

/** 비어야 정상인 목록이다. 계정 관리 화면 맨 위에 둔다 — docs/screens.md. */
export const GET = handler(async () => {
  const ctx = await requireCtx()
  return Response.json(await listReclaimPending(ctx))
})
