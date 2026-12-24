import type { PanelProps } from '@/core/slots'
import { TodayCard } from '@/core/ui/today-card'
import { countViolations, getViolationDays } from '../service'
import { ko } from '../locales/ko'

/** 오늘 할 일 — 조치 필요 n건(03-flows 46 "오늘 할 일", 13-325 ② · 리뷰 R-277). 무채색, 0 이면 그리지 않는다. 누르면 조치 필요 탭 */
export default async function TodayViolations({ ctx, locale }: PanelProps) {
  const n = await countViolations(ctx)
  if (n === 0) return null
  return (
    <TodayCard tone={null} label={ko.violation.todayLabel} count={n} sub={ko.violation.todaySub(getViolationDays())} href={`/${locale}/violations`} />
  )
}
