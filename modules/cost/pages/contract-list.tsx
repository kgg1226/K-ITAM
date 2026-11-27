import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { AutoFilter } from '@/core/ui/auto-filter'
import { StatusFilter } from '@/core/ui/status-filter'
import { showDate } from '@/core/ui/date'
import { orNotFound } from '@/core/http/page-guard'
import { canManageCost } from '@/core/domain/auth/policy'
import { dayClass, dayText } from '@/core/domain/day'
import { listContracts, listRenewals } from '../service'
import { contractButtons, type ContractButton } from '../rules'
import type { ContractCycle } from '../dto'
import { ko } from '../locales/ko'
import { amount, rate } from '@/core/domain/money-view'

const CYCLES: ContractCycle[] = ['ANNUAL', 'MONTHLY', 'ONETIME']

/** 필터 버튼(03-decisions 13-5) — 전체(값 없음, 보관 제외) · 진행 중 · 60일 안 갱신 · 해지 · 보관 */
const BUTTONS: ContractButton[] = ['live', 'renew', 'terminated', 'archived']

type Query = { cycle?: string; q?: string; state?: string }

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
  const state = pick(q.state, BUTTONS)

  // 갱신 목록을 함께 읽어 맨 위에 둔다. 지난 것이 섞여 있고 그것이 먼저 온다.
  // 비용 권한이 없으면 service 가 NotFound 를 던진다. 잡지 않으면 500 이다.
  // 보관까지 함께 읽어 버튼으로 가른다 — 목록과 건수가 같은 줄(주기 · 검색으로 거른 것)에서 나온다(같은 조건 · 같은 권한)
  const [all, renewals] = await orNotFound(Promise.all([
    listContracts(ctx, {
      cycle: pick(q.cycle, CYCLES),
      q: q.q?.trim() || undefined,
      includeArchived: true,
    }),
    listRenewals(ctx, 60),
  ]))
  const bucket = new Map(all.map((c) => [c.id, contractButtons(c)]))
  // "전체" 는 보관을 뺀다 — 보관한 계약은 목록에서 치운 것이다(03-flows 12). 보관은 "보관" 버튼으로 본다
  const inAll = (id: string) => !bucket.get(id)!.includes('archived')
  const rows = all.filter((c) => (state ? bucket.get(c.id)!.includes(state) : inAll(c.id)))
  const buttonLabel: Record<ContractButton, string> = {
    live: ko.filterLive, renew: ko.filterRenew60, terminated: ko.terminated, archived: ko.archived,
  }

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

      {/* 필터 버튼(13-5). 주기 · 검색은 아래 고르기 칸 */}
      <StatusFilter
        path={`/${locale}/contracts`} param="state" current={state ?? null} label={ko.contractTitle}
        keep={{ cycle: q.cycle, q: q.q }}
        items={[
          { value: null, label: ko.filterAll, count: all.filter((c) => inAll(c.id)).length },
          ...BUTTONS.map((b) => ({ value: b, label: buttonLabel[b], count: all.filter((c) => bucket.get(c.id)!.includes(b)).length })),
        ]}
      />

      {/* 고르면 곧바로 거른다 — "적용" 버튼 없음(S-1) */}
      <AutoFilter className="contracts__filter" label={ko.contractTitle}>
        {state && <input type="hidden" name="state" value={state} />}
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
