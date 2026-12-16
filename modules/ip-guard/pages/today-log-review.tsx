import type { PanelProps } from '@/core/slots'
import { TodayCard } from '@/core/ui/today-card'
import { getLogReview } from '../service'
import { monthNumber } from '../rules'
import { ko } from '../locales/ko'

/** 오늘 할 일 — 지난달분 로그 점검(03-flows 25 · 13-241). 급한 일이 아니라 무채색이고, 기록하면 사라진다. */
export default async function TodayLogReview({ ctx, locale }: PanelProps) {
  const r = await getLogReview(ctx)
  if (r.review) return null
  return (
    <TodayCard
      tone={null}
      label={ko.reviewTodayLabel}
      count={1}
      sub={ko.reviewTodaySub(monthNumber(r.month))}
      href={`/${locale}/settings/login-log`}
    />
  )
}
