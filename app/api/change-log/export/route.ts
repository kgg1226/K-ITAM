import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { exportChangesCsv } from '@/core/app/record/change-log'

export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const p = new URL(req.url).searchParams
  const csv = await exportChangesCsv(ctx, {
    entity: p.get('entity') ?? undefined,
    from: p.get('from') ?? undefined,
    to: p.get('to') ?? undefined,
  })
  const day = new Date().toISOString().slice(0, 10)
  return new Response(csv, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="change-log-${day}.csv"`,
    },
  })
})
