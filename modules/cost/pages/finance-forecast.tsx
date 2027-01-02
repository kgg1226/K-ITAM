import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canSeeCost } from '@/core/domain/auth/policy'
import { orNotFound } from '@/core/http/page-guard'
import { won } from '@/core/domain/money-view'
import { showDate } from '@/core/ui/date'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { contractYearsHref } from '@/core/ui/links'
import { getForecastFinance } from '../service'
import type { ForecastFinanceDto } from '../dto'
import { ko } from '../locales/ko'

const x = ko.finx
const f = x.forecast

/** 인상률 글 — 소수 한 자리(0 이면 자리 없음, 시안 "12%" · "3.1%") */
function pctText(p: number): string {
  return `${p}%`
}

/** 부호를 붙인 인상률 — 시안 "+9% 예상" · 합계 "+6.9%" */
function signedPct(p: number): string {
  return `${p > 0 ? '+' : ''}${p}%`
}

/** 막대 몫(천분율) — 0 이 아니면 적어도 1 이 보이게 */
function share(part: bigint, max: bigint): number {
  if (max <= 0n || part <= 0n) return 0
  return Math.max(1, Number((part * 1000n) / max))
}

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: f.title }

/**
 * 내년 소프트웨어 라이선스 예상 비용(screens "재무 상세" `/finance/forecast`, 03-flows 13 표 "내년 예상 비용", 03-decisions 13-189, 리뷰 R-101,
 * 기준 시안 `docs/design/mockup/finance-1204/Finance-Forecast`). `cost` 조회와 `cost.dashSoftware` 가 없으면 404 — 주소로 직접 와도 같다.
 * 금액은 `cost.amount` 가 보일 때만 dto 에 있다 — 없으면 막대를 그리지 않고 표에서 금액 칸을 뺀다.
 *
 * 셈은 지금 좌석 · 지금 월간 비용으로만 한다 — 내년(기준 연도)은 이번 해의 다음 해 하나다. 기준 연도는 고르는 칸 없이 머리에 "2027년 예상"
 * 으로 적고, 셀 소프트웨어가 없으면 "계산할 소프트웨어가 없습니다"(03-decisions 13-222 ⑦ · ⑧, 05-questions §43).
 */
export default async function FinanceForecastPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  if (!canSeeCost(ctx)) notFound()
  const { locale } = await props.params
  const d = await orNotFound(getForecastFinance(ctx))

  return (
    <section className="fin-page">
      {/* 비용·계약의 탭 한 줄(screens/cost "비용·계약의 탭", 13-393 ② · 리뷰 R-336) — 예전 "대시보드 › 재무 › 이름" 줄을 대신한다 */}
      <Tabs items={tabsOf(ctx, '/finance/forecast')} current="/finance/forecast" locale={locale} />
      <PageHead title={<>{f.title} <span className="tag tag--warn">{f.tag}</span></>} desc={f.desc} primary={<span className="fin-page__year">{f.year(d.year)}</span>} />

      {d.rows.length === 0 ? <p className="fin-page__empty">{f.empty}</p> : (
        <>
          {d.thisYearKrw !== undefined && d.nextYearKrw !== undefined && <Bars d={d} />}
          <Table d={d} locale={locale} />
        </>
      )}

    </section>
  )
}

/**
 * 소프트웨어별 올해 → 내년 예상 막대 — 회색 "올해 ₩n" 칸 + 경고색 "내년 예상 상승분" 칸, 줄 끝 내년 예상 금액. 칸 이름은 범례 글과 칸 안 글로
 * 함께 적는다(색만으로 가르지 않는다). 인하(음수)면 상승분 칸이 없고 올해 칸이 내년 예상만큼만 찬다.
 */
function Bars({ d }: { d: ForecastFinanceDto }) {
  const max = d.rows.reduce((m, r) => {
    const v = [r.thisYearKrw, r.nextYearKrw].map((k) => (k ? BigInt(k) : 0n)).reduce((a, b) => (a > b ? a : b))
    return v > m ? v : m
  }, 0n)
  return (
    <section className="fin-page__card" aria-labelledby="fin-forecast-bars">
      <div className="fin-page__head">
        <h2 id="fin-forecast-bars" title={f.barsHelp}>{f.barsTitle}</h2>
        <span>{f.thisYear} <b>{won(d.thisYearKrw!)}</b></span>
        <span>{f.nextYear} <b>{won(d.nextYearKrw!)}</b>{d.pct != null && <> <span className="fin__pct fin__pct--up">{signedPct(d.pct)}</span></>}</span>
        <ul className="fin__legend fin-page__forecast-legend" aria-label={f.barsTitle}>
          <li><span className="fin__swatch fin-page__seg--base" aria-hidden="true" /><span className="fin__legend-name">{f.thisYear}</span></li>
          <li><span className="fin__swatch fin-page__seg--up" aria-hidden="true" /><span className="fin__legend-name">{f.up}</span></li>
        </ul>
      </div>
      <ul className="fin-page__bars">
        {d.rows.map((r) => {
          const now = BigInt(r.thisYearKrw ?? '0')
          const next = BigInt(r.nextYearKrw ?? '0')
          const base = next < now ? next : now
          const up = next > now ? next - now : 0n
          return (
            <li key={r.softwareId}>
              <span className="fin-page__label">{r.plan ? `${r.name} · ${r.plan}` : r.name}<small>{f.rowSub(signedPct(r.pct))}</small></span>
              <span className="fin-page__track">
                <span className="fin-page__stack" style={{ inlineSize: `${share(base + up, max) / 10}%` }}>
                  <span className="fin-page__seg fin-page__seg--base" style={{ flexGrow: Number(share(base, max)) }}>{f.thisIn(won(now))}</span>
                  {up > 0n && <span className="fin-page__seg fin-page__seg--up" style={{ flexGrow: Number(share(up, max)) }} aria-hidden="true" />}
                </span>
              </span>
              <span className="fin-page__value">{won(next)}</span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function Table({ d, locale }: { d: ForecastFinanceDto; locale: string }) {
  const c = f.cols
  const showAmount = d.thisYearKrw !== undefined
  return (
    <div className="fin-page__card fin-page__table-wrap fin-page__table-wrap--scroll" role="region" aria-label={f.tableLabel} tabIndex={0}>
      <table className="fin-page__table">
        <thead>
          <tr>
            <th scope="col">{c.software}</th>
            {showAmount && <th scope="col" className="num">{c.thisYear}</th>}
            <th scope="col" className="num">{c.pct}</th>
            {/* 인상률을 찾는 순서는 열 제목 title 로만(13-247 ① — 상자를 화면에 두지 않는다, 리뷰 R-212) */}
            <th scope="col" title={f.orderHelp}>{c.source}</th>
            {showAmount && <th scope="col" className="num">{c.nextYear}</th>}
          </tr>
        </thead>
        <tbody>
          {d.rows.map((r) => {
            const label = r.plan ? `${r.name} · ${r.plan}` : r.name
            return (
              <tr key={r.softwareId}>
                <th scope="row" data-label={c.software}>
                  {r.contractId ? <Link href={contractYearsHref(locale, r.contractId)}>{label}</Link> : label}
                </th>
                {showAmount && <td className="num" data-label={c.thisYear}>{r.thisYearKrw === undefined ? x.none : won(r.thisYearKrw)}</td>}
                <td className="num" data-label={c.pct}>{pctText(r.pct)}</td>
                {/* 소비자물가를 쓴 줄에는 그 달을 값으로 붙인다 — 예전 순서 상자 끝의 "소비자물가 YYYY/MM" 을 줄의 값 조각으로 옮김(R-212) */}
                <td data-label={c.source}>{r.source === 'CPI' && d.cpi ? f.cpiMonth(showDate(d.cpi.period)) : f.source[r.source]}</td>
                {showAmount && <td className="num" data-label={c.nextYear}>{r.nextYearKrw === undefined ? x.none : won(r.nextYearKrw)}</td>}
              </tr>
            )
          })}
        </tbody>
        {showAmount && (
          <tfoot>
            <tr>
              <th scope="row">{f.total}</th>
              <td className="num" data-label={c.thisYear}>{won(d.thisYearKrw!)}</td>
              <td className="num" data-label={c.pct}>{d.pct == null ? x.none : signedPct(d.pct)}</td>
              <td />
              <td className="num" data-label={c.nextYear}>{won(d.nextYearKrw!)}</td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  )
}
