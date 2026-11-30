import type { PanelProps } from '@/core/slots'
import { currencySymbol, rate, won } from '@/core/domain/money-view'
import { showDate } from '@/core/ui/date'
import { getSoftwareCard } from '../service'
import type { CostTabDto } from '../dto'
import { ko } from '../locales/ko'
import { CostCard } from './cost-card'

const d = ko.dash

/** 조각 안의 이동은 화면의 언어 경로를 붙인다 */
export const withLocale = (tabs: CostTabDto[], locale: string): CostTabDto[] =>
  tabs.map((t) => ({ ...t, lines: t.lines.map((l) => (l.href ? { ...l, href: `/${locale}${l.href}` } : l)) }))

/**
 * 대시보드 — 소프트웨어 비용 카드(screens.md "대시보드", 03-flows 13). `cost.dashSoftware` 가 숨김이면 slot 이 이 조각을
 * 부르지도 않는다(05-questions X-1).
 */
export default async function DashSoftware({ ctx, locale }: PanelProps) {
  const c = await getSoftwareCard(ctx)
  const diff = BigInt(c.diffKrw)
  const notes: string[] = []
  if (c.fx.length > 0) {
    const refs = c.fx.map((f) => d.fxRef(showDate(f.date), currencySymbol(f.currency), rate(f.rate))).join(' · ')
    notes.push(`${d.fxNote} ${d.fxRefHead} ${refs}`)
  }
  // 일회성 계약 안내는 카드 맨 아래(2026-11-25, 03-decisions ⑩ S-16)
  if (BigInt(c.oneTimeKrw) > 0n) notes.push(d.oneTimeNote(won(c.oneTimeKrw), c.oneTimeCount))
  return (
    <CostCard
      locale={locale}
      id="cost-sw"
      title={d.swTitle}
      basis={d.basis(showDate(c.period))}
      figures={[
        {
          label: d.month,
          value: won(c.totalKrw),
          sub: `${d.diff} ${diff > 0n ? '+' : ''}${won(c.diffKrw)}`,
          tone: diff > 0n ? 'up' : diff < 0n ? 'down' : undefined,
        },
        { label: d.year(c.yearLabel), value: won(c.yearKrw) },
        { label: d.unused, value: won(c.unusedKrw), unit: d.perMonth, sub: d.seatCount(c.unusedSeats), tone: 'warn' },
      ]}
      tabs={withLocale(c.tabs, locale)}
      users={c.users}
      notes={notes}
      // 이번 달에 걸친 계약이 없고 다음 달 이후에 시작하는 계약이 있으면 까닭을 말한다(03-decisions 13-77)
      empty={c.nextStartDay ? d.emptyNext(showDate(c.nextStartDay)) : undefined}
    />
  )
}
