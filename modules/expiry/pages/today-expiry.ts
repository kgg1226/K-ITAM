import type { PanelProps } from '@/core/slots'
import type { TodayItem } from '@/core/domain/today'
import { assetListHref, contractListHref } from '@/core/ui/links'
import { countDueSoon } from '../service'
import { ko } from '../locales/ko'

/** 오늘 할 일 "30일 안에 만료"(조치 필요 구역 — 13-376 ②). 0건도 보인다(S-16). 계약을 볼 수 없으면 보증만 센다 */
export default async function todayExpiry({ ctx, locale }: PanelProps): Promise<TodayItem[]> {
  const n = await countDueSoon(ctx)
  return [{
    label: ko.expiryTodayLabel,
    count: (n.contracts ?? 0) + n.warranty,
    sub: n.contracts === null ? ko.expiryTodayWarranty(n.warranty) : ko.expiryTodayParts(n.contracts, n.warranty),
    // 여는 목록은 건수와 같은 조건(13-401 ③ · R-354) — 무상 수리가 있으면 자산 목록 `?due=warranty`, 계약만 있으면 갱신 임박 계약, 둘 다 0이면 자산 목록
    href: n.warranty > 0
      ? assetListHref(locale, { due: 'warranty' })
      : (n.contracts ?? 0) > 0 ? contractListHref(locale, { state: 'renew' }) : assetListHref(locale),
  }]
}
