import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { AutoFilter } from '@/core/ui/auto-filter'
import { showDate } from '@/core/ui/date'
import { orNotFound } from '@/core/http/page-guard'
import { canManageCost } from '@/core/domain/auth/policy'
import { dayClass, dayText } from '@/core/domain/day'
import { listContracts, listRenewals } from '../service'
import type { ContractCycle } from '../dto'
import { ko } from '../locales/ko'
import { amount, rate } from '@/core/domain/money-view'

const CYCLES: ContractCycle[] = ['ANNUAL', 'MONTHLY', 'ONETIME']

type Query = { cycle?: string; q?: string; archived?: string }

/** 질의 값을 아는 값으로만 좁힌다. 그대로 넘기면 Prisma 까지 내려가 500 이 된다. */
function pick<T extends string>(value: string | undefined, allowed: readonly T[]): T | undefined {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : undefined
}

export default async function ContractListPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<Query>
}) {
  const ctx = await requireCtx()
  const tabs = tabsOf(ctx, '/contracts')
  const { locale } = await props.params
  const q = await props.searchParams
  const includeArchived = q.archived === '1'

  // 갱신 목록을 함께 읽어 맨 위에 둔다. 지난 것이 섞여 있고 그것이 먼저 온다.
  // 비용 권한이 없으면 service 가 NotFound 를 던진다. 잡지 않으면 500 이다.
  const [rows, renewals] = await orNotFound(Promise.all([
    listContracts(ctx, {
      cycle: pick(q.cycle, CYCLES),
      q: q.q?.trim() || undefined,
      includeArchived,
    }),
    listRenewals(ctx, 60),
  ]))

  const canWrite = canManageCost(ctx)
  const overdue = renewals.filter((r) => r.overdue)

  return (
    <section className="contracts">
      <Tabs items={tabs} current="/contracts" locale={locale} />
      <PageHead
        title={ko.contractTitle}
        desc={ko.contractHelp}
        primary={canWrite ? <Link className="btn btn--primary" href={`/${locale}/contracts/new`}>{ko.add}</Link> : undefined}
      />

      {renewals.length > 0 && (
        <aside className={`contracts__renew${overdue.length > 0 ? ' contracts__renew--late' : ''}`}>
          <h2>
            {ko.renewSoon}
            <span className="contracts__renew-count">{renewals.length}</span>
          </h2>
          <ul>
            {renewals.slice(0, 8).map((r) => (
              <li key={r.contractId}>
                <Link href={`/${locale}/contracts/${r.contractId}`}>{r.name}</Link>
                <span className={`dday ${r.overdue ? 'd3' : dayClass(r.days)}`}>
                  {r.overdue ? `${ko.overdue} ${-r.days}${ko.daysUnit}` : dayText(r.days)}
                </span>
                <span className="contracts__renew-on">{showDate(r.on)}</span>
                {r.autoRenew && <span className="tag tag--quiet">{ko.autoRenewOn}</span>}
              </li>
            ))}
          </ul>
          {overdue.length > 0 && <p className="contracts__renew-note">{ko.overdueNote}</p>}
        </aside>
      )}

      {/* 고르면 곧바로 거른다 — "적용" 버튼 없음(S-1). 상태 버튼은 05-questions U12-4 의 답을 받은 뒤 */}
      <AutoFilter className="contracts__filter" label={ko.contractTitle}>
        <div>
          <label htmlFor="cycle">{ko.colCycle}</label>
          <select id="cycle" name="cycle" defaultValue={q.cycle ?? ''}>
            <option value="">{ko.filterAll}</option>
            {CYCLES.map((c) => (
              <option key={c} value={c}>
                {ko.contractCycle[c]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="q">{ko.search}</label>
          <input id="q" name="q" type="search" defaultValue={q.q ?? ''} placeholder={ko.searchHint} />
        </div>
        <label className="inline-check">
          <input type="checkbox" name="archived" value="1" defaultChecked={includeArchived} />
          {ko.includeArchived}
        </label>
      </AutoFilter>

      {rows.length === 0 ? (
        <p className="empty">{ko.contractEmpty}</p>
      ) : (
        <div className="table-scroll">
          <table className="contracts__table">
            <thead>
              <tr>
                <th>{ko.colContract}</th>
                <th>{ko.colVendor}</th>
                <th>{ko.colCycle}</th>
                <th className="num">{ko.colAmount}</th>
                <th>{ko.colPeriod}</th>
                <th>{ko.colRenew}</th>
                <th>{ko.colTarget}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className={c.archivedAt ? 'is-archived' : undefined}>
                  <td>
                    <Link href={`/${locale}/contracts/${c.id}`}>{c.name}</Link>
                    {c.terminatedAt && <span className="tag tag--warn">{ko.terminated}</span>}
                    {c.archivedAt && <span className="tag tag--quiet">{ko.archived}</span>}
                  </td>
                  <td>{c.vendor ?? '—'}</td>
                  <td>
                    <span className={c.cycle === 'ONETIME' ? 'tag tag--onetime' : 'tag tag--quiet'}>
                      {ko.contractCycle[c.cycle]}
                    </span>
                  </td>
                  <td className="num">
                    {amount(c.amount, c.currency)}
                    {c.currency !== 'KRW' && c.fxRate && (
                      <small className="contracts__fx">
                        × {rate(c.fxRate)}
                      </small>
                    )}
                  </td>
                  <td className="nowrap">
                    {showDate(c.startDate)} ~ {showDate(c.endDate)}
                  </td>
                  <td className="nowrap">
                    {showDate(c.renewDate ?? c.endDate)}
                    {c.autoRenew && <span className="tag tag--quiet">{ko.autoRenewOn}</span>}
                  </td>
                  <td>
                    {c.targets.length === 0
                      ? '—'
                      : c.targets.map((t) => t.label).join(', ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
