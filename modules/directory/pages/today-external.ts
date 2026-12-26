import type { PanelProps } from '@/core/slots'
import type { TodayItem } from '@/core/domain/today'
import { peopleHref } from '@/core/ui/links'
import { countExternalEnded } from '../service'
import { ko } from '../locales/ko'

/** 오늘 할 일 "외부 인력 종료 n명"(조치 필요 구역 — 13-376 ②, 03-flows 39 · R-254). 종료일이 지나 숫자는 주황. 0 이면 보이지 않는다 */
export default async function todayExternal({ ctx, locale }: PanelProps): Promise<TodayItem[]> {
  const n = await countExternalEnded(ctx)
  if (n === null) return []
  return [{ numWarn: true, label: ko.todayExternal, count: n, sub: ko.todayExternalSub, href: peopleHref(locale, { status: 'EXTERNAL_ENDED' }) }]
}
