import type { PanelProps } from '@/core/slots'
import { reasonsSub, type TodayItem } from '@/core/domain/today'
import { common } from '@/core/locales/ko'
import { accountListHref } from '@/core/ui/links'
import { countReclaimToday } from '../service'
import { ko } from '../locales/ko'

/** 오늘 할 일 "회수 대기 계정 n개"(조치 필요 구역 — 13-376 ②④). 회색, 사유 둘까지. 누르면 계정 목록 "확인 필요" */
export default async function todayReclaim({ ctx, locale }: PanelProps): Promise<TodayItem[]> {
  const n = await countReclaimToday(ctx)
  const sub = reasonsSub(n.reasons.map((r) => ko.todayItems.reclaimReason[r]), common.today.more, Object.values(ko.todayItems.reclaimReason)) ?? ''
  return [{ label: ko.todayItems.reclaim, count: n.count, sub, href: accountListHref(locale, { view: ['check'] }) }]
}
