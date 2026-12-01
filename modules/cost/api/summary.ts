import { z } from 'zod'
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { RENEW_SOON_DAYS } from '@/core/domain/day'
import { getCostSummary, listRenewals } from '../service'
import { Period } from './accruals'

const Within = z.coerce.number().int().min(1).max(365)

/**
 * 실제 지출과 월 환산을 나란히. 어느 쪽인지 이름을 붙여 보낸다 — 03-flows 13.
 * `?renewals=` 를 주면 갱신이 다가온 계약을 대신 돌려준다.
 */
export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const p = new URL(req.url).searchParams

  const within = p.get('renewals')
  if (within !== null) {
    // 빈 값은 기본 갱신 임박(90일, `RENEW_SOON_DAYS`), 숫자가 아니면 400 이다. 조용히 기본값으로 바꾸지 않는다.
    const days = within === '' ? RENEW_SOON_DAYS : Within.parse(within)
    return Response.json(await listRenewals(ctx, days))
  }

  const from = Period.parse(p.get('from'))
  const to = Period.parse(p.get('to'))
  return Response.json(await getCostSummary(ctx, { from, to }))
})
