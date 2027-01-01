import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canSeeCost } from '@/core/domain/auth/policy'
import { orNotFound } from '@/core/http/page-guard'
import { won } from '@/core/domain/money-view'
import { showDate } from '@/core/ui/date'
import { FilterBar } from '@/core/ui/filter-bar'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { softwareHref } from '@/core/ui/links'
import { needsCleanup, pickOne } from '../rules'
import { getIdleSeatsFinance } from '../service'
import type { IdleSeatsFinanceDto } from '../dto'
import { ko } from '../locales/ko'
import { FinStack } from './fin-stack'
import { IdleFigures, IdlePlanCards } from './idle-info'

const x = ko.finx
const t = x.idle

const MONTHS = [12, 6, 3] as const

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: t.title }

/**
 * 소프트웨어 미사용 좌석 비용(screens "재무 상세" `/finance/idle-seats`, 03-flows 13 표 "미사용 좌석 비용(누계)", 03-decisions 13-185 · 13-182,
 * 리뷰 R-100, 기준 시안 `docs/design/mockup/finance-1204/Finance-IdleSeats`). `cost` 조회와 `cost.dashSoftware` 가 없으면 404. 기간은 주소에
 * 둔다(모르는 값이면 12개월). 막대는 칸 안에 "사용 n석" · "미사용 n석" 글이 있어 색만으로 가르지 않는다.
 */
export default async function FinanceIdleSeatsPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ months?: string | string[] }>
}) {
  const ctx = await requireCtx()
  if (!canSeeCost(ctx)) notFound()
  const { locale } = await props.params
  const q = await props.searchParams
  const d = await orNotFound(getIdleSeatsFinance(ctx, { months: pickOne(q.months, MONTHS) }))
  // 머리 설명 문장은 없다(13-247, 리뷰 R-185). 상단 요약은 누계 금액만(13-208) — 인포그래픽형(R-157)에서는 위 "미사용 비용 누계" 카드가
  // 그 요약이다. 카드가 없을 때(단가 플랜 없음)만 머리 아래에 둔다
  const desc = d.totalKrw === undefined || d.plans.length > 0 ? undefined : t.head(d.months, won(d.totalKrw))

  return (
    <section className="fin-page">
      {/* 비용·계약의 탭 한 줄(screens/cost "비용·계약의 탭", 13-393 ② · 리뷰 R-336) — 예전 "대시보드 › 재무 › 이름" 줄을 대신한다 */}
      <Tabs items={tabsOf(ctx, '/finance/idle-seats')} current="/finance/idle-seats" locale={locale} />
      <PageHead title={t.title} desc={desc} />
      {/* 거르기 값은 주소가 정본이다 — 뒤로 가기로 돌아온 쪽에 브라우저가 앞서 고른 값을 되살려 칸과 주소가 어긋나지 않게 autoComplete=off */}
      <FilterBar label={t.months} search={(
        <div>
          <label htmlFor="fin-months">{t.months}</label>
          <select autoComplete="off" id="fin-months" name="months" defaultValue={String(d.months)}>
            {MONTHS.map((v) => <option key={v} value={v}>{t.monthsOpt[v]}</option>)}
          </select>
        </div>
      )} />
      {d.recorded !== null && <p className="fin-page__note"><span className="tag tag--quiet">{t.recorded(d.recorded)}</span></p>}

      {d.plans.length === 0 ? <p className="fin-page__empty">{t.empty}</p> : (
        <>
          <IdleFigures d={d} />
          <IdlePlanCards d={d} locale={locale} />
          {d.trend && <Trend trend={d.trend} />}
          <Table d={d} locale={locale} />
        </>
      )}
    </section>
  )
}

function Trend({ trend }: { trend: NonNullable<IdleSeatsFinanceDto['trend']> }) {
  const periods = trend.map((p) => p.period)
  const last = trend[trend.length - 1]!
  return (
    <section className="fin-page__card" aria-labelledby="fin-idle-trend">
      <div className="fin-page__head">
        <h2 id="fin-idle-trend">{t.trendTitle}</h2>
        <span>{showDate(last.period)} <b>{won(last.krw)}</b></span>
      </div>
      {/* 쌓인 막대(13-211) — 미사용 좌석의 월 결제 · 연 결제 월분. 막대 위 합계와 머리 범례 한 번(13-247, 리뷰 R-185). 이번 달 금액 ·
          플랜 줄은 위 "이번 달 미사용 비용" 카드와 아래 표가 말한다 */}
      <FinStack
        label={t.chartLabel(showDate(periods[0]), showDate(last.period), won(last.krw))}
        periods={periods}
        missing={(i) => !trend[i]!.recorded}
        missingText={t.noRecord}
        parts={[
          { key: 'monthly', label: ko.fin.payMonthly, tone: 'paid', values: trend.map((p) => p.monthly) },
          { key: 'annual', label: ko.fin.payAnnual, tone: 'accrued', values: trend.map((p) => p.annual) },
        ]}
      />
    </section>
  )
}

function Table({ d, locale }: { d: IdleSeatsFinanceDto; locale: string }) {
  const c = t.cols
  const amount = d.totalKrw !== undefined
  return (
    <div className="fin-page__card fin-page__table-wrap fin-page__table-wrap--scroll" role="region" aria-label={t.tableLabel} tabIndex={0}>
      <table className="fin-page__table">
        <thead>
          <tr>
            <th scope="col">{c.plan}</th>
            <th scope="col" className="num">{c.idle}</th>
            {amount && <th scope="col" className="num">{c.unit}</th>}
            <th scope="col" className="num">{c.streak}</th>
            {amount && <th scope="col" className="num">{c.total}</th>}
          </tr>
        </thead>
        <tbody>
          {d.plans.map((p) => (
            <tr key={p.planId}>
              <th scope="row" data-label={c.plan}>
                {/* 소프트웨어 상세의 그 플랜 칩 — 계정 목록이 그 플랜으로 걸린다 */}
                <Link href={softwareHref(locale, p.softwareId, { plan: p.planId })}>{p.label}</Link>
                {/* 정리 권고(13-207) — 그래프 아래 목록이 빠져 이름 바로 뒤로 옮겼다(13-247, 리뷰 R-185 · 디자인 확인 2026/12/17) */}
                {needsCleanup(p.streak) && <>{' '}<span className="tag tag--warn">{t.cleanup}</span></>}
              </th>
              <td className="num" data-label={c.idle}>{x.seats(p.idle)}</td>
              {amount && <td className="num" data-label={c.unit}>{p.seatKrw ? won(p.seatKrw) : x.noFx}</td>}
              <td className="num" data-label={c.streak}>{t.streak(p.streak)}</td>
              {amount && <td className="num" data-label={c.total}>{won(p.krw ?? '0')}</td>}
            </tr>
          ))}
          <tr className="fin-page__sum">
            <th scope="row" data-label={c.plan}>{t.sum}</th>
            <td className="num" data-label={c.idle}>{x.seats(d.idleSeats)}</td>
            {amount && <td className="num" aria-hidden="true" />}
            <td className="num" aria-hidden="true" />
            {amount && <td className="num" data-label={c.total}>{won(d.totalKrw!)}</td>}
          </tr>
        </tbody>
      </table>
    </div>
  )
}
