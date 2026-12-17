import type { PanelProps } from '@/core/slots'
import { TodayCard } from '@/core/ui/today-card'
import { accessLocationHref } from '@/core/ui/links'
import { countUnconfirmedAccess } from '../service'
import { ko } from '../locales/ko'

/**
 * 오늘 할 일 "해외 접속 n건"(screens "접속 위치", 03-flows 30 "표시") — 미확인 수, 누르면 기록 탭의 미확인 필터. 의미색은 분실 · 초기화만이라
 * 원은 무채색이고 숫자만 주황(기준 그림 Q40). 0 이거나 꺼져 있으면 그리지 않는다.
 */
export default async function TodayAccess({ ctx, locale }: PanelProps) {
  const n = await countUnconfirmedAccess(ctx)
  if (n === 0) return null
  return (
    <TodayCard tone={null} numWarn label={ko.access.today} count={n} sub={ko.access.unconfirmed} href={accessLocationHref(locale, { filter: 'unconfirmed' })} />
  )
}
