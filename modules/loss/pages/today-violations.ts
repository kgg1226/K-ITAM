import type { PanelProps } from '@/core/slots'
import type { TodayItem } from '@/core/domain/today'
import { countViolations, getViolationDays } from '../service'
import { ko } from '../locales/ko'

/** 오늘 할 일 "분실 조치 n건"(조치 필요 구역 — 13-376 ③, 03-flows 46 · 13-325 ②). 무채색, 0 이면 보이지 않는다. 누르면 조치 필요 탭 */
export default async function todayViolations({ ctx, locale }: PanelProps): Promise<TodayItem[]> {
  const n = await countViolations(ctx)
  return [{ label: ko.violation.todayLabel, count: n, sub: ko.violation.todaySub(getViolationDays()), href: `/${locale}/violations` }]
}
