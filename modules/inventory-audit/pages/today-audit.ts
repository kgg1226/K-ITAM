import type { PanelProps } from '@/core/slots'
import type { TodayItem } from '@/core/domain/today'
import { assetListHref } from '@/core/ui/links'
import { countUnconfirmed } from '../service'
import { ko } from '../locales/ko'

/** 오늘 할 일 "실사 미확인"(조치 필요 구역 — 13-376 ②). 0건도 보인다(S-16). 누르면 자산 목록 실사 미확인 */
export default async function todayAudit({ ctx, locale }: PanelProps): Promise<TodayItem[]> {
  const n = await countUnconfirmed(ctx)
  return [{
    keepZero: true,
    label: ko.auditTodayLabel,
    count: n.missing,
    sub: n.nearestGraceDays === null ? ko.auditTodayNoGrace : ko.auditTodayGrace(n.nearestGraceDays),
    href: assetListHref(locale, { auditUnchecked: '1' }),
  }]
}
