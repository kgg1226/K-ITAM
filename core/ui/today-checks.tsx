import type { PanelProps } from '@/core/slots'
import { TodayCard } from '@/core/ui/today-card'
import { countOpenPeriodicChecks } from '@/core/app/record/periodic-check'
import { common } from '@/core/locales/ko'

/**
 * 오늘 할 일 "정기 점검 n건"(screens "대시보드" 오늘 할 일, 03-flows 26 "대시보드", 03-decisions 13-249 ⑥). n 은 볼 수 있는 줄 가운데
 * 기한이 지났거나 기한까지 14일 이하인 미완료 수(13-326 ③ · 리뷰 R-278 — 기준은 title), 누르면 정기 점검 탭. 급한 일이 아니라 무채색이고, 기한 지남이 있으면 숫자만 주황. 0 이면 그리지 않는다.
 */
export default async function TodayChecks({ ctx, locale }: PanelProps) {
  const { open, overdue } = await countOpenPeriodicChecks(ctx)
  if (open === 0) return null
  return (
    <TodayCard
      tone={null} numWarn={overdue > 0}
      label={common.checks.todayLabel}
      count={open}
      sub={overdue > 0 ? common.checks.todayOverdue(overdue) : common.checks.todayOpen}
      href={`/${locale}/settings/checks`}
      title={common.checks.todayTitle}
    />
  )
}
