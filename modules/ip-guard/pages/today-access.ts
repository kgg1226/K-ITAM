import type { PanelProps } from '@/core/slots'
import type { TodayItem } from '@/core/domain/today'
import { accessLocationHref } from '@/core/ui/links'
import { countUnconfirmedAccess } from '../service'
import { ko } from '../locales/ko'

/** 오늘 할 일 "해외 접속 n건"(확인 필요 구역 — 13-376 ②, 13-257 ⑤). 숫자만 주황, 0 이면 보이지 않는다. 누르면 접속 위치 미확인 */
export default async function todayAccess({ ctx, locale }: PanelProps): Promise<TodayItem[]> {
  const n = await countUnconfirmedAccess(ctx)
  if (n === null) return []
  return [{ numWarn: true, label: ko.access.today, count: n, sub: ko.access.unconfirmed, href: accessLocationHref(locale, { filter: 'unconfirmed' }) }]
}
