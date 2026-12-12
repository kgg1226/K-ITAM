import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canSeeCost } from '@/core/domain/auth/policy'
import { orNotFound } from '@/core/http/page-guard'
import { won } from '@/core/domain/money-view'
import { showDate } from '@/core/ui/date'
import { FilterBar } from '@/core/ui/filter-bar'
import { PageHead } from '@/core/ui/page-head'
import { dashboardHref, softwareHref } from '@/core/ui/links'
import { pickOne } from '../rules'
import { getIdleSeatsFinance } from '../service'
import type { IdleSeatsFinanceDto } from '../dto'
import { ko } from '../locales/ko'
import { FinStack } from './fin-stack'

const h = ko.hw
const x = ko.finx
const t = x.idle

const MONTHS = [12, 6, 3] as const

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
  // 상단 요약은 누계 금액만(13-208) — 금액이 숨김이면 설명만
  const desc = d.totalKrw === undefined ? t.desc : `${t.desc} ${t.head(d.months, won(d.totalKrw))}`

  return (
    <section className="fin-page">
      <p className="fin-page__crumb">
        <Link href={dashboardHref(locale)}>{h.crumbDashboard}</Link>
        <span aria-hidden="true"> › </span>{h.crumbFinance}<span aria-hidden="true"> › </span>{t.title}
      </p>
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
          <Bars d={d} />
          {d.trend && <Trend trend={d.trend} now={d.now} />}
          <Table d={d} locale={locale} />
        </>
      )}
      <p className="fin-page__note">{t.recordNote} {t.foot}</p>
    </section>
  )
}

function Bars({ d }: { d: IdleSeatsFinanceDto }) {
  // 막대 길이는 플랜마다 max(상한, 사용) 가운데 가장 큰 것에 맞춘다 — 사용 · 미사용 칸이 같은 자로 잰 길이
  const max = d.plans.reduce((m, p) => Math.max(m, p.used + p.idle), 0)
  return (
    <section className="fin-page__card" aria-labelledby="fin-idle-bars">
      <div className="fin-page__head">
        <h2 id="fin-idle-bars">{t.barsTitle}</h2>
      </div>
      <ul className="fin-page__bars">
        {d.plans.map((p) => {
          const whole = max > 0 ? ((p.used + p.idle) / max) * 100 : 0
          return (
            <li key={p.planId}>
              <span className="fin-page__label">{p.label}<small>{t.barSub(p.teams, p.cap, p.streak)}</small></span>
              <span className="fin-page__track">
                <span className="fin-page__stack" style={{ inlineSize: `${whole}%` }}>
                  {p.used > 0 && <span className="fin-page__seg fin-page__seg--used" style={{ flexGrow: p.used }}>{t.used(p.used)}</span>}
                  {p.idle > 0 && <span className="fin-page__seg fin-page__seg--idle" style={{ flexGrow: p.idle }}>{t.idle(p.idle)}</span>}
                </span>
              </span>
              <span className="fin-page__value">{p.krw === undefined ? t.idle(p.idle) : won(p.krw)}</span>
            </li>
          )
        })}
      </ul>
      {d.totalKrw !== undefined && <p className="fin__note">{t.barNote}</p>}
    </section>
  )
}

function Trend({ trend, now }: { trend: NonNullable<IdleSeatsFinanceDto['trend']>; now: IdleSeatsFinanceDto['now'] }) {
  const periods = trend.map((p) => p.period)
  const last = trend[trend.length - 1]!
  return (
    <section className="fin-page__card" aria-labelledby="fin-idle-trend">
      <div className="fin-page__head">
        <h2 id="fin-idle-trend">{t.trendTitle}</h2>
        <span>{showDate(last.period)} <b>{won(last.krw)}</b></span>
      </div>
      {/* 쌓인 막대(13-211) — 미사용 좌석의 월 결제 · 연 결제 월분, 칸마다 금액을 글로 */}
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
      {now && <NowList now={now} />}
    </section>
  )
}

/**
 * 그래프 아래 목록(03-decisions 13-207) — 이번 달 미사용 비용과 플랜별 "이름 n석 ₩n" 을 금액이 큰 순서로 모두("그 외" 없음). 이어진 달이
 * 3개월 이상인 줄에 태그 "정리 권고". 숫자는 표 · 그래프와 같은 셈이다.
 */
function NowList({ now }: { now: NonNullable<IdleSeatsFinanceDto['now']> }) {
  return (
    <div className="fin-page__now">
      <p className="fin-page__now-head">{t.nowTitle} <b>{won(now.krw)}</b></p>
      {now.rows.length > 0 && (
        <ul className="fin-page__now-list" aria-label={t.nowLabel}>
          {now.rows.map((r) => (
            <li key={r.planId}>
              <span className="fin-page__now-name">{r.label}</span>
              {r.cleanup && <span className="tag tag--warn">{t.cleanup}</span>}
              <span className="fin-page__now-num">{x.seats(r.idle)} <b>{r.krw === null ? x.noFx : won(r.krw)}</b></span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Table({ d, locale }: { d: IdleSeatsFinanceDto; locale: string }) {
  const c = t.cols
  const amount = d.totalKrw !== undefined
  return (
    <div className="fin-page__card fin-page__table-wrap">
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
