import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { dayClass, dayText, kstToday } from '@/core/domain/day'
import { monthOf } from '../rules'
import { getCostSummary, listAccruals, listRenewals } from '../service'
import { ko } from '../locales/ko'

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/
const won = (v: string) => Number(v).toLocaleString('ko-KR')

type Query = { from?: string; to?: string; onetime?: string }

/** 'YYYY-MM' 에 n 달을 더한다. */
function addMonths(period: string, n: number): string {
  const [y, m] = period.split('-').map(Number)
  const t = (y! * 12 + (m! - 1)) + n
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`
}

export default async function CostDashboardPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<Query>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const q = await props.searchParams

  // **기간 필터는 필수다.** 상한에 닿지 않게 기본 12달로 좁혀 연다 — step-4 4-C.
  const today = monthOf(kstToday())
  const from = q.from && PERIOD.test(q.from) ? q.from : addMonths(today, -5)
  const to = q.to && PERIOD.test(q.to) ? q.to : addMonths(today, 6)
  const onetime = q.onetime === 'only' ? 'only' : q.onetime === 'off' ? 'off' : 'all'

  const [summary, renewals, accruals] = await Promise.all([
    getCostSummary(ctx, { from, to }),
    listRenewals(ctx, 60),
    listAccruals(ctx, { from, to }),
  ])

  // 막대 높이를 맞출 기준. 두 숫자 중 큰 쪽에 맞춘다.
  const peak = summary.months.reduce(
    (max, m) => {
      const p = BigInt(m.paidKrw) > 0n ? BigInt(m.paidKrw) : 0n
      const a = BigInt(m.accruedKrw) > 0n ? BigInt(m.accruedKrw) : 0n
      return p > max ? p : a > max ? a : max
    },
    1n,
  )
  const pct = (v: string) => {
    const n = BigInt(v)
    return n <= 0n ? 0 : Number((n * 100n) / peak)
  }

  // 계약별로 묶어 이 기간에 돈이 가장 많이 들어간 곳을 보여준다.
  const byContract = new Map<string, { name: string; total: bigint; onetime: boolean }>()
  for (const a of accruals) {
    if (onetime === 'only' && a.cycle !== 'ONETIME') continue
    if (onetime === 'off' && a.cycle === 'ONETIME') continue
    const got = byContract.get(a.contractId) ?? {
      name: a.contractName, total: 0n, onetime: a.cycle === 'ONETIME',
    }
    got.total += BigInt(a.amountKrw)
    byContract.set(a.contractId, got)
  }
  const ranked = [...byContract.entries()]
    .map(([id, v]) => ({ id, ...v }))
    .sort((a, b) => (b.total > a.total ? 1 : b.total < a.total ? -1 : 0))
    .slice(0, 15)
  const rankedTotal = ranked.reduce((a, r) => a + r.total, 0n)

  return (
    <section className="costs">
      <header className="costs__head">
        <h1>{ko.costTitle}</h1>
        <p>{ko.bothNote}</p>
      </header>

      <div className="costs__totals">
        <div>
          <span>{ko.paidLabel}</span>
          <b className="num">{won(summary.totalPaidKrw)}</b>
          <small>{ko.paidHelp}</small>
        </div>
        <div>
          <span>{ko.accruedLabel}</span>
          <b className="num">{won(summary.totalAccruedKrw)}</b>
          <small>{ko.accruedHelp}</small>
        </div>
        <div>
          <span>{ko.onetimeLabel}</span>
          <b className="num">{won(summary.totalOnetimeKrw)}</b>
          <small>{ko.onetimeHelp}</small>
        </div>
      </div>

      <form className="costs__filter" method="get">
        <div>
          <label htmlFor="from">{ko.fieldFrom}</label>
          <input id="from" name="from" defaultValue={from} placeholder="2026-01" />
        </div>
        <div>
          <label htmlFor="to">{ko.fieldTo}</label>
          <input id="to" name="to" defaultValue={to} placeholder="2026-12" />
        </div>
        <div>
          <label htmlFor="onetime">{ko.onetimeFilter}</label>
          <select id="onetime" name="onetime" defaultValue={onetime}>
            <option value="all">{ko.filterAll}</option>
            <option value="off">{ko.excludeOnetime}</option>
            <option value="only">{ko.onetimeOnly}</option>
          </select>
        </div>
        <button type="submit" className="btn">
          {ko.apply}
        </button>
      </form>

      <section className="costs__block">
        <h2>{ko.byMonth}</h2>
        {summary.months.length === 0 ? (
          <p className="empty">{ko.noCost}</p>
        ) : (
          <div className="table-scroll">
            <ul className="bars">
              {summary.months.map((m) => (
                <li key={m.period} className={m.period === today ? 'is-now' : undefined}>
                  <div className="bars__pair">
                    {/* 실제 지출과 월 환산을 나란히 세운다. 같은 색으로 쌓지 않는다. */}
                    <span
                      className="bars__bar bars__bar--paid"
                      style={{ height: `${pct(m.paidKrw)}%` }}
                      title={`${ko.paidLabel} ${won(m.paidKrw)}`}
                    />
                    <span
                      className="bars__bar bars__bar--accrued"
                      style={{ height: `${pct(m.accruedKrw)}%` }}
                      title={`${ko.accruedLabel} ${won(m.accruedKrw)}`}
                    >
                      {BigInt(m.onetimeKrw) > 0n && (
                        <span
                          className="bars__onetime"
                          style={{
                            height: `${Number((BigInt(m.onetimeKrw) * 100n) / (BigInt(m.accruedKrw) || 1n))}%`,
                          }}
                        />
                      )}
                    </span>
                  </div>
                  <span className="bars__label">{m.period.slice(2)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="costs__legend">
          <span className="costs__key costs__key--paid" />
          {ko.paidLabel}
          <span className="costs__key costs__key--accrued" />
          {ko.accruedLabel}
          <span className="costs__key costs__key--onetime" />
          {ko.onetimeLabel}
        </p>
      </section>

      <section className="costs__block">
        <h2>
          {ko.byContract}
          <span className="contract__count">{ranked.length}</span>
        </h2>
        {ranked.length === 0 ? (
          <p className="empty">{ko.noCost}</p>
        ) : (
          <ul className="costs__rank">
            {ranked.map((r) => (
              <li key={r.id}>
                <Link href={`/${locale}/contracts/${r.id}`}>{r.name}</Link>
                {/* 태그가 없는 행도 자리를 차지해야 한다. 비우면 격자 열이 밀려 막대가 사라진다. */}
                <span className="costs__rank-tag">
                  {r.onetime && <span className="tag tag--onetime">{ko.cycle.ONETIME}</span>}
                </span>
                <span className="costs__rank-bar">
                  <span
                    style={{
                      width: `${rankedTotal > 0n ? Number((r.total * 100n) / rankedTotal) : 0}%`,
                    }}
                  />
                </span>
                <b className="num">{won(r.total.toString())}</b>
              </li>
            ))}
          </ul>
        )}
      </section>

      {renewals.length > 0 && (
        <section className="costs__block">
          <h2>
            {ko.renewSoon}
            <span className="contract__count">{renewals.length}</span>
          </h2>
          <ul className="costs__renew">
            {renewals.slice(0, 10).map((r) => (
              <li key={r.contractId}>
                <Link href={`/${locale}/contracts/${r.contractId}`}>{r.name}</Link>
                <span className={`dday ${r.overdue ? 'd3' : dayClass(r.days)}`}>
                  {r.overdue ? `${ko.overdue} ${-r.days}${ko.daysUnit}` : dayText(r.days)}
                </span>
                <span className="costs__renew-on">{r.on}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  )
}
