import type { PanelProps } from '@/core/slots'
import { reasonsSub, type TodayItem } from '@/core/domain/today'
import { common } from '@/core/locales/ko'
import { peopleHref } from '@/core/ui/links'
import { countPeopleChecksToday } from '../service'
import { ko } from '../locales/ko'

/** 오늘 할 일 "임직원 변경 확인 n건"(확인 필요 구역 — 13-376 ②④, 13-357). 사유는 자동 반영 확인 필요 이유. 누르면 임직원 목록 "확인 필요" */
export default async function todayPeopleCheck({ ctx, locale }: PanelProps): Promise<TodayItem[]> {
  const n = await countPeopleChecksToday(ctx)
  if (!n) return []
  const sub = reasonsSub(n.reasons.map((r) => ko.peopleSync.reason[r]), common.today.more, Object.values(ko.peopleSync.reason)) ?? ''
  return [{ label: ko.todayPeopleCheck, count: n.count, sub, href: peopleHref(locale, { status: 'CHECK' }) }]
}
