// 실제 권한 내보내기 — 권한 검토 증적(07-permissions "ISMS-P 관점" 2.5.5, "내려받기 지점"). 최고 관리자만.
import { requireCtx } from '@/core/auth/require-ctx'
import { handler } from '@/core/http/respond'
import { exportEffectivePermissions } from '@/core/app/access/admin'
import { kstToday } from '@/core/domain/day'
import { fileResponse } from '@/core/http/download'

export const GET = handler(async () => {
  const ctx = await requireCtx()
  const csv = await exportEffectivePermissions(ctx)
  // 파일명은 내려받은 사람의 달력 날짜다.
  return fileResponse(csv, `effective-permissions-${kstToday()}.csv`, 'text/csv; charset=utf-8')
})
