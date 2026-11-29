import type { PanelProps } from '@/core/slots'
import { TodayCard } from '@/core/ui/today-card'
import { countWipeRequired } from '../service'
import { ko } from '../locales/ko'
import { assetListHref } from '@/core/ui/links'

/** 오늘 할 일 — 초기화 필요(screens.md "대시보드", 단계 U-7). 급한 둘 가운데 하나라 주의색이다. */
export default async function TodayWipe({ ctx, locale }: PanelProps) {
  const n = await countWipeRequired(ctx)
  return (
    <TodayCard
      tone={n.total > 0 ? 'warn' : null}
      label={ko.dashWipe}
      count={n.total}
      sub={ko.dashWipeOverdue(n.overdue)}
      href={assetListHref(locale, { status: 'WIPE_REQUIRED' })}
    />
  )
}
