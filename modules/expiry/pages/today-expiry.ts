import type { PanelProps } from '@/core/slots'
import type { TodayItem } from '@/core/domain/today'
import { RENEW_SOON_DAYS, TODAY_DUE_DAYS } from '@/core/domain/day'
import { assetListHref, contractListHref } from '@/core/ui/links'
import { countDueSoon } from '../service'
import { ko } from '../locales/ko'

/**
 * 오늘 할 일 "계약 갱신" · "무상 수리 만료"(조치 필요 구역 — 13-376 ② · 13-446 · 리뷰 R-416). 0건도 보인다(S-16).
 * 같은 자리에 계약 갱신이 먼저다. 계약을 볼 수 없으면 "계약 갱신" 항목을 돌려주지 않는다(0 으로 그리지 않는다, 리뷰 R-63 가).
 * 각 항목은 숫자와 같은 조건의 목록을 연다 — 계약 목록 `?state=renew` · 자산 목록 `?due=warranty`(13-401 ③).
 */
export default async function todayExpiry({ ctx, locale }: PanelProps): Promise<TodayItem[]> {
  const n = await countDueSoon(ctx)
  const warranty: TodayItem = {
    label: ko.warrantyTodayLabel,
    count: n.warranty,
    sub: ko.warrantyTodaySub(TODAY_DUE_DAYS),
    href: assetListHref(locale, { due: 'warranty' }),
  }
  if (n.contracts === null) return [warranty]
  return [{
    label: ko.renewTodayLabel,
    count: n.contracts.total,
    sub: ko.renewTodaySub(RENEW_SOON_DAYS, n.contracts.past),
    href: contractListHref(locale, { state: 'renew' }),
  }, warranty]
}
