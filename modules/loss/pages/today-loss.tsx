import type { PanelProps } from '@/core/slots'
import { TodayCard } from '@/core/ui/today-card'
import { countOpenIncidents } from '../service'
import { ko } from '../locales/ko'

/** 오늘 할 일 — 분실 자산(판정을 기다리는 분실 의심 · 조사 중, screens.md "대시보드", 단계 U-7). 급한 둘 가운데 하나라 위험색이다. */
export default async function TodayLoss({ ctx, locale }: PanelProps) {
  const n = await countOpenIncidents(ctx)
  return (
    <TodayCard
      tone={n.open > 0 ? 'danger' : null}
      label={ko.lossTodayLabel}
      count={n.open}
      sub={n.notStarted > 0 ? ko.lossTodayNotStarted(n.notStarted) : null}
      href={`/${locale}/incidents`}
    />
  )
}
