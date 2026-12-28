import type { PanelProps } from '@/core/slots'
import { reasonsSub, type TodayItem } from '@/core/domain/today'
import { common } from '@/core/locales/ko'
import { countRecheckToday } from '../service'
import { ko } from '../locales/ko'

/** 오늘 할 일 "재확인 필요 n대"(확인 필요 구역 — 13-376 ②④, 13-366 ⑤). 사유는 OS 변경 · 판정 변경. 누르면 보안 지원 종료 */
export default async function todayRecheck({ ctx, locale }: PanelProps): Promise<TodayItem[]> {
  const n = await countRecheckToday(ctx)
  if (!n) return []
  const sub = reasonsSub(n.reasons.map((r) => ko.recheckReason[r]), common.today.more, Object.values(ko.recheckReason)) ?? ''
  return [{ label: ko.needsRecheck, count: n.count, sub, href: `/${locale}/eol` }]
}
