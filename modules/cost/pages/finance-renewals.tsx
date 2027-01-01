import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canSeeCost } from '@/core/domain/auth/policy'
import { orNotFound } from '@/core/http/page-guard'
import { countText, won } from '@/core/domain/money-view'
import { showDate } from '@/core/ui/date'
import { FilterBar } from '@/core/ui/filter-bar'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { softwareHref } from '@/core/ui/links'
import { pickOne } from '../rules'
import { getRenewalsFinance } from '../service'
import type { RenewalsFinanceDto } from '../dto'
import { ko } from '../locales/ko'
import { FinLine } from './fin-line'

const x = ko.finx
const r = x.renew

/** 주소 값 — screens `/finance/renewals?range=12m`(리뷰 146). 화면 안의 기간은 달 수 */
const RANGES = ['12m', '6m'] as const
const RANGE_MONTHS = { '12m': 12, '6m': 6 } as const
const CURRENCIES = ['all', 'krw', 'fx'] as const

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: r.title }

/**
 * 소프트웨어 라이선스 갱신 예정 금액(screens "재무 상세" `/finance/renewals`, 03-flows 13 표 "갱신 예정 금액", 03-decisions 13-185, 리뷰 R-100,
 * 기준 시안 `docs/design/mockup/finance-1204/Finance-Renewals`). `cost` 조회와 `cost.dashSoftware` 가 없으면 404. 거르기 값은 주소에 둔다 —
 * 모르는 값이면 기본(앞으로 12개월 · 전체). 금액은 `cost.amount` 가 보일 때만 dto 에 있다 — 없으면 꺾은선을 그리지 않는다.
 */
export default async function FinanceRenewalsPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ range?: string | string[]; currency?: string | string[] }>
}) {
  const ctx = await requireCtx()
  if (!canSeeCost(ctx)) notFound()
  const { locale } = await props.params
  const q = await props.searchParams
  const d = await orNotFound(getRenewalsFinance(ctx, { range: RANGE_MONTHS[pickOne(q.range, RANGES)], currency: pickOne(q.currency, CURRENCIES) }))

  return (
    <section className="fin-page">
      {/* 비용·계약의 탭 한 줄(screens/cost "비용·계약의 탭", 13-393 ② · 리뷰 R-336) — 예전 "대시보드 › 재무 › 이름" 줄을 대신한다 */}
      <Tabs items={tabsOf(ctx, '/finance/renewals')} current="/finance/renewals" locale={locale} />
      <PageHead title={r.title} />
      {/* 거르기 값은 주소가 정본이다 — 뒤로 가기로 돌아온 쪽에 브라우저가 앞서 고른 값을 되살려 칸과 주소가 어긋나지 않게 autoComplete=off */}
      <FilterBar label={r.range} search={(
        <>
          <div>
            <label htmlFor="fin-range">{r.range}</label>
            <select autoComplete="off" id="fin-range" name="range" defaultValue={`${d.range}m`}>
              {RANGES.map((v) => <option key={v} value={v}>{r.ranges[RANGE_MONTHS[v]]}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="fin-currency">{r.currency}</label>
            <select autoComplete="off" id="fin-currency" name="currency" defaultValue={d.currency}>
              {CURRENCIES.map((v) => <option key={v} value={v}>{r.currencies[v]}</option>)}
            </select>
          </div>
        </>
      )} />

      {d.rows.length === 0 ? <p className="fin-page__empty">{r.empty(d.range)}</p> : (
        <>
          {d.totalKrw !== undefined && <Chart d={d} />}
          <Table d={d} locale={locale} />
        </>
      )}
    </section>
  )
}

function Chart({ d }: { d: RenewalsFinanceDto }) {
  const periods = d.months.map((m) => m.period)
  const values = d.months.map((m) => BigInt(m.cumulative ?? '0'))
  const lastI = values.length - 1
  return (
    <section className="fin-page__card" aria-labelledby="fin-renew-chart">
      <div className="fin-page__head">
        {/* 선 · 점 · 월 아래 숫자의 뜻은 제목 title 로만(13-247 ① · 리뷰 R-212) */}
        <h2 id="fin-renew-chart" title={r.chartHelp}>{r.chartTitle(d.range)}</h2>
        <span>{r.total} <b>{won(d.totalKrw!)}</b></span>
        {d.peak && <span>{r.peak(showDate(d.peak.period), d.peak.name)} {d.peak.krw !== undefined && <b>{won(d.peak.krw)}</b>}</span>}
      </div>
      <FinLine
        label={r.chartLabel(showDate(periods[0]), showDate(periods[lastI]), won(values[lastI]!.toString()))}
        periods={periods}
        // 이웃 달 이름이 겹치지 않게 하나 걸러 위 줄로(13-212 — 이름은 한 줄 그대로)
        stagger
        series={[{
          key: 'cum', label: r.chartTitle(d.range), tone: 1, values,
          // 점 위 — 그달 갱신하는 소프트웨어(금액 큰 순 첫째, 더 있으면 "외 n"), 끝 점은 누계
          top: (i) => (i === lastI ? r.last(won(values[i]!.toString())) : namesText(d.months[i]!.names)),
        }]}
        below={(i) => {
          const krw = d.months[i]!.krw
          return krw && krw !== '0' ? <span className="fin__pct fin__pct--up" title={won(krw)}>{shortWon(BigInt(krw))}</span> : null
        }}
      />
    </section>
  )
}

/** 점 위 이름은 짧게 — 달 칸이 좁아 긴 이름이 이웃 점의 글과 겹친다. 전체 이름은 아래 표에 있다 */
const NAME_CHARS = 10

/** 점 위 이름 — 하나면 그대로, 여럿이면 "이름 외 n". 길면 앞 10자 + "…" */
function namesText(names: readonly string[]): string | null {
  if (names.length === 0) return null
  const first = [...names[0]!].length > NAME_CHARS ? `${[...names[0]!].slice(0, NAME_CHARS).join('')}…` : names[0]!
  return names.length === 1 ? first : r.moreNames(first, names.length - 1)
}

/** 월 아래 그달 금액 — 만 원 단위(시안 "+240만"), 만 원이 안 되면 원. 정확한 금액은 title 과 표에 있다 */
function shortWon(krw: bigint): string {
  return krw >= 10_000n ? r.plusMan(countText(Number(krw / 10_000n))) : r.plusWon(won(krw))
}

function Table({ d, locale }: { d: RenewalsFinanceDto; locale: string }) {
  const c = r.cols
  return (
    <div className="fin-page__card fin-page__table-wrap fin-page__table-wrap--scroll" role="region" aria-label={r.tableLabel} tabIndex={0}>
      <table className="fin-page__table">
        <thead>
          <tr>
            <th scope="col">{c.on}</th>
            <th scope="col">{c.software}</th>
            <th scope="col">{c.teams}</th>
            {d.totalKrw !== undefined && <th scope="col" className="num">{c.amount}</th>}
            <th scope="col">{c.note}</th>
          </tr>
        </thead>
        <tbody>
          {d.rows.map((row) => {
            const label = row.plan ? `${row.name} · ${row.plan}` : row.name
            const used = [row.teams, row.seats === undefined ? null : x.seats(row.seats)].filter(Boolean).join(' · ')
            return (
              <tr key={row.contractId}>
                <td className="tnum" data-label={c.on}>{showDate(row.on)}</td>
                <th scope="row" data-label={c.software}>
                  {row.softwareId ? <Link href={softwareHref(locale, row.softwareId)}>{label}</Link> : label}
                </th>
                <td data-label={c.teams}>{used || x.none}</td>
                {d.totalKrw !== undefined && <td className="num" data-label={c.amount}>{row.krw === undefined ? x.none : won(row.krw)}</td>}
                <td data-label={c.note}>{row.currency && <span className="tag tag--warn">{r.fxTag(row.currency)}</span>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
