import type { PanelProps } from '@/core/slots'
import { FigureCard } from '@/core/ui/figure-card'
import { assetListHref } from '@/core/ui/links'
import { getHardwareCount } from '../service'
import { ko } from '../locales/ko'

/**
 * 대시보드 카드 줄 — "하드웨어 자산 n대"(03-decisions 13-102, screens.md "대시보드" 카드 줄, 기준 그림 U3).
 * 아래 줄은 대분류별 대수 앞 셋 + 기타. 숫자는 자산 목록으로 간다.
 */
export default async function CardHardware({ ctx, locale }: PanelProps) {
  const h = await getHardwareCount(ctx)
  const parts = [...h.top.map((g) => `${g.name} ${g.count}`), ...(h.rest > 0 ? [ko.cardHardwareRest(h.rest)] : [])]
  return (
    <FigureCard
      label={ko.cardHardware}
      value={ko.cardHardwareValue(h.total)}
      href={assetListHref(locale)}
      lines={[parts.length > 0 ? parts.join(' · ') : ko.cardHardwareNone]}
    />
  )
}
