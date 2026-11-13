import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { canManageAccount, canReadAllAccounts, canSeeCost } from '@/core/domain/auth/policy'
import { dayClass, dayText, kstToday } from '@/core/domain/day'
import { orNotFound, uuidOr404 } from '@/core/http/page-guard'
import { getSoftware, listAccounts } from '@/modules/account/reads'
import { AssignBlock, PlanBlock, SoftwareEdit } from '@/modules/account/ui'
import { listAssignablePeople } from '@/modules/directory/reads'
import { getTargetCosts, listContracts } from '../service'
import { monthOf } from '../rules'
import { ko } from '../locales/ko'
import { amount, won } from '@/core/domain/money-view'

export default async function SoftwareDetailPage(props: {
  params: Promise<{ locale: string; id: string }>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const id = uuidOr404((await props.params).id)
  const showCost = canSeeCost(ctx)
  const canWrite = canManageAccount(ctx)
  const canReadAll = canReadAllAccounts(ctx)

  const software = await orNotFound(getSoftware(ctx, id))

  // 비용 권한이 없으면 계약도 비용도 묻지 않는다 — 404 가 돌아와 화면이 빈다.
  const [accounts, contracts, costs, people] = await orNotFound(Promise.all([
    listAccounts(ctx, { softwareId: id }),
    showCost ? listContracts(ctx, { targetId: id }) : Promise.resolve([]),
    showCost
      ? getTargetCosts(ctx, [id], monthOf(kstToday()))
      : Promise.resolve(new Map()),
    canWrite ? listAssignablePeople(ctx) : Promise.resolve([]),
  ]))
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
        {canWrite && <SoftwareEdit software={software} />}
      </header>

      {software.note && <p className="software-detail__note">{software.note}</p>}

      <PlanBlock
        softwareId={id}
        plans={software.plans}
        canWrite={canWrite}
        showPrice={showCost}
      />

      <section className="costs__block">
        <h2>
          {/* USER 에게는 자기 계정만 온다. 숫자에 이름을 붙이지 않으면 목록의
              전사 숫자와 달라 보여 틀린 것처럼 읽힌다 — 07-permissions. */}
          {canReadAll ? ko.accountTitle : ko.myAccountTitle}
          <span className="count">{personal.length}</span>
          {!canReadAll && <span className="tag tag--quiet">{ko.allAccounts(software.accountCount)}</span>}
        </h2>
        {canWrite && (
          <AssignBlock
            softwareId={id}
            plans={software.plans.map((p) => ({ id: p.id, name: p.name }))}
            people={people.map((p) => ({ id: p.id, name: p.name }))}
          />
        )}
        {personal.length === 0 ? (
          <p className="empty">{ko.swAccountEmpty}</p>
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
            <span className="count">{shared.length}</span>
          </h2>
          <ul className="shared">
            {shared.map((a) => (
              <li key={a.id}>
                <span className="shared__id">{a.loginId ?? '—'}</span>
                <span className="shared__owner">
                  {ko.responsible} {a.sharedAccountResponsibleName ?? '—'}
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
            <span className="count">{contracts.length}</span>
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
                      <span className="tag tag--onetime">{ko.contractCycle.ONETIME}</span>
                    )}
                    {c.terminatedAt && <span className="tag tag--warn">{ko.terminated}</span>}
                  </span>
                  <span className="nowrap software-detail__period">
                    {c.startDate} ~ {c.endDate}
                  </span>
                  <b className="num">
                    {amount(c.amount)} {c.currency}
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
