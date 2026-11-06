import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { exportChangesCsv } from '@/core/app/record/change-log'
import { kstToday } from '@/core/domain/day'

export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const p = new URL(req.url).searchParams
  const csv = await exportChangesCsv(ctx, {
    entity: p.get('entity') ?? undefined,
    from: p.get('from') ?? undefined,
    to: p.get('to') ?? undefined,
  })
  // 파일명은 내려받은 사람의 달력 날짜다. UTC 로 자르면 한국 오전 9시 전에 전날이 된다.
  const day = kstToday()
  return new Response(csv, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="change-log-${day}.csv"`,
    },
  })
})
