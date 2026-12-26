import type { PanelProps } from '@/core/slots'
import { reasonsSub, type TodayItem } from '@/core/domain/today'
import { common } from '@/core/locales/ko'
import { accountListHref } from '@/core/ui/links'
import { countSeatChecksToday } from '../service'
import { ko } from '../locales/ko'

/** 오늘 할 일 "시트 확인 필요 n건"(확인 필요 구역 — 13-376 ②④, 13-349). 사유는 사람 없음 · 이메일 중복. 누르면 계정 목록 "확인 필요" */
export default async function todaySeat({ ctx, locale }: PanelProps): Promise<TodayItem[]> {
  const n = await countSeatChecksToday(ctx)
  if (!n) return []
  const sub = reasonsSub(n.reasons.map((r) => ko.seatReason[r]), common.today.more, Object.values(ko.seatReason)) ?? ''
  return [{ label: ko.todayItems.seat, count: n.count, sub, href: accountListHref(locale, { view: ['check'] }) }]
}
