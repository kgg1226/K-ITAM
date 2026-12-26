import type { PanelProps } from '@/core/slots'
import type { TodayItem } from '@/core/domain/today'
import { countOpenIncidents } from '../service'
import { ko } from '../locales/ko'

/** 오늘 할 일 "판정 대기"(조치 필요 구역 — 13-376 ②, 13-286 ②). 0건도 보인다(S-16). 있으면 원 바탕 붉은색. 누르면 보안 사고 판정 대기 */
export default async function todayLoss({ ctx, locale }: PanelProps): Promise<TodayItem[]> {
  const n = await countOpenIncidents(ctx)
  return [{
    tone: n.open > 0 ? 'danger' : null, keepZero: true,
    label: ko.lossTodayLabel, count: n.open, sub: ko.lossTodayNotStarted(n.notStarted), href: `/${locale}/incidents#awaiting`,
  }]
}
