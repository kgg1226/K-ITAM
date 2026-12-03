import type { PanelProps } from '@/core/slots'
import { TodayCard } from '@/core/ui/today-card'
import { countDueSoon } from '../service'
import { ko } from '../locales/ko'
import { assetListHref } from '@/core/ui/links'

/**
 * 오늘 할 일 — 30일 안에 만료(계약 갱신 · 보증, screens.md "대시보드", 단계 U-7). 계약은 비용 조회 권한이 있을 때만 센다 —
 * 만료 알림과 같은 규칙이다. 권한이 없으면 보조 줄은 "무상 수리 n" 하나다(리뷰 R-63 가). 목록은 보증 만료 자산으로 간다.
 */
export default async function TodayExpiry({ ctx, locale }: PanelProps) {
  const n = await countDueSoon(ctx)
  return (
    <TodayCard
      tone={null}
      label={ko.expiryTodayLabel}
      count={(n.contracts ?? 0) + n.warranty}
      sub={n.contracts === null ? ko.expiryTodayWarranty(n.warranty) : ko.expiryTodayParts(n.contracts, n.warranty)}
      href={assetListHref(locale, { warranty: 'month' })}
    />
  )
}
