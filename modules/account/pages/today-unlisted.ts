import type { PanelProps } from '@/core/slots'
import { reasonsSub, type TodayItem } from '@/core/domain/today'
import { common } from '@/core/locales/ko'
import { softwareListHref } from '@/core/ui/links'
import { countUnlistedToday } from '../service'
import { ko } from '../locales/ko'

/** 오늘 할 일 "등록되지 않은 앱 n개"(확인 필요 구역 — 13-376 ②④, 13-359). 부가 설명은 공급자. 누르면 소프트웨어 목록 구획 */
export default async function todayUnlisted({ ctx, locale }: PanelProps): Promise<TodayItem[]> {
  const n = await countUnlistedToday(ctx)
  if (!n) return []
  return [{ label: ko.todayItems.unlisted, count: n.count, sub: reasonsSub(n.providers, common.today.more, [ko.seatProvider.MICROSOFT]) ?? '', href: softwareListHref(locale, { apps: 'open' }) }]
}
