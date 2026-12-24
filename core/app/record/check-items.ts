// 정기 점검 자산마다 결과(`periodic_check.items`, 02-data-model)의 읽기 창구 — 모듈이 태그 색을 정할 때 쓴다(03-flows 26).
// 정기 점검 화면(core/app/record/periodic-check)과 따로 둔다 — 그 파일은 core/slots(모듈 목록)를 부르므로 모듈이 import 하면 고리가 생긴다.

import { prisma } from '@/core/infra/db'
import type { ItemizedCheck } from '@/core/slots'

/**
 * 가장 최근 기간의 완료 기록에서 이상 있음으로 남긴 자산 id(03-flows 26 "인터넷 접속 통제 확인 줄" 태그, 13-322 ② · 리뷰 R-274).
 * 다음 기간을 완료하면 그 기록으로 바뀐다. 기록이 없거나 모양이 다르면 빈 집합. 권한 판정 없음 — 부르는 쪽이 태그를 그릴지 정한다
 */
export async function latestIssueAssetIds(task: ItemizedCheck): Promise<Set<string>> {
  const row = await prisma.periodicCheck.findFirst({ where: { task }, orderBy: [{ period: 'desc' }, { checkedAt: 'desc' }], select: { items: true } })
  if (!row || !Array.isArray(row.items)) return new Set()
  return new Set(row.items.flatMap((x) => {
    const it = x as { assetId?: unknown; result?: unknown } | null
    return it && typeof it.assetId === 'string' && it.result === 'ISSUE' ? [it.assetId] : []
  }))
}
