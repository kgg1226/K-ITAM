import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { canDeleteSoftware, canManageAccount, canManageCost, canReadAllAccounts, canSeeCost } from '@/core/domain/auth/policy'
import { dayClass, dayText, kstToday } from '@/core/domain/day'
import { orNotFound, uuidOr404 } from '@/core/http/page-guard'
import { getAssignChoices, getSoftware, listAccounts } from '@/modules/account/reads'
import { AccountRows, AssignBlock, PlanBlock, SoftwareEdit } from '@/modules/account/ui'
import { getTargetCosts, listContracts, listPlanRenewals } from '../service'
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
  const canAddContract = canManageCost(ctx)
  const canWrite = canManageAccount(ctx)
  const canReadAll = canReadAllAccounts(ctx)

  const software = await orNotFound(getSoftware(ctx, id))

  // 비용 권한이 없으면 계약도 비용도 묻지 않는다 — 404 가 돌아와 화면이 빈다.
  const [accounts, contracts, costs, choices, planRenewals] = await orNotFound(Promise.all([
    listAccounts(ctx, { softwareId: id }),
    showCost ? listContracts(ctx, { targetId: id }) : Promise.resolve([]),
    showCost
      ? getTargetCosts(ctx, [id], monthOf(kstToday()))
      : Promise.resolve(new Map()),
    // 고를 사람과 직무별 재직자는 account 가 묶는다 — 할당은 account 한 곳이다(03-flows 10).
    canWrite ? getAssignChoices(ctx) : Promise.resolve(null),
    // 플랜별 갱신일 — 플랜 계약, 없으면 소프트웨어 계약(03-flows 13). 계산은 service 가 한다.
    showCost ? listPlanRenewals(ctx, id) : Promise.resolve([]),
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
        {canWrite && <SoftwareEdit software={software} canDelete={canDeleteSoftware(ctx)} />}
      </header>

      {software.note && <p className="software-detail__note">{software.note}</p>}

      <PlanBlock
        softwareId={id}
        plans={software.plans}
        canWrite={canWrite}
        canDelete={canDeleteSoftware(ctx)}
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
        {canWrite && choices && (
          <AssignBlock
            softwareId={id}
            plans={software.plans.map((p) => ({ id: p.id, name: p.name }))}
            choices={choices}
          />
        )}
        {/* 계정 표는 account 의 것 하나다 — 계정 관리와 같은 표에 해제·여러 명 해제가 있다(04-usage-feedback 18 · 20).
            여기서는 플랜별로 묶고 소프트웨어 열을 끈다 — 이 화면이 그 소프트웨어다(19). */}
        {personal.length === 0 ? (
          <p className="empty">{ko.swAccountEmpty}</p>
        ) : (
          <AccountRows
            rows={personal}
            plans={software.plans.map((p) => ({ id: p.id, softwareId: id, name: p.name }))}
            canWrite={canWrite}
            showPerson={canReadAll}
            showSoftware={false}
            groupByPlan
            // 이 화면은 한 소프트웨어다 — 직무로 고르면 그 직무 재직자의 이 소프트웨어 계정만 골라진다(17)
            jobRoles={choices?.jobRoles}
          />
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
            {/* 계약 등록 화면을 대상이 채워진 채 연다 — 등록 화면을 새로 만들지 않는다(screens.md, 04-usage-feedback 12) */}
            {canAddContract && (
              <Link className="btn" href={`/${locale}/contracts/new?software=${id}`}>{ko.addContract}</Link>
            )}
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
          {planRenewals.length > 0 && (
            <div className="table-scroll">
              <table className="plan-renew">
                <caption>{ko.planRenewTitle}</caption>
                <thead>
                  <tr>
                    <th>{ko.colPlan}</th><th>{ko.colRenew}</th><th>{ko.planRenewSource}</th>
                    {canAddContract && <th><span className="sr-only">{ko.addPlanContract}</span></th>}
                  </tr>
                </thead>
                <tbody>
                  {planRenewals.map((r) => (
                    <tr key={r.planId}>
                      <td>{r.planName}</td>
                      <td className="nowrap">
                        {r.renewOn ?? '—'}
                        {r.renewDays !== null && (
                          <span className={`dday ${dayClass(r.renewDays)}`}>
                            {r.renewDays < 0 ? `${ko.overdue} ${-r.renewDays}${ko.daysUnit}` : dayText(r.renewDays)}
                          </span>
                        )}
                      </td>
                      <td>{r.from ? ko.planRenewFrom[r.from] : ko.planRenewNone}</td>
                      {canAddContract && (
                        <td className="num">
                          <Link href={`/${locale}/contracts/new?software=${id}&plan=${r.planId}`}>{ko.addPlanContract}</Link>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {contracts.length === 0 ? (
            <p className="empty">{ko.contractEmpty}</p>
          ) : (
            <ul className="costs__rank">
              {contracts.map((c) => (
                <li key={c.id}>
                  <Link href={`/${locale}/contracts/${c.id}`}>{c.name}</Link>
                  {/* 이 소프트웨어의 한 플랜만 덮는 계약이면 어느 플랜인지 적는다 */}
                  {c.targets.filter((t) => t.targetId === id && t.planName).map((t) => (
                    <span key={t.planId} className="tag tag--quiet">{t.planName}</span>
                  ))}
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
                    {amount(c.amount, c.currency)}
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
