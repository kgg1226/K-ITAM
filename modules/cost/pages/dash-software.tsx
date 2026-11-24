import type { PanelProps } from '@/core/slots'
import { currencySymbol, rate, won } from '@/core/domain/money-view'
import { getSoftwareCard } from '../service'
import type { CostTabDto } from '../dto'
import { ko } from '../locales/ko'
import { CostCard } from './cost-card'

const d = ko.dash

/** 'YYYY-MM-DD' → 'YY.MM.DD' */
const short = (day: string) => `${day.slice(2, 4)}.${day.slice(5, 7)}.${day.slice(8, 10)}`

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
    const refs = c.fx.map((f) => d.fxRef(short(f.date), currencySymbol(f.currency), rate(f.rate))).join(' · ')
    notes.push(`${d.fxNote} ${d.fxRefHead} ${refs}`)
  }
  if (BigInt(c.oneTimeKrw) > 0n) notes.push(d.oneTimeNote(won(c.oneTimeKrw)))
  return (
    <CostCard
      id="cost-sw"
      title={d.swTitle}
      basis={d.basis(c.period)}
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
    />
  )
}
