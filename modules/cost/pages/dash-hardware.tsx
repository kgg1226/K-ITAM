import type { PanelProps } from '@/core/slots'
import { won } from '@/core/domain/money-view'
import { showDate } from '@/core/ui/date'
import { getHardwareCard } from '../service'
import { ko } from '../locales/ko'
import { CostCard, type CostFigure } from './cost-card'
import { withLocale } from './dash-software'

const d = ko.dash

/**
 * 대시보드 — 하드웨어 비용 카드(screens.md "대시보드", 03-flows 13). `cost.dashHardware` 가 숨김이면 부르지 않는다.
 * 교체 예정 줄은 `cost.replacement` 도 보여야 그린다. 구매가가 있는 자산이 하나도 없으면 빈 원 그래프(₩0 · 0.0%) 대신
 * 무엇을 하면 채워지는지 적는다(03-decisions 13-152 ③, 리뷰 R-63 사).
 */
export default async function DashHardware({ ctx, locale }: PanelProps) {
  const c = await getHardwareCard(ctx)
  const figures: CostFigure[] = [
    {
      label: d.held, value: won(c.heldKrw), unit: d.assetCount(c.heldCount),
      ...(c.noPriceCount > 0 ? { sub: d.noPrice(c.noPriceCount) } : {}),
    },
    { label: d.lease, value: won(c.leaseKrw) },
  ]
  if (c.replacement) {
    figures.push({
      label: d.replacement(c.replacement.label), value: won(c.replacement.amountKrw), unit: d.assetCount(c.replacement.count),
      ...(c.replacement.overdue > 0 ? { sub: d.overdue(c.replacement.overdue) } : {}), tone: 'warn',
    })
  }
  return (
    <CostCard
      locale={locale}
      id="cost-hw"
      title={d.hwTitle}
      basis={d.basis(showDate(c.period))}
      figures={figures}
      tabs={c.pricedCount === 0 ? [] : withLocale(c.tabs, locale)}
      extra={c.pricedCount === 0 ? <p className="cost-card__empty">{d.hwNoPriced}</p> : undefined}
      notes={c.replacement ? [d.replacementNote] : []}
    />
  )
}
