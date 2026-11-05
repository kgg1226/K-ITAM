import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canSeeCost } from '@/core/domain/auth/policy'
import { dayClass, dayText, kstToday } from '@/core/domain/day'
import { NotFound } from '@/core/domain/errors'
import { getSoftware, listAccounts } from '@/modules/account/reads'
import { getTargetCosts, listContracts } from '../service'
import { monthOf } from '../rules'
import { ko } from '../locales/ko'

const won = (v: string) => Number(v).toLocaleString('ko-KR')

function useClass(used: number, total: number | null): string {
  if (total === null || total === 0) return ''
  const r = (used / total) * 100
  if (r > 100) return 'u4'
  if (r >= 95) return 'u3'
  if (r >= 80) return 'u2'
  if (r >= 60) return 'u1'
  return 'u0'
}

export default async function SoftwareDetailPage(props: {
  params: Promise<{ locale: string; id: string }>
}) {
  const ctx = await requireCtx()
  const { locale, id } = await props.params
  const showCost = canSeeCost(ctx)

  let software
  try {
    software = await getSoftware(ctx, id)
  } catch (e) {
    if (e instanceof NotFound) notFound()
    throw e
  }

  // 비용 권한이 없으면 계약도 비용도 묻지 않는다 — 404 가 돌아와 화면이 빈다.
  const [accounts, contracts, costs] = await Promise.all([
    listAccounts(ctx, { softwareId: id }),
    showCost ? listContracts(ctx, { targetId: id }) : Promise.resolve([]),
    showCost
      ? getTargetCosts(ctx, [id], monthOf(kstToday()))
      : Promise.resolve(new Map()),
  ])
  const cost = costs.get(id)

  const shared = accounts.filter((a) => a.isShared)
  const personal = accounts.filter((a) => !a.isShared)

  return (
    <section className="software-detail">
      <header className="contract__head">
        <div>
          <p className="contract__crumb">
            <Link href={`/${locale}/software`}>{ko.softwareTitle}</Link>
          </p>
          <h1>
            {software.name}
            <span className="tag tag--quiet">{ko.softwareType[software.type]}</span>
          </h1>
          <p className="contract__vendor">{software.vendor ?? '—'}</p>
        </div>
      </header>

      {software.note && <p className="software-detail__note">{software.note}</p>}

      <section className="costs__block">
        <h2>
          {ko.planTitle}
          <span className="contract__count">{software.plans.length}</span>
        </h2>
        {software.plans.length === 0 ? (
          <p className="empty">{ko.noPlan}</p>
        ) : (
          <ul className="plans">
            {software.plans.map((p) => (
              <li key={p.id} className="plans__row">
                <div className="plans__name">
                  {p.name}
                  {p.seatTotal === null && <span className="tag tag--quiet">{ko.seatUnlimited}</span>}
                  {p.over > 0 && (
                    <span className="tag tag--warn">
                      {ko.seatOver} {p.over}
                    </span>
                  )}
                </div>
                <div className="plans__seat">
                  <span className="num">
                    {p.seatTotal === null ? `${p.members}${ko.seatUnit}` : `${p.used} / ${p.seatTotal}`}
                  </span>
                  {p.seatTotal !== null && (
                    <span className="seat__bar">
                      <span
                        className={useClass(p.used, p.seatTotal)}
                        style={{
                          width: `${Math.min(100, p.seatTotal === 0 ? 100 : (p.used / p.seatTotal) * 100)}%`,
                        }}
                      />
                    </span>
                  )}
                </div>
                {showCost && (
                  <span className="plans__price num">
                    {p.unitPrice ? `${won(p.unitPrice)} ${p.currency ?? ''}` : '—'}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="costs__block">
        <h2>
          {ko.accountTitle}
          <span className="contract__count">{personal.length}</span>
        </h2>
        {personal.length === 0 ? (
          <p className="empty">{ko.accountEmpty}</p>
        ) : (
          <div className="table-scroll">
            <table className="accounts">
              <thead>
                <tr>
                  <th>{ko.colPerson}</th>
                  <th>{ko.colPlan}</th>
                  <th>{ko.colLoginId}</th>
                  <th>{ko.colSeat}</th>
                  <th>{ko.colStatus}</th>
                </tr>
              </thead>
              <tbody>
                {personal.map((a) => (
                  <tr key={a.id}>
                    <td>
                      {a.personName ?? '—'}
                      {a.isAdmin && <span className="tag tag--quiet">{ko.isAdmin}</span>}
                    </td>
                    <td>{a.planName ?? '—'}</td>
                    <td>{a.loginId ?? '—'}</td>
                    <td>{a.consumesSeat ? ko.seatYes : ko.seatNo}</td>
                    <td>
                      <span className={`tag${a.status === 'ACTIVE' ? '' : ' tag--warn'}`}>
                        {ko.accountStatus[a.status]}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {shared.length > 0 && (
        <section className="costs__block">
          <h2>
            {ko.sharedTitle}
            <span className="contract__count">{shared.length}</span>
          </h2>
          <ul className="shared">
            {shared.map((a) => (
              <li key={a.id}>
                <span className="shared__id">{a.loginId ?? '—'}</span>
                <span className="shared__owner">
                  {ko.owner} {a.ownerName ?? '—'}
                </span>
                <span className={`tag${a.status === 'ACTIVE' ? '' : ' tag--warn'}`}>
                  {ko.accountStatus[a.status]}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {showCost && (
        <section className="costs__block">
          <h2>
            {ko.contractTitle}
            <span className="contract__count">{contracts.length}</span>
          </h2>
          <div className="contract__sums">
            <div>
              <span>{ko.monthlyCost}</span>
              <b className="num">{cost ? won(cost.monthlyKrw) : '—'}</b>
            </div>
            {cost && BigInt(cost.onetimeKrw) > 0n && (
              <div>
                <span>{ko.onetimeLabel}</span>
                <b className="num">{won(cost.onetimeKrw)}</b>
              </div>
            )}
            {cost?.renewOn && (
              <div>
                <span>{ko.colRenew}</span>
                <b className="nowrap">
                  {cost.renewOn}
                  {cost.renewDays !== null && (
                    <span className={`dday ${dayClass(cost.renewDays)}`}>
                      {cost.renewDays < 0
                        ? `${ko.overdue} ${-cost.renewDays}${ko.daysUnit}`
                        : dayText(cost.renewDays)}
                    </span>
                  )}
                </b>
              </div>
            )}
          </div>
          {contracts.length === 0 ? (
            <p className="empty">{ko.contractEmpty}</p>
          ) : (
            <ul className="costs__rank">
              {contracts.map((c) => (
                <li key={c.id}>
                  <Link href={`/${locale}/contracts/${c.id}`}>{c.name}</Link>
                  <span className="costs__rank-tag">
                    {c.cycle === 'ONETIME' && (
                      <span className="tag tag--onetime">{ko.cycle.ONETIME}</span>
                    )}
                    {c.terminatedAt && <span className="tag tag--warn">{ko.terminated}</span>}
                  </span>
                  <span className="nowrap software-detail__period">
                    {c.startDate} ~ {c.endDate}
                  </span>
                  <b className="num">
                    {won(c.amount)} {c.currency}
                  </b>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </section>
  )
}
