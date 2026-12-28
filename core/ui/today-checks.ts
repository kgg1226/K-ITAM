import type { PanelProps } from '@/core/slots'
import type { TodayItem } from '@/core/domain/today'
import { countOpenPeriodicChecks } from '@/core/app/record/periodic-check'
import { common } from '@/core/locales/ko'

/**
 * 오늘 할 일 "정기 점검 n건"(조치 필요 구역 — 13-376 ②, 03-flows 26 "대시보드", 13-249 ⑥). n 은 볼 수 있는 줄 가운데 기한이 지났거나
 * 기한까지 14일 이하인 미완료 수(13-326 ③ — 기준은 title), 누르면 정기 점검 탭. 기한 지남이 있으면 숫자만 주황. 0 이면 보이지 않는다.
 */
export default async function todayChecks({ ctx, locale }: PanelProps): Promise<TodayItem[]> {
  const { open, overdue } = await countOpenPeriodicChecks(ctx)
  return [{
    numWarn: overdue > 0,
    label: common.checks.todayLabel,
    count: open,
    sub: overdue > 0 ? common.checks.todayOverdue(overdue) : common.checks.todayOpen,
    href: `/${locale}/settings/checks`,
    title: common.checks.todayTitle,
  }]
}
