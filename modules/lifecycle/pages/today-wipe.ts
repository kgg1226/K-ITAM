import type { PanelProps } from '@/core/slots'
import type { TodayItem } from '@/core/domain/today'
import { assetListHref } from '@/core/ui/links'
import { countWipeRequired } from '../service'
import { ko } from '../locales/ko'

/**
 * 오늘 할 일 "초기화 필요"(조치 필요 구역 — 13-376 ②). 0건도 보인다(S-16). 있으면 원 바탕 주황. 누르면 자산 목록 초기화 필요 —
 * 분실로 확정한 자산은 건수와 여는 목록에서 함께 뺀다(`exceptLost`, 13-461 · 리뷰 R-428)
 */
export default async function todayWipe({ ctx, locale }: PanelProps): Promise<TodayItem[]> {
  const n = await countWipeRequired(ctx)
  return [{
    tone: n.total > 0 ? 'warn' : null,
    label: ko.dashWipe, count: n.total, sub: ko.dashWipeOverdue(n.overdue), href: assetListHref(locale, { status: 'WIPE_REQUIRED', exceptLost: '1' }),
  }]
}
