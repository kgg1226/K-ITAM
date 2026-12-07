import type { PanelProps } from '@/core/slots'
import { getSoftwareCard } from '../service'
import { ko } from '../locales/ko'
import { MonthShare, fxLine } from './dash-software'

/**
 * 대시보드 — 이번 달에 셀 비용 표와 외화 문구(03-flows 13 "대시보드의 비용" — 2026-12-04 두 비용 카드를 비용·계약 비교 탭으로 옮긴 뒤에도
 * 대시보드에 남는 것, 03-decisions 13-105 · 13-186, 리뷰 R-98). 재무 개요(order 10) 아래. 표는 계약 금액을 보이므로 `cost.amount` 도 보일
 * 때만(07-permissions), 표의 합 = 카드 줄 "소프트웨어 월 환산". `cost.dashSoftware` 가 숨김이면 slot 이 부르지 않는다.
 */
export default async function DashMonth({ ctx, locale }: PanelProps) {
  const c = await getSoftwareCard(ctx)
  const fx = fxLine(c)
  const table = c.thisMonth && c.thisMonth.rows.length > 0 ? c.thisMonth : null
  if (!table && !fx) return null
  return (
    <section className="cost-card dash-month" aria-labelledby="month-share-title">
      {table ? <MonthShare t={table} locale={locale} /> : <h3 id="month-share-title" className="sr-only">{ko.dash.monthTitle}</h3>}
      {fx && <p className="cost-card__note">{fx}</p>}
    </section>
  )
}
