import { requireCtx } from '@/core/auth/require-ctx'
import { dayClass, dayText } from '@/core/domain/day'
import { listContracts, listRenewals } from '../service'
import type { ContractCycle } from '../dto'
import { ko } from '../locales/ko'

const CYCLES: ContractCycle[] = ['ANNUAL', 'MONTHLY', 'ONETIME']

type Query = { cycle?: string; q?: string; archived?: string }

/** 질의 값을 아는 값으로만 좁힌다. 그대로 넘기면 Prisma 까지 내려가 500 이 된다. */
function pick<T extends string>(value: string | undefined, allowed: readonly T[]): T | undefined {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : undefined
}

const won = (v: string) => Number(v).toLocaleString('ko-KR')

export default async function ContractListPage(props: {
  searchParams: Promise<Query>
}) {
  const ctx = await requireCtx()
  const q = await props.searchParams
  const includeArchived = q.archived === '1'

  // 갱신 목록을 함께 읽어 맨 위에 둔다. 지난 것이 섞여 있고 그것이 먼저 온다.
  const [rows, renewals] = await Promise.all([
    listContracts(ctx, {
      cycle: pick(q.cycle, CYCLES),
      q: q.q?.trim() || undefined,
      includeArchived,
    }),
    listRenewals(ctx, 60),
  ])

  const overdue = renewals.filter((r) => r.overdue)

  return (
    <section className="contracts">
      <header className="contracts__head">
        <h1>{ko.contractTitle}</h1>
        <p>{ko.contractHelp}</p>
        {/* 등록·수정 화면은 계약 상세와 함께 붙인다. 없는 곳으로 가는 버튼을 두지 않는다. */}
      </header>

      {renewals.length > 0 && (
        <aside className={`contracts__renew${overdue.length > 0 ? ' contracts__renew--late' : ''}`}>
          <h2>
            {ko.renewSoon}
            <span className="contracts__renew-count">{renewals.length}</span>
          </h2>
          <ul>
            {renewals.slice(0, 8).map((r) => (
              <li key={r.contractId}>
                <span className="contracts__name">{r.name}</span>
                <span className={`dday ${r.overdue ? 'd3' : dayClass(r.days)}`}>
                  {r.overdue ? `${ko.overdue} ${-r.days}${ko.daysUnit}` : dayText(r.days)}
                </span>
                <span className="contracts__renew-on">{r.on}</span>
                {r.autoRenew && <span className="tag tag--quiet">{ko.autoRenewOn}</span>}
              </li>
            ))}
          </ul>
          {overdue.length > 0 && <p className="contracts__renew-note">{ko.overdueNote}</p>}
        </aside>
      )}

      <form className="contracts__filter" method="get">
        <div>
          <label htmlFor="cycle">{ko.colCycle}</label>
          <select id="cycle" name="cycle" defaultValue={q.cycle ?? ''}>
            <option value="">{ko.filterAll}</option>
            {CYCLES.map((c) => (
              <option key={c} value={c}>
                {ko.cycle[c]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="q">{ko.search}</label>
          <input id="q" name="q" type="search" defaultValue={q.q ?? ''} placeholder={ko.searchHint} />
        </div>
        <label className="contracts__archived">
          <input type="checkbox" name="archived" value="1" defaultChecked={includeArchived} />
          {ko.includeArchived}
        </label>
        <button type="submit" className="btn">
          {ko.apply}
        </button>
      </form>

      {rows.length === 0 ? (
        <p className="empty">{ko.contractEmpty}</p>
      ) : (
        <div className="table-scroll">
          <table className="contracts__table">
            <thead>
              <tr>
                <th>{ko.colName}</th>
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
                    <span className="contracts__name">{c.name}</span>
                    {c.terminatedAt && <span className="tag tag--warn">{ko.terminated}</span>}
                    {c.archivedAt && <span className="tag tag--quiet">{ko.archived}</span>}
                  </td>
                  <td>{c.vendor ?? '—'}</td>
                  <td>
                    <span className={c.cycle === 'ONETIME' ? 'tag tag--onetime' : 'tag tag--quiet'}>
                      {ko.cycle[c.cycle]}
                    </span>
                  </td>
                  <td className="num">
                    {won(c.amount)} {c.currency}
                    {c.currency !== 'KRW' && c.fxRate && (
                      <small className="contracts__fx">
                        × {Number(c.fxRate).toLocaleString('ko-KR')}
                      </small>
                    )}
                  </td>
                  <td className="nowrap">
                    {c.startDate} ~ {c.endDate}
                  </td>
                  <td className="nowrap">
                    {c.renewDate ?? c.endDate}
                    {c.autoRenew && <span className="tag tag--quiet">{ko.autoRenewOn}</span>}
                  </td>
                  <td>
                    {c.targets.length === 0
                      ? '—'
                      : c.targets.map((t) => t.name).join(', ')}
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
