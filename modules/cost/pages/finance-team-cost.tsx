import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canSeeCost } from '@/core/domain/auth/policy'
import { orNotFound } from '@/core/http/page-guard'
import { changeText, won } from '@/core/domain/money-view'
import { showDate } from '@/core/ui/date'
import { FilterBar } from '@/core/ui/filter-bar'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { costCompareHref } from '@/core/ui/links'
import { pickOne } from '../rules'
import { getTeamCostFinance } from '../service'
import type { TeamCostFinanceDto } from '../dto'
import { ko } from '../locales/ko'
import { FinLine } from './fin-line'

const x = ko.finx
const t = x.team

const MONTHS = [3, 6, 12] as const
/** 범주색 여섯(design-system "차트") — 팀이 더 많으면 차례대로 돈다 */
const TONES = 6

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: t.title }

/**
 * 팀별 1인당 소프트웨어 월간 비용(screens "재무 상세" `/finance/team-cost`, 03-flows 13 표 "팀별 1인당 월 비용", 03-decisions 13-185, 리뷰 R-100,
 * 기준 시안 `docs/design/mockup/finance-1204/Finance-TeamCost`). 비용·계약 비교 탭 팀별의 "1인당 월간 비용 추이 →" 에서 들어온다. `cost` 조회와
 * `cost.dashSoftware` 가 없으면 404. 팀 · 기간은 주소에 둔다(모르는 값이면 전체 · 3개월). 선 이름은 범례 글, 표에 같은 숫자가 있다.
 */
export default async function FinanceTeamCostPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ team?: string | string[]; months?: string | string[] }>
}) {
  const ctx = await requireCtx()
  if (!canSeeCost(ctx)) notFound()
  const { locale } = await props.params
  const q = await props.searchParams
  const team = typeof q.team === 'string' && q.team !== 'all' ? q.team : null
  const d = await orNotFound(getTeamCostFinance(ctx, { team, months: pickOne(q.months, MONTHS) }))
  const amount = d.rows.some((r) => r.perHead !== undefined)

  return (
    <section className="fin-page">
      {/* 비교 탭의 하위 화면(리뷰 R-336) — 탭 줄은 비교를 지금 탭으로, 상단 경로는 "비용·계약 › 이 화면 제목" */}
      <Tabs items={tabsOf(ctx, '/costs')} current="/costs?tab=compare" locale={locale} />
      <PageHead title={t.title} />
      {/* 거르기 값은 주소가 정본이다 — 뒤로 가기로 돌아온 쪽에 브라우저가 앞서 고른 값을 되살려 칸과 주소가 어긋나지 않게 autoComplete=off */}
      <FilterBar label={t.team} search={(
        <>
          <div>
            <label htmlFor="fin-team">{t.team}</label>
            <select autoComplete="off" id="fin-team" name="team" defaultValue={d.team ?? 'all'}>
              <option value="all">{t.all}</option>
              {d.teams.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="fin-months">{t.months}</label>
            <select autoComplete="off" id="fin-months" name="months" defaultValue={String(d.months)}>
              {MONTHS.map((v) => <option key={v} value={v}>{t.monthsOpt[v]}</option>)}
            </select>
          </div>
        </>
      )} />

      {d.rows.length === 0 ? <p className="fin-page__empty">{t.empty}</p> : (
        <>
          {amount && <Chart d={d} />}
          {amount && <Bars d={d} />}
          <Table d={d} locale={locale} amount={amount} />
        </>
      )}
    </section>
  )
}

const tone = (i: number) => (i % TONES) + 1

function Chart({ d }: { d: TeamCostFinanceDto }) {
  const lastI = d.periods.length - 1
  return (
    <section className="fin-page__card" aria-labelledby="fin-team-chart">
      <div className="fin-page__head">
        {/* 정의 · 셈 방식은 제목 title 로만(13-247 ① — 머리 설명 · 상자 주석을 화면에 두지 않는다, 리뷰 R-212) */}
        <h2 id="fin-team-chart" title={t.chartHelp}>{t.chartTitle}</h2>
      </div>
      <FinLine
        label={t.chartLabel(showDate(d.periods[0]), showDate(d.periods[lastI]))}
        periods={d.periods}
        series={d.rows.map((r, i) => ({
          key: r.orgId, label: r.name, tone: tone(i),
          values: (r.perHead ?? []).map((v) => (v === null ? null : BigInt(v))),
          // 점 위 금액은 선이 하나일 때만 — 여럿이면 글이 겹친다. 숫자는 아래 표에 있다
          top: d.rows.length === 1 ? (k: number) => { const v = r.perHead?.[k]; return v ? won(v) : null } : undefined,
        }))}
      />
    </section>
  )
}

function Bars({ d }: { d: TeamCostFinanceDto }) {
  const max = d.rows.reduce((m, r) => (BigInt(r.totalKrw ?? '0') > m ? BigInt(r.totalKrw ?? '0') : m), 0n)
  const lastI = d.periods.length - 1
  return (
    <section className="fin-page__card" aria-labelledby="fin-team-bars">
      <div className="fin-page__head">
        <h2 id="fin-team-bars" title={t.barsHelp}>{t.barsTitle(showDate(d.periods[lastI]))}</h2>
        {/* 범례는 머리 오른쪽 한 곳(design-system "차트" — 칸마다 견본을 되풀이하지 않는다, 13-233 ②). 글은 줄마다 금액 앞 이름이 읽힌다 */}
        <ul className="fin__legend fin-page__bars-legend" aria-hidden="true">
          <li><span className="fin__swatch fin-line__tone--paid" /><span className="fin__legend-name">{ko.fin.payMonthly}</span></li>
          <li><span className="fin__swatch fin-line__tone--accrued" /><span className="fin__legend-name">{ko.fin.payAnnual}</span></li>
        </ul>
      </div>
      <ul className="fin-page__bars">
        {d.rows.map((r) => {
          const per = r.perHead?.[lastI] ?? null
          const total = BigInt(r.totalKrw ?? '0')
          // 두 칸(13-211) — 월 결제 · 연 결제 월분. 칸 이름과 금액은 이름 아래 글로 적는다(색만으로 가르지 않는다).
          // 색은 비용 막대 색 --paid · --accrued — 위 팀 선 그래프의 범주색과 섞지 않는다(design-system "차트", 리뷰 R-146)
          const pay = [
            { key: 'monthly', label: ko.fin.payMonthly, tone: 'paid', krw: r.monthlyKrw ?? '0' },
            { key: 'annual', label: ko.fin.payAnnual, tone: 'accrued', krw: r.annualKrw ?? '0' },
          ]
          return (
            <li key={r.orgId}>
              <span className="fin-page__label">
                {r.name}<small>{t.barSub(r.people, per === null ? null : won(per))}</small>
                <span className="fin-page__pay">
                  {/* 금액 앞 색 견본은 두지 않는다 — 막대 범례가 같은 뜻(13-233 ②) */}
                  {pay.map((p) => <span key={p.key}>{p.label} <span className="fin-page__pay-num">{won(p.krw)}</span></span>)}
                </span>
              </span>
              <span className="fin-page__track" aria-hidden="true">
                <span className="fin-page__stack" style={{ inlineSize: `${max > 0n ? Number((total * 1000n) / max) / 10 : 0}%` }}>
                  {pay.filter((p) => BigInt(p.krw) > 0n).map((p) => (
                    <span key={p.key} className={`fin-page__part fin-line__fill--${p.tone}`} style={{ flexGrow: Number(p.krw) }} />
                  ))}
                </span>
              </span>
              <span className="fin-page__value">{won(total.toString())}</span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function Table({ d, locale, amount }: { d: TeamCostFinanceDto; locale: string; amount: boolean }) {
  const c = t.cols
  return (
    // 달 칸이 12개까지 늘어 넓은 화면에서도 넘칠 수 있다 — 이 칸 안에서만 가로로 밀고, 키보드로도 밀 수 있게 초점을 받는다(Modern Web Guidance responsive-table)
    <div className="fin-page__card fin-page__table-wrap fin-page__table-wrap--scroll" role="region" aria-label={t.tableLabel} tabIndex={0}>
      <table className="fin-page__table">
        <thead>
          <tr>
            <th scope="col">{c.team}</th>
            <th scope="col" className="num">{c.people}</th>
            {amount && d.periods.map((p) => <th key={p} scope="col" className="num">{showDate(p)}</th>)}
            {amount && <th scope="col" className="num">{c.pct}</th>}
          </tr>
        </thead>
        <tbody>
          {d.rows.map((r) => (
            <tr key={r.orgId}>
              {/* 비교 탭 소프트웨어 비용 카드의 "팀별" 표를 1인당 큰 순으로, 이 팀이 "그 외" 에 들면 꺼내어(13-204 ③) */}
              <th scope="row" data-label={c.team}><Link href={costCompareHref(locale, { card: 'team', sort: 'perHead', team: r.orgId })}>{r.name}</Link></th>
              <td className="num" data-label={c.people}>{t.people(r.people)}</td>
              {amount && d.periods.map((p, i) => {
                const v = r.perHead?.[i] ?? null
                return <td key={p} className="num" data-label={showDate(p)}>{v === null ? x.none : won(v)}</td>
              })}
              {amount && (
                <td className="num" data-label={c.pct}>
                  <span className={`fin__pct${!r.pct ? '' : r.pct > 0 ? ' fin__pct--up' : ' fin__pct--down'}`}>{r.pct == null ? x.none : changeText(r.pct)}</span>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
