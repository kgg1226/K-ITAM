import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { exportChangesCsv } from '@/core/app/record/change-log'
import { changeTarget } from '@/core/domain/change-target'
import { kstToday } from '@/core/domain/day'
import { fileResponse } from '@/core/http/download'

export const GET = handler(async (req: Request) => {
  const ctx = await requireCtx()
  const p = new URL(req.url).searchParams
  const entity = p.getAll('entity').filter((v) => v !== '')
  // 대상 하나만(03-decisions 13-24) — 화면과 같은 판정. 아니면 거르지 않는다
  const target = changeTarget(entity, p.getAll('id'))
  const csv = await exportChangesCsv(ctx, {
    // 대상 종류는 여럿 올 수 있다(R-36) — 화면의 목록 · 건수와 같은 조건
    entity,
    entityId: target?.entityId,
    from: p.get('from') ?? undefined,
    to: p.get('to') ?? undefined,
  })
  // 파일명은 내려받은 사람의 달력 날짜다. UTC 로 자르면 한국 오전 9시 전에 전날이 된다.
  return fileResponse(csv, `change-log-${kstToday()}.csv`, 'text/csv; charset=utf-8')
})
