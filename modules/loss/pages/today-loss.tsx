import type { PanelProps } from '@/core/slots'
import { TodayCard } from '@/core/ui/today-card'
import { countOpenIncidents } from '../service'
import { ko } from '../locales/ko'

/** 오늘 할 일 — 판정 대기(분실 의심 · 조사 중, 분실 외 종류 포함 — screens.md "대시보드", 13-286 ②). 분실 자산 카드를 넓힌 것이라 위험색을 그대로 둔다. 누르면 판정 대기 표로. */
export default async function TodayLoss({ ctx, locale }: PanelProps) {
  const n = await countOpenIncidents(ctx)
  return (
    <TodayCard
      tone={n.open > 0 ? 'danger' : null}
      label={ko.lossTodayLabel}
      count={n.open}
      sub={ko.lossTodayNotStarted(n.notStarted)}
      href={`/${locale}/incidents#awaiting`}
    />
  )
}
