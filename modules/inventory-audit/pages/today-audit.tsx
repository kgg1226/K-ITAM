import type { PanelProps } from '@/core/slots'
import { TodayCard } from '@/core/ui/today-card'
import { countUnconfirmed } from '../service'
import { ko } from '../locales/ko'
import { assetListHref } from '@/core/ui/links'

/** 오늘 할 일 — 실사 미확인(유예 중인 자산, screens.md "대시보드", 단계 U-7). */
export default async function TodayAudit({ ctx, locale }: PanelProps) {
  const n = await countUnconfirmed(ctx)
  return (
    <TodayCard
      tone={null}
      label={ko.auditTodayLabel}
      count={n.missing}
      sub={n.nearestGraceDays === null ? ko.auditTodayNoGrace : ko.auditTodayGrace(n.nearestGraceDays)}
      href={assetListHref(locale, { auditUnchecked: '1' })}
    />
  )
}
